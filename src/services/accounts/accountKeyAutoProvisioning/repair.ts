import { ACCOUNT_BATCH_CONCURRENCY } from "~/services/accounts/accountBatch"
import { accountPresentation } from "~/services/accounts/accountStorage/accountPresentation"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import {
  buildAccountKeyResourceRuntimeKeyId,
  buildTargetScopedAccountKeyResourceId,
} from "~/services/accounts/keys/accountRuntimeKeys"
import {
  getInventorySecretAvailability,
  INVENTORY_SECRET_AVAILABILITIES,
} from "~/services/apiAdapters/contracts/inventorySecret"
import { RESOURCE_FAILURE_CODES } from "~/services/apiAdapters/contracts/resourceNative"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { runAbortableTask } from "~/services/apiTransport/abortableTask"
import type { SiteAccount } from "~/types"
import { AuthTypeEnum } from "~/types"
import type {
  AccountKeyRepairDeleteInvalidResourcesRequest,
  AccountKeyRepairDeleteInvalidResourcesResult,
  AccountKeyRepairManagedSiteImportReceipt,
  AccountKeyRepairProgress,
  AccountKeyRepairSkipReason,
  AccountKeyRepairStartOptions,
} from "~/types/accountKeyAutoProvisioning"
import {
  ACCOUNT_KEY_REPAIR_JOB_STATES,
  ACCOUNT_KEY_REPAIR_MANAGED_SITE_IMPORT_STATUSES,
  ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES,
  ACCOUNT_KEY_REPAIR_OUTCOMES,
  ACCOUNT_KEY_REPAIR_SKIP_REASONS,
  ACCOUNT_KEY_REPAIR_STEP_TIMEOUT_MS,
} from "~/types/accountKeyAutoProvisioning"
import { getErrorMessage } from "~/utils/core/error"
import { safeRandomUUID } from "~/utils/core/identifier"
import { createLogger } from "~/utils/core/logger"

import {
  createEmptyAccountItemResults,
  executeAccountKeyRepair,
} from "./accountRepairExecution"
import { deleteInvalidRepairResources } from "./deleteInvalidRepairResources"
import {
  AccountKeyRepairMessageTypes,
  onAccountKeyRepairMessage,
} from "./messaging"
import { runPerKeySequential } from "./perOriginQueue"
import {
  discardRepairCreatedRuntimeSecrets,
  resetRepairCreatedRuntimeSecrets,
} from "./repairCreatedRuntimeSecrets"
import { getOriginKey } from "./repairOrigin"
import { AccountKeyRepairProgressStore } from "./repairProgressStore"
import {
  getRepairRetryTargets,
  hasUncertainRepairWrite,
  repairTarget,
} from "./repairRecovery"
import {
  ACCOUNT_KEY_REPAIR_MANAGED_SITE_IMPORT_RECEIPT_LIMIT,
  assertControlledManagedSiteImportRequest,
  assertInvalidResourceDeleteRequest,
} from "./repairRequestValidation"

const logger = createLogger("AccountKeyRepair")

// A job can accumulate target/resource pairs until the next manual run, so
// retain recency eviction independently of the browser's storage quota.

const getManagedSiteImportReceiptKey = (
  receipt: Pick<
    AccountKeyRepairManagedSiteImportReceipt,
    "targetFingerprint" | "resourceRef"
  >,
) =>
  buildTargetScopedAccountKeyResourceId(
    receipt.targetFingerprint,
    receipt.resourceRef,
  )

/**
 * Computes whether an account should be skipped by the repair runner.
 * @param account - Stored account record.
 * @returns A skip reason when the account is ineligible, otherwise `null`.
 */
function getSkipReason(
  account: SiteAccount,
): AccountKeyRepairSkipReason | null {
  if (account.authType === AuthTypeEnum.None) {
    return ACCOUNT_KEY_REPAIR_SKIP_REASONS.NoneAuth
  }

  const capabilities = getSiteTypeCapabilities(account.site_type).account
  if (
    capabilities?.keyResourceManagement &&
    getInventorySecretAvailability(capabilities.keyResourceManagement) ===
      INVENTORY_SECRET_AVAILABILITIES.CreateResponseOnly
  ) {
    // Keep the persisted skip code while deriving eligibility from secret availability.
    return ACCOUNT_KEY_REPAIR_SKIP_REASONS.OneTimeKey
  }

  if (!capabilities?.keyResourceManagement) {
    return ACCOUNT_KEY_REPAIR_SKIP_REASONS.ProvisioningUnavailable
  }

  return null
}

/** Use one selection for both the durable start record and the worker queue. */
function planRepair(allAccounts: SiteAccount[], accountIds?: string[]) {
  const selected = accountIds ? new Set(accountIds) : null
  const eligibleAccounts: SiteAccount[] = []
  const skipped: {
    account: SiteAccount
    skipReason: AccountKeyRepairSkipReason
  }[] = []
  for (const account of allAccounts) {
    if (account.disabled || (selected && !selected.has(account.id))) continue
    const skipReason = getSkipReason(account)
    if (skipReason) skipped.push({ account, skipReason })
    else eligibleAccounts.push(account)
  }
  return { allAccounts, eligibleAccounts, skipped }
}

class AccountKeyRepairRunner {
  private readonly progressStore = new AccountKeyRepairProgressStore()
  // All unaccepted starts share a cancellation boundary. Cancelling while
  // reading storage must also invalidate a late result from a second dialog.
  private pendingStarts = new AbortController()
  private currentRun: Promise<void> | null = null
  private restoring?: Promise<AccountKeyRepairProgress>
  private currentRunProgress: AccountKeyRepairProgress | null = null
  private currentAbortController: AbortController | null = null

  private getReservedRunProgress(): AccountKeyRepairProgress | null {
    return this.currentRunProgress &&
      this.progressStore.current?.jobId !== this.currentRunProgress.jobId
      ? this.currentRunProgress
      : null
  }

  async getProgress(): Promise<AccountKeyRepairProgress> {
    const reservedRunProgress = this.getReservedRunProgress()
    if (reservedRunProgress) {
      return reservedRunProgress
    }

    if (this.restoring) return this.restoring
    if (this.progressStore.current) return this.progressStore.current
    this.restoring = this.progressStore
      .read()
      .then((stored) => this.restoreInterruptedProgress(stored))
      .finally(() => {
        this.restoring = undefined
      })
    return this.restoring
  }

  /** Only ordinary starts may join an active run. A terminal snapshot is never a start receipt. */
  private async joinActiveRun(options: AccountKeyRepairStartOptions) {
    const progress = await this.getProgress()
    if (
      options.sourceJobId !== undefined ||
      progress.state !== ACCOUNT_KEY_REPAIR_JOB_STATES.Running
    ) {
      throw new Error("stale_repair_selection")
    }
    return progress
  }

  async start(
    options: AccountKeyRepairStartOptions = {},
  ): Promise<AccountKeyRepairProgress> {
    if (options.accountIds !== undefined) {
      if (
        !Array.isArray(options.accountIds) ||
        options.accountIds.length === 0 ||
        options.accountIds.some(
          (id) => typeof id !== "string" || id.trim().length === 0,
        )
      ) {
        throw new Error("invalid_account_selection")
      }
      options = { ...options, accountIds: [...new Set(options.accountIds)] }
    }
    const pending = this.pendingStarts.signal
    if (!this.progressStore.current || this.restoring) await this.getProgress()
    // A terminal broadcast can make the retry button available before the
    // runner's finally block releases its reservation.
    if (
      this.currentRun &&
      !this.getReservedRunProgress() &&
      this.progressStore.current?.state !==
        ACCOUNT_KEY_REPAIR_JOB_STATES.Running
    ) {
      await this.currentRun
    }
    if (this.currentRun) return this.joinActiveRun(options)

    const previous = this.progressStore.current
    // Never replace an unconfirmed write on an automatic or stale start.
    // A manual full check can replace the result displayed with its warning.
    if (
      options.sourceJobId === undefined &&
      previous &&
      options.replaceUncertainJobId !== previous.jobId &&
      previous.results.some(hasUncertainRepairWrite)
    )
      throw new Error("repair_interrupted")
    const loaded = await runAbortableTask(
      () => accountQueries.getAllAccountsOrThrow(),
      {
        signals: [pending],
        timeoutMs: ACCOUNT_KEY_REPAIR_STEP_TIMEOUT_MS,
      },
    ).catch((error: unknown) => ({ error }))
    if (pending.aborted) throw new Error("repair_start_cancelled")
    // Never replace a job accepted while this request was reading storage.
    // Keep selection validation and reservation synchronous from here to begin.
    // An import receipt can revise the same job without taking ownership.
    const source = this.progressStore.current
    if (this.currentRun || source?.jobId !== previous?.jobId) {
      return this.joinActiveRun(options)
    }

    let deferred: AccountKeyRepairProgress["resumableAccounts"]
    let retained: AccountKeyRepairProgress["results"] = []
    // A failed read cannot authorize replacing an existing recovery record.
    if ("error" in loaded && (source || options.sourceJobId !== undefined))
      throw loaded.error
    const plan = planRepair("error" in loaded ? [] : loaded, options.accountIds)
    if (options.sourceJobId !== undefined) {
      const ids = options.accountIds ?? []
      if (!source || source.jobId !== options.sourceJobId || !ids.length) {
        throw new Error("stale_repair_selection")
      }
      const { retryIds, resumeIds } = getRepairRetryTargets(
        ids,
        plan.allAccounts,
        source,
      )
      const allowed = new Set([...retryIds, ...resumeIds])
      if (ids.some((id) => !allowed.has(id)))
        throw new Error("stale_repair_selection")
      // Retrying failures alone does not consume the separate Resume action.
      // Keep dormant targets out of this run's queue and counts.
      const retryable = new Set(retryIds)
      if (ids.every((id) => retryable.has(id)))
        deferred = source.resumableAccounts
      // A recovered job may narrow, but never expand, the original rename permission.
      options = {
        ...options,
        renameAutoTemplateTokens:
          source.renameAutoTemplateTokens === true &&
          options.renameAutoTemplateTokens !== false,
      }
      retained = source.results.filter(hasUncertainRepairWrite)
    }

    const abortController = new AbortController()
    const now = Date.now()
    this.currentAbortController = abortController
    const { progress, persisted: initialPersist } = this.progressStore.begin(
      safeRandomUUID("accountKeyRepair"),
      now,
      {
        targets: plan.eligibleAccounts.map(repairTarget),
        deferred,
        retained,
        renameAutoTemplateTokens: options.renameAutoTemplateTokens !== false,
      },
    )
    const runPromise = initialPersist
      .then(async () => {
        await resetRepairCreatedRuntimeSecrets(progress.jobId)
        if ("error" in loaded) {
          await this.stopRun({
            state: ACCOUNT_KEY_REPAIR_JOB_STATES.Failed,
            lastError: getErrorMessage(loaded.error),
          })
          return
        }
        await this.run(progress.jobId, abortController.signal, options, plan)
      })
      .catch((error) => {
        logger.error("Repair run failed to start", error)
      })
      .finally(() => {
        if (this.currentAbortController === abortController) {
          this.currentAbortController = null
        }
        if (this.currentRun === runPromise) {
          this.currentRun = null
        }
        if (this.currentRunProgress === progress) {
          this.currentRunProgress = null
        }
      })
    this.currentRunProgress = progress
    this.currentRun = runPromise
    await initialPersist

    return progress
  }

  async cancel(): Promise<{
    success: true
    data: AccountKeyRepairProgress
  }> {
    this.pendingStarts.abort()
    this.pendingStarts = new AbortController()
    const progress = await this.getProgress()

    if (progress.state !== ACCOUNT_KEY_REPAIR_JOB_STATES.Running) {
      return { success: true as const, data: progress }
    }

    this.currentAbortController?.abort()
    this.currentAbortController = null
    await this.stopRun({ state: ACCOUNT_KEY_REPAIR_JOB_STATES.Cancelled })
    await resetRepairCreatedRuntimeSecrets(progress.jobId)

    return {
      success: true as const,
      data: this.progressStore.current ?? progress,
    }
  }

  /** End a stopped run and make unrecorded writes visible for read-only verification. */
  private async stopRun(
    reason:
      | {
          state: typeof ACCOUNT_KEY_REPAIR_JOB_STATES.Cancelled
          interrupted?: true
        }
      | {
          state: typeof ACCOUNT_KEY_REPAIR_JOB_STATES.Failed
          lastError: string
        },
  ) {
    await this.progressStore.update((prev) => {
      // Older workers cancelled interrupted jobs without consuming pending writes.
      // Preserve their terminal state and finish time when repairing that record.
      const running = prev.state === ACCOUNT_KEY_REPAIR_JOB_STATES.Running
      if (!running && !prev.pendingWrites?.length) return null
      const finishedAt = running ? Date.now() : (prev.finishedAt ?? Date.now())
      const uncertain = (prev.pendingWrites ?? []).map((target) => ({
        ...target,
        ...createEmptyAccountItemResults(),
        outcome: ACCOUNT_KEY_REPAIR_OUTCOMES.Failed,
        failure: { code: RESOURCE_FAILURE_CODES.MutationStateUncertain },
        interruptedWrite: true,
        finishedAt,
      }))
      return {
        ...prev,
        ...(running ? reason : { interrupted: true as const }),
        activeOrigins: 0,
        finishedAt,
        pendingWrites: [],
        results: [...prev.results, ...uncertain],
        summary: {
          ...prev.summary,
          failed: prev.summary.failed + uncertain.length,
        },
        totals: {
          ...prev.totals,
          processedAccounts: prev.totals.processedAccounts + uncertain.length,
        },
      }
    })
  }

  private isCurrentJobCancelled(jobId: string, abortSignal: AbortSignal) {
    return (
      abortSignal.aborted ||
      (this.progressStore.current?.jobId === jobId &&
        this.progressStore.current?.state ===
          ACCOUNT_KEY_REPAIR_JOB_STATES.Cancelled)
    )
  }

  private async restoreInterruptedProgress(
    progress: AccountKeyRepairProgress,
  ): Promise<AccountKeyRepairProgress> {
    if (
      this.currentRun ||
      (progress.state !== ACCOUNT_KEY_REPAIR_JOB_STATES.Running &&
        !progress.pendingWrites?.length)
    ) {
      return progress
    }

    await this.stopRun({
      state: ACCOUNT_KEY_REPAIR_JOB_STATES.Cancelled,
      interrupted: true,
    })
    await resetRepairCreatedRuntimeSecrets(progress.jobId)
    return this.progressStore.current ?? progress
  }

  private async run(
    jobId: string,
    abortSignal: AbortSignal,
    options: AccountKeyRepairStartOptions,
    { allAccounts, eligibleAccounts, skipped }: ReturnType<typeof planRepair>,
  ): Promise<void> {
    try {
      if (this.isCurrentJobCancelled(jobId, abortSignal)) {
        return
      }

      const displaySiteDataById = new Map(
        accountPresentation
          .convertToDisplayData(allAccounts)
          .map((account) => [account.id, account] as const),
      )

      const lastByOrigin = new Map(
        eligibleAccounts.map(
          (account) => [getOriginKey(account.site_url), account.id] as const,
        ),
      )
      if (skipped.length) {
        await this.progressStore.update((prev) => ({
          ...prev,
          totals: {
            ...prev.totals,
            enabledAccounts: prev.totals.enabledAccounts + skipped.length,
          },
        }))
      }
      for (const { account, skipReason } of skipped) {
        if (this.isCurrentJobCancelled(jobId, abortSignal)) return
        await this.progressStore.recordResult({
          accountId: account.id,
          accountName:
            displaySiteDataById.get(account.id)?.name ?? account.site_name,
          siteType: account.site_type,
          siteUrlOrigin: getOriginKey(account.site_url),
          outcome: ACCOUNT_KEY_REPAIR_OUTCOMES.Skipped,
          skipReason,
          ...createEmptyAccountItemResults(),
          finishedAt: Date.now(),
        })
      }
      if (this.isCurrentJobCancelled(jobId, abortSignal)) return
      const activeOrigins = () =>
        Math.min(lastByOrigin.size, ACCOUNT_BATCH_CONCURRENCY)
      await this.progressStore.update((prev) => ({
        ...prev,
        activeOrigins: activeOrigins(),
        totals: {
          ...prev.totals,
          eligibleAccounts:
            eligibleAccounts.length + prev.totals.processedAccounts,
        },
      }))
      await runPerKeySequential({
        items: eligibleAccounts,
        concurrency: ACCOUNT_BATCH_CONCURRENCY,
        getKey: (account) => getOriginKey(account.site_url),
        shouldContinue: () => !this.isCurrentJobCancelled(jobId, abortSignal),
        worker: async (account) => {
          const accountName =
            displaySiteDataById.get(account.id)?.name ?? account.site_name
          await executeAccountKeyRepair({
            jobId,
            account,
            accountName,
            abortSignal,
            options,
            beforeWrite: () =>
              this.progressStore.markWritePending(account.id, accountName),
            recordResult: (result) => {
              if (lastByOrigin.get(result.siteUrlOrigin) === account.id) {
                lastByOrigin.delete(result.siteUrlOrigin)
              }
              return this.progressStore.recordResult(result, activeOrigins())
            },
          })
        },
      })

      if (this.isCurrentJobCancelled(jobId, abortSignal)) {
        return
      }

      await this.progressStore.update((prev) => ({
        ...prev,
        state: ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
        finishedAt: Date.now(),
      }))
    } catch (error) {
      if (this.isCurrentJobCancelled(jobId, abortSignal)) {
        return
      }

      logger.error("Repair run failed", error)
      await this.stopRun({
        state: ACCOUNT_KEY_REPAIR_JOB_STATES.Failed,
        lastError: getErrorMessage(error),
      })
      await resetRepairCreatedRuntimeSecrets(jobId)
    } finally {
      const current = await this.getProgress()
      if (current.jobId !== jobId) {
        logger.warn("Repair runner jobId mismatch; possible concurrent start", {
          jobId,
          currentJobId: current.jobId,
        })
      }
      if (this.currentAbortController?.signal === abortSignal) {
        this.currentAbortController = null
      }
    }
  }

  async deleteInvalidResources(
    request: unknown,
  ): Promise<AccountKeyRepairDeleteInvalidResourcesResult> {
    assertInvalidResourceDeleteRequest(request)

    const progress = await this.getProgress()
    const { results } = await deleteInvalidRepairResources(request, progress)

    const appliedRefKeys = new Set(
      results.flatMap((result) =>
        result.outcome === ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES.Applied
          ? [buildAccountKeyResourceRuntimeKeyId(result.resource.ref)]
          : [],
      ),
    )
    const deleteApplied = results.filter(
      ({ outcome }) => outcome === ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES.Applied,
    ).length
    const deleteRejected = results.filter(
      ({ outcome }) =>
        outcome === ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES.Rejected,
    ).length
    const deleteUncertain = results.filter(
      ({ outcome }) =>
        outcome === ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES.Uncertain,
    ).length

    await this.progressStore.update((prev) => ({
      ...prev,
      results: prev.results.map((accountResult) => ({
        ...accountResult,
        invalidResources: accountResult.invalidResources.filter(
          (resource) =>
            !appliedRefKeys.has(
              buildAccountKeyResourceRuntimeKeyId(resource.ref),
            ),
        ),
      })),
      summary: {
        ...prev.summary,
        invalidResources: Math.max(
          0,
          prev.summary.invalidResources - deleteApplied,
        ),
        deleteApplied: prev.summary.deleteApplied + deleteApplied,
        deleteRejected: prev.summary.deleteRejected + deleteRejected,
        deleteUncertain: prev.summary.deleteUncertain + deleteUncertain,
      },
    }))

    return { results }
  }

  async recordManagedSiteImportResultsForCurrentProgress(
    request: unknown,
  ): Promise<AccountKeyRepairProgress> {
    assertControlledManagedSiteImportRequest(request)
    const progress = await this.getProgress()
    if (progress.jobId !== request.jobId) {
      return progress
    }

    await this.progressStore.update((prev) => {
      if (prev.jobId !== request.jobId) {
        return null
      }

      const receiptUpdatedAt = Date.now()
      const receiptsByKey = new Map(
        (prev.managedSiteImportReceipts ?? []).map((receipt) => [
          getManagedSiteImportReceiptKey(receipt),
          receipt,
        ]),
      )

      for (const item of request.items) {
        const receipt: AccountKeyRepairManagedSiteImportReceipt = {
          targetFingerprint: request.targetFingerprint,
          resourceRef: item.resourceRef,
          status: item.status,
          updatedAt: receiptUpdatedAt,
        }
        receiptsByKey.set(getManagedSiteImportReceiptKey(receipt), receipt)
      }

      const mergedReceipts = Array.from(receiptsByKey.values())
      const boundedReceipts =
        mergedReceipts.length <=
        ACCOUNT_KEY_REPAIR_MANAGED_SITE_IMPORT_RECEIPT_LIMIT
          ? mergedReceipts
          : mergedReceipts
              .sort((left, right) => left.updatedAt - right.updatedAt)
              .slice(-ACCOUNT_KEY_REPAIR_MANAGED_SITE_IMPORT_RECEIPT_LIMIT)

      return {
        ...prev,
        managedSiteImportReceipts: boundedReceipts,
      }
    })

    await discardRepairCreatedRuntimeSecrets(
      request.jobId,
      request.items.flatMap((item) =>
        item.status ===
          ACCOUNT_KEY_REPAIR_MANAGED_SITE_IMPORT_STATUSES.Created ||
        item.status ===
          ACCOUNT_KEY_REPAIR_MANAGED_SITE_IMPORT_STATUSES.AlreadyPresent
          ? [item.resourceRef]
          : [],
      ),
    )

    return this.progressStore.current ?? progress
  }
}

export const accountKeyRepairRunner = new AccountKeyRepairRunner()

/**
 * Start a background repair job for missing account API keys.
 */
export async function startAccountKeyRepair(
  options: AccountKeyRepairStartOptions = {},
) {
  const progress = await accountKeyRepairRunner.start(options)
  return { success: true as const, data: progress }
}

/**
 * Read the latest account-key repair progress snapshot.
 */
async function getAccountKeyRepairProgress() {
  const progress = await accountKeyRepairRunner.getProgress()
  return { success: true as const, data: progress }
}

/**
 * Cancel the active background repair job, if one is running.
 */
async function cancelAccountKeyRepair() {
  return await accountKeyRepairRunner.cancel()
}

/**
 * Delete selected invalid account key resources and update the current repair progress.
 */
export async function deleteInvalidAccountKeyResources(
  request: AccountKeyRepairDeleteInvalidResourcesRequest,
): Promise<{
  success: true
  data: AccountKeyRepairDeleteInvalidResourcesResult
}> {
  return {
    success: true,
    data: await accountKeyRepairRunner.deleteInvalidResources(request),
  }
}

/**
 * Merge bounded managed-site import receipts into the matching repair job.
 */
export async function recordManagedSiteImportResults(request: unknown) {
  const progress =
    await accountKeyRepairRunner.recordManagedSiteImportResultsForCurrentProgress(
      request,
    )
  return { success: true as const, data: progress }
}

/**
 * Convert account-key repair listener errors into runtime responses.
 */
function toAccountKeyRepairFailure(error: unknown) {
  logger.error("Message handling failed", error)
  return { success: false as const, error: getErrorMessage(error) }
}

let accountKeyRepairMessagingCleanup: (() => void)[] | null = null

/**
 * Register typed background listeners for account-key repair messages.
 */
export function setupAccountKeyRepairMessagingListeners() {
  if (accountKeyRepairMessagingCleanup) {
    return
  }

  accountKeyRepairMessagingCleanup = [
    onAccountKeyRepairMessage(
      AccountKeyRepairMessageTypes.Start,
      async ({ data }) => {
        try {
          return await startAccountKeyRepair(data)
        } catch (error) {
          return toAccountKeyRepairFailure(error)
        }
      },
    ),
    onAccountKeyRepairMessage(AccountKeyRepairMessageTypes.Cancel, async () => {
      try {
        return await cancelAccountKeyRepair()
      } catch (error) {
        return toAccountKeyRepairFailure(error)
      }
    }),
    onAccountKeyRepairMessage(
      AccountKeyRepairMessageTypes.GetProgress,
      async () => {
        try {
          return await getAccountKeyRepairProgress()
        } catch (error) {
          return toAccountKeyRepairFailure(error)
        }
      },
    ),
    onAccountKeyRepairMessage(
      AccountKeyRepairMessageTypes.DeleteInvalidResources,
      async ({ data }) => {
        try {
          return await deleteInvalidAccountKeyResources(data)
        } catch (error) {
          return toAccountKeyRepairFailure(error)
        }
      },
    ),
    onAccountKeyRepairMessage(
      AccountKeyRepairMessageTypes.RecordManagedSiteImportResults,
      async ({ data }) => {
        try {
          return await recordManagedSiteImportResults(data)
        } catch (error) {
          return toAccountKeyRepairFailure(error)
        }
      },
    ),
  ]
}

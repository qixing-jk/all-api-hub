import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { hasSameAccountRequestIdentity } from "~/services/accounts/identity/accountIdentity"
import {
  ACCOUNT_KEY_RECONCILIATION_INVENTORY_STATUSES,
  ACCOUNT_KEY_RECONCILIATION_OUTCOMES,
  reconcileAccountKeyInventory,
  type AccountKeyInventoryReconciliationResult,
} from "~/services/accounts/keys/accountKeyInventoryReconciliation"
import { createAccountApiRequestFromStoredAccount } from "~/services/accounts/utils/apiServiceRequest"
import {
  ACCOUNT_KEY_RESOURCE_FAILURE_CODES,
  AccountKeyResourceError,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { isTimeoutError } from "~/services/apiTransport/abortableTask"
import { AuthTypeEnum, type SiteAccount } from "~/types"
import type {
  AccountKeyRepairAccountResult,
  AccountKeyRepairRequirementResult,
  AccountKeyRepairStartOptions,
} from "~/types/accountKeyAutoProvisioning"
import {
  ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES,
  ACCOUNT_KEY_REPAIR_OUTCOMES,
  ACCOUNT_KEY_REPAIR_SKIP_REASONS,
} from "~/types/accountKeyAutoProvisioning"
import { getErrorMessage } from "~/utils/core/error"

import { captureRepairCreatedRuntimeSecrets } from "./repairCreatedRuntimeSecrets"
import { checkAddJobBeforeRepair } from "./repairGuard"
import { repairTarget } from "./repairRecovery"
import { getControlledAccountKeyResourceFailure } from "./repairRequestValidation"
import { createRepairSteps } from "./repairSteps"

export const createEmptyAccountItemResults = () => ({
  requirementResults: [],
  createdRefs: [],
  invalidResources: [],
  renameResults: [],
})

const stripCreatedSecrets = (
  requirementResults: AccountKeyInventoryReconciliationResult["requirementResults"],
): AccountKeyRepairRequirementResult[] =>
  requirementResults.map((result) =>
    "created" in result
      ? {
          requirement: result.requirement,
          outcome: result.outcome,
          created: { ref: result.created.ref },
        }
      : result,
  )

const classifyReconciliationResult = (
  result: AccountKeyInventoryReconciliationResult,
): AccountKeyRepairAccountResult["outcome"] => {
  if (
    result.requirementResults.length === 0 &&
    result.inventoryStatus ===
      ACCOUNT_KEY_RECONCILIATION_INVENTORY_STATUSES.Incomplete
  ) {
    return ACCOUNT_KEY_REPAIR_OUTCOMES.Blocked
  }

  if (
    result.inventoryStatus ===
      ACCOUNT_KEY_RECONCILIATION_INVENTORY_STATUSES.Complete &&
    result.requirementResults.every(
      ({ outcome }) =>
        outcome === ACCOUNT_KEY_RECONCILIATION_OUTCOMES.Covered ||
        outcome === ACCOUNT_KEY_RECONCILIATION_OUTCOMES.Created,
    ) &&
    result.renameResults.every(
      ({ outcome }) => outcome === ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES.Applied,
    )
  ) {
    return result.requirementResults.some(
      ({ outcome }) => outcome === ACCOUNT_KEY_RECONCILIATION_OUTCOMES.Created,
    )
      ? ACCOUNT_KEY_REPAIR_OUTCOMES.Repaired
      : ACCOUNT_KEY_REPAIR_OUTCOMES.Covered
  }

  if (
    result.requirementResults.length > 0 &&
    result.requirementResults.every(
      ({ outcome }) =>
        outcome ===
          ACCOUNT_KEY_RECONCILIATION_OUTCOMES.BlockedIncompleteInventory ||
        outcome === ACCOUNT_KEY_RECONCILIATION_OUTCOMES.BlockedInputRequired,
    )
  ) {
    return ACCOUNT_KEY_REPAIR_OUTCOMES.Blocked
  }

  return ACCOUNT_KEY_REPAIR_OUTCOMES.Partial
}

/** Describe the terminating error independently of any earlier step timeout. */
function describeRepairFailure(error: unknown) {
  const outcome = ACCOUNT_KEY_REPAIR_OUTCOMES.Failed
  if (isTimeoutError(error)) return { outcome, timedOut: true }
  const failure = getControlledAccountKeyResourceFailure(error)
  return failure
    ? { outcome, failure }
    : { outcome, errorMessage: getErrorMessage(error) }
}

/** Executes one account repair, captures temporary secrets and publishes only safe results. */
export async function executeAccountKeyRepair({
  jobId,
  account,
  accountName,
  abortSignal,
  options,
  recordResult,
  beforeWrite,
}: {
  jobId: string
  account: SiteAccount
  accountName: string
  abortSignal: AbortSignal
  options: AccountKeyRepairStartOptions
  beforeWrite?: () => Promise<void>
  recordResult: (result: AccountKeyRepairAccountResult) => Promise<void>
}): Promise<void> {
  const identity = {
    ...repairTarget(account),
    accountName,
  }
  const readCurrentAccount = async () => {
    const current = await accountQueries.getAccountById(account.id)
    if (
      !current ||
      current.disabled ||
      current.authType === AuthTypeEnum.None ||
      !hasSameAccountRequestIdentity(current, account)
    ) {
      throw new AccountKeyResourceError({
        code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.ResourceChanged,
      })
    }
    return current
  }
  const steps = createRepairSteps(abortSignal, async () => {
    await steps.runStep(readCurrentAccount)
    if (beforeWrite) {
      await beforeWrite()
      // The account may have changed while the pending marker was saved.
      await steps.runStep(readCurrentAccount)
    }
  })
  const unavailable = (): AccountKeyRepairAccountResult => ({
    ...identity,
    outcome: ACCOUNT_KEY_REPAIR_OUTCOMES.Skipped,
    skipReason: ACCOUNT_KEY_REPAIR_SKIP_REASONS.ProvisioningUnavailable,
    ...createEmptyAccountItemResults(),
    finishedAt: Date.now(),
  })

  const inspect = async (): Promise<
    AccountKeyRepairAccountResult | undefined
  > => {
    if (abortSignal.aborted) {
      return
    }

    const keyResourceManagement = getSiteTypeCapabilities(account.site_type)
      .account?.keyResourceManagement
    if (!keyResourceManagement) {
      return unavailable()
    }

    const guard = await checkAddJobBeforeRepair(account)
    // Batch capacity may have delayed this account since selection.
    const current = await steps.runStep(readCurrentAccount)
    const { request } = createAccountApiRequestFromStoredAccount(current)
    if (guard.beforeMutationDispatch)
      request.beforeMutationDispatch = guard.beforeMutationDispatch
    const session = await steps.runStep((signal) =>
      keyResourceManagement.open(
        {
          account: {
            id: account.id,
            name: accountName,
            siteType: account.site_type,
          },
          request,
        },
        { signal },
      ),
    )

    if (abortSignal.aborted) {
      return
    }

    const provisioning = session.provisioning
    if (!provisioning) {
      return unavailable()
    }

    let interruption: ReturnType<typeof describeRepairFailure> | undefined
    const result = await guard.run(() =>
      reconcileAccountKeyInventory(
        {
          ...session,
          provisioning: steps.wrapProvisioning(provisioning),
        },
        {
          signal: abortSignal,
          renameSuggestedResources: options.renameAutoTemplateTokens !== false,
          onInterrupted: (error) => {
            interruption = describeRepairFailure(error)
          },
        },
      ),
    )

    if (abortSignal.aborted) {
      return
    }

    await captureRepairCreatedRuntimeSecrets(
      jobId,
      result.requirementResults.flatMap((requirementResult) =>
        "created" in requirementResult &&
        requirementResult.created.createdSecret
          ? [
              {
                ref: requirementResult.created.ref,
                secret: requirementResult.created.createdSecret.secret,
              },
            ]
          : [],
      ),
    )
    if (abortSignal.aborted) return
    const requirementResults = stripCreatedSecrets(result.requirementResults)

    return {
      ...identity,
      ...(interruption ?? { outcome: classifyReconciliationResult(result) }),
      ...(steps.timedOut ? { timedOut: true } : {}),
      inventoryStatus: result.inventoryStatus,
      ...(result.inventoryIssues?.length
        ? { inventoryIssues: [...result.inventoryIssues] }
        : {}),
      ...(result.partialFailure
        ? { partialFailure: result.partialFailure }
        : {}),
      requirementResults,
      createdRefs: requirementResults.flatMap((requirementResult) =>
        "created" in requirementResult ? [requirementResult.created.ref] : [],
      ),
      invalidResources: result.invalidResources.map((resource) => ({
        accountId: identity.accountId,
        accountName,
        siteType: identity.siteType,
        siteUrlOrigin: identity.siteUrlOrigin,
        ref: resource.ref,
        ...(resource.displayLabel
          ? { displayLabel: resource.displayLabel }
          : {}),
        ...(resource.groupLabel ? { groupLabel: resource.groupLabel } : {}),
        reason: resource.reasonCode,
      })),
      renameResults: [...result.renameResults],
      finishedAt: Date.now(),
    }
  }

  const result = await inspect().catch((error: unknown) => {
    if (abortSignal.aborted) {
      return
    }

    return {
      ...identity,
      ...describeRepairFailure(error),
      ...(steps.timedOut ? { timedOut: true } : {}),
      ...createEmptyAccountItemResults(),
      finishedAt: Date.now(),
    }
  })
  if (!result || abortSignal.aborted) return
  try {
    await recordResult(result)
  } catch {
    // Storage rolls back a rejected update. Retry only the same secret-free
    // snapshot, never the provider work or a synthetic empty failure.
    if (abortSignal.aborted) return
    await recordResult(result)
  }
}

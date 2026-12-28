import { createAccountBatchQueue } from "~/services/accounts/accountBatch"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { buildAccountDisplayNameMap } from "~/services/accounts/utils/accountDisplayName"
import { logger } from "~/services/checkin/autoCheckin/diagnostics"
import { prepareAutomaticCheckIn } from "~/services/checkin/autoCheckin/discovery/automaticDiscovery"
import {
  getAccountCheckInAttribution,
  resolveSelectedCheckInMethod,
} from "~/services/checkin/autoCheckin/discovery/inspection"
import {
  isAutomaticExecutionEnabled,
  withVerifiedCheckinGrants,
  type VerifiedCheckinGrants,
} from "~/services/checkin/autoCheckin/execution/accountExecution"
import { isRetryableCheckinResult } from "~/services/checkin/autoCheckin/execution/resultPolicy"
import { accountCheckinRunWorkflow } from "~/services/checkin/autoCheckin/execution/runAccountWorkflow"
import {
  notifyScheduledRunResult,
  notifyUiRunCompleted,
  trackBackgroundAutoCheckinCompleted,
  trackBackgroundAutoCheckinRunAnalytics,
} from "~/services/checkin/autoCheckin/execution/runPresentation"
import {
  allowSnapshotStatusRecheck,
  attachResultsToSnapshots,
  buildAccountSnapshot,
  buildAnalyticsSnapshots,
  buildSkippedSnapshotResult,
  isFailedCheckinStatus,
  isSuccessfulCheckinStatus,
  recalculateSummaryFromResults,
  remainingPendingClaims,
  selectCurrentRunResults,
  updateSnapshotWithResult,
} from "~/services/checkin/autoCheckin/execution/runResults"
import { reportsCheckInServerDay } from "~/services/checkin/autoCheckin/providers/registry"
import { mergeRunResults } from "~/services/checkin/autoCheckin/scheduling/retryQueue"
import {
  canConfirmSelectedCheckInMethod,
  canRecheckAvailability,
} from "~/services/checkin/autoCheckin/skipReasons"
import { autoCheckinStorage } from "~/services/checkin/autoCheckin/storage"
import { notifyTaskResult } from "~/services/notifications/taskNotificationService"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import { userPreferences } from "~/services/preferences/userPreferences"
import { PRODUCT_ANALYTICS_MODE_IDS } from "~/services/productAnalytics/contracts"
import { type ProtectionBypassExecution } from "~/services/protectionBypass/contracts"
import { type SiteAccount } from "~/types"
import {
  AUTO_CHECKIN_RUN_RESULT,
  AUTO_CHECKIN_RUN_TYPE,
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
  getAutoCheckinRunResultFromSummary,
  getAutoCheckinSkipReasonTranslationKey,
  type AutoCheckinAccountSnapshot,
  type AutoCheckinRunSummary,
  type AutoCheckinRunType,
  type AutoCheckinStatus,
  type CheckinAccountResult,
} from "~/types/autoCheckin"
import type { CheckInMethodId } from "~/types/checkIn"
import {
  TASK_NOTIFICATION_STATUSES,
  TASK_NOTIFICATION_TASKS,
} from "~/types/taskNotifications"
import {
  TEMP_WINDOW_REQUEST_SOURCES,
  type TempWindowRequestSource,
} from "~/types/tempWindowFetch"
import { formatLocalDayKey } from "~/utils/core/dayKey"

/**
 * Outcome of one check-in run.
 */
export type AutoCheckinRunOutcome = {
  /**
   * `false` when the run's status update could not be persisted. Today's
   * attempt was then never recorded, so admission controls that read
   * `lastDailyRunDay` see stale state and must not re-run accounts on a short
   * cycle — the storage failure itself is reported separately.
   */
  persisted: boolean
  /** The executor failed before returning a normal run outcome. */
  executionFailed?: true
  /** Account results for this run, before merging with stored history. */
  summary?: AutoCheckinRunSummary
}

/**
 * Execute check-ins for all eligible accounts, optionally scoped to a target set.
 *
 * Run types:
 * - `AUTO_CHECKIN_RUN_TYPE.DAILY`: invoked by the daily alarm. Records `lastDailyRunDay` and builds a retry queue
 *   from today's *failed* runnable accounts only.
 * - `AUTO_CHECKIN_RUN_TYPE.MANUAL`: invoked by the UI. Does not create a new retry queue, but can shrink an
 *   existing queue for today based on the latest results.
 *
 * Persisted method status is a display projection and may be stale. Providers
 * must return `already_checked` when appropriate.
 */
export async function runCheckins(options: {
  runType?: AutoCheckinRunType
  targetAccountIds?: string[]
  /** A scoped reset may execute only the method selected when its target was built. */
  expectedMethodIdsByAccount?: Partial<Record<string, CheckInMethodId>>
  /** A scoped alarm run: honor automatic/global gates without entering the daily ledger. */
  scheduledAutomaticExecution?: boolean
  /** Scoped alarms should not look like user-initiated manual runs in the UI. */
  notifyUiOnCompletion?: boolean
  tempWindowRequestSource?: TempWindowRequestSource
  protectionBypassExecution: ProtectionBypassExecution
}): Promise<AutoCheckinRunOutcome> {
  // Default to manual runs for UI-triggered or debug entry points.
  const runType = options?.runType ?? AUTO_CHECKIN_RUN_TYPE.MANUAL
  const isDailyRun = runType === AUTO_CHECKIN_RUN_TYPE.DAILY
  const isScheduledAutomaticExecution =
    isDailyRun || options.scheduledAutomaticExecution === true
  const targetAccountIds = options?.targetAccountIds
  const tempWindowRequestSource =
    options?.tempWindowRequestSource ?? TEMP_WINDOW_REQUEST_SOURCES.Background
  const protectionBypassExecution = options.protectionBypassExecution
  const targetAccountIdSet =
    !isDailyRun &&
    Array.isArray(targetAccountIds) &&
    targetAccountIds.length > 0
      ? new Set(targetAccountIds)
      : null
  let notifyUiOnCompletion: boolean | null =
    options.notifyUiOnCompletion ?? null
  const preserveGenericRetryLedger =
    targetAccountIdSet !== null && isScheduledAutomaticExecution

  logger.info("Starting check-in execution", {
    runType,
    targetAccountCount: targetAccountIdSet?.size ?? null,
  })
  const startTime = Date.now()
  const now = new Date()
  const today = formatLocalDayKey(now)
  const mergeHistory = Boolean(targetAccountIdSet)

  // Scoped runs merge their results into whatever the status holds when the
  // write happens, so `base` is threaded through from the patch instead of
  // being captured from a snapshot read here.
  const mergePerAccountIfNeeded = (
    base: AutoCheckinStatus | null,
    nextResults: Record<string, CheckinAccountResult>,
  ): Record<string, CheckinAccountResult> => {
    const previous = base?.perAccount ?? {}
    const retained = mergeHistory
      ? previous
      : Object.fromEntries(
          Object.entries(previous).filter(
            ([, result]) => result.pendingClaimIdentity,
          ),
        )
    return { ...retained, ...nextResults }
  }

  const mergeAccountsSnapshotIfNeeded = (
    base: AutoCheckinStatus | null,
    currentRunSnapshots: AutoCheckinAccountSnapshot[],
    nextResults: Record<string, CheckinAccountResult>,
  ): AutoCheckinAccountSnapshot[] => {
    if (!mergeHistory) {
      return attachResultsToSnapshots(currentRunSnapshots, nextResults)
    }

    let nextSnapshots = base?.accountsSnapshot
    if (!nextSnapshots || nextSnapshots.length === 0) {
      return attachResultsToSnapshots(currentRunSnapshots, nextResults)
    }

    for (const result of Object.values(nextResults)) {
      nextSnapshots =
        updateSnapshotWithResult(nextSnapshots, result) ?? nextSnapshots
    }

    const existingIds = new Set(
      nextSnapshots.map((snapshot) => snapshot.accountId),
    )
    const missing = currentRunSnapshots.filter(
      (snapshot) => !existingIds.has(snapshot.accountId),
    )
    if (missing.length === 0) return nextSnapshots

    return [...nextSnapshots, ...attachResultsToSnapshots(missing, nextResults)]
  }

  const mergeSummaryIfNeeded = (
    base: AutoCheckinStatus | null,
    currentRunSummary: AutoCheckinRunSummary,
    perAccount: Record<string, CheckinAccountResult>,
    runResults: Record<string, CheckinAccountResult>,
    accountSnapshots: AutoCheckinAccountSnapshot[],
  ): AutoCheckinRunSummary => {
    if (
      !mergeHistory &&
      Object.entries(perAccount).every(
        ([id, result]) => result === runResults[id],
      )
    )
      return currentRunSummary
    const eligibleIds = new Set(
      accountSnapshots.map(({ accountId }) => accountId),
    )
    return recalculateSummaryFromResults(
      mergeHistory
        ? perAccount
        : Object.fromEntries(
            Object.entries(perAccount).filter(([accountId]) =>
              eligibleIds.has(accountId),
            ),
          ),
      mergeHistory ? (base?.summary ?? currentRunSummary) : currentRunSummary,
    )
  }

  try {
    // Get preferences
    const prefs = await userPreferences.getPreferences()
    const config = prefs.autoCheckin ?? DEFAULT_PREFERENCES.autoCheckin!
    // Treat missing values as enabled to preserve backward compatibility with older stored prefs.
    notifyUiOnCompletion ??= config.notifyUiOnCompletion !== false

    // The global switch controls unattended automatic runs. Explicit manual
    // runs, including an unscoped batch run from the UI, remain available.
    if (!config.globalEnabled && isScheduledAutomaticExecution) {
      logger.info("Global feature disabled; skipping")
      return { persisted: true }
    }

    // Get all accounts, then exclude disabled accounts from runnable selection.
    // Disabled accounts must not participate, but we still record an explicit
    // skip reason so background status/history can explain why an account was skipped.
    const availableAccounts = await accountQueries.getAllAccounts()
    const accountDisplayNameById = buildAccountDisplayNameMap(availableAccounts)
    // Resolve claims over every stored account, not the run's target subset:
    // a manual run of one account must still see the accounts that hold the
    // other provider claims. Last login outcomes decide between duplicates so
    // ownership settles on whichever account can actually sign in.
    const loginProviderOwners =
      await accountCheckinRunWorkflow.resolveLoginProviderOwners(
        availableAccounts,
      )
    let allAccounts = targetAccountIdSet
      ? availableAccounts.filter((account) =>
          targetAccountIdSet.has(account.id),
        )
      : availableAccounts
    const preparationFailedIds = new Set<string>()
    const selectedConfirmations = new Map<string, CheckInMethodId>()
    if (isDailyRun) {
      // Unselected automatic accounts must reach discovery before readiness
      // filtering. Probes retain the normal transport's per-site limits.
      const discoveryQueue = createAccountBatchQueue()
      allAccounts = await Promise.all(
        allAccounts.map((account) =>
          discoveryQueue.run(account.id, async () => {
            const prepared = await prepareAutomaticCheckIn({
              account,
              context: { tempWindowRequestSource, protectionBypassExecution },
              isAutomaticExecutionEnabled: () => isAutomaticExecutionEnabled(),
            })
            if (!prepared.account) preparationFailedIds.add(account.id)
            if (prepared.confirmSelectedMethod)
              selectedConfirmations.set(
                account.id,
                prepared.confirmSelectedMethod,
              )
            return prepared.account ?? account
          }),
        ),
      )
    }
    const automaticExecutionEnabled =
      !isScheduledAutomaticExecution || (await isAutomaticExecutionEnabled())
    const enabledAccounts = allAccounts.filter(
      (account) => account.disabled !== true,
    )
    const disabledAccounts = allAccounts.filter(
      (account) => account.disabled === true,
    )

    const accountSnapshots: AutoCheckinAccountSnapshot[] = []
    const runnableAccounts: SiteAccount[] = []
    const results: Record<string, CheckinAccountResult> = {}
    const timestamp = Date.now()

    // Build snapshots and determine runnable accounts
    for (const account of enabledAccounts) {
      const snapshot = buildAccountSnapshot(
        account,
        accountDisplayNameById.get(account.id) ?? account.id,
        loginProviderOwners,
      )
      const expectedMethodId = options.expectedMethodIdsByAccount?.[account.id]
      if (
        expectedMethodId !== undefined &&
        resolveSelectedCheckInMethod({
          config: account.checkIn,
          siteType: account.site_type,
          siteUrl: account.site_url,
          authType: account.authType,
        }) !== expectedMethodId
      ) {
        // The selected method changed while the reset status was being read;
        // do not dispatch this one-shot target through another provider.
        snapshot.skipReason = AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE
      } else if (!automaticExecutionEnabled) {
        snapshot.skipReason = AUTO_CHECKIN_SKIP_REASON.AUTO_CHECKIN_DISABLED
      } else if (preparationFailedIds.has(account.id)) {
        snapshot.skipReason = AUTO_CHECKIN_SKIP_REASON.ACCOUNT_UNAVAILABLE
      } else if (
        canRecheckAvailability(snapshot.skipReason) ||
        // The device clock cannot establish whether this server day has ended.
        (snapshot.skipReason ===
          AUTO_CHECKIN_SKIP_REASON.ALREADY_CHECKED_TODAY &&
          reportsCheckInServerDay(account.checkIn.selection.methodId)) ||
        ((!isDailyRun || selectedConfirmations.has(account.id)) &&
          canConfirmSelectedCheckInMethod(snapshot.skipReason))
      ) {
        allowSnapshotStatusRecheck(account, snapshot)
      }
      accountSnapshots.push(snapshot)
      if (snapshot.skipReason) {
        results[account.id] = {
          ...buildSkippedSnapshotResult(snapshot, timestamp),
          ...getAccountCheckInAttribution(account, timestamp),
        }
      } else {
        runnableAccounts.push(account)
      }
    }

    for (const account of disabledAccounts) {
      results[account.id] = {
        accountId: account.id,
        accountName: accountDisplayNameById.get(account.id) ?? account.id,
        status: CHECKIN_RESULT_STATUS.SKIPPED,
        messageKey: getAutoCheckinSkipReasonTranslationKey(
          AUTO_CHECKIN_SKIP_REASON.ACCOUNT_DISABLED,
        ),
        reasonCode: AUTO_CHECKIN_SKIP_REASON.ACCOUNT_DISABLED,
        timestamp,
        ...getAccountCheckInAttribution(account, timestamp),
      }
    }

    logger.debug("Prepared check-in execution set", {
      selectedMethodCount: accountSnapshots.filter(
        (snapshot) => snapshot.detectionEnabled,
      ).length,
      runnableCount: runnableAccounts.length,
    })

    // If no accounts to run, save status and exit
    if (runnableAccounts.length === 0) {
      const currentRunSummary: AutoCheckinRunSummary = {
        totalEligible: accountSnapshots.length,
        executed: 0,
        successCount: 0,
        failedCount: 0,
        skippedCount: accountSnapshots.length,
        needsRetry: false,
      }
      const analyticsSnapshots = buildAnalyticsSnapshots(
        allAccounts,
        accountDisplayNameById,
        results,
        loginProviderOwners,
      )

      const { ok: persisted, result: storedSummary } =
        await autoCheckinStorage.updateStatus((current) => {
          const currentResults = selectCurrentRunResults(
            current?.perAccount,
            results,
            undefined,
            allAccounts,
          )
          const perAccount = mergePerAccountIfNeeded(current, currentResults)
          const accountsSnapshot = mergeAccountsSnapshotIfNeeded(
            current,
            accountSnapshots,
            currentResults,
          )
          const mergedSummary = mergeSummaryIfNeeded(
            current,
            currentRunSummary,
            perAccount,
            results,
            accountSnapshots,
          )

          return {
            result: mergedSummary,
            patch: {
              lastRunAt: new Date().toISOString(),
              lastRunResult: getAutoCheckinRunResultFromSummary(mergedSummary),
              perAccount,
              pendingClaims: remainingPendingClaims(
                current?.pendingClaims,
                results,
                allAccounts,
              ),
              summary: mergedSummary,
              accountsSnapshot,
              ...(isDailyRun
                ? {
                    lastDailyRunDay: today,
                    retryState: undefined,
                    nextRetryScheduledAt: undefined,
                    retryAlarmTargetDay: undefined,
                    pendingRetry: false,
                  }
                : {}),
            },
          }
        })
      const mergedSummary = storedSummary ?? currentRunSummary

      if (notifyUiOnCompletion) {
        await notifyUiRunCompleted({
          runKind: runType,
          updatedAccountIds: [],
          summary: mergedSummary,
        })
      }
      if (isDailyRun) {
        trackBackgroundAutoCheckinCompleted({
          summary: mergedSummary,
          durationMs: Date.now() - startTime,
          mode: PRODUCT_ANALYTICS_MODE_IDS.TelemetryAuto,
          retryAttempted: false,
          retryCount: 0,
        })
        trackBackgroundAutoCheckinRunAnalytics({
          runKind: runType,
          snapshots: analyticsSnapshots,
          accounts: allAccounts,
          retryEnabled: config.retryStrategy?.enabled === true,
          retryPendingBefore: 0,
          retryAttempted: 0,
          retryRescued: 0,
          retryPendingAfter: 0,
          retryExhausted: 0,
        })
      }
      return { persisted, summary: currentRunSummary }
    }

    const attempts = await accountCheckinRunWorkflow.runAccountCheckins({
      accounts: runnableAccounts,
      accountDisplayNameById,
      tempWindowRequestSource,
      protectionBypassExecution,
      loginProviderOwners,
      allowAutomaticDiscovery: isDailyRun,
      requireAutomaticExecution: options.scheduledAutomaticExecution === true,
      selectedConfirmations,
      expectedMethodIdsByAccount: options.expectedMethodIdsByAccount,
    })

    const publish = async ({
      outcomes: checkinOutcomes,
      changedSubjects,
    }: VerifiedCheckinGrants) => {
      let successCount = 0
      let alreadyCheckedCount = 0
      let failedCount = 0
      let uncertainCount = 0
      for (const outcome of checkinOutcomes) {
        results[outcome.result.accountId] = outcome.result
        if (isSuccessfulCheckinStatus(outcome.result.status)) {
          successCount++
          if (outcome.result.status === CHECKIN_RESULT_STATUS.ALREADY_CHECKED) {
            alreadyCheckedCount++
          }
        } else if (isFailedCheckinStatus(outcome.result.status)) {
          failedCount++
        } else if (outcome.result.status === CHECKIN_RESULT_STATUS.UNCERTAIN) {
          uncertainCount++
        }
      }

      const runtimeSkippedCount = checkinOutcomes.filter(
        (outcome) => outcome.result.status === CHECKIN_RESULT_STATUS.SKIPPED,
      ).length
      // Do not restore a pruned snapshot when its late receipt was discarded.
      const publishedSnapshots = accountSnapshots.filter(
        ({ accountId }) => results[accountId],
      )
      const skippedCount =
        publishedSnapshots.length - checkinOutcomes.length + runtimeSkippedCount
      const summaryNeedsRetry = checkinOutcomes.some((outcome) =>
        isRetryableCheckinResult(outcome.result),
      )

      const currentRunSummary: AutoCheckinRunSummary = {
        totalEligible: publishedSnapshots.length,
        executed: successCount + failedCount + uncertainCount,
        successCount,
        ...(alreadyCheckedCount > 0 ? { alreadyCheckedCount } : {}),
        failedCount,
        skippedCount,
        ...(uncertainCount > 0 ? { uncertainCount } : {}),
        needsRetry: summaryNeedsRetry,
      }
      const analyticsSnapshots = buildAnalyticsSnapshots(
        allAccounts,
        accountDisplayNameById,
        results,
        loginProviderOwners,
      )

      // The retry queue and the merged history are derived from the stored
      // status, so they are computed inside the update: a run that finished
      // while this one was executing keeps its results instead of being
      // reverted.
      const { ok: persisted, result: runOutcome } =
        await autoCheckinStorage.updateStatus((current) => {
          const currentResults = selectCurrentRunResults(
            current?.perAccount,
            results,
            changedSubjects,
            allAccounts,
          )
          const retryStrategy = config.retryStrategy
          const retryState = preserveGenericRetryLedger
            ? current?.retryState
            : mergeRunResults({
                today,
                enabled:
                  config.globalEnabled === true &&
                  retryStrategy?.enabled === true,
                maxAttempts: retryStrategy?.maxAttemptsPerDay ?? 0,
                current: current?.retryState,
                results: currentResults,
                replacePendingWithResults: isDailyRun,
              })

          const perAccount = mergePerAccountIfNeeded(current, currentResults)
          const accountsSnapshot = mergeAccountsSnapshotIfNeeded(
            current,
            publishedSnapshots,
            currentResults,
          )
          const mergedSummary = mergeSummaryIfNeeded(
            current,
            currentRunSummary,
            perAccount,
            results,
            publishedSnapshots,
          )
          return {
            result: {
              mergedSummary,
              retryPendingAfter:
                retryState?.day === today
                  ? retryState.pendingAccountIds.length
                  : 0,
            },
            patch: {
              lastRunAt: new Date().toISOString(),
              lastRunResult: getAutoCheckinRunResultFromSummary(mergedSummary),
              perAccount,
              pendingClaims: remainingPendingClaims(
                current?.pendingClaims,
                results,
                allAccounts,
              ),
              summary: mergedSummary,
              ...(!preserveGenericRetryLedger
                ? {
                    retryState,
                    pendingRetry:
                      retryState?.day === today &&
                      retryState.pendingAccountIds.length > 0,
                  }
                : {}),
              accountsSnapshot,
              ...(isDailyRun
                ? {
                    lastDailyRunDay: today,
                    nextRetryScheduledAt: undefined,
                    retryAlarmTargetDay: undefined,
                  }
                : {}),
            },
          }
        })
      return {
        persisted,
        runOutcome,
        currentRunSummary,
        checkinOutcomes,
        analyticsSnapshots,
      }
    }
    const {
      persisted,
      runOutcome,
      currentRunSummary,
      checkinOutcomes,
      analyticsSnapshots,
    } = await withVerifiedCheckinGrants(runnableAccounts, attempts, publish)
    const {
      successCount,
      alreadyCheckedCount = 0,
      failedCount,
      uncertainCount = 0,
      skippedCount,
    } = currentRunSummary
    const updatedAccountIds = checkinOutcomes
      .filter((outcome) => isSuccessfulCheckinStatus(outcome.result.status))
      .map((outcome) => outcome.result.accountId)

    const mergedSummary = runOutcome?.mergedSummary ?? currentRunSummary
    const retryPendingAfter = runOutcome?.retryPendingAfter ?? 0

    await accountCheckinRunWorkflow.recordStarPromotionCheckinSuccesses(
      checkinOutcomes.filter(
        (outcome) =>
          !outcome.reused && isSuccessfulCheckinStatus(outcome.result.status),
      ).length,
    )

    await accountCheckinRunWorkflow.refreshAccountsAfterSuccessfulCheckins({
      outcomes: checkinOutcomes,
      force: true,
      tempWindowRequestSource,
      protectionBypassExecution,
    })

    if (notifyUiOnCompletion) {
      await notifyUiRunCompleted({
        runKind: runType,
        updatedAccountIds,
        summary: mergedSummary,
      })
    }

    if (isDailyRun) {
      await notifyScheduledRunResult({
        successCount,
        alreadyCheckedCount,
        failedCount,
        uncertainCount,
        skippedCount,
        total: currentRunSummary.totalEligible,
      })
      trackBackgroundAutoCheckinCompleted({
        summary: mergedSummary,
        durationMs: Date.now() - startTime,
        mode: PRODUCT_ANALYTICS_MODE_IDS.TelemetryAuto,
        retryAttempted: false,
        retryCount: 0,
      })
      trackBackgroundAutoCheckinRunAnalytics({
        runKind: runType,
        snapshots: analyticsSnapshots,
        accounts: allAccounts,
        retryEnabled: config.retryStrategy?.enabled === true,
        retryPendingBefore: 0,
        retryAttempted: 0,
        retryRescued: 0,
        retryPendingAfter,
        retryExhausted: 0,
      })
    }

    const duration = Date.now() - startTime
    logger.info("Execution completed", {
      durationMs: duration,
      successCount,
      failedCount,
    })
    const limitedCount =
      !isDailyRun &&
      checkinOutcomes.filter(
        ({ result }) =>
          isFailedCheckinStatus(result.status) &&
          Number.isFinite(result.messageParams?.siteRetryAt),
      ).length
    return {
      persisted,
      summary: limitedCount
        ? { ...currentRunSummary, limitedCount }
        : currentRunSummary,
    }
  } catch (error) {
    logger.error("Execution failed", error)
    const { ok: persisted } = await autoCheckinStorage.updateStatus(
      (current) => ({
        patch: {
          lastRunAt: new Date().toISOString(),
          lastRunResult: AUTO_CHECKIN_RUN_RESULT.FAILED,
          // A failed batch has no evidence to release a pending claim.
          perAccount: mergePerAccountIfNeeded(current, {}),
          ...(!preserveGenericRetryLedger
            ? {
                pendingRetry: false,
                retryState: isDailyRun ? undefined : current?.retryState,
              }
            : {}),
          ...(isDailyRun
            ? {
                lastDailyRunDay: today,
                nextRetryScheduledAt: undefined,
                retryAlarmTargetDay: undefined,
              }
            : {}),
        },
      }),
    )

    if (notifyUiOnCompletion === null) {
      try {
        const prefs = await userPreferences.getPreferences()
        const config = prefs.autoCheckin ?? DEFAULT_PREFERENCES.autoCheckin!
        notifyUiOnCompletion = config.notifyUiOnCompletion !== false
      } catch {
        // ignore; execution already persisted status
      }
    }

    if (notifyUiOnCompletion) {
      await notifyUiRunCompleted({
        runKind: runType,
        updatedAccountIds: [],
      })
    }

    if (isDailyRun) {
      await notifyTaskResult({
        task: TASK_NOTIFICATION_TASKS.AutoCheckin,
        status: TASK_NOTIFICATION_STATUSES.Failure,
      })
    }

    // What matters for admission is whether this failure patch recorded the
    // day, not that the run itself threw.
    return { persisted, executionFailed: true }
  }
}

import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { buildAccountDisplayNameMap } from "~/services/accounts/utils/accountDisplayName"
import { logger } from "~/services/checkin/autoCheckin/diagnostics"
import {
  withVerifiedCheckinGrants,
  type AccountCheckinExecutionOutcome,
  type VerifiedCheckinGrants,
} from "~/services/checkin/autoCheckin/execution/accountExecution"
import { accountCheckinRunWorkflow } from "~/services/checkin/autoCheckin/execution/runAccountWorkflow"
import type { AutoCheckinRetryScheduling } from "~/services/checkin/autoCheckin/execution/runContracts"
import {
  notifyScheduledRunResult,
  notifyUiRunCompleted,
  trackBackgroundAutoCheckinCompleted,
  trackBackgroundAutoCheckinRunAnalytics,
} from "~/services/checkin/autoCheckin/execution/runPresentation"
import {
  allowSnapshotStatusRecheck,
  buildAccountSnapshot,
  buildSkippedSnapshotResult,
  isSuccessfulCheckinStatus,
  recalculateSummaryFromResults,
  remainingPendingClaims,
  selectCurrentRunResults,
  updateSnapshotWithResult,
} from "~/services/checkin/autoCheckin/execution/runResults"
import {
  mergeRetryRunOutcomes,
  siteRetryDeadline,
} from "~/services/checkin/autoCheckin/scheduling/retryQueue"
import { canRecheckAvailability } from "~/services/checkin/autoCheckin/skipReasons"
import { autoCheckinStorage } from "~/services/checkin/autoCheckin/storage"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import { userPreferences } from "~/services/preferences/userPreferences"
import { PRODUCT_ANALYTICS_MODE_IDS } from "~/services/productAnalytics/contracts"
import { type ProtectionBypassExecution } from "~/services/protectionBypass/contracts"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECK_IN_RESULT_MESSAGE_KEYS,
  CHECKIN_RESULT_STATUS,
  getAutoCheckinRunResultFromSummary,
  getAutoCheckinSkipReasonTranslationKey,
  type CheckinAccountResult,
} from "~/types/autoCheckin"
import { type TempWindowRequestSource } from "~/types/tempWindowFetch"
import { formatLocalDayKey } from "~/utils/core/dayKey"

/**
 * Outcome of one automatic retry run.
 */
export type AutoCheckinRetryRunOutcome = {
  /**
   * `false` when the run's status update could not be persisted. The queue and
   * its attempt ledger then did not advance, so re-arming the retry alarm would
   * replay the same pending accounts against stale state.
   */
  persisted: boolean
}

/**
 * Execute account-level retries for the current day.
 *
 * This MUST only retry accounts from today's retry queue.
 *
 * Attempt counting:
 * - `attemptsByAccount[id]` starts at 1 for the initial daily run failure.
 * - Each automatic retry increments the count.
 * - Retries stop once `attempts >= retryStrategy.maxAttemptsPerDay`.
 */
export async function runRetryCheckins(
  tempWindowRequestSource: TempWindowRequestSource,
  protectionBypassExecution: ProtectionBypassExecution,
  retryScheduling: AutoCheckinRetryScheduling,
): Promise<AutoCheckinRetryRunOutcome> {
  const startTime = Date.now()
  const now = new Date()
  const today = formatLocalDayKey(now)

  const prefs = await userPreferences.getPreferences()
  const config = prefs.autoCheckin ?? DEFAULT_PREFERENCES.autoCheckin!
  // Treat missing values as enabled to preserve backward compatibility with older stored prefs.
  const notifyUiOnCompletion = config.notifyUiOnCompletion !== false
  const currentStatus = await autoCheckinStorage.getStatus()
  const allAccounts = await accountQueries.getAllAccounts()
  const accountDisplayNameById = buildAccountDisplayNameMap(allAccounts)

  if (!config.globalEnabled || !config.retryStrategy?.enabled) {
    logger.info("Retry skipped (feature disabled)")
    await retryScheduling.clearRetryAlarmAndState()
    return { persisted: true }
  }

  // Same-day queue only. Do not require the daily alarm to have run.
  if (currentStatus?.retryState?.day !== today) {
    logger.info("Retry skipped (no same-day queue)")
    await retryScheduling.clearRetryAlarmAndState()
    return { persisted: true }
  }

  // Ensure we have a retry state with pending accounts
  const retryState = currentStatus.retryState
  if (!retryState || retryState.pendingAccountIds.length === 0) {
    logger.info("Retry skipped (no pending accounts)")
    await retryScheduling.clearRetryAlarm(
      config.retryStrategy.maxAttemptsPerDay,
    )
    return { persisted: true }
  }

  const maxAttempts = config.retryStrategy.maxAttemptsPerDay
  const retryPendingBefore = retryState.pendingAccountIds.length
  let retryExhausted = 0

  const updates: Record<string, CheckinAccountResult> = {}
  const attemptedAccountIds: string[] = []
  const attemptedAccounts: typeof allAccounts = []
  const outcomes: AccountCheckinExecutionOutcome[] = []
  let successfulAttemptCount = 0
  const loginProviderOwners =
    await accountCheckinRunWorkflow.resolveLoginProviderOwners(allAccounts)

  for (const accountId of retryState.pendingAccountIds) {
    // Default to 1 to represent the initial daily run failure when the stored map is missing.
    const attempts = retryState.attemptsByAccount?.[accountId] ?? 1
    if (attempts >= maxAttempts) {
      retryExhausted += 1
      continue
    }

    const account = await accountQueries.getAccountById(accountId)
    if (!account || account.disabled === true) {
      updates[accountId] = {
        accountId,
        accountName: account
          ? (accountDisplayNameById.get(account.id) ?? account.id)
          : accountId,
        status: CHECKIN_RESULT_STATUS.SKIPPED,
        messageKey: getAutoCheckinSkipReasonTranslationKey(
          AUTO_CHECKIN_SKIP_REASON.ACCOUNT_DISABLED,
        ),
        reasonCode: AUTO_CHECKIN_SKIP_REASON.ACCOUNT_DISABLED,
        timestamp: Date.now(),
      }
      continue
    }

    const snapshot = buildAccountSnapshot(
      account,
      accountDisplayNameById.get(account.id) ?? account.id,
      loginProviderOwners,
    )
    if (canRecheckAvailability(snapshot.skipReason)) {
      allowSnapshotStatusRecheck(account, snapshot)
    }
    if (snapshot.skipReason) {
      updates[accountId] = buildSkippedSnapshotResult(snapshot, Date.now())
      continue
    }

    if (
      siteRetryDeadline(
        currentStatus.perAccount?.[accountId],
        account.site_url,
      ) > Date.now()
    )
      continue
    const outcome = await accountCheckinRunWorkflow.runAccountCheckin(
      account,
      accountDisplayNameById.get(account.id) ?? account.id,
      tempWindowRequestSource,
      protectionBypassExecution,
      {
        requireStatusConfirmationBeforeMutation: true,
        loginProviderOwners,
      },
    )
    attemptedAccounts.push(account)
    outcomes.push(outcome)
  }

  const publish = async ({
    outcomes: verified,
    changedSubjects,
  }: VerifiedCheckinGrants) => {
    for (const outcome of verified) {
      const { accountId } = outcome.result
      // A queued attempt blocked by a sibling origin pause was never sent.
      if (
        !outcome.reused &&
        outcome.result.messageKey !== CHECK_IN_RESULT_MESSAGE_KEYS.RequestUnsent
      )
        attemptedAccountIds.push(accountId)
      updates[accountId] = outcome.result
      if (isSuccessfulCheckinStatus(outcome.result.status)) {
        if (!outcome.reused) successfulAttemptCount++
      }
    }

    // Derived from the stored status inside the update so a run that persisted
    // while this one was executing is not reverted. The result carries what was
    // persisted to the notifications and analytics below.
    const stored = await autoCheckinStorage.updateStatus((current) => {
      const currentResults = selectCurrentRunResults(
        current?.perAccount,
        updates,
        changedSubjects,
        attemptedAccounts,
      )
      const perAccount: Record<string, CheckinAccountResult> = {
        ...(current?.perAccount ?? {}),
        ...currentResults,
      }

      const summary = recalculateSummaryFromResults(
        perAccount,
        current?.summary,
      )

      let nextSnapshots = current?.accountsSnapshot
      for (const result of Object.values(currentResults)) {
        nextSnapshots = updateSnapshotWithResult(nextSnapshots, result)
      }

      const nextRetryState = mergeRetryRunOutcomes({
        today,
        maxAttempts,
        current: current?.retryState,
        attemptedAccountIds,
        results: currentResults,
      })

      return {
        result: {
          summary,
          results: currentResults,
          accountsSnapshot: nextSnapshots,
          nextRetryState,
        },
        patch: {
          lastRunAt: new Date().toISOString(),
          lastRunResult: getAutoCheckinRunResultFromSummary(summary),
          perAccount,
          pendingClaims: remainingPendingClaims(
            current?.pendingClaims,
            updates,
            attemptedAccounts,
          ),
          summary,
          accountsSnapshot: nextSnapshots,
          retryState: nextRetryState,
          pendingRetry: Boolean(nextRetryState?.pendingAccountIds.length),
          nextRetryScheduledAt: undefined,
          retryAlarmTargetDay: undefined,
        },
      }
    })
    return { verified, stored }
  }
  const {
    verified,
    stored: { ok: persisted, result: retryOutcome },
  } = await withVerifiedCheckinGrants(attemptedAccounts, outcomes, publish)

  await accountCheckinRunWorkflow.recordStarPromotionCheckinSuccesses(
    successfulAttemptCount,
  )
  const summary =
    retryOutcome?.summary ?? recalculateSummaryFromResults(updates)
  const accountsSnapshot = retryOutcome?.accountsSnapshot
  const nextRetryState = retryOutcome?.nextRetryState
  const retryResults = Object.values(retryOutcome?.results ?? updates)
  const updatedAccountIds = retryResults
    .filter((result) => isSuccessfulCheckinStatus(result.status))
    .map((result) => result.accountId)

  await accountCheckinRunWorkflow.refreshAccountsAfterSuccessfulCheckins({
    outcomes: verified,
    force: true,
    tempWindowRequestSource,
    protectionBypassExecution,
  })

  if (notifyUiOnCompletion) {
    await notifyUiRunCompleted({
      runKind: "retry",
      updatedAccountIds,
      summary,
    })
  }

  const retrySuccessCount = retryResults.filter((result) =>
    isSuccessfulCheckinStatus(result.status),
  ).length
  const retryAlreadyCheckedCount = retryResults.filter(
    (result) => result.status === CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
  ).length
  const retryFailedCount = retryResults.filter(
    (result) => result.status === CHECKIN_RESULT_STATUS.FAILED,
  ).length
  const retryUncertainCount = retryResults.filter(
    (result) => result.status === CHECKIN_RESULT_STATUS.UNCERTAIN,
  ).length
  const retrySkippedCount = retryResults.filter(
    (result) => result.status === CHECKIN_RESULT_STATUS.SKIPPED,
  ).length

  if (retryResults.length > 0) {
    await notifyScheduledRunResult({
      successCount: retrySuccessCount,
      alreadyCheckedCount: retryAlreadyCheckedCount,
      failedCount: retryFailedCount,
      uncertainCount: retryUncertainCount,
      skippedCount: retrySkippedCount,
      total: retryResults.length,
    })
    trackBackgroundAutoCheckinCompleted({
      summary: {
        totalEligible: retryResults.length,
        executed: retrySuccessCount + retryFailedCount + retryUncertainCount,
        successCount: retrySuccessCount,
        ...(retryAlreadyCheckedCount > 0
          ? { alreadyCheckedCount: retryAlreadyCheckedCount }
          : {}),
        failedCount: retryFailedCount,
        ...(retryUncertainCount > 0
          ? { uncertainCount: retryUncertainCount }
          : {}),
        skippedCount: retrySkippedCount,
        needsRetry: Boolean(nextRetryState?.pendingAccountIds.length),
      },
      durationMs: Date.now() - startTime,
      mode: PRODUCT_ANALYTICS_MODE_IDS.RetryFailed,
      retryAttempted: true,
      retryCount: retryResults.length,
    })
    trackBackgroundAutoCheckinRunAnalytics({
      runKind: "retry",
      snapshots:
        accountsSnapshot?.filter((snapshot) => updates[snapshot.accountId]) ??
        [],
      accounts: allAccounts,
      retryEnabled: config.retryStrategy?.enabled === true,
      retryPendingBefore,
      retryAttempted: retryResults.length,
      retryRescued: retrySuccessCount,
      retryPendingAfter: nextRetryState?.pendingAccountIds.length ?? 0,
      retryExhausted,
    })
  }

  if (!persisted) {
    // Nothing advanced: the queue and its attempt ledger are as they were
    // before the run. Re-arming would replay the same pending accounts
    // against stale state, so stop instead of hammering the sites.
    logger.warn(
      "Retry run results could not be persisted; stopping the retry alarm",
    )
  }

  return { persisted }
}

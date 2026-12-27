import { CHECK_IN_CAMPAIGN_END_MESSAGES } from "~/constants/checkIn"
import { buildAutoCheckinAccountSnapshot } from "~/services/checkin/autoCheckin/accountSnapshot"
import { preserveCheckinAwards } from "~/services/checkin/autoCheckin/awards"
import { checkInAccountIdentity } from "~/services/checkin/autoCheckin/execution/checkInMutationAdmission"
import { isRetryableCheckinResult } from "~/services/checkin/autoCheckin/execution/resultPolicy"
import { autoCheckinMethodRegistry } from "~/services/checkin/autoCheckin/providers"
import {
  isManualOnlyCheckInMethod,
  isRewardStateCheckInMethod,
  usesDeviceCheckInCalendar,
} from "~/services/checkin/autoCheckin/providers/registry"
import { type SiteAccount } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECK_IN_RESULT_MESSAGE_KEYS,
  CHECKIN_RESULT_STATUS,
  getAutoCheckinSkipReasonTranslationKey,
  getCheckInAvailabilityResultMessage,
  type AutoCheckinAccountSnapshot,
  type AutoCheckinRunSummary,
  type CheckinAccountResult,
  type CheckinResultStatus,
  type PendingCheckinClaim,
} from "~/types/autoCheckin"
import { getDayKeyFromUnixSeconds } from "~/utils/core/dayKey"

/** Lets a ready provider confirm a cached status before attempting a check-in. */
export function allowSnapshotStatusRecheck(
  account: SiteAccount,
  snapshot: AutoCheckinAccountSnapshot,
): void {
  const methodId = account.checkIn.selection.methodId
  const provider =
    methodId && autoCheckinMethodRegistry.resolveById(methodId)?.provider
  if (!provider) return
  if (snapshot.skipReason === AUTO_CHECKIN_SKIP_REASON.METHOD_DISABLED) {
    const policy = provider.revalidateDisabledStatusOnRun
    const revalidate = typeof policy === "function" ? policy(account) : policy
    if (!revalidate || !(provider.forExecution || provider.getStatus)) return
  } else if (!provider.forExecution) {
    return
  }
  if (!provider.getReadiness(account).ready) return
  delete snapshot.skipReason
  delete snapshot.skipMessage
  delete snapshot.campaignEnd
}

/** Only a method-level skip can be explained by its native eligibility. */
function getSnapshotSkipMessage(snapshot: AutoCheckinAccountSnapshot) {
  if (snapshot.skipReason === AUTO_CHECKIN_SKIP_REASON.METHOD_DISABLED) {
    if (snapshot.campaignEnd)
      return {
        messageKey: CHECK_IN_CAMPAIGN_END_MESSAGES[snapshot.campaignEnd],
      }
    if (snapshot.skipMessage)
      return getCheckInAvailabilityResultMessage(snapshot.skipMessage)
    if (
      isManualOnlyCheckInMethod(snapshot.disabledMethodId) ||
      isRewardStateCheckInMethod(snapshot.disabledMethodId)
    )
      return {
        messageKey: CHECK_IN_RESULT_MESSAGE_KEYS.ManualRewardUnconfirmed,
      }
  }
  if (
    snapshot.skipReason === AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED &&
    snapshot.skipMessage
  )
    return getCheckInAvailabilityResultMessage(snapshot.skipMessage)
  return {
    messageKey: getAutoCheckinSkipReasonTranslationKey(snapshot.skipReason!),
  }
}

/** Preserve native eligibility feedback in runs skipped before provider execution. */
export function buildSkippedSnapshotResult(
  snapshot: AutoCheckinAccountSnapshot,
  timestamp: number,
): CheckinAccountResult {
  return {
    accountId: snapshot.accountId,
    accountName: snapshot.accountName,
    status: CHECKIN_RESULT_STATUS.SKIPPED,
    ...getSnapshotSkipMessage(snapshot),
    reasonCode: snapshot.skipReason,
    timestamp,
  }
}

export const isSuccessfulCheckinStatus = (
  status: CheckinResultStatus,
): boolean =>
  status === CHECKIN_RESULT_STATUS.SUCCESS ||
  status === CHECKIN_RESULT_STATUS.ALREADY_CHECKED

export const isFailedCheckinStatus = (status: CheckinResultStatus): boolean =>
  status === CHECKIN_RESULT_STATUS.FAILED

/**
 * Choose the freshest observation for each account answered by this run. A
 * slow batch must not restore an old failure after another run recovered it.
 * Equal millisecond timestamps retain confirmed success over a failure/skip.
 * Call under the status write lock, and use the same selection for history,
 * snapshots, summaries and retry bookkeeping.
 */
export function selectCurrentRunResults(
  current: Record<string, CheckinAccountResult> | undefined,
  incoming: Record<string, CheckinAccountResult>,
  changedSubjects?: ReadonlySet<string>,
  accounts: readonly SiteAccount[] = [],
): Record<string, CheckinAccountResult> {
  return Object.fromEntries(
    Object.entries(incoming).map(([accountId, result]) => {
      const previous = current?.[accountId]
      // Never carry an older subject's grants or receipt IDs into the new row.
      if (changedSubjects?.has(accountId))
        return [
          accountId,
          previous && previous.timestamp > result.timestamp ? previous : result,
        ]
      const keepPrevious =
        previous &&
        (previous.timestamp > result.timestamp ||
          (previous.pendingClaimIdentity &&
            previous.executionReceiptId !== result.executionReceiptId &&
            previous.methodId === result.methodId &&
            previous.siteDay === result.siteDay &&
            accounts.some(
              (account) =>
                account.id === accountId &&
                checkInAccountIdentity(account) ===
                  previous.pendingClaimIdentity,
            ) &&
            (result.status === CHECKIN_RESULT_STATUS.FAILED ||
              (result.status === CHECKIN_RESULT_STATUS.SKIPPED &&
                (result.reasonCode !==
                  AUTO_CHECKIN_SKIP_REASON.ALREADY_CHECKED_TODAY ||
                  !matchesCheckInClaimDay(previous, result))))) ||
          (previous.timestamp === result.timestamp &&
            isSuccessfulCheckinStatus(previous.status) &&
            !isSuccessfulCheckinStatus(result.status)))
      const accepted = preserveCheckinAwards(previous, result, {
        preferPreviousResult: Boolean(keepPrevious),
      })
      return [accountId, accepted]
    }),
  )
}

/** A repeated date after travel may already be tomorrow in the claim's original zone. */
export function matchesCheckInClaimDay(
  claim: CheckinAccountResult,
  observation: CheckinAccountResult,
) {
  if (!usesDeviceCheckInCalendar(claim.methodId) || !claim.resetTimeZone)
    return claim.siteDay === observation.siteDay
  return (
    getDayKeyFromUnixSeconds(
      observation.timestamp / 1000,
      claim.resetTimeZone,
    ) === claim.siteDay
  )
}

/** Settle only this execution or a matching later receipt, under the history write lock. */
export function remainingPendingClaims(
  claims: PendingCheckinClaim[] | undefined,
  results: Record<string, CheckinAccountResult>,
  accounts: readonly SiteAccount[],
) {
  return claims?.filter((claim) => {
    const result = results[claim.accountId]
    if (!result || result.status === CHECKIN_RESULT_STATUS.UNCERTAIN)
      return true
    if (result.executionReceiptId === claim.executionReceiptId) return false
    if (
      result.timestamp < claim.timestamp ||
      result.methodId !== claim.methodId ||
      !matchesCheckInClaimDay(claim, result) ||
      !(
        isSuccessfulCheckinStatus(result.status) ||
        result.reasonCode === AUTO_CHECKIN_SKIP_REASON.ALREADY_CHECKED_TODAY
      )
    )
      return true
    return !accounts.some(
      (account) =>
        account.id === claim.accountId &&
        checkInAccountIdentity(account) === claim.pendingClaimIdentity,
    )
  })
}

/** Rebuilds run counts while preserving the prior eligible-account total. */
export function recalculateSummaryFromResults(
  perAccount: Record<string, CheckinAccountResult>,
  previousSummary?: AutoCheckinRunSummary,
): AutoCheckinRunSummary {
  const values = Object.values(perAccount)
  const successCount = values.filter((value) =>
    isSuccessfulCheckinStatus(value.status),
  ).length
  const alreadyCheckedCount = values.filter(
    (value) => value.status === CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
  ).length
  const failedCount = values.filter((value) =>
    isFailedCheckinStatus(value.status),
  ).length
  const skippedCount = values.filter(
    (value) => value.status === CHECKIN_RESULT_STATUS.SKIPPED,
  ).length
  const uncertainCount = values.filter(
    (value) => value.status === CHECKIN_RESULT_STATUS.UNCERTAIN,
  ).length

  const executed = successCount + failedCount + uncertainCount
  const totalEligible =
    previousSummary?.totalEligible ?? executed + skippedCount

  return {
    totalEligible,
    executed,
    successCount,
    ...(alreadyCheckedCount > 0 ? { alreadyCheckedCount } : {}),
    failedCount,
    skippedCount,
    ...(uncertainCount > 0 ? { uncertainCount } : {}),
    needsRetry: values.some(isRetryableCheckinResult),
  }
}

/** Updates the matching account snapshot without replacing unrelated entries. */
export function updateSnapshotWithResult(
  snapshots: AutoCheckinAccountSnapshot[] | undefined,
  result: CheckinAccountResult,
): AutoCheckinAccountSnapshot[] | undefined {
  if (!snapshots || snapshots.length === 0) {
    return snapshots
  }

  let updated = false
  const nextSnapshots = snapshots.map((snapshot) => {
    if (snapshot.accountId !== result.accountId) {
      return snapshot
    }
    updated = true
    return {
      ...snapshot,
      lastResult: result,
    }
  })

  return updated ? nextSnapshots : snapshots
}

/** Projects account readiness and login ownership for an execution. */
export function buildAccountSnapshot(
  account: SiteAccount,
  accountName: string,
  loginProviderOwners?: ReadonlyMap<string, SiteAccount>,
): AutoCheckinAccountSnapshot {
  return buildAutoCheckinAccountSnapshot(
    account,
    accountName,
    loginProviderOwners,
  )
}

/** Attaches this run's results to account snapshots. */
export function attachResultsToSnapshots(
  snapshots: AutoCheckinAccountSnapshot[],
  results: Record<string, CheckinAccountResult>,
): AutoCheckinAccountSnapshot[] {
  return snapshots.map((snapshot) => ({
    ...snapshot,
    lastResult: results[snapshot.accountId],
  }))
}

/** Builds account observations for the completed run. */
export function buildAnalyticsSnapshots(
  accounts: SiteAccount[],
  accountDisplayNameById: Map<string, string>,
  results: Record<string, CheckinAccountResult>,
  loginProviderOwners?: ReadonlyMap<string, SiteAccount>,
): AutoCheckinAccountSnapshot[] {
  return attachResultsToSnapshots(
    accounts.map((account) =>
      buildAccountSnapshot(
        account,
        accountDisplayNameById.get(account.id) ?? account.id,
        loginProviderOwners,
      ),
    ),
    results,
  )
}

import {
  USAGE_HISTORY_SYNC_STATES,
  type UsageHistorySyncStatus,
} from "~/types/usageHistory"

/** Page entry checks the last successful import, independent of the refresh schedule. */
export function isUsageHistoryFresh(
  status: UsageHistorySyncStatus | undefined,
  now: number,
) {
  return (
    status?.lastSuccessAt !== undefined &&
    now - status.lastSuccessAt < 60 * 60 * 1000
  )
}

/** Skip providers that are still cooling down after an unsupported response. */
export function needsUsageHistorySync(
  status: UsageHistorySyncStatus | undefined,
  now: number,
) {
  return (
    (status?.unsupportedUntil ?? 0) <= now && !isUsageHistoryFresh(status, now)
  )
}

/** Flag failed or truncated imports for a targeted retry. */
export function hasUsageHistoryIssue(status?: UsageHistorySyncStatus) {
  return (
    status?.state === USAGE_HISTORY_SYNC_STATES.Error ||
    Boolean(status?.lastWarning)
  )
}

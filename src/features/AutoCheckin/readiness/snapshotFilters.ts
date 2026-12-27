import type { TFunction } from "i18next"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_CAMPAIGN_END_MESSAGES,
} from "~/constants/checkIn"
import { translateAutoCheckinMessageKey } from "~/features/AutoCheckin/utils/autoCheckin"
import { getDisabledMethodMessage } from "~/features/CheckIn/disabledMethodMessage"
import { compareAccountDisplayNames } from "~/services/accounts/utils/accountDisplayName"
import {
  isManualOnlyCheckInMethod,
  isRewardStateCheckInMethod,
} from "~/services/checkin/autoCheckin/providers/registry"
import {
  AUTO_CHECKIN_SKIP_CATEGORY,
  getCheckinSkipReasonCategory,
} from "~/services/checkin/autoCheckin/reasonCatalog"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECK_IN_RESULT_MESSAGE_KEYS,
  CHECKIN_RESULT_STATUS,
  translateAutoCheckinSkipReason,
  type AutoCheckinAccountSnapshot,
} from "~/types/autoCheckin"

export const SNAPSHOT_READINESS_FILTER = {
  ALL: "all",
  READY: "ready",
  SETUP_REQUIRED: "setup_required",
  DISABLED: "disabled",
  UNSUPPORTED: "unsupported",
  TEMPORARILY_UNAVAILABLE: "temporarily_unavailable",
} as const

export type SnapshotReadinessFilter =
  (typeof SNAPSHOT_READINESS_FILTER)[keyof typeof SNAPSHOT_READINESS_FILTER]

export const SNAPSHOT_STATUS_FILTER = {
  ALL: "all",
  SUCCESS: "success",
  FAILED: "failed",
  UNCERTAIN: "uncertain",
  SKIPPED: "skipped",
  PENDING: "pending",
} as const

export type SnapshotStatusFilter =
  (typeof SNAPSHOT_STATUS_FILTER)[keyof typeof SNAPSHOT_STATUS_FILTER]

/**
 * Returns whether an account has every prerequisite needed for execution.
 */
function isAutoCheckinSnapshotReady(
  snapshot: AutoCheckinAccountSnapshot,
): boolean {
  return (
    snapshot.detectionEnabled &&
    snapshot.autoCheckinEnabled &&
    snapshot.providerAvailable
  )
}

/** Groups precise account reasons into actionable readiness categories. */
export function getAutoCheckinSnapshotReadinessCategory(
  snapshot: AutoCheckinAccountSnapshot,
): SnapshotReadinessFilter {
  const reason = snapshot.skipReason ?? snapshot.lastResult?.reasonCode
  switch (getCheckinSkipReasonCategory(reason)) {
    case AUTO_CHECKIN_SKIP_CATEGORY.ACTION_REQUIRED:
      return SNAPSHOT_READINESS_FILTER.SETUP_REQUIRED
    case AUTO_CHECKIN_SKIP_CATEGORY.WAITING:
      return SNAPSHOT_READINESS_FILTER.TEMPORARILY_UNAVAILABLE
    case AUTO_CHECKIN_SKIP_CATEGORY.ACCOUNT_DISABLED:
    case AUTO_CHECKIN_SKIP_CATEGORY.DISABLED:
      return SNAPSHOT_READINESS_FILTER.DISABLED
    case AUTO_CHECKIN_SKIP_CATEGORY.UNSUPPORTED:
      return SNAPSHOT_READINESS_FILTER.UNSUPPORTED
    case AUTO_CHECKIN_SKIP_CATEGORY.EXPECTED:
      // Spending or a new site day can reopen a claim after the last skip.
      if (snapshot.skipReason === AUTO_CHECKIN_SKIP_REASON.DAILY_BALANCE_FULL)
        return SNAPSHOT_READINESS_FILTER.TEMPORARILY_UNAVAILABLE
      // Routine skips (e.g. already checked today) fall back to live readiness.
      break
  }

  if (isAutoCheckinSnapshotReady(snapshot)) {
    return SNAPSHOT_READINESS_FILTER.READY
  }
  if (!snapshot.autoCheckinEnabled) {
    return SNAPSHOT_READINESS_FILTER.DISABLED
  }
  return SNAPSHOT_READINESS_FILTER.SETUP_REQUIRED
}

/** Keep the reason shown in the readiness table searchable in the current language. */
function reasonMessage(
  t: TFunction,
  reason: AutoCheckinAccountSnapshot["skipReason"],
  methodId?: string,
  message?: AutoCheckinAccountSnapshot["skipMessage"],
) {
  if (!reason) return ""
  if (
    reason === AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED &&
    typeof message === "object" &&
    message?.messageKey ===
      CHECK_IN_RESULT_MESSAGE_KEYS.DashboardSessionRequired
  )
    return t(CHECK_IN_RESULT_MESSAGE_KEYS.DashboardSessionRequired)
  if (reason === AUTO_CHECKIN_SKIP_REASON.METHOD_DISABLED) {
    const disabled = getDisabledMethodMessage(t, methodId, message)
    if (disabled) return disabled
  }
  return translateAutoCheckinSkipReason(t, reason)
}

/** A manual JarvisAI claim can fail while automatic participation is off. */
export function getAutoCheckinSnapshotStatusReason(
  snapshot: AutoCheckinAccountSnapshot,
  t: TFunction,
) {
  const latest = snapshot.lastResult
  if (
    !snapshot.skipReason &&
    latest?.reasonCode === AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED &&
    latest.messageKey === CHECK_IN_RESULT_MESSAGE_KEYS.DailyLoginRequired
  )
    return translateAutoCheckinMessageKey(
      t,
      latest.messageKey,
      latest.messageParams,
    )
  if (
    !snapshot.skipReason ||
    (latest?.methodId === AUTO_CHECKIN_METHOD_IDS.JarvisAiDailyCheckIn &&
      (!snapshot.disabledMethodId ||
        snapshot.disabledMethodId === latest.methodId) &&
      (latest.status === CHECKIN_RESULT_STATUS.FAILED ||
        latest.status === CHECKIN_RESULT_STATUS.UNCERTAIN))
  )
    return reasonMessage(t, latest?.reasonCode, latest?.methodId)
  if (snapshot.skipReason === AUTO_CHECKIN_SKIP_REASON.DAILY_BALANCE_FULL)
    return t("autoCheckin:providerFallback.openMindsFullHint")
  if (
    snapshot.skipReason === AUTO_CHECKIN_SKIP_REASON.METHOD_DISABLED &&
    snapshot.campaignEnd
  )
    return t(CHECK_IN_CAMPAIGN_END_MESSAGES[snapshot.campaignEnd])
  if (
    snapshot.skipReason === AUTO_CHECKIN_SKIP_REASON.METHOD_DISABLED &&
    (isManualOnlyCheckInMethod(snapshot.disabledMethodId) ||
      isRewardStateCheckInMethod(snapshot.disabledMethodId)) &&
    !snapshot.skipMessage
  )
    return t("autoCheckin:snapshot.manualRewardUnconfirmed")
  return reasonMessage(
    t,
    snapshot.skipReason,
    snapshot.disabledMethodId,
    snapshot.skipMessage,
  )
}

/**
 * Maps snapshot history and skip metadata to the status displayed by the table.
 */
export function getAutoCheckinSnapshotStatus(
  snapshot: AutoCheckinAccountSnapshot,
): SnapshotStatusFilter {
  switch (snapshot.lastResult?.status) {
    case CHECKIN_RESULT_STATUS.SUCCESS:
    case CHECKIN_RESULT_STATUS.ALREADY_CHECKED:
      return SNAPSHOT_STATUS_FILTER.SUCCESS
    case CHECKIN_RESULT_STATUS.FAILED:
      return SNAPSHOT_STATUS_FILTER.FAILED
    case CHECKIN_RESULT_STATUS.UNCERTAIN:
      return SNAPSHOT_STATUS_FILTER.UNCERTAIN
    case CHECKIN_RESULT_STATUS.SKIPPED:
      return SNAPSHOT_STATUS_FILTER.SKIPPED
  }

  return snapshot.skipReason
    ? SNAPSHOT_STATUS_FILTER.SKIPPED
    : SNAPSHOT_STATUS_FILTER.PENDING
}

/**
 * Applies all readiness-table filters and returns rows in account display order.
 */
export function filterAutoCheckinSnapshots(
  snapshots: AutoCheckinAccountSnapshot[],
  readinessFilter: SnapshotReadinessFilter,
  statusFilter: SnapshotStatusFilter,
  keyword: string,
  t: TFunction,
): AutoCheckinAccountSnapshot[] {
  const normalizedKeyword = keyword.trim().toLowerCase()

  return snapshots
    .filter((snapshot) => {
      const matchesReadiness =
        readinessFilter === SNAPSHOT_READINESS_FILTER.ALL ||
        getAutoCheckinSnapshotReadinessCategory(snapshot) === readinessFilter
      if (!matchesReadiness) return false

      const matchesStatus =
        statusFilter === SNAPSHOT_STATUS_FILTER.ALL ||
        getAutoCheckinSnapshotStatus(snapshot) === statusFilter
      if (!matchesStatus) return false
      if (!normalizedKeyword) return true

      const skipReason = reasonMessage(
        t,
        snapshot.skipReason,
        snapshot.disabledMethodId,
      )
      const latestReason = reasonMessage(
        t,
        snapshot.lastResult?.reasonCode,
        snapshot.lastResult?.methodId,
      )
      return (
        snapshot.accountName.toLowerCase().includes(normalizedKeyword) ||
        String(snapshot.accountId).toLowerCase().includes(normalizedKeyword) ||
        skipReason.toLowerCase().includes(normalizedKeyword) ||
        latestReason.toLowerCase().includes(normalizedKeyword) ||
        getAutoCheckinSnapshotStatusReason(snapshot, t)
          .toLowerCase()
          .includes(normalizedKeyword)
      )
    })
    .sort((a, b) =>
      compareAccountDisplayNames(
        { id: a.accountId, name: a.accountName },
        { id: b.accountId, name: b.accountName },
      ),
    )
}

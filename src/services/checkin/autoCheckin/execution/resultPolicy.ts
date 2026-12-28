import {
  AGENT_ROUTER_AUTHORIZATION_MESSAGES,
  AUTO_CHECKIN_METHOD_IDS,
} from "~/constants/checkIn"
import {
  isCheckInMethodId,
  NON_REPEAT_SAFE_CHECKIN_METHOD_IDS,
} from "~/services/checkin/autoCheckin/providers/registry"
import {
  AUTO_CHECKIN_SKIP_CATEGORY,
  getCheckinSkipReasonCategory,
} from "~/services/checkin/autoCheckin/reasonCatalog"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECK_IN_RESULT_MESSAGE_KEYS,
  CHECKIN_REQUEST_FAILURE_STAGE,
  CHECKIN_RESULT_STATUS,
  type CheckinAccountResult,
  type CheckinRequestFailure,
  type CheckinResultStatus,
} from "~/types/autoCheckin"

/**
 * Decides whether one produced failed or uncertain result may be retried later
 * the same day, and therefore what the persisted `retryable` flag carries.
 *
 * This is the single authority for the decision: providers, the execution path,
 * the crash fallback, the retry queue, and the UI all route through it, so a
 * provider cannot admit a dead end or refuse a retryable outcome by setting its
 * own flag.
 *
 * The decision is a projection of the reason code's semantic category. That
 * bucket is defined as the outcomes "the retry queue or a later run can
 * resolve", so retrying them is what the product already tells the user, and a
 * second hand-maintained list here only created room for the two to disagree.
 * `isRetryableCheckinResult` later reads the flag this returns.
 */
export function canAutomaticallyRetryCheckinResult(
  result: {
    status: CheckinResultStatus
    reasonCode?: string
    requestFailure?: CheckinRequestFailure
    /** Ignored on purpose: a provider's conservative opinion is not a veto. */
    retryable?: boolean
  },
  methodId?: string,
): boolean {
  if (
    result.status !== CHECKIN_RESULT_STATUS.FAILED &&
    result.status !== CHECKIN_RESULT_STATUS.UNCERTAIN
  ) {
    return false
  }
  if (
    result.status === CHECKIN_RESULT_STATUS.UNCERTAIN &&
    result.requestFailure?.stage === CHECKIN_REQUEST_FAILURE_STAGE.READBACK
  ) {
    return false
  }
  if (
    methodId != null &&
    isCheckInMethodId(methodId) &&
    NON_REPEAT_SAFE_CHECKIN_METHOD_IDS.has(methodId)
  ) {
    return false
  }
  // A result without a reason code has an unknown cause. The provider contract
  // requires one for every failure, so this only covers results already in
  // storage from before that contract: they keep their historical retry
  // behaviour instead of being silently retired by an upgrade.
  if (result.reasonCode == null) {
    return true
  }
  return (
    getCheckinSkipReasonCategory(result.reasonCode) ===
    AUTO_CHECKIN_SKIP_CATEGORY.WAITING
  )
}

/** A website check-in awaits the member's action, not a retry or a CAPTCHA. */
export function isWebsiteCheckInRequired(result: CheckinAccountResult) {
  return (
    result.status === CHECKIN_RESULT_STATUS.SKIPPED &&
    result.reasonCode === AUTO_CHECKIN_SKIP_REASON.MANUAL_CHECKIN_REQUIRED
  )
}

/** Only new, explicitly classified authorization failures offer a fresh login. */
export function isAgentRouterAuthorizationFailure(
  result: CheckinAccountResult,
) {
  return (
    result.status === CHECKIN_RESULT_STATUS.FAILED &&
    result.methodId === AUTO_CHECKIN_METHOD_IDS.AgentRouterLoginCheckIn &&
    Object.values(AGENT_ROUTER_AUTHORIZATION_MESSAGES).some(
      (key) => key === result.messageKey,
    )
  )
}

/** A definite login refusal can be retried by the user after signing in. */
export function isDailyLoginFailure(result: CheckinAccountResult) {
  return (
    result.status === CHECKIN_RESULT_STATUS.FAILED &&
    result.reasonCode === AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED &&
    result.messageKey === CHECK_IN_RESULT_MESSAGE_KEYS.DailyLoginRequired
  )
}

/** Includes user-initiated recovery paths excluded from automatic retries. */
export function canManuallyRetryCheckinResult(
  result: CheckinAccountResult,
): boolean {
  if (
    (result.status === CHECKIN_RESULT_STATUS.FAILED &&
      result.reasonCode === AUTO_CHECKIN_SKIP_REASON.UPSTREAM_REJECTED &&
      Number.isFinite(result.messageParams?.siteRetryAt)) ||
    isDailyLoginFailure(result) ||
    isAgentRouterAuthorizationFailure(result) ||
    canAutomaticallyRetryCheckinResult(result, result.methodId) ||
    result.reasonCode === AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE
  )
    return true

  // Admission failures have an explicit retry decision but no execution receipt.
  // A submitted claim must still follow the non-repeat-safe method policy.
  return (
    result.methodId === AUTO_CHECKIN_METHOD_IDS.XishuApiDailyCheckIn &&
    result.status === CHECKIN_RESULT_STATUS.FAILED &&
    result.retryable === true &&
    !result.executionReceiptId &&
    (result.reasonCode === AUTO_CHECKIN_SKIP_REASON.SOURCE_UNAVAILABLE ||
      result.reasonCode === AUTO_CHECKIN_SKIP_REASON.NETWORK_ERROR ||
      result.reasonCode === AUTO_CHECKIN_SKIP_REASON.TIMEOUT)
  )
}

/** Returns whether a persisted result may enter the ordinary retry queue. */
export function isRetryableCheckinResult(
  result: CheckinAccountResult,
): boolean {
  if (result.status === CHECKIN_RESULT_STATUS.UNCERTAIN) {
    // Legacy uncertain rows have no flag and must not start retrying.
    return result.retryable === true
  }
  if (result.status !== CHECKIN_RESULT_STATUS.FAILED) return false
  // Persisted pre-contract failures have no flag; keep their historical retry
  // behavior while all newly produced failures write an explicit decision.
  return result.retryable ?? true
}

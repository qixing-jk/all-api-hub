/**
 * Auto Check-in Types
 * Types for automatic daily check-in feature
 */

import type { TFunction } from "i18next"

import type { RuntimeActionIds } from "~/constants/runtimeActions"
import type { AccountSiteType } from "~/constants/siteType"
import type { ConfirmedAward } from "~/services/amounts/awards"
import type { QuotaAsset } from "~/services/quotaAssets/quotaAsset"
import type {
  CheckInAvailabilityMessage,
  CheckInCampaignEnd,
} from "~/types/checkIn"

export const CHECK_IN_RESULT_MESSAGE_KEYS = {
  RateLimited: "common:siteWait.limited",
  VerifyLater: "common:siteWait.verifyLater",
  VerifyAgain: "common:siteWait.verifyAgain",
  RequestUnsent: "common:siteWait.unsent",
  ManualRewardUnconfirmed: "autoCheckin:snapshot.manualRewardUnconfirmed",
  RulesConfirmation: "autoCheckin:providerFallback.checkinRulesConfirmation",
  SessionUnconfirmed: "autoCheckin:providerFallback.checkinSessionUnconfirmed",
  DailyLoginRequired: "autoCheckin:providerFallback.dailyLoginRequired",
  DashboardSessionRequired:
    "autoCheckin:providerFallback.dashboardSessionRequired",
  MutationOutcomeUnknown: "autoCheckin:skipReasons.mutation_outcome_unknown",
  KakouAiAssistanceOff: "autoCheckin:methods.kakouAi.assistanceOff",
  DeviceClaimedToday: "autoCheckin:skipReasons.device_claimed_today",
} as const

/**
 * Check-in result status
 */
export const CHECKIN_RESULT_STATUS = {
  SUCCESS: "success",
  ALREADY_CHECKED: "already_checked",
  FAILED: "failed",
  SKIPPED: "skipped",
  UNCERTAIN: "uncertain",
} as const
export type CheckinResultStatus =
  (typeof CHECKIN_RESULT_STATUS)[keyof typeof CHECKIN_RESULT_STATUS]
export const CHECKIN_RESULT_STATUSES = Object.values(
  CHECKIN_RESULT_STATUS,
) as CheckinResultStatus[]

export const CHECKIN_RECONCILIATION_OUTCOME = {
  CHECKED: "checked",
  NOT_CHECKED: "not_checked",
  UNKNOWN: "unknown",
  UNAVAILABLE: "unavailable",
} as const
export type CheckinReconciliationOutcome =
  (typeof CHECKIN_RECONCILIATION_OUTCOME)[keyof typeof CHECKIN_RECONCILIATION_OUTCOME]

export const CHECKIN_ACCOUNT_STATE_DURABILITY = {
  PERSISTED: "persisted",
  FAILED: "failed",
} as const
export type CheckinAccountStateDurability =
  (typeof CHECKIN_ACCOUNT_STATE_DURABILITY)[keyof typeof CHECKIN_ACCOUNT_STATE_DURABILITY]

/**
 * Reasons why an account was skipped during auto check-in
 */
export const AUTO_CHECKIN_SKIP_REASON = {
  ACCOUNT_DISABLED: "account_disabled",
  DETECTION_DISABLED: "detection_disabled",
  DAILY_BALANCE_FULL: "daily_balance_full",
  DEVICE_CLAIMED_TODAY: "device_claimed_today",
  METHOD_DISABLED: "method_disabled",
  AUTO_CHECKIN_DISABLED: "auto_checkin_disabled",
  ALREADY_CHECKED_TODAY: "already_checked_today",
  STATUS_UNAVAILABLE: "status_unavailable",
  NO_PROVIDER: "no_provider",
  /** An execution request failed at its route; this does not disprove the provider match. */
  ENDPOINT_UNAVAILABLE: "endpoint_unavailable",
  NO_SELECTED_METHOD: "no_selected_method",
  NO_AVAILABLE_METHOD: "no_available_method",
  METHOD_UNAVAILABLE: "method_unavailable",
  METHOD_NOT_MATCHED: "method_not_matched",
  METHOD_UNSUPPORTED: "method_unsupported",
  ACCOUNT_DATA_MISSING: "account_data_missing",
  ACCOUNT_STATE_WRITE_FAILED: "account_state_write_failed",
  AUTHENTICATION_REQUIRED: "authentication_required",
  CREDENTIALS_MISSING: "credentials_missing",
  MANUAL_CHECKIN_REQUIRED: "manual_checkin_required",
  MANUAL_VERIFICATION_REQUIRED: "manual_verification_required",
  NETWORK_ERROR: "network_error",
  SOURCE_UNAVAILABLE: "source_unavailable",
  PERMISSION_DENIED: "permission_denied",
  ORIGIN_REJECTED: "origin_rejected",
  TIMEOUT: "timeout",
  ACCOUNT_UNAVAILABLE: "account_unavailable",
  EXECUTION_CONTEXT_INVALID: "execution_context_invalid",
  CHECKIN_UNCONFIRMED: "checkin_unconfirmed",
  MUTATION_OUTCOME_UNKNOWN: "mutation_outcome_unknown",
  CHECKIN_PAGE_UNAVAILABLE: "checkin_page_unavailable",
  SESSION_BUSY: "session_busy",
  UPSTREAM_ERROR: "upstream_error",
  /** The site returned a determinate check-in refusal that is still safe to retry. */
  UPSTREAM_REJECTED: "upstream_rejected",
  /** Another enabled account already owns this login method's browser context. */
  LOGIN_PROVIDER_IN_USE: "login_provider_in_use",
  /**
   * This account has no login method selected, so there is no browser identity
   * to sign in with. The flow cannot guess one: signing in with the wrong
   * provider would drive another identity.
   */
  LOGIN_PROVIDER_REQUIRED: "login_provider_required",
} as const
export type AutoCheckinSkipReason =
  (typeof AUTO_CHECKIN_SKIP_REASON)[keyof typeof AUTO_CHECKIN_SKIP_REASON]
export const AUTO_CHECKIN_SKIP_REASONS = Object.values(
  AUTO_CHECKIN_SKIP_REASON,
) as AutoCheckinSkipReason[]

/**
 * Skip reasons a stale or wrong site type explains. Auth, credential, network,
 * permission, manual-verification, and upstream failures are excluded: they have
 * their own cause, and pointing at the site type would mislead.
 */
const SITE_TYPE_RELATED_SKIP_REASONS: readonly AutoCheckinSkipReason[] = [
  AUTO_CHECKIN_SKIP_REASON.NO_PROVIDER,
  AUTO_CHECKIN_SKIP_REASON.NO_SELECTED_METHOD,
  AUTO_CHECKIN_SKIP_REASON.METHOD_NOT_MATCHED,
  AUTO_CHECKIN_SKIP_REASON.METHOD_UNSUPPORTED,
  AUTO_CHECKIN_SKIP_REASON.METHOD_UNAVAILABLE,
]

/** Returns whether a wrong site type can explain this skip reason. */
export function isSiteTypeRelatedSkipReason(
  reason: AutoCheckinSkipReason,
): boolean {
  return SITE_TYPE_RELATED_SKIP_REASONS.includes(reason)
}

/**
 * Localized label key per reason code. The map is exhaustive by type, so a new
 * reason code cannot silently miss its copy.
 */
const SKIP_REASON_TRANSLATION_KEYS: Record<AutoCheckinSkipReason, string> = {
  [AUTO_CHECKIN_SKIP_REASON.ACCOUNT_DISABLED]:
    "autoCheckin:skipReasons.account_disabled",
  [AUTO_CHECKIN_SKIP_REASON.ACCOUNT_UNAVAILABLE]:
    "autoCheckin:skipReasons.account_unavailable",
  [AUTO_CHECKIN_SKIP_REASON.ACCOUNT_DATA_MISSING]:
    "autoCheckin:skipReasons.account_data_missing",
  [AUTO_CHECKIN_SKIP_REASON.ACCOUNT_STATE_WRITE_FAILED]:
    "autoCheckin:skipReasons.account_state_write_failed",
  [AUTO_CHECKIN_SKIP_REASON.ALREADY_CHECKED_TODAY]:
    "autoCheckin:skipReasons.already_checked_today",
  [AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED]:
    "autoCheckin:skipReasons.authentication_required",
  [AUTO_CHECKIN_SKIP_REASON.AUTO_CHECKIN_DISABLED]:
    "autoCheckin:skipReasons.auto_checkin_disabled",
  [AUTO_CHECKIN_SKIP_REASON.CREDENTIALS_MISSING]:
    "autoCheckin:skipReasons.credentials_missing",
  [AUTO_CHECKIN_SKIP_REASON.DETECTION_DISABLED]:
    "autoCheckin:skipReasons.detection_disabled",
  [AUTO_CHECKIN_SKIP_REASON.CHECKIN_PAGE_UNAVAILABLE]:
    "autoCheckin:skipReasons.checkin_page_unavailable",
  [AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED]:
    "autoCheckin:skipReasons.checkin_unconfirmed",
  [AUTO_CHECKIN_SKIP_REASON.MUTATION_OUTCOME_UNKNOWN]:
    CHECK_IN_RESULT_MESSAGE_KEYS.MutationOutcomeUnknown,
  [AUTO_CHECKIN_SKIP_REASON.LOGIN_PROVIDER_IN_USE]:
    "autoCheckin:skipReasons.login_provider_in_use",
  [AUTO_CHECKIN_SKIP_REASON.LOGIN_PROVIDER_REQUIRED]:
    "autoCheckin:skipReasons.login_provider_required",
  [AUTO_CHECKIN_SKIP_REASON.EXECUTION_CONTEXT_INVALID]:
    "autoCheckin:skipReasons.execution_context_invalid",
  [AUTO_CHECKIN_SKIP_REASON.SESSION_BUSY]:
    "autoCheckin:skipReasons.session_busy",
  [AUTO_CHECKIN_SKIP_REASON.MANUAL_CHECKIN_REQUIRED]:
    "autoCheckin:skipReasons.manual_checkin_required",
  [AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED]:
    "autoCheckin:skipReasons.manual_verification_required",
  [AUTO_CHECKIN_SKIP_REASON.DAILY_BALANCE_FULL]:
    "autoCheckin:providerFallback.openMindsFull",
  [AUTO_CHECKIN_SKIP_REASON.DEVICE_CLAIMED_TODAY]:
    CHECK_IN_RESULT_MESSAGE_KEYS.DeviceClaimedToday,
  [AUTO_CHECKIN_SKIP_REASON.METHOD_DISABLED]:
    "autoCheckin:skipReasons.method_disabled",
  [AUTO_CHECKIN_SKIP_REASON.METHOD_NOT_MATCHED]:
    "autoCheckin:skipReasons.method_not_matched",
  [AUTO_CHECKIN_SKIP_REASON.METHOD_UNAVAILABLE]:
    "autoCheckin:skipReasons.method_unavailable",
  [AUTO_CHECKIN_SKIP_REASON.METHOD_UNSUPPORTED]:
    "autoCheckin:skipReasons.method_unsupported",
  [AUTO_CHECKIN_SKIP_REASON.NETWORK_ERROR]:
    "autoCheckin:skipReasons.network_error",
  [AUTO_CHECKIN_SKIP_REASON.NO_PROVIDER]: "autoCheckin:skipReasons.no_provider",
  [AUTO_CHECKIN_SKIP_REASON.ENDPOINT_UNAVAILABLE]:
    "autoCheckin:skipReasons.endpoint_unavailable",
  [AUTO_CHECKIN_SKIP_REASON.NO_SELECTED_METHOD]:
    "autoCheckin:skipReasons.no_selected_method",
  [AUTO_CHECKIN_SKIP_REASON.NO_AVAILABLE_METHOD]:
    "autoCheckin:skipReasons.no_available_method",
  [AUTO_CHECKIN_SKIP_REASON.PERMISSION_DENIED]:
    "autoCheckin:skipReasons.permission_denied",
  [AUTO_CHECKIN_SKIP_REASON.ORIGIN_REJECTED]:
    "autoCheckin:skipReasons.origin_rejected",
  [AUTO_CHECKIN_SKIP_REASON.SOURCE_UNAVAILABLE]:
    "autoCheckin:skipReasons.source_unavailable",
  [AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE]:
    "autoCheckin:skipReasons.status_unavailable",
  [AUTO_CHECKIN_SKIP_REASON.TIMEOUT]: "autoCheckin:skipReasons.timeout",
  [AUTO_CHECKIN_SKIP_REASON.UPSTREAM_ERROR]:
    "autoCheckin:skipReasons.upstream_error",
  [AUTO_CHECKIN_SKIP_REASON.UPSTREAM_REJECTED]:
    "autoCheckin:skipReasons.upstream_rejected",
}

/**
 * Returns the localized skip-reason key for a stable auto-check-in reason code.
 */
export function getAutoCheckinSkipReasonTranslationKey(
  reason: AutoCheckinSkipReason,
): string {
  return (
    SKIP_REASON_TRANSLATION_KEYS[reason] ?? "autoCheckin:skipReasons.unknown"
  )
}

/**
 * Returns the localized skip-reason label for a stable auto-check-in reason code.
 */
export function translateAutoCheckinSkipReason(
  t: TFunction,
  reason: AutoCheckinSkipReason,
): string {
  return t(getAutoCheckinSkipReasonTranslationKey(reason))
}

/** Project a method restriction into the normal result message fields. */
export function getCheckInAvailabilityResultMessage(
  message: CheckInSkipMessage,
) {
  return typeof message === "string"
    ? { rawMessage: message }
    : { messageKey: message.messageKey }
}

export const CHECKIN_REQUEST_FAILURE_STAGE = {
  AUTH_PREFLIGHT: "auth_preflight",
  CLAIM: "claim",
  READBACK: "readback",
  UNKNOWN: "unknown",
} as const

/** Safe endpoint-failure evidence; never includes request or response payloads. */
export interface CheckinRequestFailure {
  httpStatus: 404 | 405
  /** The request phase that produced the response. */
  stage: (typeof CHECKIN_REQUEST_FAILURE_STAGE)[keyof typeof CHECKIN_REQUEST_FAILURE_STAGE]
}

interface CheckinAccountResultBase {
  accountId: string
  accountName: string
  methodId?: string
  /** Local attempt identity, shared by admission waiters; not an upstream grant ID. */
  executionReceiptId?: string
  /** Normalized site and user of an unresolved claim that cannot be repeated. */
  pendingClaimIdentity?: string
  /** Origin that returned the cooldown, independent of later account edits. */
  siteRetryOrigin?: string
  /** Local executions whose confirmed awards are retained in this result. */
  awardExecutionReceiptIds?: string[]
  message?: string
  messageKey?: string
  messageParams?: Record<string, any>
  rawMessage?: string
  /** Optional additive evidence; legacy rows have no request facts. */
  requestFailure?: CheckinRequestFailure
  reasonCode?: AutoCheckinSkipReason
  retryable?: boolean
  reconciliation?: CheckinReconciliationOutcome
  accountStateDurability?: CheckinAccountStateDurability
  reward?: CheckInReward
  awards?: ConfirmedAward[]
  /** Site calendar day. Null means explicitly unknown, while legacy rows may omit it. */
  siteDay?: string | null
  /** Verified reset calendar used to compare older results without stored day attribution. */
  resetTimeZone?: string
  timestamp: number
}

/**
 * An award a site reported for one check-in.
 *
 * Monetary awards normalize to internal `quota`. Native awards retain their
 * atomic `amount` and asset, without implying a cash conversion. An absent
 * reward means the site supplied no authoritative amount, never zero.
 */
export type CheckInReward =
  | { quota: number; asset?: never; amount?: never }
  | { asset: QuotaAsset; amount: number; quota?: never }

/**
 * One account outcome with only valid retry/certainty combinations.
 *
 * `retryable` stays optional because rows stored before the retry contract
 * carry no flag. Newly produced rows always carry it: `executeSelectedCheckIn`
 * requires the decision on its executed variant, and the scheduler persists it
 * for every failed or uncertain row. `isRetryableCheckinResult` is the only
 * reader, so the queue and the UI cannot disagree about a row this version
 * produced.
 *
 * `reward` is permitted on success and already-checked outcomes only. Providers
 * set it when the site returns an authoritative award, including today's record
 * in an already-fetched New API status response.
 */
export type CheckinAccountResult = CheckinAccountResultBase &
  (
    | {
        status:
          | typeof CHECKIN_RESULT_STATUS.SUCCESS
          | typeof CHECKIN_RESULT_STATUS.ALREADY_CHECKED
        retryable?: never
        accountStateDurability?: CheckinAccountStateDurability
        reconciliation?: typeof CHECKIN_RECONCILIATION_OUTCOME.CHECKED
      }
    | {
        status: typeof CHECKIN_RESULT_STATUS.FAILED
        accountStateDurability?: never
        reward?: never
      }
    | {
        status: typeof CHECKIN_RESULT_STATUS.SKIPPED
        retryable?: never
        reconciliation?: never
        accountStateDurability?: never
        reward?: never
      }
    | {
        status: typeof CHECKIN_RESULT_STATUS.UNCERTAIN
        reconciliation: Exclude<
          CheckinReconciliationOutcome,
          typeof CHECKIN_RECONCILIATION_OUTCOME.CHECKED
        >
        accountStateDurability?: never
        reward?: never
      }
  )

/** A non-repeatable admission always has a verified site day, owner and receipt. */
export type PendingCheckinClaim = CheckinAccountResult & {
  status: typeof CHECKIN_RESULT_STATUS.UNCERTAIN
  methodId: string
  executionReceiptId: string
  pendingClaimIdentity: string
  siteDay: string
}

/**
 * Overall auto check-in execution result
 */
export const AUTO_CHECKIN_RUN_RESULT = {
  SUCCESS: "success",
  PARTIAL: "partial",
  FAILED: "failed",
  SKIPPED: "skipped",
} as const
export type AutoCheckinRunResult =
  (typeof AUTO_CHECKIN_RUN_RESULT)[keyof typeof AUTO_CHECKIN_RUN_RESULT]

/**
 * Returns the localized label for a persisted auto check-in run result.
 */
export function getAutoCheckinRunResultLabel(
  t: TFunction,
  result: AutoCheckinRunResult,
): string {
  switch (result) {
    case AUTO_CHECKIN_RUN_RESULT.SUCCESS:
      return t("autoCheckin:status.result.success")
    case AUTO_CHECKIN_RUN_RESULT.PARTIAL:
      return t("autoCheckin:status.result.partial")
    case AUTO_CHECKIN_RUN_RESULT.FAILED:
      return t("autoCheckin:status.result.failed")
    case AUTO_CHECKIN_RUN_RESULT.SKIPPED:
      return t("autoCheckin:status.result.skipped")
  }

  return t("common:labels.unknown")
}

/**
 * Derives the persisted run result from its account-level summary.
 */
export function getAutoCheckinRunResultFromSummary(
  summary: Pick<
    AutoCheckinRunSummary,
    "executed" | "successCount" | "failedCount" | "uncertainCount"
  >,
): AutoCheckinRunResult {
  const unresolvedCount = summary.failedCount + (summary.uncertainCount ?? 0)
  if (unresolvedCount > 0 && summary.successCount > 0) {
    return AUTO_CHECKIN_RUN_RESULT.PARTIAL
  }
  if (unresolvedCount > 0) {
    return AUTO_CHECKIN_RUN_RESULT.FAILED
  }
  if (summary.executed === 0) {
    return AUTO_CHECKIN_RUN_RESULT.SKIPPED
  }
  return AUTO_CHECKIN_RUN_RESULT.SUCCESS
}

/**
 * Auto check-in execution run type.
 *
 * - `DAILY`: invoked by the scheduled daily alarm.
 * - `MANUAL`: invoked by a user action (e.g., "Run now" in the UI).
 */
export const AUTO_CHECKIN_RUN_TYPE = {
  DAILY: "daily",
  MANUAL: "manual",
} as const
export type AutoCheckinRunType =
  (typeof AUTO_CHECKIN_RUN_TYPE)[keyof typeof AUTO_CHECKIN_RUN_TYPE]

/**
 * Auto check-in run kind used for run-completion notifications.
 *
 * - `daily`: scheduled daily execution (including UI-open pretrigger runs).
 * - `manual`: user-triggered execution (e.g. "Run now" from settings/controls).
 * - `retry`: automatic retry execution scheduled by the retry alarm.
 */
export type AutoCheckinRunKind = AutoCheckinRunType | "retry"

/**
 * Auto check-in run summary
 */
export interface AutoCheckinRunSummary {
  totalEligible: number
  executed: number
  successCount: number
  /** Successful outcomes that were already checked in before this run. */
  alreadyCheckedCount?: number
  failedCount: number
  /** Subset of failures in the current manual response only, independent of merged history. */
  limitedCount?: number
  skippedCount: number
  uncertainCount?: number
  needsRetry: boolean
}

/**
 * Runtime message broadcast by the background after an auto check-in execution completes.
 *
 * This message is sent best-effort (it is safe when no UI surface is listening) and allows
 * open UI surfaces to refresh account status and/or the Auto Check-in status view without a
 * full page reload.
 */
export type AutoCheckinRunCompletedRuntimeMessage = {
  action: typeof RuntimeActionIds.AutoCheckinRunCompleted
  runKind: AutoCheckinRunKind
  updatedAccountIds: string[]
  timestamp: number
  summary?: AutoCheckinRunSummary
}

/**
 * Auto check-in attempts tracker
 */
export interface AutoCheckinAttemptsTracker {
  date: string // YYYY-MM-DD
  attempts: number
}

/**
 * Account-level retry bookkeeping for the current day.
 *
 * Notes:
 * - `day` uses a local calendar day boundary (`YYYY-MM-DD`).
 * - `attemptsByAccount` is the day's ledger: it starts at 1 when an account is
 *   first admitted and grows with every automatic retry, so the
 *   `maxAttemptsPerDay` budget covers the whole day rather than one run.
 * - `pendingAccountIds` is today's work list for the retry alarm. The ledger
 *   outlives it: an account that spent the budget stays recorded while the list
 *   is empty, and the whole state is dropped only when the day changes (or the
 *   feature is switched off).
 */
export interface AutoCheckinRetryState {
  day: string // local YYYY-MM-DD
  pendingAccountIds: string[]
  attemptsByAccount: Record<string, number>
}

export type CheckInReadinessMessageKey =
  typeof CHECK_IN_RESULT_MESSAGE_KEYS.DashboardSessionRequired

export type CheckInSkipMessage =
  CheckInAvailabilityMessage | { messageKey: CheckInReadinessMessageKey }

/**
 * Auto check-in account snapshot
 */
export interface AutoCheckinAccountSnapshot {
  accountId: string
  accountName: string
  siteType: AccountSiteType
  detectionEnabled: boolean
  autoCheckinEnabled: boolean
  providerAvailable: boolean
  isCheckedInToday?: boolean
  lastCheckInDate?: string
  skipReason?: AutoCheckinSkipReason
  /** Selected disabled or read-only method, independent of switch state and history. */
  disabledMethodId?: string
  /** Reward observations follow the selected method's day even while enabled. */
  rewardMethodId?: string
  rewardObservedAt?: number
  /** Native eligibility or local credential guidance for the current skip. */
  skipMessage?: CheckInSkipMessage
  campaignEnd?: CheckInCampaignEnd
  lastResult?: CheckinAccountResult
}

/**
 * Auto check-in status stored in local storage
 */
export interface AutoCheckinStatus {
  schemaVersion?: 2
  lastRunAt?: string // ISO timestamp
  lastRunResult?: AutoCheckinRunResult
  perAccount?: Record<string, CheckinAccountResult>
  /** Unresolved admissions survive replacement of the displayed account history. */
  pendingClaims?: PendingCheckinClaim[]
  summary?: AutoCheckinRunSummary
  accountsSnapshot?: AutoCheckinAccountSnapshot[]

  /**
   * Tracks the local calendar day (`YYYY-MM-DD`) when the last *normal* scheduled run executed.
   * Used to ensure the normal schedule runs at most once per day.
   */
  lastDailyRunDay?: string

  /**
   * Next scheduled time for the *normal* daily alarm.
   */
  nextDailyScheduledAt?: string // ISO timestamp

  /**
   * Next scheduled time for the *retry* alarm (only present when retries are pending).
   */
  nextRetryScheduledAt?: string // ISO timestamp

  /**
   * Target day used to guard against stale alarms (local `YYYY-MM-DD`).
   * When an alarm fires, the scheduler compares the stored target day with today's day and
   * skips execution when they don't match.
   */
  dailyAlarmTargetDay?: string
  retryAlarmTargetDay?: string

  /**
   * Automatic retry queue (scoped to one day only).
   */
  retryState?: AutoCheckinRetryState

  /**
   * Legacy fields kept for backward compatibility with previously stored status payloads.
   * New code should prefer `nextDailyScheduledAt`, `nextRetryScheduledAt`, and `retryState`.
   */
  nextScheduledAt?: string // ISO timestamp (legacy: single alarm)
  attempts?: AutoCheckinAttemptsTracker // legacy: global attempts tracker
  pendingRetry?: boolean // legacy: derived from retry state
}

/**
 * Auto check-in preferences (stored in UserPreferences)
 */
export const AUTO_CHECKIN_SCHEDULE_MODE = {
  RANDOM: "random",
  DETERMINISTIC: "deterministic",
} as const
export type AutoCheckinScheduleMode =
  (typeof AUTO_CHECKIN_SCHEDULE_MODE)[keyof typeof AUTO_CHECKIN_SCHEDULE_MODE]

export interface AutoCheckinRetryStrategy {
  enabled: boolean
  intervalMinutes: number
  maxAttemptsPerDay: number
}

export interface AutoCheckinPreferences {
  globalEnabled: boolean

  /**
   * When enabled, opening an extension UI surface (popup/side panel/options) will
   * opportunistically trigger today's scheduled daily run early (only when the
   * current time is inside the configured time window and the daily run has not
   * executed yet).
   */
  pretriggerDailyOnUiOpen: boolean

  /**
   * When enabled (default), the background broadcasts a completion notification after each
   * auto check-in execution so open UI surfaces can refresh the affected accounts immediately.
   */
  notifyUiOnCompletion: boolean

  /**
   * Wait for the user when check-in needs manual verification. Off by default.
   * Automatic verification still runs under the temporary page policy.
   *
   * This is the user-level default; `CheckInConfig.continueWhenVerificationRequired`
   * lets one account override it.
   *
   * Optional so stored preferences and test fixtures written before this
   * switch keep their meaning; the default snapshot supplies `false`.
   */
  continueWhenVerificationRequired?: boolean
  windowStart: string // HH:mm format (e.g., "09:00")
  windowEnd: string // HH:mm format (e.g., "18:00")
  scheduleMode: AutoCheckinScheduleMode
  deterministicTime?: string // HH:mm format for deterministic mode
  retryStrategy: AutoCheckinRetryStrategy
}

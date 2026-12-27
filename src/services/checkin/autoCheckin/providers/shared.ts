/**
 * Shared utilities and constants for auto check-in providers.
 *
 * Provider implementations should reuse these helpers to avoid duplicated
 * magic strings (message keys, message parsing heuristics) across backends.
 */

import {
  BROWSER_LOGIN_FAILURE_REASONS,
  BROWSER_LOGIN_STATUS,
} from "~/constants/browserLogin"
import {
  CHECK_IN_PROVIDER_READINESS_REASONS,
  OAUTH_VERIFICATION_MESSAGE_KEY,
} from "~/constants/checkIn"
import { CURRENCIES } from "~/constants/money"
import type { ConfirmedAward } from "~/services/amounts/awards"
import {
  ASSET_KINDS,
  AWARD_FULFILLMENT,
  AWARD_TARGETS,
} from "~/services/amounts/financialConstants"
import type { AccountLoginResult } from "~/services/apiAdapters/contracts/accountLogin"
import { NEW_API_OAUTH_PROVIDER_LABELS } from "~/services/apiService/newApiFamily/oauth/contracts"
import { isNewApiLoginProvider } from "~/services/apiService/newApiFamily/oauth/discovery"
import {
  API_ERROR_CODES,
  hasUnattributedMessage,
} from "~/services/apiTransport/errors"
import { accountAward } from "~/services/checkin/autoCheckin/awards"
import {
  AUTO_CHECKIN_ERROR_CATEGORIES,
  classifyAutoCheckinError,
} from "~/services/checkin/autoCheckin/errors"
import type { AutoCheckinProviderOutcome } from "~/services/checkin/autoCheckin/providers/types"
import { AuthTypeEnum, type SiteAccount } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECK_IN_RESULT_MESSAGE_KEYS,
  CHECKIN_RECONCILIATION_OUTCOME,
  CHECKIN_REQUEST_FAILURE_STAGE,
  CHECKIN_RESULT_STATUS,
  getAutoCheckinSkipReasonTranslationKey,
  type AutoCheckinSkipReason,
  type CheckinRequestFailure,
} from "~/types/autoCheckin"
import {
  TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS,
  type TempWindowCheckinPageAction,
} from "~/types/tempWindowFetch"
import { PAGE_VERIFICATION_STATUSES } from "~/types/turnstile"

/** Require account identity and an access token only for token authentication. */
export function getAccountIdentityCheckinReadiness(account: SiteAccount) {
  if (!account.account_info?.id) {
    return {
      ready: false,
      reason: CHECK_IN_PROVIDER_READINESS_REASONS.AccountDataMissing,
    } as const
  }

  const authType = getEffectiveAuthType(account)

  if (authType === AuthTypeEnum.AccessToken) {
    return account.account_info?.access_token
      ? ({ ready: true } as const)
      : ({
          ready: false,
          reason: CHECK_IN_PROVIDER_READINESS_REASONS.CredentialsMissing,
        } as const)
  }

  return { ready: true } as const
}

/** Require Cookie authentication and a saved account identity for Cookie-only check-in. */
export function getCookieAccountCheckinReadiness(account: SiteAccount) {
  return account.authType === AuthTypeEnum.Cookie && !!account.account_info.id
    ? ({ ready: true } as const)
    : ({
        ready: false,
        reason: CHECK_IN_PROVIDER_READINESS_REASONS.CredentialsMissing,
      } as const)
}

export const AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS = {
  alreadyCheckedToday: "autoCheckin:providerFallback.alreadyCheckedToday",
  checkinSuccessful: "autoCheckin:providerFallback.checkinSuccessful",
  checkinFailed: "autoCheckin:providerFallback.checkinFailed",
  checkinRulesConfirmation: CHECK_IN_RESULT_MESSAGE_KEYS.RulesConfirmation,
  checkinSessionUnconfirmed: CHECK_IN_RESULT_MESSAGE_KEYS.SessionUnconfirmed,
  dashboardSessionRequired:
    CHECK_IN_RESULT_MESSAGE_KEYS.DashboardSessionRequired,
  checkinVerificationLimited:
    "autoCheckin:providerFallback.checkinVerificationLimited",
  checkinVerificationRequired:
    "autoCheckin:providerFallback.checkinVerificationRequired",
  oauthPreparationFailed: "autoCheckin:providerFallback.oauthPreparationFailed",
  checkinDisabled: "autoCheckin:providerWong.checkinDisabled",
  sessionBusy: "autoCheckin:providerFallback.sessionBusy",
  /** A login-based provider was selected but its browser login method is unset. */
  loginProviderRequired: "autoCheckin:providerFallback.loginProviderRequired",
  endpointNotSupported: "autoCheckin:providerFallback.endpointNotSupported",
  nativePageIdentityMissing:
    "autoCheckin:providerFallback.nativePageIdentityMissing",
  nativePageIdentityMismatch:
    "autoCheckin:providerFallback.nativePageIdentityMismatch",
  nativePageTargetNotFound:
    "autoCheckin:providerFallback.nativePageTargetNotFound",
  nativePageTriggerFailed:
    "autoCheckin:providerFallback.nativePageTriggerFailed",
  nativePageClickUnconfirmed:
    "autoCheckin:providerFallback.nativePageClickUnconfirmed",
  nativePageStatusUnconfirmed:
    "autoCheckin:providerFallback.nativePageStatusUnconfirmed",
  nativePageVerificationRequired:
    "autoCheckin:providerFallback.nativePageVerificationRequired",
  verificationAssistanceDisabled:
    "autoCheckin:providerFallback.verificationAssistanceDisabled",
  unknownError: "autoCheckin:providerFallback.unknownError",
} as const

/** Only describe a manual wait when the user allowed one. */
export function manualVerificationMessageKey(allowManualVerification: boolean) {
  return allowManualVerification
    ? AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.nativePageVerificationRequired
    : AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.verificationAssistanceDisabled
}

/**
 * Classify explicit terminal refusals before a generic message-only rejection.
 * Backend copy is retained; the localized generic failure is the fallback.
 */
export function createUpstreamFailureResult(params: {
  rawMessage?: string
  data?: unknown
}): AutoCheckinProviderOutcome {
  const rawMessage = params.rawMessage || undefined
  const terminalReason = rawMessage && matchTerminalFailureReason(rawMessage)
  if (terminalReason)
    return createTerminalFailureResult({
      reasonCode: terminalReason,
      rawMessage,
      data: params.data,
    })
  return {
    status: CHECKIN_RESULT_STATUS.FAILED,
    reasonCode: AUTO_CHECKIN_SKIP_REASON.UPSTREAM_REJECTED,
    rawMessage,
    messageKey: rawMessage
      ? undefined
      : AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.checkinFailed,
    data: params.data ?? undefined,
  }
}

/**
 * Common daily check-in endpoint used by many One-API/New-API family deployments.
 *
 * The account dialog shows it as the placeholder for a renamed route, so the
 * dialog, the provider and the route discovery all describe the same default.
 */
export const AUTO_CHECKIN_USER_CHECKIN_ENDPOINT = "/api/user/checkin" as const

const DEFAULT_ALREADY_CHECKED_MESSAGE_SNIPPETS = [
  "今天已经签到",
  "已经签到",
  "已签到",
  "already",
] as const

/**
 * Normalize unknown message payloads to a string.
 */
export function normalizeCheckinMessage(message: unknown): string {
  return typeof message === "string" ? message : ""
}

/** Known 500,000/USD protocol grants normalize once at the adapter boundary. */
export function readQuotaAwards(
  account: SiteAccount,
  value: unknown,
  source: {
    operation: string
    field: string
    event?: ConfirmedAward["event"]
    id?: string
  },
) {
  return value === undefined
    ? undefined
    : [
        accountAward(account, {
          id: source.id ?? source.field,
          ...source,
          value,
          nativeUnitsPerAsset: 500000,
          asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
          target: AWARD_TARGETS.Wallet,
          fulfillment: AWARD_FULFILLMENT.Credited,
        }),
      ]
}

/**
 * Determine whether a message indicates the user has already checked in today.
 *
 * Note: Providers with different semantics should implement their own detector.
 */
export function isAlreadyCheckedMessage(message: string): boolean {
  const normalized = message.toLowerCase()
  return DEFAULT_ALREADY_CHECKED_MESSAGE_SNIPPETS.some((snippet) =>
    normalized.includes(snippet.toLowerCase()),
  )
}

/** Clear login-failure copy. A bare HTTP status is not enough. */
function isAuthenticationFailureMessage(message: string): boolean {
  const normalized = message.toLowerCase()
  const invalidAccessToken =
    normalized.includes("access token") &&
    ["无效", "失效", "过期", "invalid", "expired"].some((hint) =>
      normalized.includes(hint),
    )
  return (
    invalidAccessToken ||
    normalized.includes("unauthorized") ||
    normalized.includes("unauthenticated") ||
    /\bauthentication (?:is )?(?:required|failed)\b/.test(normalized) ||
    /\b(?:please|must) authenticate\b/.test(normalized) ||
    /\bfailed to authenticate\b/.test(normalized) ||
    normalized.includes("auth required") ||
    normalized.includes("invalid auth") ||
    normalized.includes("not logged") ||
    normalized.includes("login required") ||
    message.includes("未登录")
  )
}

/** Clear permission-failure copy. A bare HTTP 403 is not enough. */
export function isPermissionFailureMessage(message: string): boolean {
  const normalized = message.toLowerCase()
  return (
    normalized.includes("forbidden") ||
    normalized.includes("permission denied") ||
    normalized.includes("insufficient permission") ||
    normalized.includes("no permission") ||
    normalized.includes("do not have permission") ||
    normalized.includes("don't have permission") ||
    message.includes("无权限") ||
    message.includes("没有权限") ||
    message.includes("权限不足") ||
    message.includes("权限被拒绝")
  )
}

/** Clear method-disabled copy. A bare HTTP status is not enough. */
function isMethodDisabledMessage(message: string): boolean {
  const normalized = message.toLowerCase()
  return (
    normalized.includes("checkin disabled") ||
    normalized.includes("check-in disabled") ||
    normalized.includes("checkin is disabled") ||
    normalized.includes("check-in is disabled") ||
    normalized.includes("checkin closed") ||
    normalized.includes("check-in closed") ||
    message.includes("签到已关闭") ||
    message.includes("签到未开放") ||
    message.includes("暂未开放签到") ||
    message.includes("未开启签到") ||
    message.includes("签到功能已停用") ||
    message.includes("签到功能已关闭")
  )
}

/**
 * Detects whether a message is an unambiguous terminal failure reason
 * (authentication required, permission denied, or method disabled).
 */
export function matchTerminalFailureReason(
  message: string,
): AutoCheckinSkipReason | null {
  if (isAuthenticationFailureMessage(message)) {
    return AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED
  }
  if (isPermissionFailureMessage(message)) {
    return AUTO_CHECKIN_SKIP_REASON.PERMISSION_DENIED
  }
  if (isMethodDisabledMessage(message)) {
    return AUTO_CHECKIN_SKIP_REASON.METHOD_DISABLED
  }
  return null
}

/**
 * Creates a terminal failure result with standard error translation key and non-retryable status.
 */
export function createTerminalFailureResult(params: {
  reasonCode: AutoCheckinSkipReason
  rawMessage?: string
  data?: unknown
}): AutoCheckinProviderOutcome {
  return {
    status: CHECKIN_RESULT_STATUS.FAILED,
    messageKey: getAutoCheckinSkipReasonTranslationKey(params.reasonCode),
    reasonCode: params.reasonCode,
    rawMessage: params.rawMessage || undefined,
    ...(params.data !== undefined ? { data: params.data } : {}),
  }
}

/** Platform-level failures that already have a user-facing remedy. */
const PLATFORM_FAILURE_REASON_CODES: Record<string, AutoCheckinSkipReason> = {
  [API_ERROR_CODES.TEMP_WINDOW_POLICY_CONTEXT_INVALID]:
    AUTO_CHECKIN_SKIP_REASON.EXECUTION_CONTEXT_INVALID,
}

const getPlatformFailureReasonCode = (
  error: unknown,
): AutoCheckinSkipReason | undefined => {
  if (!(error instanceof Error)) return undefined

  const code = (error as { code?: unknown }).code
  return typeof code === "string"
    ? PLATFORM_FAILURE_REASON_CODES[code]
    : undefined
}

const getFailureReasonCode = (
  errorCategory: ReturnType<typeof classifyAutoCheckinError>,
): AutoCheckinSkipReason | undefined => {
  switch (errorCategory) {
    case AUTO_CHECKIN_ERROR_CATEGORIES.AuthenticationRequired:
      return AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED
    case AUTO_CHECKIN_ERROR_CATEGORIES.PermissionDenied:
      return AUTO_CHECKIN_SKIP_REASON.PERMISSION_DENIED
    case AUTO_CHECKIN_ERROR_CATEGORIES.Network:
      return AUTO_CHECKIN_SKIP_REASON.NETWORK_ERROR
    case AUTO_CHECKIN_ERROR_CATEGORIES.Timeout:
      return AUTO_CHECKIN_SKIP_REASON.TIMEOUT
    case AUTO_CHECKIN_ERROR_CATEGORIES.SourceUnavailable:
      return AUTO_CHECKIN_SKIP_REASON.SOURCE_UNAVAILABLE
    default:
      return undefined
  }
}

/**
 * Resolve common provider error handling into a normalized result.
 *
 * Providers can supply a custom "already checked" detector when needed.
 */
export function resolveProviderErrorResult(params: {
  error: unknown
  isAlreadyChecked?: (message: string) => boolean
  /** The business mutation may have reached the remote handler. */
  mutationDispatched?: boolean
  /** Identifies a readback failure that follows a dispatched mutation. */
  failureStage?: CheckinRequestFailure["stage"]
}): AutoCheckinProviderOutcome {
  const errorMessage = (() => {
    const error = params.error
    if (typeof error === "string") return error
    if (error instanceof Error) return error.message

    if (error && typeof error === "object") {
      const record = error as Record<string, unknown>
      if (typeof record.message === "string") return record.message
      try {
        const serialized = JSON.stringify(error)
        return serialized === "{}" ? String(error) : serialized
      } catch {
        return String(error)
      }
    }

    return String(error)
  })()
  const isAlreadyCheckedDetector =
    params.isAlreadyChecked ?? isAlreadyCheckedMessage
  // These three verdicts rest on what the site said. Text the transport
  // recovered from a body that is not the site's JSON answer is still worth
  // showing, but an interceptor page must not decide a dead end, so it only
  // reaches the status-based classification below.
  const verdictMessage = hasUnattributedMessage(params.error)
    ? ""
    : errorMessage

  if (verdictMessage && isAlreadyCheckedDetector(verdictMessage)) {
    return {
      status: CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
      rawMessage: errorMessage,
    }
  }

  if (verdictMessage) {
    const terminalReason = matchTerminalFailureReason(verdictMessage)
    if (terminalReason) {
      return createTerminalFailureResult({
        reasonCode: terminalReason,
        rawMessage: errorMessage,
      })
    }
  }

  const statusCode = (() => {
    const error = params.error
    if (!error || typeof error !== "object") return null
    const record = error as Record<string, unknown>
    return typeof record.statusCode === "number" ? record.statusCode : null
  })()

  // The protected-context failure happens before the mutation is dispatched,
  // so it stays a plain failure the user can re-initiate.
  const platformReasonCode = getPlatformFailureReasonCode(params.error)
  if (platformReasonCode) {
    return {
      status: CHECKIN_RESULT_STATUS.FAILED,
      messageKey: getAutoCheckinSkipReasonTranslationKey(platformReasonCode),
      reasonCode: platformReasonCode,
    }
  }

  // Only structured transport status is protocol evidence. A backend message
  // can contain the digits "404" for unrelated business data.
  if (statusCode === 404 || statusCode === 405) {
    if (
      params.failureStage === CHECKIN_REQUEST_FAILURE_STAGE.READBACK &&
      params.mutationDispatched === true
    ) {
      return {
        status: CHECKIN_RESULT_STATUS.UNCERTAIN,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED,
        messageKey: getAutoCheckinSkipReasonTranslationKey(
          AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED,
        ),
        requestFailure: {
          httpStatus: statusCode,
          stage: CHECKIN_REQUEST_FAILURE_STAGE.READBACK,
        },
        reconciliation: CHECKIN_RECONCILIATION_OUTCOME.UNAVAILABLE,
      }
    }
    return {
      status: CHECKIN_RESULT_STATUS.FAILED,
      messageKey:
        AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.endpointNotSupported,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.ENDPOINT_UNAVAILABLE,
    }
  }

  const errorCode =
    params.error && typeof params.error === "object"
      ? (params.error as { code?: unknown }).code
      : undefined
  const isDeterminateRejection =
    errorCode === API_ERROR_CODES.BUSINESS_ERROR ||
    (typeof statusCode === "number" &&
      statusCode >= 400 &&
      statusCode < 500 &&
      statusCode !== 401 &&
      statusCode !== 403 &&
      statusCode !== 408)
  if (isDeterminateRejection) {
    return {
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.UPSTREAM_REJECTED,
      rawMessage: errorMessage || undefined,
      messageKey: errorMessage
        ? undefined
        : AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.checkinFailed,
    }
  }

  if (statusCode === 401 || statusCode === 403) {
    return {
      status: CHECKIN_RESULT_STATUS.UNCERTAIN,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.UPSTREAM_ERROR,
      rawMessage: errorMessage || undefined,
      messageKey: errorMessage
        ? undefined
        : AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.unknownError,
    }
  }

  const normalizedReasonCode = getFailureReasonCode(
    classifyAutoCheckinError(params.error),
  )
  const mutationResultIsUncertain =
    params.mutationDispatched === true &&
    normalizedReasonCode !== AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED &&
    normalizedReasonCode !== AUTO_CHECKIN_SKIP_REASON.PERMISSION_DENIED
  if (normalizedReasonCode) {
    return {
      status: mutationResultIsUncertain
        ? CHECKIN_RESULT_STATUS.UNCERTAIN
        : CHECKIN_RESULT_STATUS.FAILED,
      messageKey: getAutoCheckinSkipReasonTranslationKey(normalizedReasonCode),
      ...(statusCode ? { messageParams: { statusCode } } : {}),
      reasonCode: normalizedReasonCode,
    }
  }

  // Nothing matched a known transport or platform cause, so the failure stays
  // classifiable as a site-side error instead of landing in 未分类.
  return {
    status: mutationResultIsUncertain
      ? CHECKIN_RESULT_STATUS.UNCERTAIN
      : CHECKIN_RESULT_STATUS.FAILED,
    reasonCode: AUTO_CHECKIN_SKIP_REASON.UPSTREAM_ERROR,
    rawMessage: errorMessage || undefined,
    messageKey: errorMessage
      ? undefined
      : AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.unknownError,
  }
}

/**
 * Map native page-action trigger failures to provider-facing fallback keys.
 *
 * Shared by every provider that drives the site's own check-in page: the
 * identity, target and throttle reasons are transport facts, not New API
 * specifics, so their user-facing keys live beside this mapping.
 */
export function resolveNativePageFailureResult(params: {
  action: TempWindowCheckinPageAction
  checkInUrl: string
}): AutoCheckinProviderOutcome {
  if (
    params.action.reason ===
    TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.AccountUnavailable
  )
    return {
      status: CHECKIN_RESULT_STATUS.SKIPPED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.ACCOUNT_UNAVAILABLE,
    }
  const identityReasonCode =
    params.action.reason ===
      TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.IdentityMissing ||
    params.action.reason ===
      TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.IdentityMismatch
      ? AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED
      : AUTO_CHECKIN_SKIP_REASON.CHECKIN_PAGE_UNAVAILABLE
  const base = {
    status: CHECKIN_RESULT_STATUS.FAILED,
    reasonCode: identityReasonCode,
    messageParams: { checkInUrl: params.checkInUrl },
    rawMessage: params.action.error || undefined,
    data: params.action,
  } satisfies Partial<AutoCheckinProviderOutcome>

  if (
    params.action.reason ===
    TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.VerificationContinuationDisabled
  )
    return {
      ...base,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
      messageKey: getAutoCheckinSkipReasonTranslationKey(
        AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
      ),
    }

  if (
    params.action.trigger?.verification?.status ===
    PAGE_VERIFICATION_STATUSES.Required
  ) {
    return {
      ...base,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
      messageKey:
        AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.nativePageVerificationRequired,
    }
  }

  if (
    params.action.reason ===
    TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.IdentityMissing
  ) {
    return {
      ...base,
      messageKey:
        AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.nativePageIdentityMissing,
    }
  }

  if (
    params.action.reason ===
    TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.IdentityMismatch
  ) {
    return {
      ...base,
      messageKey:
        AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.nativePageIdentityMismatch,
    }
  }

  if (
    params.action.reason ===
    TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.TargetNotFound
  ) {
    return {
      ...base,
      messageKey:
        AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.nativePageTargetNotFound,
    }
  }

  return {
    ...base,
    messageKey:
      AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.nativePageTriggerFailed,
  }
}

/** Distinguishes a different webpage account from a queued login or verification. */
export function resolveCheckinLoginFailure(
  result: AccountLoginResult,
  checkInUrl: string,
  methodId?: string,
): AutoCheckinProviderOutcome {
  if (
    result.status === BROWSER_LOGIN_STATUS.IdentityMismatch ||
    ("reason" in result &&
      result.reason === BROWSER_LOGIN_FAILURE_REASONS.SessionConflict)
  )
    return resolveNativePageFailureResult({
      action: {
        success: false,
        reason: TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.IdentityMismatch,
      },
      checkInUrl,
    })
  if (
    "reason" in result &&
    result.reason ===
      BROWSER_LOGIN_FAILURE_REASONS.AuthorizationVerificationRequired &&
    methodId &&
    isNewApiLoginProvider(methodId)
  ) {
    return {
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
      messageKey: OAUTH_VERIFICATION_MESSAGE_KEY,
      messageParams: { provider: NEW_API_OAUTH_PROVIDER_LABELS[methodId] },
    }
  }
  return createTerminalFailureResult({
    reasonCode:
      result.status === BROWSER_LOGIN_STATUS.SessionBusy
        ? AUTO_CHECKIN_SKIP_REASON.SESSION_BUSY
        : "reason" in result &&
            (result.reason ===
              BROWSER_LOGIN_FAILURE_REASONS.VerificationRequired ||
              result.reason ===
                BROWSER_LOGIN_FAILURE_REASONS.AuthorizationVerificationRequired)
          ? AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED
          : AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED,
  })
}

/**
 * Determine the effective authentication type for an account
 * @param account Partial account object containing at least `authType`.
 */
export function getEffectiveAuthType(account: Pick<SiteAccount, "authType">) {
  return account.authType ?? AuthTypeEnum.AccessToken
}

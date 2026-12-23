import { SITE_TYPES } from "~/constants/siteType"
import { TURNSTILE_DEFAULT_WAIT_TIMEOUT_MS } from "~/constants/turnstile"
import type { NewApiCheckInResponse } from "~/services/apiService/newApiFamily/checkInDto"
import { buildCompatUserIdHeaders } from "~/services/apiTransport/compatHeaders"
import { REQUEST_CONFIG } from "~/services/apiTransport/constant"
import { resolveNativePageCheckinResult } from "~/services/checkin/autoCheckin/providers/newApiNativePage"
import {
  fetchCheckedInTodayStatus,
  NEW_API_AWARD_SOURCES,
  NEW_API_MESSAGE_KEYS,
  readNewApiAwards,
  resolveCheckInEndpoint,
  resolveCheckInUrl,
  resolveNewApiCheckInReadback,
  resolveStandardCheckinResult,
  resolveTurnstilePreTrigger,
  toNewApiMethodStatus,
  withNewApiStatusConfirmation,
} from "~/services/checkin/autoCheckin/providers/newApiProtocol"
import {
  AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS,
  AUTO_CHECKIN_USER_CHECKIN_ENDPOINT,
  createTerminalFailureResult,
  getEffectiveAuthType,
  manualVerificationMessageKey,
  matchTerminalFailureReason,
  normalizeCheckinMessage,
} from "~/services/checkin/autoCheckin/providers/shared"
import type { AutoCheckinProviderOutcome } from "~/services/checkin/autoCheckin/providers/types"
import { reconcileCheckInResult } from "~/services/checkin/autoCheckin/resultReconciliation"
import { isCheckInObservationCurrent } from "~/services/checkin/statusObservation"
import type { ProtectionBypassExecution } from "~/services/protectionBypass/contracts"
import type { SiteAccount } from "~/types"
import { AuthTypeEnum } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
  getAutoCheckinSkipReasonTranslationKey,
} from "~/types/autoCheckin"
import {
  TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS,
  TEMP_WINDOW_TURNSTILE_STATUSES,
  type TempWindowCheckinPageAction,
} from "~/types/tempWindowFetch"
import type {
  TempWindowRequestSource,
  TempWindowTurnstileFetch,
} from "~/types/tempWindowFetch"
import {
  PAGE_VERIFICATION_PROVIDERS,
  TURNSTILE_PRE_TRIGGER_KINDS,
} from "~/types/turnstile"
import { isAllowedIncognitoAccess } from "~/utils/browser/runtime"
import { tempWindowTurnstileFetch } from "~/utils/browser/tempWindowFetch"
import { formatLocalDayKey } from "~/utils/core/dayKey"
import { joinUrl } from "~/utils/core/url"

import { CHECK_IN_CONFIRMATION_KINDS } from "../confirmation"
import { resolveVerificationContinuation } from "./verificationContinuationPreference"

type CheckinResult = AutoCheckinProviderOutcome

/** The sign-in form and the default daily endpoint share New API's turnstile field. */
function supportsSignInCap(account: SiteAccount): boolean {
  return (
    account.site_type === SITE_TYPES.NEW_API &&
    getEffectiveAuthType(account) === AuthTypeEnum.AccessToken &&
    Boolean(account.account_info.access_token?.trim()) &&
    resolveCheckInEndpoint(account) === AUTO_CHECKIN_USER_CHECKIN_ENDPOINT
  )
}

/** New API also localizes verification refusals without naming the widget. */
export function isVerificationRequiredMessage(
  account: SiteAccount,
  message: string,
): boolean {
  if (supportsSignInCap(account) && message.includes("人机验证")) return true
  const normalized = message.toLowerCase()
  if (!normalized.includes("turnstile")) return false

  return (
    normalized.includes("token") ||
    normalized.includes("verify") ||
    normalized.includes("invalid") ||
    normalized.includes("failed") ||
    message.includes("校验") ||
    message.includes("为空") ||
    message.includes("失败")
  )
}

/**
 * Detect messages that belong to the Turnstile/manual-verification path.
 */
export function isTurnstileRelatedMessage(message: string): boolean {
  return message.toLowerCase().includes("turnstile")
}

/**
 * Fetch options used for the verification-assisted replay of the account's check-in route.
 */
function getAssistedFetchOptions(account: SiteAccount): RequestInit {
  const authType = getEffectiveAuthType(account)

  const userIdHeaders = buildCompatUserIdHeaders(account.account_info?.id)

  const headers: Record<string, string> = {
    "Content-Type": REQUEST_CONFIG.HEADERS.CONTENT_TYPE,
    Pragma: REQUEST_CONFIG.HEADERS.PRAGMA,
    ...userIdHeaders,
  }

  const accessToken = account.account_info?.access_token
  if (accessToken) {
    headers["Authorization"] = `Bearer ${accessToken}`
  }

  return {
    method: "POST",
    body: "{}",
    headers,
    credentials: authType === AuthTypeEnum.Cookie ? "include" : "omit",
  }
}

/**
 * Use the shared verification transport without changing the account or claim route.
 */
function buildAssistedParams(
  account: SiteAccount,
  checkInUrl: string,
  tempWindowRequestSource: TempWindowRequestSource,
  protectionBypassExecution: ProtectionBypassExecution,
) {
  const fetchUrl = joinUrl(account.site_url, resolveCheckInEndpoint(account))

  return {
    originUrl: account.site_url,
    pageUrl: checkInUrl,
    fetchUrl,
    fetchOptions: getAssistedFetchOptions(account),
    responseType: "json",
    accountId: account.id,
    authType: getEffectiveAuthType(account),
    cookieAuthSessionCookie: account.cookieAuth?.sessionCookie,
    ...(supportsSignInCap(account) ? { allowSignInCap: true } : {}),
    turnstileTimeoutMs: TURNSTILE_DEFAULT_WAIT_TIMEOUT_MS,
    // Native submissions own their proof; token capture never clicks a grant control.
    turnstilePreTrigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.None },
    tempWindowRequestSource,
    protectionBypassExecution,
  } as const
}

type AssistedParams = ReturnType<typeof buildAssistedParams>
type AssistedAttempt = {
  response: TempWindowTurnstileFetch | null
  result: CheckinResult
}

/** A sign-in replay without a definitive outcome must not enter the retry queue. */
function uncertainSignInClaim(data: unknown): CheckinResult {
  return {
    status: CHECKIN_RESULT_STATUS.UNCERTAIN,
    reasonCode: AUTO_CHECKIN_SKIP_REASON.MUTATION_OUTCOME_UNKNOWN,
    messageKey: getAutoCheckinSkipReasonTranslationKey(
      AUTO_CHECKIN_SKIP_REASON.MUTATION_OUTCOME_UNKNOWN,
    ),
    data,
  }
}

/** Interpret one transport reply independently of which window produced it. */
function resolveAssistedResponse(
  account: SiteAccount,
  assisted: TempWindowTurnstileFetch | null,
  checkInUrl: string,
  responseMessage: string,
): CheckinResult {
  if (!assisted)
    return {
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_PAGE_UNAVAILABLE,
      messageKey: AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.checkinFailed,
      rawMessage: responseMessage,
      data: undefined,
    }
  const payload = assisted.data as NewApiCheckInResponse | undefined
  const message = normalizeCheckinMessage(payload?.message)
  // HTTP failures retain the parsed provider refusal in the transport payload.
  const terminalReason =
    payload?.success === false && matchTerminalFailureReason(message)
  if (
    terminalReason === AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED ||
    terminalReason === AUTO_CHECKIN_SKIP_REASON.PERMISSION_DENIED
  )
    return createTerminalFailureResult({
      reasonCode: terminalReason,
      rawMessage: message,
      data: payload,
    })
  if (assisted.success) {
    const standard = resolveStandardCheckinResult({ account, payload, message })
    if (standard) return standard
  }
  const tokenObtained =
    assisted.turnstile?.status === TEMP_WINDOW_TURNSTILE_STATUSES.TokenObtained
  if (!tokenObtained && (!assisted.success || assisted.turnstile?.status)) {
    return {
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
      messageKey: manualVerificationMessageKey(
        assisted.turnstile?.status !==
          TEMP_WINDOW_TURNSTILE_STATUSES.ManualRequired,
      ),
      messageParams: { checkInUrl },
      rawMessage: assisted.success
        ? responseMessage || message || undefined
        : assisted.error || responseMessage || undefined,
      data: assisted.success ? payload : assisted,
    }
  }
  // A replay without a protocol refusal may still have applied the claim.
  if (
    assisted.turnstile?.replayDispatchedAt !== undefined &&
    assisted.transportLifecycle?.upstreamRequestDispatched !== false &&
    payload?.success !== false
  )
    return uncertainSignInClaim(payload)
  return {
    status:
      payload?.success === false
        ? CHECKIN_RESULT_STATUS.FAILED
        : CHECKIN_RESULT_STATUS.UNCERTAIN,
    reasonCode: AUTO_CHECKIN_SKIP_REASON.UPSTREAM_ERROR,
    rawMessage: assisted.success
      ? message || undefined
      : assisted.error || responseMessage || undefined,
    messageKey: (assisted.success ? message : assisted.error)
      ? undefined
      : payload?.success === false
        ? AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.checkinFailed
        : getAutoCheckinSkipReasonTranslationKey(
            AUTO_CHECKIN_SKIP_REASON.UPSTREAM_ERROR,
          ),
    data: assisted.success ? payload : assisted,
  }
}

/** Both preferred and fallback windows settle through the same authenticated readback. */
async function runAssistedAttempt(input: {
  account: SiteAccount
  assistedParams: AssistedParams
  beforeFetchDispatch?: () => Promise<void>
  useIncognito: boolean
  afterCap?: { assistActive: boolean }
  responseMessage: string
}): Promise<AssistedAttempt> {
  const request = {
    ...input.assistedParams,
    ...(input.afterCap ? { allowSignInCap: false, afterSignInCap: true } : {}),
    allowManualVerification: input.afterCap?.assistActive
      ? false
      : await resolveVerificationContinuation(input.account.checkIn ?? {}),
    ...(input.useIncognito ? { useIncognito: true } : {}),
  }
  // The account may have changed while the user was completing verification.
  const response = input.beforeFetchDispatch
    ? await tempWindowTurnstileFetch(request, {
        beforeFetchDispatch: input.beforeFetchDispatch,
      })
    : await tempWindowTurnstileFetch(request)
  const result = resolveAssistedResponse(
    input.account,
    response,
    input.assistedParams.pageUrl,
    input.responseMessage,
  )
  if (!response) return { response, result }
  const accepted =
    result.status === CHECKIN_RESULT_STATUS.SUCCESS ||
    result.status === CHECKIN_RESULT_STATUS.ALREADY_CHECKED
  if (
    accepted &&
    response.turnstile?.provider !== PAGE_VERIFICATION_PROVIDERS.Cap
  )
    return { response, result }

  // The page may have submitted its own claim before our replay consumed a token.
  const readback = await fetchCheckedInTodayStatus(
    input.account,
    input.assistedParams.tempWindowRequestSource,
    input.assistedParams.protectionBypassExecution,
  ).catch(() => undefined)
  const completedAt =
    result.confirmation?.kind === CHECK_IN_CONFIRMATION_KINDS.Response
      ? result.confirmation.completedAt
      : undefined
  const claimAt = completedAt ?? response.turnstile?.replayDispatchedAt
  // A stable calendar read can still describe the day after the replay.
  // Do not pass that observation to the outer reconciler either.
  const observation =
    claimAt !== undefined &&
    readback &&
    !isCheckInObservationCurrent(claimAt, undefined, readback.observedAt)
      ? undefined
      : readback
  const awards = observation?.checkedInToday
    ? readNewApiAwards(
        input.account,
        observation.todayRecord,
        NEW_API_AWARD_SOURCES.Status,
      )
    : undefined
  if (accepted) {
    // Keep a dated grant bound to its own day, even if the calendar lags.
    if (completedAt !== undefined) {
      const day = formatLocalDayKey(new Date(completedAt))
      const sameDay = observation?.todayRecord?.checkin_date.trim() === day
      return {
        response,
        result:
          sameDay && !result.awards && awards ? { ...result, awards } : result,
      }
    }
    // A sign-in control has no account identity. Confirm the saved account's day.
    const outcome = observation?.checkedInToday
      ? { ...result, awards: result.awards ?? awards }
      : uncertainSignInClaim(result.data)
    return {
      response,
      result: withNewApiStatusConfirmation(input.account, outcome, observation),
    }
  }
  const reconciled = reconcileCheckInResult({
    result,
    status: toNewApiMethodStatus(observation, Date.now()),
    awards,
  })
  if (reconciled.status !== CHECKIN_RESULT_STATUS.FAILED) {
    const confirmed = resolveNewApiCheckInReadback(observation, {
      account: input.account,
      data: result.data,
    })
    if (confirmed) return { response, result: confirmed }
  }
  return {
    response,
    result: withNewApiStatusConfirmation(input.account, result, observation),
  }
}

/** A confirmed outcome or a replay response is stronger than a missing-widget failure. */
function hasDecisiveAssistedResult(attempt: AssistedAttempt): boolean {
  const { result, response } = attempt
  if (result.status !== CHECKIN_RESULT_STATUS.FAILED || response?.success)
    return true
  const verification = response?.turnstile
  if (verification?.provider === PAGE_VERIFICATION_PROVIDERS.Cap) {
    // Automatic verification in another context can still work with reminders
    // disabled. Both outcomes require proof of non-dispatch.
    return (
      (verification.status !== TEMP_WINDOW_TURNSTILE_STATUSES.Timeout &&
        verification.status !==
          TEMP_WINDOW_TURNSTILE_STATUSES.ManualRequired) ||
      verification.replayDispatchedAt !== undefined ||
      response?.transportLifecycle?.upstreamRequestDispatched !== false
    )
  }
  return (
    verification?.status === TEMP_WINDOW_TURNSTILE_STATUSES.ManualRequired ||
    verification?.status === TEMP_WINDOW_TURNSTILE_STATUSES.TokenObtained
  )
}

/** Choose at most one fallback context; each attempt owns reply parsing and readback. */
export async function resolveAssistedCheckinResult(params: {
  beforeFetchDispatch?: () => Promise<void>
  account: SiteAccount
  responseMessage: string
  tempWindowRequestSource: TempWindowRequestSource
  protectionBypassExecution: ProtectionBypassExecution
}): Promise<CheckinResult> {
  const checkInUrl = await resolveCheckInUrl(params.account)
  if (!checkInUrl)
    return {
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_PAGE_UNAVAILABLE,
      messageKey: AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.checkinFailed,
      rawMessage: params.responseMessage,
    }
  let nativeFailure: CheckinResult | undefined
  if (
    resolveTurnstilePreTrigger(params.account).kind !==
    TURNSTILE_PRE_TRIGGER_KINDS.None
  ) {
    const native = await resolveNativePageCheckinResult(params)
    const action = native.data as TempWindowCheckinPageAction | undefined
    // Only explicit pre-click refusals permit a separate token request. A click,
    // verification failure or lost response must never authorize API replay.
    if (
      native.status !== CHECKIN_RESULT_STATUS.FAILED ||
      action?.trigger?.clicked ||
      action?.clickUnconfirmed ||
      ![
        TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.IdentityMissing,
        TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.IdentityMismatch,
        TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.TargetNotFound,
      ].some((reason) => reason === action?.reason)
    ) {
      return native
    }
    nativeFailure = native
  }
  const assistedParams = buildAssistedParams(
    params.account,
    checkInUrl,
    params.tempWindowRequestSource,
    params.protectionBypassExecution,
  )
  const incognitoAllowed =
    getEffectiveAuthType(params.account) === AuthTypeEnum.AccessToken
      ? await isAllowedIncognitoAccess()
      : null
  const useIncognito = incognitoAllowed === true
  const attemptInput = {
    account: params.account,
    assistedParams,
    beforeFetchDispatch: assistedParams.allowSignInCap
      ? params.beforeFetchDispatch
      : undefined,
    responseMessage: params.responseMessage,
  }
  const initial = await runAssistedAttempt({
    ...attemptInput,
    useIncognito,
  })
  if (!initial.response || hasDecisiveAssistedResult(initial))
    return initial.result

  if (!useIncognito) {
    // A page inherited from another account may no longer render the widget.
    if (
      initial.response.turnstile?.status !==
        TEMP_WINDOW_TURNSTILE_STATUSES.NotPresent ||
      initial.response.turnstile.hasTurnstile
    )
      return initial.result
    if ((incognitoAllowed ?? (await isAllowedIncognitoAccess())) === false) {
      if (nativeFailure) return nativeFailure
      return {
        ...initial.result,
        messageKey: NEW_API_MESSAGE_KEYS.turnstileIncognitoAccessRequired,
        messageParams: { checkInUrl },
        data: initial.response,
      }
    }
  }
  const fallback = await runAssistedAttempt({
    ...attemptInput,
    useIncognito: !useIncognito,
    // A proven pre-dispatch Cap failure permits the original regular-context
    // Turnstile path, without another Cap activation or duplicate reminder.
    afterCap:
      initial.response.turnstile?.provider === PAGE_VERIFICATION_PROVIDERS.Cap
        ? {
            assistActive: initial.response.turnstile.assistActive === true,
          }
        : undefined,
  })
  if (hasDecisiveAssistedResult(fallback)) return fallback.result
  // Retain the actionable message, but only the last attempt can supply final evidence.
  const { confirmation: _initialConfirmation, ...result } = initial.result
  return fallback.result.confirmation
    ? { ...result, confirmation: fallback.result.confirmation }
    : result
}

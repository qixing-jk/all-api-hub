import { SITE_TYPES } from "~/constants/siteType"
import { TURNSTILE_DEFAULT_WAIT_TIMEOUT_MS } from "~/constants/turnstile"
import { accountCheckInState } from "~/services/accounts/accountStorage/accountCheckInState"
import { normalizeAccountIdentity } from "~/services/accounts/identity/accountIdentity"
import { isStellaisleDeployment } from "~/services/accountSiteDefinitions/deployments"
import { isFlowbeeDeployment } from "~/services/apiService/newApiFamily/variants/flowbeeCheckInProtocol"
import { XMIAOM_REWARD_REFUSALS } from "~/services/apiService/newApiFamily/variants/xmiaomCheckInProtocol"
import type { XmiaomRewardResponse } from "~/services/apiService/newApiFamily/variants/xmiaomRewardRequests"
import { buildCompatUserIdHeaders } from "~/services/apiTransport/compatHeaders"
import { REQUEST_CONFIG } from "~/services/apiTransport/constant"
import {
  getSiteCooldown,
  SiteRequestDeferred,
} from "~/services/apiTransport/siteRequestLimiter"
import { readNativeCheckInPageHint } from "~/services/checkin/autoCheckin/configuration/nativePagePath"
import type { AutoCheckinProviderContext } from "~/services/checkin/autoCheckin/providers/contracts"
import { resolveNativePageCheckinResult } from "~/services/checkin/autoCheckin/providers/newApiNativePage"
import {
  checkInPostOptions,
  createCheckInRequest,
  fetchCheckedInTodayStatus,
  getCheckInAccessToken,
  getCheckInAuthType,
  isCheckInAccountCurrent,
  NEW_API_AWARD_SOURCES,
  NEW_API_MESSAGE_KEYS,
  readClaimStatus,
  readNewApiAwards,
  resolveCheckInEndpoint,
  resolveCheckInUrl,
  resolveNewApiCheckInReadback,
  resolveStandardCheckinResult,
  resolveTurnstilePreTrigger,
  toNewApiMethodStatus,
  unavailableCheckInStatus,
  uncertainNewApiClaim,
  usesDashboardReward,
  usesDashboardTokenAccount,
  withNewApiStatusConfirmation,
} from "~/services/checkin/autoCheckin/providers/newApiProtocol"
import {
  AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS,
  AUTO_CHECKIN_USER_CHECKIN_ENDPOINT,
  createTerminalFailureResult,
  manualVerificationMessageKey,
  matchTerminalFailureReason,
  normalizeCheckinMessage,
} from "~/services/checkin/autoCheckin/providers/shared"
import type { AutoCheckinProviderOutcome } from "~/services/checkin/autoCheckin/providers/types"
import {
  deliverVerifiedReward,
  isDashboardClientRejection,
  requireDailyLogin,
} from "~/services/checkin/autoCheckin/providers/xmiaom/mutation"
import { reconcileCheckInResult } from "~/services/checkin/autoCheckin/resultReconciliation"
import { isCheckInObservationCurrent } from "~/services/checkin/statusObservation"
import type { ProtectionBypassExecution } from "~/services/protectionBypass/contracts"
import type { SiteAccount } from "~/types"
import { AuthTypeEnum } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECK_IN_RESULT_MESSAGE_KEYS,
  CHECKIN_RESULT_STATUS,
  getAutoCheckinSkipReasonTranslationKey,
} from "~/types/autoCheckin"
import {
  TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS,
  TEMP_WINDOW_RESPONSE_TYPES,
  TEMP_WINDOW_TURNSTILE_STATUSES,
  TURNSTILE_TOKEN_PLACEMENTS,
  type TempWindowCheckinPageAction,
} from "~/types/tempWindowFetch"
import type {
  TempWindowRequestSource,
  TempWindowTurnstileFetch,
} from "~/types/tempWindowFetch"
import {
  isSignInProofProvider,
  TURNSTILE_PRE_TRIGGER_KINDS,
} from "~/types/turnstile"
import { isAllowedIncognitoAccess } from "~/utils/browser/runtime"
import { tempWindowTurnstileFetch } from "~/utils/browser/tempWindowFetch"
import { formatLocalDayKey } from "~/utils/core/dayKey"
import { joinUrl } from "~/utils/core/url"

import { CHECK_IN_CONFIRMATION_KINDS } from "../confirmation"
import { resolveVerificationContinuation } from "./verificationContinuationPreference"
import {
  assertVerificationFresh,
  VerificationStopped,
  verifiedDelivery,
  verifiedRefusal,
} from "./verifiedDelivery"
import { reconcileDashboardReceipt } from "./xmiaom/receipt"

type CheckinResult = AutoCheckinProviderOutcome

/** Stellaisle's daily claim reads the page-borrowed Turnstile token from this header. */
const STELLAISLE_TURNSTILE_TOKEN_HEADER = "X-Turnstile-Token"

/** The sign-in form and the default daily endpoint share New API's turnstile field. */
function supportsSignInCap(account: SiteAccount): boolean {
  return (
    account.site_type === SITE_TYPES.NEW_API &&
    !isStellaisleDeployment(account.site_url) &&
    getCheckInAuthType(account) === AuthTypeEnum.AccessToken &&
    Boolean(account.account_info.access_token?.trim()) &&
    resolveCheckInEndpoint(account) === AUTO_CHECKIN_USER_CHECKIN_ENDPOINT
  )
}

/** Flowbee mounts ALTCHA in `/invite`'s Check in now modal and `/sign-in`; reuse shared borrowing. */
function usesFlowbeeAltchaBorrowing(account: SiteAccount): boolean {
  return isFlowbeeDeployment(account.site_url) && supportsSignInCap(account)
}

/** Remember verified Flowbee check-in pages without replacing them with `/sign-in`. */
function shouldRememberFlowbeeCheckInPage(
  account: SiteAccount,
  pageUrl: string | undefined,
): pageUrl is string {
  if (!pageUrl || !isFlowbeeDeployment(account.site_url)) return false
  try {
    return new URL(pageUrl).pathname !== "/sign-in"
  } catch {
    return false
  }
}

/** New API also localizes verification refusals without naming the widget. */
export function isVerificationRequiredMessage(
  account: SiteAccount,
  message: string,
): boolean {
  if (supportsSignInCap(account) && message.includes("人机验证")) return true
  const normalized = message.toLowerCase()
  const isTurnstile = normalized.includes("turnstile")
  const isAltcha = normalized.includes("altcha")
  if (!isTurnstile && !isAltcha) return false

  return (
    normalized.includes("token") ||
    normalized.includes("verify") ||
    normalized.includes("verification") ||
    normalized.includes("invalid") ||
    normalized.includes("failed") ||
    (isAltcha &&
      (normalized.includes("missing") ||
        normalized.includes("required") ||
        message.includes("验证"))) ||
    message.includes("校验") ||
    message.includes("为空") ||
    message.includes("失败")
  )
}

/**
 * Detect messages that belong to the Turnstile/ALTCHA/manual-verification path.
 */
export function isTurnstileRelatedMessage(message: string): boolean {
  const normalized = message.toLowerCase()
  return normalized.includes("turnstile") || normalized.includes("altcha")
}

/**
 * Fetch options used for the verification-assisted replay of the account's check-in route.
 */
function getAssistedFetchOptions(account: SiteAccount): RequestInit {
  const authType = getCheckInAuthType(account)

  const userIdHeaders = buildCompatUserIdHeaders(account.account_info?.id)

  const headers: Record<string, string> = {
    "Content-Type": REQUEST_CONFIG.HEADERS.CONTENT_TYPE,
    Pragma: REQUEST_CONFIG.HEADERS.PRAGMA,
    ...userIdHeaders,
  }

  const accessToken = getCheckInAccessToken(account)
  if (accessToken) {
    headers["Authorization"] = `Bearer ${accessToken}`
  }

  return {
    ...checkInPostOptions(account),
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
  const isStellaisle = isStellaisleDeployment(account.site_url)
  const isFlowbeeBorrowing = usesFlowbeeAltchaBorrowing(account)
  const expectedUserId = normalizeAccountIdentity(account.account_info?.id)

  return {
    originUrl: account.site_url,
    pageUrl: checkInUrl,
    fetchUrl,
    fetchOptions: getAssistedFetchOptions(account),
    responseType: TEMP_WINDOW_RESPONSE_TYPES.Json,
    accountId: account.id,
    authType: getCheckInAuthType(account),
    cookieAuthSessionCookie: account.cookieAuth?.sessionCookie,
    ...(supportsSignInCap(account) ? { allowSignInCap: true } : {}),
    ...(isFlowbeeBorrowing
      ? {
          siteType: account.site_type,
          discoverCheckInPage: true,
          learnedPagePath: readNativeCheckInPageHint(account),
          ...(expectedUserId ? { expectedUserId } : {}),
          allowDialogAltcha: true,
        }
      : {}),
    ...(isStellaisle
      ? {
          turnstileTokenPlacement: TURNSTILE_TOKEN_PLACEMENTS.Header,
          turnstileParamName: STELLAISLE_TURNSTILE_TOKEN_HEADER,
        }
      : {}),
    turnstileTimeoutMs: TURNSTILE_DEFAULT_WAIT_TIMEOUT_MS,
    // Native submissions own their proof; token capture never clicks a grant
    // control except Flowbee's guarded dialog ALTCHA capture path.
    turnstilePreTrigger: isFlowbeeBorrowing
      ? resolveTurnstilePreTrigger(account)
      : { kind: TURNSTILE_PRE_TRIGGER_KINDS.None },
    tempWindowRequestSource,
    protectionBypassExecution,
  } as const
}

type AssistedParams = ReturnType<typeof buildAssistedParams>
type AssistedAttempt = {
  response: TempWindowTurnstileFetch | null
  result: CheckinResult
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
  const payload = assisted.data as XmiaomRewardResponse | undefined
  if (
    assisted.success &&
    usesDashboardReward(account) &&
    typeof payload?.success !== "boolean"
  )
    return uncertainNewApiClaim()
  const message = normalizeCheckinMessage(payload?.message)
  if (
    usesDashboardReward(account) &&
    payload?.success === false &&
    payload.error_code === XMIAOM_REWARD_REFUSALS.LoginRequired &&
    !assisted.localError &&
    (assisted.success || isDashboardClientRejection(assisted.status, message))
  )
    return requireDailyLogin()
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
    return uncertainNewApiClaim(payload)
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
  beforeRecoveredMutation?: AutoCheckinProviderContext["beforeRecoveredMutation"]
  beforeFetchDispatch?: () => Promise<void>
  useIncognito: boolean
  afterSignInCap?: boolean
  responseMessage: string
}): Promise<AssistedAttempt> {
  const request = {
    ...input.assistedParams,
    ...(input.afterSignInCap
      ? {
          allowSignInCap: false,
          allowDialogAltcha: false,
          turnstilePreTrigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.None },
          afterSignInCap: true,
        }
      : {}),
    // Each context owns its reminder. Detaching the old request dismisses it.
    allowManualVerification: await resolveVerificationContinuation(
      input.account.checkIn ?? {},
    ),
    ...(input.useIncognito ? { useIncognito: true } : {}),
  }
  // The account may have changed while the user was completing verification.
  assertVerificationFresh(request.fetchUrl)
  const response = usesDashboardReward(input.account)
    ? await tempWindowTurnstileFetch(request, {
        withFetchDispatch: (send, receivedAt) =>
          deliverVerifiedReward(
            input.account,
            createCheckInRequest(
              input.account,
              request.tempWindowRequestSource,
              request.protectionBypassExecution,
            ),
            input.beforeRecoveredMutation,
            request.fetchUrl,
            send,
            receivedAt,
          ),
      })
    : await tempWindowTurnstileFetch(request, {
        withFetchDispatch: verifiedDelivery(
          request.fetchUrl,
          async (requestScheduling) => {
            if (
              !(await isCheckInAccountCurrent(
                input.account,
                input.beforeRecoveredMutation,
              ))
            )
              throw new VerificationStopped({
                status: CHECKIN_RESULT_STATUS.SKIPPED,
                reasonCode: AUTO_CHECKIN_SKIP_REASON.ACCOUNT_UNAVAILABLE,
              })
            const statusRequest = {
              ...createCheckInRequest(input.account),
              requestScheduling,
            }
            const status = await fetchCheckedInTodayStatus(
              input.account,
              undefined,
              undefined,
              false,
              undefined,
              false,
              statusRequest,
            )
            const outcome = resolveNewApiCheckInReadback(status, {
              account: input.account,
            })
            if (outcome) throw new VerificationStopped(outcome)
            if (status?.enabled === false)
              throw new VerificationStopped(unavailableCheckInStatus(false))
            if (status?.checkedInToday !== false)
              throw new SiteRequestDeferred(getSiteCooldown(request.fetchUrl))
            return async () => {
              if (!isCheckInObservationCurrent(status.observedAt))
                throw new SiteRequestDeferred()
              if (input.beforeFetchDispatch) await input.beforeFetchDispatch()
              else if (
                !(await isCheckInAccountCurrent(
                  input.account,
                  input.beforeRecoveredMutation,
                ))
              )
                throw new VerificationStopped({
                  status: CHECKIN_RESULT_STATUS.SKIPPED,
                  reasonCode: AUTO_CHECKIN_SKIP_REASON.ACCOUNT_UNAVAILABLE,
                })
            }
          },
          input.account.site_type,
        ),
      })
  const refused = verifiedRefusal(request.fetchUrl, response)
  // The dashboard requires its existing identity-bound receipt readback.
  if (refused && !usesDashboardReward(input.account))
    return { response, result: refused }
  const result = resolveAssistedResponse(
    input.account,
    response,
    input.assistedParams.pageUrl,
    input.responseMessage,
  )
  if (!response) return { response, result }
  if (
    usesDashboardReward(input.account) &&
    result.status === CHECKIN_RESULT_STATUS.UNCERTAIN
  )
    return {
      response,
      result: await reconcileDashboardReceipt(
        input.account,
        response.turnstile?.replayDispatchedAt,
        input.assistedParams.tempWindowRequestSource,
        input.assistedParams.protectionBypassExecution,
      ),
    }
  const accepted =
    result.status === CHECKIN_RESULT_STATUS.SUCCESS ||
    result.status === CHECKIN_RESULT_STATUS.ALREADY_CHECKED
  if (accepted && !isSignInProofProvider(response.turnstile?.provider))
    return { response, result }

  // The page may have submitted its own claim before our replay consumed a token.
  const readback = response.turnstile?.nativeSubmitted
    ? await (async () => {
        const deadline = Date.now() + 8_000
        let last: Awaited<ReturnType<typeof readClaimStatus>>
        while (Date.now() <= deadline) {
          last = await readClaimStatus(
            input.account,
            input.assistedParams.tempWindowRequestSource,
            input.assistedParams.protectionBypassExecution,
          ).catch(() => undefined)
          if (last?.checkedInToday === true) return last
          const remainingMs = deadline - Date.now()
          if (remainingMs <= 0) break
          await new Promise((resolve) =>
            setTimeout(resolve, Math.min(1_000, remainingMs)),
          )
        }
        return last
      })()
    : await readClaimStatus(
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
    if (shouldRememberFlowbeeCheckInPage(input.account, response.pageUrl)) {
      await accountCheckInState
        .rememberNativeCheckInPage(input.account, response.pageUrl)
        .catch(() => undefined)
    }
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
      : uncertainNewApiClaim(result.data)
    return {
      response,
      result: withNewApiStatusConfirmation(input.account, outcome, observation),
    }
  }
  if (response.turnstile?.nativeSubmitted) {
    const confirmed = resolveNewApiCheckInReadback(observation, {
      account: input.account,
      status: CHECKIN_RESULT_STATUS.SUCCESS,
      data: result.data,
    })
    if (confirmed) {
      if (shouldRememberFlowbeeCheckInPage(input.account, response.pageUrl)) {
        await accountCheckInState
          .rememberNativeCheckInPage(input.account, response.pageUrl)
          .catch(() => undefined)
      }
      return { response, result: confirmed }
    }
  }
  // The dashboard calendar can prove completion despite a rejected replay.
  if (result.messageKey === CHECK_IN_RESULT_MESSAGE_KEYS.DailyLoginRequired) {
    return {
      response,
      result:
        resolveNewApiCheckInReadback(observation, { account: input.account }) ??
        result,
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
  if (
    result.messageKey === CHECK_IN_RESULT_MESSAGE_KEYS.DailyLoginRequired ||
    result.status !== CHECKIN_RESULT_STATUS.FAILED ||
    response?.success
  )
    return true
  const verification = response?.turnstile
  if (verification?.nativeSubmitted) return true
  if (isSignInProofProvider(verification?.provider)) {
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
  beforeRecoveredMutation?: AutoCheckinProviderContext["beforeRecoveredMutation"]
  beforeFetchDispatch?: () => Promise<void>
  account: SiteAccount
  responseMessage: string
  tempWindowRequestSource: TempWindowRequestSource
  protectionBypassExecution: ProtectionBypassExecution
}): Promise<CheckinResult> {
  assertVerificationFresh(params.account.site_url)
  const dashboardReward = usesDashboardReward(params.account)
  // Avoid opening a verification page for an account disabled during readback.
  // Navigation and verification can still outlive this check.
  if (
    dashboardReward &&
    params.beforeRecoveredMutation &&
    !(await params.beforeRecoveredMutation())
  )
    return {
      status: CHECKIN_RESULT_STATUS.SKIPPED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.ACCOUNT_UNAVAILABLE,
    }
  const checkInUrl = await resolveCheckInUrl(params.account)
  if (!checkInUrl)
    return {
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_PAGE_UNAVAILABLE,
      messageKey: AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.checkinFailed,
      rawMessage: params.responseMessage,
    }
  let nativeFailure: CheckinResult | undefined
  // Stellaisle renders its widget on /start (header replay) and Flowbee mounts
  // ALTCHA in `/invite`'s Check in now modal or `/sign-in` (shared borrowing).
  const usesBorrowedReplayOnly =
    isStellaisleDeployment(params.account.site_url) ||
    usesFlowbeeAltchaBorrowing(params.account)
  if (
    !usesBorrowedReplayOnly &&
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
      (usesDashboardTokenAccount(params.account) &&
        native.reasonCode ===
          AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED) ||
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
    getCheckInAuthType(params.account) === AuthTypeEnum.AccessToken
      ? await isAllowedIncognitoAccess()
      : null
  const useIncognito = incognitoAllowed === true
  const attemptInput = {
    account: params.account,
    assistedParams,
    beforeRecoveredMutation: params.beforeRecoveredMutation,
    beforeFetchDispatch: params.beforeFetchDispatch,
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
    // A proven pre-dispatch sign-in proof failure permits the original
    // regular-context Turnstile path, without another proof activation.
    afterSignInCap: isSignInProofProvider(initial.response.turnstile?.provider),
  })
  if (hasDecisiveAssistedResult(fallback)) return fallback.result
  // Retain the actionable message, but only the last attempt can supply final evidence.
  const { confirmation: _initialConfirmation, ...result } = initial.result
  return fallback.result.confirmation
    ? { ...result, confirmation: fallback.result.confirmation }
    : result
}

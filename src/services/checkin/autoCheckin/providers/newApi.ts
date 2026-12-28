import {
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_UNKNOWN_REASON_CODES,
  CHECK_IN_PROVIDER_READINESS_REASONS,
} from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { getAccountLoginMethods } from "~/services/accountLogin/capabilities"
import {
  isAccountLoginConfigured,
  resolveAccountLogin,
} from "~/services/accountLogin/configCodec"
import { isStellaisleDeployment } from "~/services/accountSiteDefinitions/deployments"
import {
  NEW_API_SESSION_IDENTITY_ERRORS,
  NewApiSessionIdentityError,
} from "~/services/apiAdapters/newApi/account/authenticatedSession"
import type { NewApiCheckInRecord } from "~/services/apiService/newApiFamily/checkInDto"
import { newApiFamilyRequests } from "~/services/apiService/newApiFamily/request"
import {
  API_ERROR_CODES,
  ApiError,
  isAuthenticationRequiredError,
} from "~/services/apiTransport/errors"
import { bindApiTransportRequest } from "~/services/apiTransport/recovery"
import { isReplaySafeDirectHtmlResponseError } from "~/services/apiTransport/response"
import {
  API_DIRECT_REQUEST_REASONS,
  type ApiTransportRequestObserver,
  type BrowserSessionFallback,
} from "~/services/apiTransport/type"
import { createCompatibilityCheckInDetection } from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import {
  CHECK_IN_CONFIRMATION_KINDS,
  completeSessionCheckIn,
  createUnconfirmedCheckInResult,
  withCheckInConfirmation,
} from "~/services/checkin/autoCheckin/confirmation"
import { getCheckInMethodUnknownReason } from "~/services/checkin/autoCheckin/errors"
import {
  CHECK_IN_STATUS_DAY_GUARD_OWNERS,
  type AutoCheckinProvider,
  type AutoCheckinProviderContext,
  type AutoCheckinProviderReadContext,
} from "~/services/checkin/autoCheckin/providers/contracts"
import { detectWithStatusReadback } from "~/services/checkin/autoCheckin/providers/detection"
import { resolveNativePageCheckinResult } from "~/services/checkin/autoCheckin/providers/newApiNativePage"
import {
  alreadyCheckedResult,
  checkInPostOptions,
  createCheckInRequest,
  fetchCheckedInTodayStatus,
  fetchSingleNewApiCheckInStatus,
  getProviderErrorMessage,
  isCheckInAccountCurrent,
  isCheckInDisabled,
  isRateLimitedMessage,
  probeCheckInRoute,
  readClaimStatus,
  resolveCheckInEndpoint,
  resolveCheckInLogin,
  resolveCheckInUrl,
  resolveNewApiCheckInReadback,
  resolveStandardCheckinResult,
  sameCheckInCredentials,
  toNewApiMethodStatus,
  unavailableCheckInStatus,
  usesDashboardCookieAccount,
  usesDashboardReward,
  usesDashboardTokenAccount,
  withNewApiStatusConfirmation,
  type DailyStatus,
} from "~/services/checkin/autoCheckin/providers/newApiProtocol"
import {
  isTurnstileRelatedMessage,
  isVerificationRequiredMessage,
  resolveAssistedCheckinResult,
} from "~/services/checkin/autoCheckin/providers/newApiVerification"
import {
  getQulinkCheckInStatus,
  isQulinkCheckInAccount,
  performQulinkCheckIn,
} from "~/services/checkin/autoCheckin/providers/qulink"
import {
  AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS,
  AUTO_CHECKIN_USER_CHECKIN_ENDPOINT,
  createTerminalFailureResult,
  getEffectiveAuthType,
  isAlreadyCheckedMessage,
  isPermissionFailureMessage,
  matchTerminalFailureReason,
  normalizeCheckinMessage,
  resolveProviderErrorResult,
} from "~/services/checkin/autoCheckin/providers/shared"
import type { AutoCheckinProviderOutcome } from "~/services/checkin/autoCheckin/providers/types"
import { unavailableDashboardAccount } from "~/services/checkin/autoCheckin/providers/xmiaom/mutation"
import { isCheckInObservationCurrent } from "~/services/checkin/statusObservation"
import type { ProtectionBypassExecution } from "~/services/protectionBypass/contracts"
import type { SiteAccount } from "~/types"
import { AuthTypeEnum } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECK_IN_RESULT_MESSAGE_KEYS,
  CHECKIN_RESULT_STATUS,
  type AutoCheckinSkipReason,
  type CheckInReadinessMessageKey,
} from "~/types/autoCheckin"
import type { TempWindowRequestSource } from "~/types/tempWindowFetch"
import { normalizeTempWindowRequestSource } from "~/utils/browser/tempWindowRequestSource"
import { formatLocalDayKey } from "~/utils/core/dayKey"

import { verificationFailure } from "./verifiedDelivery"
import { createXmiaomClaim, type XmiaomCalendarProof } from "./xmiaom/claim"
import { unconfirmedDashboardSession } from "./xmiaom/receipt"
import {
  confirmCalendarIdentity,
  dashboardStatusRequest,
  getDashboardReadiness,
} from "./xmiaom/session"

type CheckinResult = AutoCheckinProviderOutcome

/**
 * Extract a numeric HTTP status code from provider errors when present.
 */
function getErrorStatusCode(error: unknown): number | null {
  if (!error || typeof error !== "object") return null
  const record = error as Record<string, unknown>
  return typeof record.statusCode === "number" ? record.statusCode : null
}

/**
 * Detect failures where the check-in endpoint itself is unavailable.
 */
function isEndpointUnsupportedFailure(params: {
  message: string
  error?: unknown
}): boolean {
  const statusCode = getErrorStatusCode(params.error)
  if (statusCode === 404 || statusCode === 405) return true

  const normalized = params.message.toLowerCase()
  return (
    normalized.includes("404") ||
    normalized.includes("method not allowed") ||
    normalized.includes("not found") ||
    normalized.includes("unsupported") ||
    normalized.includes("not supported") ||
    params.message.includes("不支持")
  )
}

/**
 * Detect authentication and permission failures that page clicking should not mask.
 */
function isAuthOrPermissionFailureMessage(message: string): boolean {
  const normalized = message.toLowerCase()
  return (
    normalized.includes("unauthorized") ||
    normalized.includes("unauthenticated") ||
    normalized.includes("authentication") ||
    normalized.includes("authenticate") ||
    normalized.includes("forbidden") ||
    normalized.includes("permission") ||
    normalized.includes("auth required") ||
    normalized.includes("invalid auth") ||
    normalized.includes("not logged") ||
    normalized.includes("login required") ||
    message.includes("未登录") ||
    message.includes("无权限") ||
    message.includes("权限")
  )
}

/**
 * Decide whether a failed direct check-in should retry through the native page.
 */
function shouldAttemptNativePageCheckinFallback(params: {
  message: string
  error?: unknown
}): boolean {
  return (
    !!params.message &&
    !isAlreadyCheckedMessage(params.message) &&
    !isTurnstileRelatedMessage(params.message) &&
    !isEndpointUnsupportedFailure(params) &&
    !isAuthOrPermissionFailureMessage(params.message) &&
    !isRateLimitedMessage(params.message)
  )
}

/**
 * Call the account's check-in route to perform the daily check-in.
 */
async function performCheckin(
  account: SiteAccount,
  tempWindowRequestSource: TempWindowRequestSource,
  protectionBypassExecution: ProtectionBypassExecution,
  observer?: ApiTransportRequestObserver,
  browserSessionFallback?: BrowserSessionFallback,
) {
  const request = createCheckInRequest(
    account,
    tempWindowRequestSource,
    protectionBypassExecution,
    observer,
  )
  const checkinResponse =
    await newApiFamilyRequests.envelope<NewApiCheckInRecord>(request, {
      endpoint: resolveCheckInEndpoint(account),
      ...(browserSessionFallback ? { browserSessionFallback } : {}),
      options: checkInPostOptions(account),
    })
  const statusAfterFailure = checkinResponse.success
    ? undefined
    : await readClaimStatus(
        account,
        tempWindowRequestSource,
        protectionBypassExecution,
      )
  return { checkinResponse, statusAfterFailure }
}

/**
 * Resolve the persisted reason of a direct check-in rejection that already
 * carries upstream copy, so the row keeps a filterable classification.
 */
function resolveDirectFailureReason(params: {
  message: string
  error?: unknown
}): AutoCheckinSkipReason {
  if (isEndpointUnsupportedFailure(params)) {
    return AUTO_CHECKIN_SKIP_REASON.ENDPOINT_UNAVAILABLE
  }
  if (isPermissionFailureMessage(params.message)) {
    return AUTO_CHECKIN_SKIP_REASON.PERMISSION_DENIED
  }
  if (isAuthOrPermissionFailureMessage(params.message)) {
    return AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED
  }
  if (isRateLimitedMessage(params.message)) {
    return AUTO_CHECKIN_SKIP_REASON.UPSTREAM_ERROR
  }
  if (isTurnstileRelatedMessage(params.message)) {
    return AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED
  }

  return AUTO_CHECKIN_SKIP_REASON.UPSTREAM_ERROR
}

/** A successful readback after dispatch confirms the pending claim. */
function confirmDailyClaim(account: SiteAccount, status: DailyStatus) {
  return resolveNewApiCheckInReadback(status, {
    account,
    status: CHECKIN_RESULT_STATUS.SUCCESS,
  })
}

/** Keep the browser retry and its outcome scoped to one check-in attempt. */
function createDailyClaimRecovery(
  account: SiteAccount,
  context: AutoCheckinProviderContext,
  configuredLogin: boolean,
  readStatus: (strictResponse: boolean) => Promise<DailyStatus>,
) {
  const endpoint = resolveCheckInEndpoint(account)
  const dailyClaim = endpoint === AUTO_CHECKIN_USER_CHECKIN_ENDPOINT
  const recoverConfiguredClaim =
    dailyClaim &&
    configuredLogin &&
    account.site_type === SITE_TYPES.NEW_API &&
    getEffectiveAuthType(account) === AuthTypeEnum.AccessToken
  const getVerificationGuidance = async () => {
    if (!recoverConfiguredClaim) return {}
    const checkInUrl = await resolveCheckInUrl(account).catch(() => null)
    return checkInUrl
      ? {
          messageKey:
            AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.checkinVerificationRequired,
          messageParams: { checkInUrl },
        }
      : {}
  }
  let retriedClaim = false
  // Configured login is separate from retrying the saved token in the browser.
  // A script response may hide a completed claim, so check before retrying.
  let directClaimResult: CheckinResult | undefined
  let initialDispatchAt: number | undefined
  const lifecycle = context.mutationLifecycle
  const observer: ApiTransportRequestObserver | undefined =
    recoverConfiguredClaim
      ? {
          ...lifecycle,
          onDispatch() {
            initialDispatchAt ??= Date.now()
            lifecycle?.onDispatch()
          },
          onResponse: () => lifecycle?.onResponse(),
        }
      : lifecycle
  let replayObservedAt: number | undefined
  const replayExpired = () =>
    replayObservedAt !== undefined &&
    !isCheckInObservationCurrent(replayObservedAt)
  const shouldReplayMutation = async () => {
    const status = await readStatus(true).catch(() => undefined)
    // A day-stable read can retry after midnight and describe a different claim.
    if (
      initialDispatchAt === undefined ||
      !status ||
      !isCheckInObservationCurrent(
        initialDispatchAt,
        undefined,
        status.observedAt,
      )
    ) {
      directClaimResult = createUnconfirmedCheckInResult(account)
      return false
    }
    if (status.enabled === true && status.checkedInToday === false) {
      replayObservedAt = initialDispatchAt
      return {
        dispatchDeadlineAt: new Date(replayObservedAt).setHours(24, 0, 0, 0),
      }
    }
    const confirmed = confirmDailyClaim(account, status)
    if (confirmed) directClaimResult = confirmed
    else if (status.enabled === false)
      directClaimResult = withNewApiStatusConfirmation(
        account,
        {
          status: CHECKIN_RESULT_STATUS.FAILED,
          reasonCode: AUTO_CHECKIN_SKIP_REASON.METHOD_DISABLED,
        },
        status,
      )
    else directClaimResult = createUnconfirmedCheckInResult(account)
    return false
  }
  // Browser retries and verified submissions both carry the original credentials.
  const beforeMutationReplay = async () => {
    const accountCurrent = await isCheckInAccountCurrent(
      account,
      context.beforeRecoveredMutation,
    )
    // The browser can finish verification after the day we checked has ended.
    if (accountCurrent && replayExpired()) {
      directClaimResult = createUnconfirmedCheckInResult(account)
    }
    if (!accountCurrent || directClaimResult)
      throw new ApiError(
        "The saved check-in request is no longer current",
        undefined,
        endpoint,
        API_ERROR_CODES.REQUEST_PROOF_INVALID,
      )
    // Without a preparatory readback, bind confirmation to the retry day.
    replayObservedAt ??= Date.now()
    retriedClaim = true
  }

  let browserSessionFallback: BrowserSessionFallback | undefined
  if (recoverConfiguredClaim)
    browserSessionFallback = { beforeMutationReplay, shouldReplayMutation }
  else if (dailyClaim && !configuredLogin)
    browserSessionFallback = { beforeMutationReplay }

  return {
    observer,
    browserSessionFallback,
    beforeMutationReplay,
    isConfiguredTokenClaim: recoverConfiguredClaim,
    getVerificationGuidance,
    get retried() {
      return retriedClaim
    },
    replayExpired,
    get directResult() {
      return directClaimResult
    },
  }
}

/** Scope the shared provider's login and revalidation policies to this deployment. */
function isStellaisleCheckIn(account: SiteAccount) {
  return isStellaisleDeployment(account.site_url)
}

/** Route deployment-specific check-ins before attempting the generic claim. */
async function checkinNewApi(
  account: SiteAccount,
  context: AutoCheckinProviderContext,
  proof?: XmiaomCalendarProof,
): Promise<CheckinResult> {
  if (isQulinkCheckInAccount(account))
    return performQulinkCheckIn(account, context)

  const tempWindowRequestSource = normalizeTempWindowRequestSource(
    context.tempWindowRequestSource,
  )
  const readStatus = (strictResponse = false) =>
    fetchCheckedInTodayStatus(
      account,
      tempWindowRequestSource,
      context.protectionBypassExecution,
      false,
      undefined,
      strictResponse,
    )
  const configuredLogin = Boolean(resolveCheckInLogin(account))
  const recovery = createDailyClaimRecovery(
    account,
    context,
    configuredLogin,
    readStatus,
  )
  const dashboard = usesDashboardReward(account)
    ? createXmiaomClaim(
        account,
        context,
        tempWindowRequestSource,
        configuredLogin,
        proof,
      )
    : undefined
  const nativeFallback = (responseMessage: string) =>
    resolveNativePageCheckinResult({
      account,
      responseMessage,
      confirmRule: dashboard?.confirmRule,
      tempWindowRequestSource,
      protectionBypassExecution: context.protectionBypassExecution,
      mutationLifecycle: context.mutationLifecycle,
      beforeRecoveredMutation: context.beforeRecoveredMutation,
    })

  if (isStellaisleCheckIn(account)) {
    if (!context.statusProof?.requiresManualVerification)
      return {
        status: CHECKIN_RESULT_STATUS.SKIPPED,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE,
      }
    // The /start page renders the verification widget; its page-borrowed token
    // is replayed in the site's X-Turnstile-Token header for this claim.
    try {
      return await resolveAssistedCheckinResult({
        account,
        beforeRecoveredMutation: context.beforeRecoveredMutation,
        responseMessage: "",
        tempWindowRequestSource,
        protectionBypassExecution: context.protectionBypassExecution,
      })
    } catch (error: unknown) {
      const stopped = verificationFailure(error)
      if (stopped) return stopped
      throw error
    }
  }

  if (dashboard?.useLoginTab) return nativeFallback("")
  let loginStatus: DailyStatus = undefined
  if (configuredLogin) {
    // This provider owns status admission when it can prepare a login session.
    try {
      const status = await readStatus(true)
      if (status?.checkedInToday === true) {
        if (
          usesDashboardCookieAccount(account) &&
          !(await confirmCalendarIdentity(
            account,
            createCheckInRequest(
              account,
              tempWindowRequestSource,
              context.protectionBypassExecution,
            ),
            status.observedAt,
          ))
        )
          return createTerminalFailureResult({
            reasonCode: AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED,
          })
        return alreadyCheckedResult(account, status)
      }
      if (status?.enabled === false)
        return unavailableCheckInStatus(status.enabled)
      if (status?.checkedInToday !== false || status.enabled !== true)
        return nativeFallback("")
      loginStatus = status
    } catch (error) {
      if (
        getErrorStatusCode(error) === 429 ||
        isRateLimitedMessage(getProviderErrorMessage(error))
      )
        return resolveProviderErrorResult({ error })
      return nativeFallback(getProviderErrorMessage(error))
    }
    if (
      context.beforeRecoveredMutation &&
      !(await context.beforeRecoveredMutation())
    )
      return {
        status: CHECKIN_RESULT_STATUS.SKIPPED,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.AUTO_CHECKIN_DISABLED,
      }
  }
  if (dashboard) {
    const stopped = await dashboard.prepare(loginStatus)
    if (stopped) return stopped
  }
  try {
    const attempt = dashboard
      ? await dashboard.claim()
      : await performCheckin(
          account,
          tempWindowRequestSource,
          context.protectionBypassExecution,
          recovery.observer,
          recovery.browserSessionFallback,
        )
    if ("status" in attempt) return attempt
    const { checkinResponse, statusAfterFailure } = attempt
    const responseMessage = normalizeCheckinMessage(checkinResponse.message)
    if (!checkinResponse.success) {
      if (recovery.replayExpired())
        return createUnconfirmedCheckInResult(account)
      // A dashboard switch can close after today's grant was recorded.
      if (
        statusAfterFailure?.enabled === false &&
        !(dashboard && statusAfterFailure.checkedInToday)
      ) {
        return withNewApiStatusConfirmation(
          account,
          {
            status: CHECKIN_RESULT_STATUS.FAILED,
            reasonCode: AUTO_CHECKIN_SKIP_REASON.METHOD_DISABLED,
            messageKey:
              AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.checkinDisabled,
            rawMessage: responseMessage || undefined,
            data: checkinResponse,
          },
          statusAfterFailure,
        )
      }
      if (dashboard) {
        const resolved = await dashboard.resolveRefusal(
          checkinResponse,
          statusAfterFailure,
          nativeFallback,
        )
        if (resolved) return resolved
      }
      const terminalReason = matchTerminalFailureReason(responseMessage)
      if (
        (terminalReason === AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED &&
          (!configuredLogin || recovery.retried)) ||
        terminalReason === AUTO_CHECKIN_SKIP_REASON.PERMISSION_DENIED
      )
        return withNewApiStatusConfirmation(
          account,
          {
            status: CHECKIN_RESULT_STATUS.FAILED,
            reasonCode: terminalReason,
            rawMessage: responseMessage,
            data: checkinResponse,
          },
          statusAfterFailure,
        )
      // An expired saved credential may recover through the configured login.
      const confirmed =
        terminalReason === AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED
          ? null
          : resolveNewApiCheckInReadback(statusAfterFailure, {
              account,
              data: checkinResponse.data,
            })
      if (confirmed) return confirmed
    }

    const standardResult = resolveStandardCheckinResult({
      account,
      payload: checkinResponse,
      message: responseMessage,
    })
    if (standardResult) {
      return standardResult
    }

    // A browser retry consumes the only fallback submission for this claim.
    const canRecover = !dashboard || dashboard.canRecover(statusAfterFailure)
    if (canRecover && !recovery.retried && !checkinResponse.success) {
      if (
        configuredLogin &&
        isAuthOrPermissionFailureMessage(responseMessage) &&
        !isPermissionFailureMessage(responseMessage)
      )
        return nativeFallback(responseMessage)

      if (
        !isRateLimitedMessage(responseMessage) &&
        isVerificationRequiredMessage(account, responseMessage)
      ) {
        if (configuredLogin) return nativeFallback(responseMessage)
        return await resolveAssistedCheckinResult({
          account,
          beforeRecoveredMutation: context.beforeRecoveredMutation,
          beforeFetchDispatch: context.beforeRecoveredMutation
            ? recovery.beforeMutationReplay
            : undefined,
          responseMessage,
          tempWindowRequestSource,
          protectionBypassExecution: context.protectionBypassExecution,
        })
      }

      if (shouldAttemptNativePageCheckinFallback({ message: responseMessage }))
        return await nativeFallback(responseMessage)
    }

    const directReason = resolveDirectFailureReason({
      message: responseMessage,
    })
    const needsVerificationGuidance =
      recovery.retried &&
      directReason === AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED
    const result: CheckinResult = {
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode: directReason,
      rawMessage: responseMessage || undefined,
      messageKey: responseMessage
        ? undefined
        : AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.checkinFailed,
      ...(needsVerificationGuidance
        ? await recovery.getVerificationGuidance()
        : {}),
      data: checkinResponse ?? undefined,
    }
    return statusAfterFailure
      ? withNewApiStatusConfirmation(account, result, statusAfterFailure)
      : result
  } catch (error: unknown) {
    if (recovery.directResult) return recovery.directResult
    const stopped = verificationFailure(error)
    if (stopped) return stopped
    if (error instanceof NewApiSessionIdentityError && dashboard?.ruleAttempted)
      return unavailableDashboardAccount(account, true)
    if (error instanceof NewApiSessionIdentityError)
      return createTerminalFailureResult({
        reasonCode: AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED,
      })
    if (
      error instanceof ApiError &&
      error.code === API_ERROR_CODES.REQUEST_PROOF_INVALID
    )
      return {
        status: CHECKIN_RESULT_STATUS.SKIPPED,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.ACCOUNT_UNAVAILABLE,
      }
    if (
      error instanceof ApiError &&
      (error.code === API_ERROR_CODES.ROBOT_CHALLENGE ||
        error.originalCode === API_ERROR_CODES.ROBOT_CHALLENGE)
    ) {
      // Resolve help only after checking whether the grant succeeded.
      const needsReadback =
        context.mutationLifecycle?.dispatched &&
        (recovery.retried || !isReplaySafeDirectHtmlResponseError(error))
      let status
      if (needsReadback) {
        try {
          status = await readClaimStatus(
            account,
            tempWindowRequestSource,
            context.protectionBypassExecution,
          )
        } catch (readError) {
          if (dashboard) return unconfirmedDashboardSession()
          throw readError
        }
        if (recovery.replayExpired())
          return createUnconfirmedCheckInResult(account)
        const confirmed = confirmDailyClaim(account, status)
        if (confirmed) return confirmed
        if (status?.checkedInToday === undefined)
          return createUnconfirmedCheckInResult(account)
      }
      const result = {
        status: CHECKIN_RESULT_STATUS.FAILED,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
        rawMessage: error.message,
        ...(await recovery.getVerificationGuidance()),
      } as const
      return status
        ? withNewApiStatusConfirmation(account, result, status)
        : result
    }
    // An attributed 401 confirms rejection; a lost response cannot permit replay.
    if (isAuthenticationRequiredError(error))
      return configuredLogin && !recovery.retried
        ? nativeFallback(getProviderErrorMessage(error))
        : {
            status: CHECKIN_RESULT_STATUS.FAILED,
            reasonCode: AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED,
            rawMessage: error.message,
          }
    if (context.mutationLifecycle?.dispatched) {
      // An unexpected page can hide a grant. It supplies neither an upstream
      // rejection nor evidence that a browser may safely repeat the claim.
      const unexpectedResponse =
        recovery.isConfiguredTokenClaim &&
        error instanceof ApiError &&
        error.statusCode === 200 &&
        (error.code === API_ERROR_CODES.CONTENT_TYPE_MISMATCH ||
          error.code === API_ERROR_CODES.JSON_PARSE_ERROR)
      const result = unexpectedResponse
        ? createUnconfirmedCheckInResult(account)
        : resolveProviderErrorResult({ error, mutationDispatched: true })
      if (dashboard && result.status === CHECKIN_RESULT_STATUS.UNCERTAIN)
        return dashboard.reconcile()
      // Only the provider knows the retry day. Supply the final observation
      // here so the outer reconciler never reads a second, unbound status.
      if (
        (configuredLogin || recovery.retried) &&
        result.status === CHECKIN_RESULT_STATUS.UNCERTAIN
      ) {
        // A late browser message can expire after the background guard passed.
        // Today's status cannot settle yesterday's ambiguous direct claim.
        if (recovery.replayExpired())
          return createUnconfirmedCheckInResult(account)
        const status = await readStatus(true).catch(() => undefined)
        if (recovery.replayExpired())
          return createUnconfirmedCheckInResult(account)
        if (!configuredLogin) {
          // As with getStatus, pass only the status to the shared reconciler.
          const methodStatus = toNewApiMethodStatus(
            status,
            status?.observedAt ?? Date.now(),
          )
          if (!methodStatus) return completeSessionCheckIn(account, result)
          return withCheckInConfirmation(account, result, {
            kind: CHECK_IN_CONFIRMATION_KINDS.Observed,
            status: methodStatus,
          })
        }
        return (
          confirmDailyClaim(account, status) ??
          withNewApiStatusConfirmation(account, result, status)
        )
      }
      return result
    }

    if (dashboard) return resolveProviderErrorResult({ error })
    const errorMessage = getProviderErrorMessage(error)
    if (
      await isCheckInDisabled(
        createCheckInRequest(
          account,
          tempWindowRequestSource,
          context.protectionBypassExecution,
        ),
      )
    ) {
      return resolveProviderErrorResult({
        error,
        mutationDispatched: context.mutationLifecycle?.dispatched,
      })
    }
    if (
      shouldAttemptNativePageCheckinFallback({
        message: errorMessage,
        error,
      })
    ) {
      return await nativeFallback(errorMessage)
    }

    return resolveProviderErrorResult({
      error,
      mutationDispatched: context.mutationLifecycle?.dispatched,
    })
  }
}

/**
 * Determine whether this account has the required configuration for check-in.
 */
function getReadiness(account: SiteAccount) {
  if (!account.account_info?.id) {
    return {
      ready: false,
      reason: CHECK_IN_PROVIDER_READINESS_REASONS.AccountDataMissing,
    } as const
  }

  if (usesDashboardReward(account)) return getDashboardReadiness(account)
  const authType = getEffectiveAuthType(account)
  const login = resolveAccountLogin(account)
  if (
    !isStellaisleCheckIn(account) &&
    login &&
    isAccountLoginConfigured(login, getAccountLoginMethods(account))
  )
    return { ready: true } as const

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

/** Discovery and refresh need no retained rule. Only an execution owns the proof. */
const getStatus = async (
  {
    account,
    verifyResult,
    request,
    observedAt,
    signal,
    dayBoundaryGuardOwner,
  }: AutoCheckinProviderReadContext,
  remember?: (proof: XmiaomCalendarProof) => void,
) => {
  if (account && isQulinkCheckInAccount(account)) {
    return getQulinkCheckInStatus({
      account,
      observedAt,
      ...(request ? { request } : {}),
      ...(signal ? { signal } : {}),
    })
  }
  if (account && usesDashboardReward(account))
    request = dashboardStatusRequest(account, request)
  const startedDay = formatLocalDayKey()
  const readStatus =
    dayBoundaryGuardOwner === CHECK_IN_STATUS_DAY_GUARD_OWNERS.Caller
      ? fetchSingleNewApiCheckInStatus
      : fetchCheckedInTodayStatus
  const observation = await readStatus(
    account,
    undefined,
    undefined,
    true,
    signal,
    true,
    request,
  )
  const readObservedAt =
    observation &&
    "observedAt" in observation &&
    typeof observation.observedAt === "number"
      ? observation.observedAt
      : observedAt
  // A positive calendar can skip execution and persist as today's grant.
  // A manual check can also settle a pending claim with a negative answer.
  if (
    (verifyResult || observation?.checkedInToday === true) &&
    account &&
    typeof observation?.checkedInToday === "boolean" &&
    usesDashboardCookieAccount(account)
  ) {
    if (
      !(await confirmCalendarIdentity(
        account,
        {
          ...(request ?? createCheckInRequest(account)),
          abortSignal: signal ?? request?.abortSignal,
        },
        readObservedAt,
      ))
    )
      return undefined
  }
  // Preserve caller probe metadata unless a rollover required a new day's read.
  const status = toNewApiMethodStatus(
    observation,
    observation && startedDay !== formatLocalDayKey(new Date(readObservedAt))
      ? readObservedAt
      : observedAt,
  )
  if (
    status?.outcome === CHECK_IN_METHOD_STATUS_OUTCOMES.Known &&
    account &&
    usesDashboardReward(account)
  )
    remember?.({ status, rule: observation?.rule })
  return status
}

/** Classifies legacy permission envelopes without treating them as support evidence. */
function classifyStatusError(error: unknown) {
  if (error instanceof NewApiSessionIdentityError)
    return error.kind === NEW_API_SESSION_IDENTITY_ERRORS.Mismatch
      ? CHECK_IN_METHOD_UNKNOWN_REASON_CODES.IdentityMismatch
      : CHECK_IN_METHOD_UNKNOWN_REASON_CODES.AuthenticationRequired
  // New API's auth middleware uses AUTH_INSUFFICIENT_PRIVILEGE; older
  // deployments (including AgentRouter) return only the localized message.
  // https://github.com/QuantumNous/new-api/blob/2d8e50bf36e94200b809dfb39e73624ec48b1e23/middleware/auth.go
  if (
    error instanceof ApiError &&
    error.code === API_ERROR_CODES.BUSINESS_ERROR &&
    (error.statusCode === undefined || error.statusCode === 200) &&
    (error.upstreamCode === "AUTH_INSUFFICIENT_PRIVILEGE" ||
      error.message.trim() === "无权进行此操作，权限不足" ||
      error.message.trim() === "Permission denied. Insufficient privileges.")
  ) {
    return CHECK_IN_METHOD_UNKNOWN_REASON_CODES.PermissionDenied
  }
  return getCheckInMethodUnknownReason(error)
}

/** Registration identifies the deployment. Only execution may open a login tab. */
function detectNewApiMethod(
  input: AutoCheckinProviderReadContext,
  readStatus: typeof getStatus,
) {
  if (
    input.account &&
    usesDashboardTokenAccount(input.account) &&
    resolveCheckInLogin(input.account)
  )
    return Promise.resolve(createCompatibilityCheckInDetection())
  return detectWithStatusReadback(input, readStatus, classifyStatusError)
}

/** Bind the final observation to the same session that owned submission. */
async function executeNewApi(
  siteAccount: SiteAccount,
  context: AutoCheckinProviderContext,
  proof?: XmiaomCalendarProof,
) {
  const outcome = await checkinNewApi(siteAccount, context, proof)
  // Dashboard readback belongs to the verified session. The generic
  // reconciler cannot bind an additional calendar read to that identity.
  const result =
    usesDashboardReward(siteAccount) || resolveCheckInLogin(siteAccount)
      ? completeSessionCheckIn(siteAccount, outcome)
      : outcome
  if (
    usesDashboardTokenAccount(siteAccount) &&
    result.reasonCode === AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED &&
    result.messageKey !== CHECK_IN_RESULT_MESSAGE_KEYS.DailyLoginRequired
  )
    return {
      ...result,
      messageKey:
        AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.dashboardSessionRequired,
    }
  return result
}

// An existing New API selection and the dedicated method can refer to the
// same dashboard. Only a single account's passive round shares this probe.
const dashboardProbes = new WeakMap<
  NonNullable<AutoCheckinProviderReadContext["discoveryReads"]>,
  ReturnType<typeof detectNewApiMethod>
>()

/** Reuse the dashboard observation only within this discovery round. */
function detectDailyMethod(input: AutoCheckinProviderReadContext) {
  const round = input.discoveryReads
  if (!round || !input.account || !usesDashboardReward(input.account))
    return detectNewApiMethod(input, getStatus)
  const pending = dashboardProbes.get(round)
  if (pending) return pending
  const probe = detectNewApiMethod(input, getStatus)
  dashboardProbes.set(round, probe)
  return probe
}

/** Shared monthly calendar and claim lifecycle for the two provider registrations. */
export const newApiDailyOperations = {
  requiresAuthoritativeStatusBeforeMutation: true,
  revalidateDisabledStatusOnRun: isStellaisleCheckIn,
  ownsStatusAdmission: (account: SiteAccount) =>
    !isStellaisleCheckIn(account) && Boolean(resolveCheckInLogin(account)),
  classifyStatusError,
  getReadiness,
  getStatus,
  detect: detectDailyMethod,
  checkIn: (account, context) => executeNewApi(account as SiteAccount, context),
} satisfies AutoCheckinProvider

/** Keep the registration bound even when callers retain the attempt factory. */
export function createDailyExecution(
  provider: AutoCheckinProvider,
  context: AutoCheckinProviderContext,
): ReturnType<NonNullable<AutoCheckinProvider["forExecution"]>> {
  let proof: XmiaomCalendarProof | undefined
  let dashboardAccount: SiteAccount | undefined
  let accessFailureMessageKey: CheckInReadinessMessageKey | undefined
  const readStatus: typeof getStatus = (input) => {
    dashboardAccount =
      input.account && usesDashboardReward(input.account)
        ? input.account
        : undefined
    accessFailureMessageKey = undefined
    proof = undefined
    const bound = {
      ...input,
      request: input.request
        ? bindApiTransportRequest(
            {
              ...input.request,
              tempWindowRequestSource: context.tempWindowRequestSource,
              protectionBypassExecution: context.protectionBypassExecution,
            },
            API_DIRECT_REQUEST_REASONS.CallerManaged,
          )
        : input.account && !usesDashboardTokenAccount(input.account)
          ? createCheckInRequest(
              input.account,
              context.tempWindowRequestSource,
              context.protectionBypassExecution,
            )
          : undefined,
    }
    if (!dashboardAccount) return (provider.getStatus ?? getStatus)(bound)
    return getStatus(bound, (next) => {
      proof = next
    }).catch((error: unknown) => {
      if (
        input.account &&
        usesDashboardTokenAccount(input.account) &&
        (error instanceof NewApiSessionIdentityError ||
          isAuthenticationRequiredError(error))
      ) {
        accessFailureMessageKey =
          AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.dashboardSessionRequired
      }
      throw error
    })
  }
  return {
    get accessFailureMessageKey() {
      return accessFailureMessageKey
    },
    getStatus: readStatus,
    getAuthenticatedStatus: readStatus,
    detect: (input) => detectNewApiMethod(input, readStatus),
    async checkIn(account, execution) {
      // The caller reloads the account after status admission.
      if (
        dashboardAccount &&
        (!("site_type" in account) ||
          !usesDashboardReward(account) ||
          !sameCheckInCredentials(dashboardAccount, account))
      )
        return {
          status: CHECKIN_RESULT_STATUS.SKIPPED,
          reasonCode: AUTO_CHECKIN_SKIP_REASON.ACCOUNT_UNAVAILABLE,
        }
      return dashboardAccount
        ? executeNewApi(account as SiteAccount, execution, proof)
        : provider.checkIn(account, execution)
    },
  }
}

export const newApiProvider: AutoCheckinProvider = {
  ...newApiDailyOperations,
  forExecution: (context) => createDailyExecution(newApiProvider, context),
  supportsRouteOverride: true,
  resolveRoutePath: resolveCheckInEndpoint,
  probeRouteOverride: ({ account, path, signal }) =>
    probeCheckInRoute({
      account,
      path,
      ...(signal ? { signal } : {}),
      observedAt: Date.now(),
    }),
}

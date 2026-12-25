import {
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
import type {
  NewApiCheckInRecord,
  NewApiCheckInResponse,
} from "~/services/apiService/newApiFamily/checkInDto"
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
} from "~/services/checkin/autoCheckin/providers/contracts"
import { detectWithStatusReadback } from "~/services/checkin/autoCheckin/providers/detection"
import { resolveNativePageCheckinResult } from "~/services/checkin/autoCheckin/providers/newApiNativePage"
import {
  createCheckInRequest,
  fetchCheckedInTodayStatus,
  fetchSingleNewApiCheckInStatus,
  getProviderErrorMessage,
  isCheckInDisabled,
  NEW_API_AWARD_SOURCES,
  probeCheckInRoute,
  readNewApiAwards,
  resolveCheckInEndpoint,
  resolveCheckInUrl,
  resolveNewApiCheckInReadback,
  resolveStandardCheckinResult,
  toNewApiMethodStatus,
  withNewApiStatusConfirmation,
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
  getEffectiveAuthType,
  isAlreadyCheckedMessage,
  isPermissionFailureMessage,
  matchTerminalFailureReason,
  normalizeCheckinMessage,
  resolveProviderErrorResult,
} from "~/services/checkin/autoCheckin/providers/shared"
import type { AutoCheckinProviderOutcome } from "~/services/checkin/autoCheckin/providers/types"
import { isCheckInObservationCurrent } from "~/services/checkin/statusObservation"
import type { ProtectionBypassExecution } from "~/services/protectionBypass/contracts"
import type { SiteAccount } from "~/types"
import { AuthTypeEnum } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
  type AutoCheckinSkipReason,
} from "~/types/autoCheckin"
import type { TempWindowRequestSource } from "~/types/tempWindowFetch"
import { normalizeTempWindowRequestSource } from "~/utils/browser/tempWindowRequestSource"
import { formatLocalDayKey } from "~/utils/core/dayKey"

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
 * Detect rate-limit failures where retrying through a page would add noise.
 */
function isRateLimitedMessage(message: string): boolean {
  const normalized = message.toLowerCase()
  return (
    normalized.includes("429") ||
    normalized.includes("rate limit") ||
    normalized.includes("too many requests") ||
    normalized.includes("throttle") ||
    message.includes("频率") ||
    message.includes("限流") ||
    message.includes("请求过于频繁")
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
): Promise<NewApiCheckInResponse> {
  return await newApiFamilyRequests.envelope<NewApiCheckInRecord>(
    createCheckInRequest(
      account,
      tempWindowRequestSource,
      protectionBypassExecution,
      observer,
    ),
    {
      endpoint: resolveCheckInEndpoint(account),
      ...(browserSessionFallback ? { browserSessionFallback } : {}),
      options: {
        method: "POST",
        body: "{}",
      },
    },
  )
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

type DailyStatus = Awaited<ReturnType<typeof fetchCheckedInTodayStatus>>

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
  const dailyClaim =
    resolveCheckInEndpoint(account) === AUTO_CHECKIN_USER_CHECKIN_ENDPOINT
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
  // The canonical endpoint enforces one reward per account and day.
  const beforeMutationReplay = async () => {
    let sameToken = true
    const stillAdmitted = await context.beforeRecoveredMutation?.((latest) => {
      sameToken =
        getEffectiveAuthType(latest) === getEffectiveAuthType(account) &&
        latest.account_info.access_token === account.account_info.access_token
    })
    const accountCurrent = stillAdmitted !== false && sameToken
    // The browser can finish verification after the day we checked has ended.
    if (accountCurrent && replayExpired()) {
      directClaimResult = createUnconfirmedCheckInResult(account)
    }
    if (!accountCurrent || directClaimResult)
      throw new ApiError(
        "The saved check-in request is no longer current",
        undefined,
        AUTO_CHECKIN_USER_CHECKIN_ENDPOINT,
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

/** Only the website can verify the user and submit this claim. */
async function handOffStellaisleCheckIn(
  account: SiteAccount,
  proof: AutoCheckinProviderContext["statusProof"],
): Promise<CheckinResult> {
  if (!proof?.requiresManualVerification)
    return {
      status: CHECKIN_RESULT_STATUS.SKIPPED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE,
    }
  return withCheckInConfirmation(
    account,
    {
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
      messageKey:
        AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.checkinVerificationRequired,
      messageParams: {
        checkInUrl: (await resolveCheckInUrl(account)) ?? account.site_url,
      },
    },
    // Nothing was submitted. A later positive read belongs to the website,
    // and can only establish "already checked" on the next run.
    { kind: CHECK_IN_CONFIRMATION_KINDS.NotRequired },
  )
}

/** Route deployment-specific check-ins before attempting the generic claim. */
async function checkinNewApi(
  account: SiteAccount,
  context: AutoCheckinProviderContext,
): Promise<CheckinResult> {
  if (isQulinkCheckInAccount(account))
    return performQulinkCheckIn(account, context)
  if (isStellaisleCheckIn(account))
    return handOffStellaisleCheckIn(account, context.statusProof)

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
  const configuredLogin = Boolean(resolveAccountLogin(account))
  const recovery = createDailyClaimRecovery(
    account,
    context,
    configuredLogin,
    readStatus,
  )
  const nativeFallback = (responseMessage: string) =>
    resolveNativePageCheckinResult({
      account,
      responseMessage,
      tempWindowRequestSource,
      protectionBypassExecution: context.protectionBypassExecution,
      mutationLifecycle: context.mutationLifecycle,
      beforeRecoveredMutation: context.beforeRecoveredMutation,
    })
  if (configuredLogin) {
    // This provider owns status admission when it can prepare a login session.
    try {
      const status = await readStatus(true)
      if (status?.checkedInToday === true)
        return withNewApiStatusConfirmation(
          account,
          {
            status: CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
            awards: readNewApiAwards(
              account,
              status.todayRecord,
              NEW_API_AWARD_SOURCES.Status,
            ),
          },
          status,
        )
      if (status?.enabled === false)
        return {
          status: CHECKIN_RESULT_STATUS.FAILED,
          reasonCode: AUTO_CHECKIN_SKIP_REASON.METHOD_DISABLED,
        }
      if (status?.checkedInToday !== false || status.enabled !== true)
        return nativeFallback("")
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
  try {
    const checkinResponse = await performCheckin(
      account,
      tempWindowRequestSource,
      context.protectionBypassExecution,
      recovery.observer,
      recovery.browserSessionFallback,
    )
    const responseMessage = normalizeCheckinMessage(checkinResponse.message)
    let statusAfterFailure: DailyStatus

    if (!checkinResponse.success) {
      statusAfterFailure = await readStatus()
      if (recovery.replayExpired())
        return createUnconfirmedCheckInResult(account)
      if (statusAfterFailure?.enabled === false) {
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
    if (!recovery.retried && !checkinResponse.success) {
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
          beforeFetchDispatch: context.beforeRecoveredMutation
            ? recovery.browserSessionFallback?.beforeMutationReplay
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
      const status = needsReadback ? await readStatus() : undefined
      if (needsReadback) {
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

/**
 * Exported provider implementation for `site_type = new-api`.
 */
const getStatus: NonNullable<AutoCheckinProvider["getStatus"]> = async ({
  account,
  request,
  observedAt,
  signal,
  dayBoundaryGuardOwner,
}) => {
  if (account && isQulinkCheckInAccount(account)) {
    return getQulinkCheckInStatus({
      account,
      observedAt,
      ...(request ? { request } : {}),
      ...(signal ? { signal } : {}),
    })
  }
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
  // Preserve caller probe metadata unless a rollover required a new day's read.
  return toNewApiMethodStatus(
    observation,
    observation && startedDay !== formatLocalDayKey(new Date(readObservedAt))
      ? readObservedAt
      : observedAt,
  )
}

/** Classifies legacy permission envelopes without treating them as support evidence. */
function classifyStatusError(error: unknown) {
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

export const newApiProvider: AutoCheckinProvider = {
  requiresAuthoritativeStatusBeforeMutation: true,
  revalidateDisabledStatusOnRun: isStellaisleCheckIn,
  ownsStatusAdmission: (account) =>
    !isStellaisleCheckIn(account) && Boolean(resolveAccountLogin(account)),
  supportsRouteOverride: true,
  canonicalRoutePath: AUTO_CHECKIN_USER_CHECKIN_ENDPOINT,
  probeRouteOverride: ({ account, path, signal }) =>
    probeCheckInRoute({
      account,
      path,
      ...(signal ? { signal } : {}),
      observedAt: Date.now(),
    }),
  classifyStatusError,
  getReadiness,
  detect: (context) =>
    detectWithStatusReadback(context, getStatus, classifyStatusError),
  getStatus,
  forExecution(context) {
    const readStatus: typeof getStatus = (input) =>
      (newApiProvider.getStatus ?? getStatus)({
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
          : input.account &&
            createCheckInRequest(
              input.account,
              context.tempWindowRequestSource,
              context.protectionBypassExecution,
            ),
      })
    return {
      getStatus: readStatus,
      getAuthenticatedStatus: readStatus,
      detect: (input) =>
        detectWithStatusReadback(input, readStatus, classifyStatusError),
      checkIn: newApiProvider.checkIn,
    }
  },
  async checkIn(account, context) {
    const siteAccount = account as SiteAccount
    const outcome = await checkinNewApi(siteAccount, context)
    return resolveAccountLogin(siteAccount)
      ? completeSessionCheckIn(siteAccount, outcome)
      : outcome
  },
}

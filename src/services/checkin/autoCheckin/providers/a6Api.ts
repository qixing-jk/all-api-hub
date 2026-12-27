import {
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_TODAY_STATUSES,
  CHECK_IN_METHOD_UNKNOWN_REASON_CODES,
  CHECK_IN_PROVIDER_READINESS_REASONS,
  CHECK_IN_VERIFICATION_COOLDOWN_UNITS,
} from "~/constants/checkIn"
import { createAccountApiRequestFromStoredAccount } from "~/services/accounts/utils/apiServiceRequest"
import {
  resolveAccountSiteRouteUrl,
  SITE_ROUTE_KINDS,
} from "~/services/accounts/utils/siteRouteResolver"
import { isA6ApiBaseUrl } from "~/services/accountSiteDefinitions/deployments"
import {
  A6API_FREE_TOKEN_CHECK_IN_PAGE,
  A6API_ORIGIN,
} from "~/services/accountSiteDefinitions/identifiers"
import {
  fetchA6ApiFreeTokenCaptcha,
  fetchA6ApiFreeTokenStatus,
  solveA6ApiFreeTokenCaptcha,
  submitA6ApiFreeTokenCheckin,
} from "~/services/apiService/newApiFamily/variants/a6apiFreeTokenCheckIn"
import {
  A6API_FREE_TOKEN_CODES as CODES,
  A6API_FREE_TOKEN_RESET_TIME_ZONE as RESET_TIME_ZONE,
  toA6ApiMethodStatus,
  type A6ApiFreeTokenCheckinPayload,
  type A6ApiFreeTokenStatusData,
} from "~/services/apiService/newApiFamily/variants/a6apiFreeTokenConfig"
import { composeAbortSignals } from "~/services/apiTransport/abortableTask"
import { ApiError } from "~/services/apiTransport/errors"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import {
  CHECK_IN_CONFIRMATION_KINDS,
  withCheckInConfirmation,
} from "~/services/checkin/autoCheckin/confirmation"
import { getCheckInMethodUnknownReason } from "~/services/checkin/autoCheckin/errors"
import {
  getCheckInDayDispatchDeadline,
  isCheckInObservationCurrent,
  readDayStableCheckInObservation,
} from "~/services/checkin/statusObservation"
import { AuthTypeEnum, type SiteAccount } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
  getAutoCheckinSkipReasonTranslationKey,
} from "~/types/autoCheckin"
import type { CheckInMethodStatus } from "~/types/checkIn"
import { sleep } from "~/utils/core/async"
import { getDayKeyFromUnixSeconds } from "~/utils/core/dayKey"
import { isRecord } from "~/utils/core/object"

import { createAccountCheckInRequest } from "./accountRequest"
import type {
  AutoCheckinProvider,
  AutoCheckinProviderContext,
} from "./contracts"
import { detectWithStatusReadback } from "./detection"
import {
  AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS,
  createTerminalFailureResult,
  getEffectiveAuthType,
  resolveProviderErrorResult,
} from "./shared"
import type { AutoCheckinProviderOutcome } from "./types"

const MAX_CAPTCHA_ATTEMPTS = 2
const A6API_CAPTCHA_RETRY_DELAY_MS = 900
const A6API_PAGE_URL = A6API_ORIGIN + A6API_FREE_TOKEN_CHECK_IN_PAGE

/** Classify status errors, including explicit user-id header refusals. */
function classifyStatusError(error: unknown) {
  if (error instanceof ApiError && error.upstreamCode === CODES.MissingUserId) {
    return CHECK_IN_METHOD_UNKNOWN_REASON_CODES.AuthenticationRequired
  }
  return getCheckInMethodUnknownReason(error)
}

/** Require the verified origin, account id, and saved access token. */
function getReadiness(account: SiteAccount) {
  if (!account.account_info?.id) {
    return {
      ready: false,
      reason: CHECK_IN_PROVIDER_READINESS_REASONS.AccountDataMissing,
    } as const
  }
  if (!isA6ApiBaseUrl(account.site_url)) {
    return {
      ready: false,
      reason: CHECK_IN_PROVIDER_READINESS_REASONS.CredentialsMissing,
    } as const
  }
  const authType = getEffectiveAuthType(account)
  return authType === AuthTypeEnum.AccessToken &&
    account.account_info.access_token?.trim()
    ? ({ ready: true } as const)
    : ({
        ready: false,
        reason: CHECK_IN_PROVIDER_READINESS_REASONS.CredentialsMissing,
      } as const)
}

/** Build a read-only request for the restored account, never attaching mutation evidence. */
function createReadRequest(
  account: SiteAccount,
  context: Pick<
    AutoCheckinProviderContext,
    "tempWindowRequestSource" | "protectionBypassExecution"
  >,
): ApiServiceRequest {
  return {
    ...createAccountCheckInRequest(account, context),
    observer: undefined,
  }
}

/** Read and map a fresh day-stable status observation. */
async function readStatusData(request: ApiServiceRequest): Promise<{
  status: CheckInMethodStatus
  data: A6ApiFreeTokenStatusData
  siteDay?: string
}> {
  const stable = await readDayStableCheckInObservation(
    () => fetchA6ApiFreeTokenStatus(request),
    RESET_TIME_ZONE,
  )
  const siteDay =
    stable &&
    getDayKeyFromUnixSeconds(stable.observedAt / 1000, RESET_TIME_ZONE)
  if (
    !stable ||
    (stable.observation.today && stable.observation.today !== siteDay)
  ) {
    return {
      status: {
        outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Unknown,
        reason: CHECK_IN_METHOD_UNKNOWN_REASON_CODES.InvalidResponse,
        attemptedAt: Date.now(),
      },
      data: {
        enabled: false,
        checkedInToday: false,
      },
    }
  }
  return {
    status: toA6ApiMethodStatus(stable.observation, stable.observedAt),
    data: stable.observation,
    siteDay,
  }
}

/** Build a passive status request without mutation evidence. */
function createStatusReadRequest(context: {
  request?: ApiServiceRequest
  account?: SiteAccount
}): ApiServiceRequest | undefined {
  const source =
    context.request ??
    (context.account
      ? createAccountApiRequestFromStoredAccount(context.account).request
      : undefined)
  if (!source) return undefined
  if (
    !isA6ApiBaseUrl(source.baseUrl) ||
    !source.auth.userId ||
    source.auth.authType !== AuthTypeEnum.AccessToken ||
    !source.auth.accessToken?.trim()
  )
    return undefined
  if (
    context.account &&
    (String(source.auth.userId) !== String(context.account.account_info.id) ||
      new URL(source.baseUrl).origin !==
        new URL(context.account.site_url).origin)
  )
    return undefined
  return { ...source, observer: undefined }
}

const getStatus: NonNullable<AutoCheckinProvider["getStatus"]> = async (
  context,
) => {
  if (
    !context.request &&
    context.account &&
    !getReadiness(context.account).ready
  )
    return undefined
  const request = createStatusReadRequest(context)
  if (!request || context.signal?.aborted || request.abortSignal?.aborted)
    return undefined
  const composed = composeAbortSignals([context.signal, request.abortSignal])
  try {
    const scoped = {
      ...request,
      ...(composed.signal ? { abortSignal: composed.signal } : {}),
    }
    return (await readStatusData(scoped)).status
  } catch (error) {
    return {
      outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Unknown,
      reason: classifyStatusError(error),
      attemptedAt: context.observedAt,
    }
  } finally {
    composed.dispose()
  }
}

/** Return the confirmed already-checked outcome for today. */
function alreadyChecked(
  account: SiteAccount,
  status: CheckInMethodStatus,
  rawMessage?: string,
): AutoCheckinProviderOutcome {
  return withCheckInConfirmation(
    account,
    {
      status: CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
      messageKey:
        AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.alreadyCheckedToday,
      rawMessage: rawMessage || undefined,
    },
    {
      kind: CHECK_IN_CONFIRMATION_KINDS.Observed,
      status,
    },
  )
}

/** Both site responses require waiting before another verification. */
function isVerificationLimited(code?: string) {
  return code === CODES.CaptchaLocked || code === CODES.CaptchaTooFrequent
}

/** Send the user to the site check-in page when automatic solving cannot proceed. */
async function manualVerificationFallback(
  account: SiteAccount,
  rawMessage?: string,
  code?: string,
): Promise<AutoCheckinProviderOutcome> {
  let checkInUrl: string
  try {
    checkInUrl =
      (await resolveAccountSiteRouteUrl(
        {
          baseUrl: account.site_url,
          siteType: account.site_type,
          checkIn: account.checkIn,
        },
        SITE_ROUTE_KINDS.CheckIn,
      )) ?? A6API_PAGE_URL
  } catch {
    checkInUrl = A6API_PAGE_URL
  }
  const limited = isVerificationLimited(code)
  // Only interpolate the site's numeric retry hint, never arbitrary server text.
  const delay = rawMessage?.match(/(?:请|等待)\s*(\d+)\s*(分钟|秒)后/)
  const cooldown = delay
    ? {
        cooldown: delay[1],
        cooldownUnit:
          delay[2] === "分钟"
            ? CHECK_IN_VERIFICATION_COOLDOWN_UNITS.Minute
            : CHECK_IN_VERIFICATION_COOLDOWN_UNITS.Second,
      }
    : { cooldown: "" }
  return {
    status: CHECKIN_RESULT_STATUS.FAILED,
    reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
    messageKey: limited
      ? AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.checkinVerificationLimited
      : AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.checkinVerificationRequired,
    messageParams: limited ? { checkInUrl, ...cooldown } : { checkInUrl },
    rawMessage: rawMessage || undefined,
  }
}

/** Return the terminal disabled outcome. */
function methodDisabledResult(rawMessage?: string): AutoCheckinProviderOutcome {
  return {
    status: CHECKIN_RESULT_STATUS.FAILED,
    reasonCode: AUTO_CHECKIN_SKIP_REASON.METHOD_DISABLED,
    messageKey: getAutoCheckinSkipReasonTranslationKey(
      AUTO_CHECKIN_SKIP_REASON.METHOD_DISABLED,
    ),
    rawMessage: rawMessage || undefined,
  }
}

/** Return a raw uncertain outcome so the executor can confirm by readback. */
function unconfirmedResult(): AutoCheckinProviderOutcome {
  return {
    status: CHECKIN_RESULT_STATUS.UNCERTAIN,
    reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED,
    messageKey: getAutoCheckinSkipReasonTranslationKey(
      AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED,
    ),
  }
}

/** Return the status-unavailable outcome before mutation. */
function statusUnavailableResult(): AutoCheckinProviderOutcome {
  return {
    status: CHECKIN_RESULT_STATUS.FAILED,
    reasonCode: AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE,
    messageKey: getAutoCheckinSkipReasonTranslationKey(
      AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE,
    ),
  }
}

/** Return the skip outcome when automatic check-in intent changes before dispatch. */
function autoCheckinDisabledResult(): AutoCheckinProviderOutcome {
  return {
    status: CHECKIN_RESULT_STATUS.SKIPPED,
    reasonCode: AUTO_CHECKIN_SKIP_REASON.AUTO_CHECKIN_DISABLED,
    messageKey: getAutoCheckinSkipReasonTranslationKey(
      AUTO_CHECKIN_SKIP_REASON.AUTO_CHECKIN_DISABLED,
    ),
  }
}

/** Extract the upstream code from thrown errors without relying on one shape. */
function claimErrorCode(error: unknown): string | undefined {
  if (error instanceof ApiError) return error.upstreamCode
  if (isRecord(error) && typeof error.upstreamCode === "string")
    return error.upstreamCode
  return undefined
}

/** Map a thrown mutation/read error using dispatch evidence. */
function mapMutationError(
  error: unknown,
  dispatched: boolean,
): AutoCheckinProviderOutcome {
  if (error instanceof ApiError) {
    if (error.statusCode === 401 || error.statusCode === 403)
      return createTerminalFailureResult({
        reasonCode:
          error.statusCode === 401
            ? AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED
            : AUTO_CHECKIN_SKIP_REASON.PERMISSION_DENIED,
        rawMessage: error.message,
      })
    if (error.statusCode === 404 || error.statusCode === 405)
      return {
        status: CHECKIN_RESULT_STATUS.FAILED,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.ENDPOINT_UNAVAILABLE,
        messageKey:
          AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.endpointNotSupported,
        rawMessage: error.message || undefined,
      }
  }
  const code = claimErrorCode(error)
  if (code === CODES.MissingUserId)
    return {
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED,
      messageKey: getAutoCheckinSkipReasonTranslationKey(
        AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED,
      ),
    }
  if (dispatched) return unconfirmedResult()
  return resolveProviderErrorResult({
    error,
    mutationDispatched: false,
  })
}

/** Apply the same eligibility rules to the admission proof and the final status read. */
function stopBeforeClaim(account: SiteAccount, status: CheckInMethodStatus) {
  if (status.outcome !== CHECK_IN_METHOD_STATUS_OUTCOMES.Known)
    return statusUnavailableResult()
  if (status.today === CHECK_IN_METHOD_TODAY_STATUSES.Checked)
    return alreadyChecked(account, status)
  if (status.availability === CHECK_IN_METHOD_AVAILABILITIES.Disabled)
    return methodDisabledResult()
  if (status.today !== CHECK_IN_METHOD_TODAY_STATUSES.NotChecked)
    return statusUnavailableResult()
  return undefined
}

/** Only a checked status from the admitted day can confirm either receipt. */
async function confirmReceipt({
  account,
  readRequest,
  siteDay,
  dispatchDeadlineAt,
  success,
  rawMessage,
  data,
}: {
  account: SiteAccount
  readRequest: ApiServiceRequest
  siteDay: string
  dispatchDeadlineAt: number
  success: boolean
  rawMessage?: string
  data?: unknown
}): Promise<AutoCheckinProviderOutcome> {
  const readback = await readStatusData(readRequest).catch(() => undefined)
  if (readback?.status.outcome !== CHECK_IN_METHOD_STATUS_OUTCOMES.Known)
    return unconfirmedResult()
  const readbackStatus = readback.status
  // Keep the new day's status for persistence without settling the previous claim.
  if (readback.siteDay !== siteDay)
    return withCheckInConfirmation(account, unconfirmedResult(), {
      kind: CHECK_IN_CONFIRMATION_KINDS.Observed,
      status: readbackStatus,
    })
  if (
    readbackStatus.today !== CHECK_IN_METHOD_TODAY_STATUSES.Checked ||
    Date.now() >= dispatchDeadlineAt
  )
    return unconfirmedResult()
  if (!success) return alreadyChecked(account, readbackStatus, rawMessage)
  // Issued Free Tokens quota has no verified conversion to wallet credit.
  return withCheckInConfirmation(
    account,
    {
      status: CHECKIN_RESULT_STATUS.SUCCESS,
      messageKey: AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.checkinSuccessful,
      rawMessage,
      data,
    },
    {
      kind: CHECK_IN_CONFIRMATION_KINDS.Observed,
      status: readbackStatus,
    },
  )
}

/** Execute the automatic daily claim with bounded slider solving and readback. */
async function checkInWithAutoCaptcha(
  account: SiteAccount,
  context: AutoCheckinProviderContext,
): Promise<AutoCheckinProviderOutcome> {
  const readRequest = createReadRequest(account, context)
  let status: CheckInMethodStatus | undefined = context.statusProof
  if (
    !status ||
    status.outcome !== CHECK_IN_METHOD_STATUS_OUTCOMES.Known ||
    !("observedAt" in status.evidence) ||
    !isCheckInObservationCurrent(status.evidence.observedAt, RESET_TIME_ZONE)
  ) {
    const current = await readStatusData(readRequest)
    status = current.status
  }
  const admissionStop = stopBeforeClaim(account, status)
  if (admissionStop) return admissionStop

  const fresh = await readStatusData(readRequest)
  const freshStop = stopBeforeClaim(account, fresh.status)
  if (freshStop) return freshStop

  const siteDay = fresh.siteDay
  if (!siteDay) return statusUnavailableResult()
  const dispatchDeadlineAt = getCheckInDayDispatchDeadline(
    siteDay,
    RESET_TIME_ZONE,
    Date.now(),
  )
  const lifecycle = context.mutationLifecycle
  let reserved = false
  let lastRawMessage: string | undefined
  let captchaRequired = fresh.data.captchaRequired === true

  for (let attempt = 1; attempt <= MAX_CAPTCHA_ATTEMPTS; attempt++) {
    if (attempt > 1) {
      await sleep(A6API_CAPTCHA_RETRY_DELAY_MS)
    }
    if (Date.now() >= dispatchDeadlineAt) return statusUnavailableResult()
    let payload: A6ApiFreeTokenCheckinPayload | undefined
    if (captchaRequired) {
      let challenge
      try {
        challenge = await fetchA6ApiFreeTokenCaptcha(readRequest)
      } catch (error) {
        const code = claimErrorCode(error)
        if (isVerificationLimited(code) || code === CODES.CaptchaExpired) {
          return manualVerificationFallback(
            account,
            error instanceof Error ? error.message : undefined,
            code,
          )
        }
        return mapMutationError(error, false)
      }
      let solution
      try {
        solution = await solveA6ApiFreeTokenCaptcha(challenge)
      } catch (error) {
        return manualVerificationFallback(
          account,
          error instanceof Error ? error.message : undefined,
        )
      }
      if (!solution) {
        if (attempt < MAX_CAPTCHA_ATTEMPTS) continue
        return manualVerificationFallback(account)
      }
      payload = {
        captchaId: challenge.captchaId,
        captchaX: solution.captchaX,
        captchaTrack: solution.captchaTrack,
      }
    }

    let mutation: { startedAt: number; resetTimeZone: string } | undefined
    if (!reserved) {
      const startedAt = Date.now()
      if (startedAt >= dispatchDeadlineAt) return statusUnavailableResult()
      mutation = { startedAt, resetTimeZone: RESET_TIME_ZONE }
      try {
        await lifecycle?.reserveClaim?.({ ...mutation, siteDay })
      } catch {
        return unconfirmedResult()
      }
    }
    if (
      context.beforeRecoveredMutation &&
      !(await context.beforeRecoveredMutation())
    ) {
      return autoCheckinDisabledResult()
    }

    if (mutation) {
      reserved = true
      if (lifecycle) {
        lifecycle.admittedMutation = mutation
        lifecycle.admittedSiteDay = siteDay
      }
    }

    if (Date.now() >= dispatchDeadlineAt) return statusUnavailableResult()
    let intentChanged = false
    const mutationRequest = {
      ...createAccountCheckInRequest(account, context),
      observer: lifecycle,
      // The reservation and earlier check can wait behind the origin queue.
      beforeDispatch: async () => {
        if (
          context.beforeRecoveredMutation &&
          !(await context.beforeRecoveredMutation())
        ) {
          intentChanged = true
          throw new Error("a6api_checkin_intent_changed")
        }
      },
    }
    let response
    try {
      response = await submitA6ApiFreeTokenCheckin(
        mutationRequest,
        payload ?? { captchaId: "", captchaX: 0, captchaTrack: [] },
        dispatchDeadlineAt,
      )
    } catch (error) {
      if (intentChanged) return autoCheckinDisabledResult()
      return mapMutationError(
        error,
        context.mutationLifecycle?.dispatched ?? true,
      )
    }
    if (!isRecord(response) || typeof response.success !== "boolean")
      return unconfirmedResult()
    lastRawMessage =
      typeof response.message === "string" && response.message.trim()
        ? response.message.trim()
        : undefined
    const code = response.code
    if (response.success || code === CODES.AlreadyChecked) {
      return confirmReceipt({
        account,
        readRequest,
        siteDay,
        dispatchDeadlineAt,
        success: response.success,
        rawMessage: lastRawMessage,
        data: response.data,
      })
    }

    if (code === CODES.MissingUserId)
      return {
        status: CHECKIN_RESULT_STATUS.FAILED,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED,
        messageKey: getAutoCheckinSkipReasonTranslationKey(
          AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED,
        ),
        rawMessage: lastRawMessage,
        data: response.data,
      }
    if (code === CODES.Disabled) return methodDisabledResult(lastRawMessage)
    if (
      code === CODES.CaptchaRequired ||
      code === CODES.CaptchaInvalid ||
      code === CODES.CaptchaExpired
    ) {
      captchaRequired = true
      if (attempt < MAX_CAPTCHA_ATTEMPTS) continue
      return manualVerificationFallback(account, lastRawMessage)
    }
    if (isVerificationLimited(code))
      return manualVerificationFallback(account, lastRawMessage, code)
    if (code === CODES.CaptchaUnavailable || code === CODES.Failed)
      return {
        status: CHECKIN_RESULT_STATUS.FAILED,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.UPSTREAM_ERROR,
        messageKey: getAutoCheckinSkipReasonTranslationKey(
          AUTO_CHECKIN_SKIP_REASON.UPSTREAM_ERROR,
        ),
        rawMessage: lastRawMessage,
        data: response.data,
      }
    return {
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.UPSTREAM_REJECTED,
      rawMessage: lastRawMessage,
      messageKey: lastRawMessage
        ? undefined
        : AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.checkinFailed,
      data: response.data,
    }
  }
  return manualVerificationFallback(account, lastRawMessage)
}

export const a6ApiProvider: AutoCheckinProvider = {
  requiresAuthoritativeStatusBeforeMutation: true,
  requiresPositiveReadback: true,
  revalidateDisabledStatusOnRun: true,
  getReadiness,
  classifyStatusError,
  detect(context) {
    const baseUrl = context.account?.site_url ?? context.request?.baseUrl
    if (!isA6ApiBaseUrl(baseUrl)) {
      return Promise.resolve({
        outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Unsupported,
        evidence: {
          source: CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.Probe,
          observedAt: context.observedAt,
        },
      })
    }
    return detectWithStatusReadback(context, getStatus, classifyStatusError)
  },
  getStatus,
  async checkIn(account, context) {
    if (!("site_type" in account)) {
      return resolveProviderErrorResult({
        error: new Error("A6API account is required"),
      })
    }
    if (!getReadiness(account).ready) {
      return {
        status: CHECKIN_RESULT_STATUS.FAILED,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.CREDENTIALS_MISSING,
        messageKey: getAutoCheckinSkipReasonTranslationKey(
          AUTO_CHECKIN_SKIP_REASON.CREDENTIALS_MISSING,
        ),
      }
    }
    try {
      return await checkInWithAutoCaptcha(account, context)
    } catch (error) {
      return mapMutationError(
        error,
        context.mutationLifecycle?.dispatched === true,
      )
    }
  },
}

import {
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_TODAY_STATUSES,
} from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { TURNSTILE_DEFAULT_WAIT_TIMEOUT_MS } from "~/constants/turnstile"
import {
  ASSET_KINDS,
  AWARD_FULFILLMENT,
  AWARD_TARGETS,
} from "~/services/amounts/financialConstants"
import { normalizeSub2ApiAccessToken } from "~/services/apiService/sub2api/auth/authLifecycle"
import { resolveSub2ApiBrowserSession } from "~/services/apiService/sub2api/auth/browserSessionClient"
import { isSub2ApiCookieBearerRequest } from "~/services/apiService/sub2api/auth/cookieSession"
import {
  fetchLunaAiPointsStatus,
  LUNA_AI_CHECK_IN_ENDPOINT,
  parseLunaAiCheckInResponse,
  postLunaAiCheckIn,
} from "~/services/apiService/sub2api/checkin/lunaAiCheckIn"
import { LUNA_AI_CHECK_IN_PAGE_PATH } from "~/services/apiService/sub2api/checkin/lunaAiCheckInProtocol"
import type { Sub2ApiCheckInStatusAuth } from "~/services/apiService/sub2api/checkin/statusAuthentication"
import {
  executeSub2ApiCheckInWithRecovery,
  readSub2ApiCheckInAdmission,
  SUB2API_CHECK_IN_RECOVERY_REASONS,
  Sub2ApiCheckInRecoveryBlockedError,
} from "~/services/apiService/sub2api/checkin/unauthorizedRecovery"
import { buildCompatUserIdHeaders } from "~/services/apiTransport/compatHeaders"
import { ApiError } from "~/services/apiTransport/errors"
import { observeRemoteFetchLifecycle } from "~/services/apiTransport/remoteLifecycle"
import {
  API_DIRECT_REQUEST_REASONS,
  API_TRANSPORT_FETCH_CONTEXT_KINDS,
  type ApiServiceRequest,
  type ApiTransportFetchContext,
  type ApiTransportResponse,
} from "~/services/apiTransport/type"
import { accountAward } from "~/services/checkin/autoCheckin/awards"
import { normalizeCheckInPagePath } from "~/services/checkin/autoCheckin/configuration/nativePagePath"
import { withCheckInResponseConfirmation } from "~/services/checkin/autoCheckin/confirmation"
import {
  AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS,
  getEffectiveAuthType,
  manualVerificationMessageKey,
} from "~/services/checkin/autoCheckin/providers/shared"
import { isCheckInObservationCurrent } from "~/services/checkin/statusObservation"
import { AuthTypeEnum, type SiteAccount } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
} from "~/types/autoCheckin"
import {
  TEMP_WINDOW_TURNSTILE_STATUSES,
  type TempWindowTurnstileFetch,
} from "~/types/tempWindowFetch"
import { TURNSTILE_PRE_TRIGGER_KINDS } from "~/types/turnstile"
import { tempWindowTurnstileFetch } from "~/utils/browser/tempWindowFetch"
import { safeRandomUUID } from "~/utils/core/identifier"

import type {
  AutoCheckinProviderContext,
  AutoCheckinProviderReadContext,
} from "./contracts"
import {
  getBoundCheckInPageHandoff,
  withSub2ApiCheckInExecution,
} from "./sub2apiExecution"
import {
  createSub2ApiCheckInMutationRequest,
  createSub2ApiCheckInReadRequest,
  failedSub2ApiCheckIn,
  getSub2ApiCheckInReadiness,
  mapSub2ApiCheckInMutationError,
  toSub2ApiCheckInStatus,
} from "./sub2apiShared"
import type { AutoCheckinProviderOutcome } from "./types"
import { resolveVerificationContinuation } from "./verificationContinuationPreference"
import {
  assertVerificationFresh,
  sub2ApiVerificationFailure,
  verificationFailure,
  verifiedDelivery,
} from "./verifiedDelivery"

const readStatus = async (
  context: AutoCheckinProviderReadContext,
  auth?: Sub2ApiCheckInStatusAuth,
) => {
  const points = await fetchLunaAiPointsStatus(
    createSub2ApiCheckInReadRequest(context),
    auth,
  )
  return {
    ...toSub2ApiCheckInStatus(points, context.observedAt),
    // A missing flag is not proof that verification is disabled. An enabled
    // widget may resolve automatically, so don't label it manual-only.
    ...(points.turnstileEnabled === false
      ? { requiresManualVerification: false }
      : {}),
  }
}

/** Match the prepared credential against the current saved account before submission. */
async function assertAdmitted(
  request: ApiServiceRequest,
  context: AutoCheckinProviderContext,
) {
  let sameCredential = true
  const admitted = await context.beforeRecoveredMutation?.((latest) => {
    sameCredential =
      getEffectiveAuthType(latest) === request.auth.authType &&
      (request.auth.authType !== AuthTypeEnum.AccessToken ||
        normalizeSub2ApiAccessToken(latest.account_info.access_token) ===
          request.auth.accessToken)
  })
  if (admitted === false || !sameCredential) {
    throw new Sub2ApiCheckInRecoveryBlockedError(
      SUB2API_CHECK_IN_RECOVERY_REASONS.PreconditionFailed,
    )
  }
}

/** Keep the final day-stable points read outside the POST's site request slot. */
async function recheckPoints(
  request: ApiServiceRequest,
  context: AutoCheckinProviderContext,
  onAuthenticatedTransport: Sub2ApiCheckInStatusAuth["onAuthenticatedTransport"],
) {
  let requiresTurnstile = true
  const observedAt = await readSub2ApiCheckInAdmission(
    request,
    async (statusRequest) => {
      const points = await fetchLunaAiPointsStatus(statusRequest, {
        onAuthenticatedTransport,
      })
      requiresTurnstile = points.turnstileEnabled !== false
      return points
    },
    (reason, observation, cause) =>
      cause instanceof ApiError && cause.statusCode === 401
        ? cause
        : new Sub2ApiCheckInRecoveryBlockedError(reason, observation),
  )
  // The queue may outlive today's proof or the saved opt-in. Never nest a GET in the POST slot.
  const beforeDispatch = async () => {
    await assertAdmitted(request, context)
    if (!isCheckInObservationCurrent(observedAt))
      throw new Sub2ApiCheckInRecoveryBlockedError(
        SUB2API_CHECK_IN_RECOVERY_REASONS.StatusUnavailable,
      )
  }
  await beforeDispatch()
  return { requiresTurnstile, beforeDispatch }
}

/** Verification can outlive the saved account decision or today's points status. */
function submissionHooks(
  request: ApiServiceRequest,
  context: AutoCheckinProviderContext,
  onAuthenticatedTransport: Sub2ApiCheckInStatusAuth["onAuthenticatedTransport"],
) {
  if (!isSub2ApiCookieBearerRequest(request)) {
    return {
      withFetchDispatch: verifiedDelivery(
        request.baseUrl,
        async (requestScheduling) => {
          await assertAdmitted(request, context)
          const fresh = await recheckPoints(
            {
              ...request,
              requestScheduling,
              protectionBypassExecution: undefined,
              directRequestReason: API_DIRECT_REQUEST_REASONS.CallerManaged,
            },
            context,
            onAuthenticatedTransport,
          )
          return fresh.beforeDispatch
        },
        request.siteType,
      ),
    }
  }
  // The challenge page never receives the lease. Only the original document may submit.
  return {
    boundCheckIn: {
      request,
      beforeResume: () => assertAdmitted(request, context),
      async prepareDispatch(
        fetchContext: ApiTransportFetchContext,
        requestScheduling: NonNullable<ApiServiceRequest["requestScheduling"]>,
      ) {
        const fresh = await recheckPoints(
          { ...request, fetchContext, requestScheduling },
          context,
          onAuthenticatedTransport,
        )
        return fresh.beforeDispatch
      },
    },
  }
}

export const lunaAiProvider = withSub2ApiCheckInExecution({
  requiresAuthoritativeStatusBeforeMutation: true,
  getReadiness: getSub2ApiCheckInReadiness,
  getStatus: readStatus,
  async checkIn(account, context, attempt) {
    if (
      context.statusProof?.availability !==
        CHECK_IN_METHOD_AVAILABILITIES.Enabled ||
      context.statusProof.today !== CHECK_IN_METHOD_TODAY_STATUSES.NotChecked
    ) {
      return failedSub2ApiCheckIn(AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE)
    }
    const requiresTurnstile =
      context.statusProof.requiresManualVerification !== false
    const site = account as SiteAccount
    let checkInUrl: string
    try {
      checkInUrl = new URL(
        normalizeCheckInPagePath(site.checkIn.nativePagePath) ??
          LUNA_AI_CHECK_IN_PAGE_PATH,
        site.site_url,
      ).href
    } catch {
      return failedSub2ApiCheckIn(
        AUTO_CHECKIN_SKIP_REASON.CHECKIN_PAGE_UNAVAILABLE,
      )
    }
    const request =
      attempt?.request ?? createSub2ApiCheckInMutationRequest(site, context)
    const browserOwned = isSub2ApiCookieBearerRequest(request)
    const binding = request.fetchContext
    // Only a document-backed submission can honor an existing tab binding.
    const boundDocument =
      browserOwned &&
      binding?.kind === API_TRANSPORT_FETCH_CONTEXT_KINDS.CURRENT_TAB &&
      binding.browserSession &&
      !binding.incognito
    const handoff = boundDocument
      ? undefined
      : getBoundCheckInPageHandoff(request, checkInUrl)
    if (requiresTurnstile && handoff) return handoff
    let verificationUserId: string | undefined
    const withReconnectGuidance = async (
      result: AutoCheckinProviderOutcome,
    ) => {
      if (
        !verificationUserId ||
        result.status !== CHECKIN_RESULT_STATUS.FAILED ||
        context.mutationLifecycle?.dispatched
      )
        return result
      // The points page can rotate CSRF even when verification stops before
      // submission. Check for a usable session without renewing or retrying.
      const session = await resolveSub2ApiBrowserSession({
        baseUrl: request.baseUrl,
        expectedUserId: verificationUserId,
      }).catch(() => null)
      return session
        ? result
        : {
            ...result,
            messageParams: {
              ...result.messageParams,
              browserSessionReconnect: true,
            },
          }
    }
    try {
      const response = await executeSub2ApiCheckInWithRecovery(
        request,
        LUNA_AI_CHECK_IN_ENDPOINT,
        async (
          authenticatedRequest,
        ): Promise<
          | ApiTransportResponse<unknown>
          | { verification: TempWindowTurnstileFetch }
          | { handoff: AutoCheckinProviderOutcome }
        > => {
          if (!requiresTurnstile) {
            await assertAdmitted(authenticatedRequest, context)
            const fresh = await recheckPoints(
              authenticatedRequest,
              context,
              attempt?.onAuthenticatedTransport,
            )
            // Luna's native points page sends an empty string only when the widget is off.
            if (!fresh.requiresTurnstile)
              return postLunaAiCheckIn(
                authenticatedRequest,
                "",
                fresh.beforeDispatch,
              )
            if (handoff) return { handoff }
          }
          const requestId = safeRandomUUID(`luna-ai-checkin-${site.id}`)
          const lifecycle =
            !browserOwned && authenticatedRequest.observer
              ? observeRemoteFetchLifecycle(requestId, {
                  onDispatch: authenticatedRequest.observer.onDispatch,
                  onResponse: authenticatedRequest.observer.onResponse,
                })
              : undefined
          try {
            const authType =
              authenticatedRequest.auth?.authType ?? getEffectiveAuthType(site)
            const accessToken = authenticatedRequest.auth?.accessToken?.trim()
            const headers: Record<string, string> = {
              ...buildCompatUserIdHeaders(
                authenticatedRequest.auth?.userId ?? site.account_info?.id,
              ),
              ...(authenticatedRequest.requestHeaders ?? {}),
              "Content-Type": "application/json",
            }
            if (authType === AuthTypeEnum.AccessToken && accessToken) {
              headers.Authorization = `Bearer ${accessToken}`
            }
            const transport = authenticatedRequest.fetchContext
            if (
              browserOwned &&
              transport?.kind === API_TRANSPORT_FETCH_CONTEXT_KINDS.CURRENT_TAB
            ) {
              verificationUserId = transport.browserSession?.userId
            }
            assertVerificationFresh(site.site_url)
            const result = await tempWindowTurnstileFetch(
              {
                allowManualVerification: await resolveVerificationContinuation(
                  site.checkIn,
                ),
                originUrl: site.site_url,
                pageUrl: checkInUrl,
                fetchUrl: new URL(LUNA_AI_CHECK_IN_ENDPOINT, site.site_url)
                  .href,
                fetchOptions: {
                  method: "POST",
                  body: "{}",
                  credentials: "omit",
                  headers,
                },
                requestId,
                siteType: SITE_TYPES.SUB2API,
                accountId: site.id,
                authType,
                responseType: "json",
                turnstileParamName: "turnstile_token",
                turnstileTokenPlacement: "json-body",
                turnstileTimeoutMs: TURNSTILE_DEFAULT_WAIT_TIMEOUT_MS,
                turnstilePreTrigger: {
                  kind: TURNSTILE_PRE_TRIGGER_KINDS.None,
                },
                tempWindowRequestSource: context.tempWindowRequestSource,
                protectionBypassExecution: context.protectionBypassExecution,
              },
              submissionHooks(
                authenticatedRequest,
                context,
                attempt?.onAuthenticatedTransport,
              ),
            )
            const failure = sub2ApiVerificationFailure(site.site_url, result)
            if (failure) return { handoff: failure }
            if (
              result.turnstile?.status !==
              TEMP_WINDOW_TURNSTILE_STATUSES.TokenObtained
            ) {
              return { verification: result }
            }
            if (!result.success) {
              throw new ApiError(
                result.error || "Luna AI check-in failed",
                result.status,
                LUNA_AI_CHECK_IN_ENDPOINT,
                result.code,
                result.localError?.upstreamCode,
              )
            }
            return {
              ok: result.status === undefined || result.status < 400,
              status: result.status ?? 200,
              headers: result.headers ?? {},
              body: result.data,
            }
          } finally {
            lifecycle?.dispose()
          }
        },
        (statusRequest) => fetchLunaAiPointsStatus(statusRequest),
        requiresTurnstile
          ? {
              ...attempt?.recovery,
              beforeRecoveredMutation: context.beforeRecoveredMutation,
            }
          : { allowAuthenticationRecovery: false },
      )
      if ("handoff" in response) return response.handoff
      if ("verification" in response) {
        const verification = response.verification
        if (verification.pageUrl) checkInUrl = verification.pageUrl
        return withReconnectGuidance({
          status: CHECKIN_RESULT_STATUS.FAILED,
          reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
          messageKey: manualVerificationMessageKey(
            verification.turnstile?.status !==
              TEMP_WINDOW_TURNSTILE_STATUSES.ManualRequired,
          ),
          messageParams: { checkInUrl },
          data: verification,
        })
      }
      const result = parseLunaAiCheckInResponse(response)
      return withCheckInResponseConfirmation(site, {
        status: CHECKIN_RESULT_STATUS.SUCCESS,
        messageKey:
          AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.checkinSuccessful,
        data: result.data,
        awards: [
          accountAward(site, {
            id: "awarded_points",
            operation: LUNA_AI_CHECK_IN_ENDPOINT,
            field: "attendance.awarded_points",
            adapter: "luna-ai-points",
            asset: {
              kind: ASSET_KINDS.Quota,
              id: `luna-ai:${new URL(site.site_url).origin}:points`,
              label: "points",
              displayScale: 1,
              displayLabel: "points",
            },
            value: result.awardedPoints,
            target: AWARD_TARGETS.Wallet,
            fulfillment: AWARD_FULFILLMENT.Credited,
          }),
        ],
      })
    } catch (error) {
      const stopped = verificationFailure(error)
      if (stopped) return stopped
      return withReconnectGuidance(
        mapSub2ApiCheckInMutationError(error, context, site),
      )
    }
  },
})

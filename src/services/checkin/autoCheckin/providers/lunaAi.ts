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
import {
  resolveSub2ApiBrowserSession,
  resumeSub2ApiCheckInSession,
} from "~/services/apiService/sub2api/auth/browserSessionClient"
import { isSub2ApiCookieBearerRequest } from "~/services/apiService/sub2api/auth/cookieSession"
import {
  fetchLunaAiPointsStatus,
  LUNA_AI_CHECK_IN_ENDPOINT,
  parseLunaAiCheckInResponse,
  postLunaAiCheckIn,
} from "~/services/apiService/sub2api/checkin/lunaAiCheckIn"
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
} from "~/services/apiTransport/type"
import { accountAward } from "~/services/checkin/autoCheckin/awards"
import { normalizeCheckInPagePath } from "~/services/checkin/autoCheckin/configuration/nativePagePath"
import { withCheckInResponseConfirmation } from "~/services/checkin/autoCheckin/confirmation"
import {
  AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS,
  getEffectiveAuthType,
} from "~/services/checkin/autoCheckin/providers/shared"
import { AuthTypeEnum, type SiteAccount } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
} from "~/types/autoCheckin"
import { TEMP_WINDOW_TURNSTILE_STATUSES } from "~/types/tempWindowFetch"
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

const readStatus = async (
  context: AutoCheckinProviderReadContext,
  auth?: Sub2ApiCheckInStatusAuth,
) =>
  toSub2ApiCheckInStatus(
    await fetchLunaAiPointsStatus(
      createSub2ApiCheckInReadRequest(context),
      auth,
    ),
    context.observedAt,
  )

/** Verification can outlive the saved account decision or today's points status. */
function submissionHooks(
  request: ApiServiceRequest,
  context: AutoCheckinProviderContext,
  onAuthenticatedTransport: Sub2ApiCheckInStatusAuth["onAuthenticatedTransport"],
) {
  const assertAdmitted = async () => {
    // Match the credential used to prepare the POST, which may have refreshed before verification.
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
  const recheckPoints = async (current: ApiServiceRequest) => {
    await readSub2ApiCheckInAdmission(current, (statusRequest) =>
      fetchLunaAiPointsStatus(statusRequest, { onAuthenticatedTransport }),
    )
    await assertAdmitted()
  }
  if (!isSub2ApiCookieBearerRequest(request)) {
    return {
      async beforeFetchDispatch() {
        await assertAdmitted()
        // The verification page holds this origin's queue until submission returns.
        await recheckPoints({
          ...request,
          protectionBypassExecution: undefined,
          directRequestReason: API_DIRECT_REQUEST_REASONS.CallerManaged,
        })
      },
    }
  }
  // The challenge page never receives the lease. Only the original document may submit.
  return {
    async dispatchTurnstileFetch(token: string) {
      await assertAdmitted()
      const fetchContext = await resumeSub2ApiCheckInSession(request)
      if (!fetchContext)
        throw new ApiError(
          "Luna session unavailable",
          401,
          LUNA_AI_CHECK_IN_ENDPOINT,
        )
      const resumed = { ...request, fetchContext }
      await recheckPoints(resumed)
      const response = await postLunaAiCheckIn(resumed, token)
      return {
        success: response.ok,
        status: response.status,
        headers: response.headers,
        data: response.body,
      }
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
    const site = account as SiteAccount
    let checkInUrl: string
    try {
      checkInUrl = new URL(
        normalizeCheckInPagePath(site.checkIn.nativePagePath) ?? "/points",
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
    if (!boundDocument) {
      const handoff = getBoundCheckInPageHandoff(request, checkInUrl)
      if (handoff) return handoff
    }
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
        async (authenticatedRequest) => {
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
            const result = await tempWindowTurnstileFetch(
              {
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
            if (
              result.turnstile?.status !==
              TEMP_WINDOW_TURNSTILE_STATUSES.TokenObtained
            ) {
              return result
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
            return result
          } finally {
            lifecycle?.dispose()
          }
        },
        (statusRequest) => fetchLunaAiPointsStatus(statusRequest),
        {
          ...attempt?.recovery,
          beforeRecoveredMutation: context.beforeRecoveredMutation,
        },
      )
      if (response.pageUrl) checkInUrl = response.pageUrl
      if (
        response.turnstile?.status !==
        TEMP_WINDOW_TURNSTILE_STATUSES.TokenObtained
      ) {
        return withReconnectGuidance({
          status: CHECKIN_RESULT_STATUS.FAILED,
          reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
          messageKey:
            AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.nativePageVerificationRequired,
          messageParams: { checkInUrl },
          data: response,
        })
      }
      const result = parseLunaAiCheckInResponse({
        ok: response.status === undefined || response.status < 400,
        status: response.status ?? 200,
        headers: response.headers ?? {},
        body: response.data,
      })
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
      return withReconnectGuidance(
        mapSub2ApiCheckInMutationError(error, context, site),
      )
    }
  },
})

import {
  NewApiSessionIdentityError,
  verifyNewApiSessionIdentity,
} from "~/services/apiAdapters/newApi/account/authenticatedSession"
import {
  isXmiaomLoginRequired,
  isXmiaomRewardRefusal,
  XMIAOM_REWARD_REFUSALS,
  XMIAOM_RULE_CONFIRMATION,
} from "~/services/apiService/newApiFamily/variants/xmiaomCheckInProtocol"
import {
  confirmXmiaomRule,
  type XmiaomRule,
} from "~/services/apiService/newApiFamily/variants/xmiaomRewardRequests"
import {
  API_ERROR_CODES,
  ApiError,
  isAuthenticationRequiredError,
} from "~/services/apiTransport/errors"
import { reportRemoteRateLimit } from "~/services/apiTransport/remoteRateLimit"
import {
  reserveSiteRequestTokenInLease,
  resolveSiteRequestLimitKey,
  withSiteApiRequestTask,
} from "~/services/apiTransport/siteRequestLimiter"
import {
  API_TRANSPORT_FETCH_CONTEXT_KINDS,
  type ApiServiceRequest,
} from "~/services/apiTransport/type"
import type { TempContextFetchDelivery } from "~/services/browsingContext/tempPage/contracts"
import type { AutoCheckinProviderContext } from "~/services/checkin/autoCheckin/providers/contracts"
import {
  fetchCheckedInTodayStatus,
  isCheckInAccountCurrent,
  isRateLimitedMessage,
  resolveCheckInUrl,
  resolveNewApiCheckInReadback,
  unavailableCheckInStatus,
  usesDashboardTokenAccount,
} from "~/services/checkin/autoCheckin/providers/newApiProtocol"
import {
  AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS,
  createTerminalFailureResult,
} from "~/services/checkin/autoCheckin/providers/shared"
import type { AutoCheckinProviderOutcome as CheckinResult } from "~/services/checkin/autoCheckin/providers/types"
import type { SiteAccount } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECK_IN_RESULT_MESSAGE_KEYS,
  CHECKIN_RESULT_STATUS,
} from "~/types/autoCheckin"

import {
  assertVerificationFresh,
  createVerificationGuard,
} from "../verifiedDelivery"
import { verifySavedDashboardIdentity } from "./session"

type AdmissionGuard = AutoCheckinProviderContext["beforeRecoveredMutation"]

/** A valid session can still predate the login required for today's check-in. */
export function requireDailyLogin(): CheckinResult {
  return {
    status: CHECKIN_RESULT_STATUS.FAILED,
    reasonCode: AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED,
    messageKey: CHECK_IN_RESULT_MESSAGE_KEYS.DailyLoginRequired,
  }
}

/** Only a token account that lost its session needs the dashboard login hint. */
export function unavailableDashboardAccount(
  account: SiteAccount,
  identityLost: boolean,
): CheckinResult {
  return {
    status: CHECKIN_RESULT_STATUS.SKIPPED,
    reasonCode: AUTO_CHECKIN_SKIP_REASON.ACCOUNT_UNAVAILABLE,
    ...(identityLost && usesDashboardTokenAccount(account)
      ? {
          messageKey:
            AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.dashboardSessionRequired,
        }
      : {}),
  }
}

/** An ambiguous transport failure cannot establish a dashboard refusal. */
export function isDashboardClientRejection(
  status: number | undefined,
  message: string,
) {
  return (
    status !== undefined &&
    status >= 400 &&
    status < 500 &&
    status !== 408 &&
    status !== 429 &&
    !isRateLimitedMessage(message)
  )
}

/** Only definite client refusals may enter the normal readback and recovery flow. */
export function isDashboardHttpRefusal(
  error: unknown,
): error is ApiError & { upstreamCode: string } {
  return (
    error instanceof ApiError &&
    (error.code === API_ERROR_CODES.BUSINESS_ERROR ||
      error.code === API_ERROR_CODES.HTTP_401 ||
      error.code === API_ERROR_CODES.HTTP_OTHER) &&
    isDashboardClientRejection(error.statusCode, error.message) &&
    isXmiaomRewardRefusal(error.upstreamCode)
  )
}

/** Keep the dashboard available if rule confirmation cannot be completed. */
export function requireCheckInRuleConfirmation(
  checkInUrl: string | null,
): CheckinResult {
  return {
    status: CHECKIN_RESULT_STATUS.FAILED,
    reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
    messageKey:
      AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.checkinRulesConfirmation,
    messageParams: { checkInUrl: checkInUrl ?? "" },
  }
}

/**
 * Reserve the POST first. A direct self read needs its own private Cookie lock,
 * so finish it before the POST takes that lock. Recheck local admission inside
 * the lock and discard an identity proof invalidated by a new cooldown.
 */
export function submitDashboardMutation<T>(
  account: SiteAccount,
  request: ApiServiceRequest,
  beforeRecoveredMutation: AdmissionGuard,
  submit: (
    guarded: ApiServiceRequest & { beforeDispatch: () => Promise<void> },
  ) => Promise<T>,
) {
  return withSiteApiRequestTask(
    request.baseUrl,
    async () => {
      const scoped = {
        ...request,
        bypassSiteRequestLimit: () =>
          resolveSiteRequestLimitKey(request.baseUrl),
      }
      const stale = new Error(
        "Dashboard identity check expired before dispatch",
      )
      for (;;) {
        const current = await reserveSiteRequestTokenInLease(
          request.baseUrl,
          request.abortSignal,
          request.requestScheduling,
        )
        try {
          await verifySavedDashboardIdentity(account, {
            ...scoped,
            observer: undefined,
          })
        } catch (error) {
          // Only the identity GET ran. The verified POST is still unsent.
          if (
            request.requestScheduling?.deferOnCooldown &&
            error instanceof ApiError &&
            error.statusCode === 429
          )
            assertVerificationFresh(request.baseUrl, request.requestScheduling)
          throw error
        }
        if (!current()) {
          if (request.requestScheduling?.deferOnCooldown)
            assertVerificationFresh(request.baseUrl, request.requestScheduling)
          continue
        }
        try {
          return await submit({
            ...scoped,
            beforeDispatch: async () => {
              await request.beforeDispatch?.()
              if (
                !(await isCheckInAccountCurrent(
                  account,
                  beforeRecoveredMutation,
                ))
              )
                throw new ApiError(
                  "The saved dashboard account changed",
                  undefined,
                  undefined,
                  API_ERROR_CODES.REQUEST_PROOF_INVALID,
                )
              if (!current()) throw stale
            },
          })
        } catch (error) {
          // Only this guard can prove no POST left the browser.
          if (error !== stale) throw error
        }
      }
    },
    request.abortSignal,
    request.requestScheduling,
    request.siteType,
  )
}

/** Keep identity and request-budget checks scoped to this confirmation delivery. */
function createRuleConfirmationGuard(
  account: SiteAccount,
  request: ApiServiceRequest,
  beforeRecoveredMutation: AdmissionGuard,
) {
  let identityLost = false
  const admitted = async (beforeRead?: () => Promise<void>) => {
    if (request.abortSignal?.aborted) return false
    try {
      if (request.fetchContext)
        await verifyNewApiSessionIdentity(
          beforeRead
            ? {
                ...request,
                bypassSiteRequestLimit: () =>
                  resolveSiteRequestLimitKey(request.baseUrl),
              }
            : request,
          String(account.account_info.id),
          beforeRead,
        )
      else await verifySavedDashboardIdentity(account, request)
      return (
        (await isCheckInAccountCurrent(account, beforeRecoveredMutation)) &&
        !request.abortSignal?.aborted
      )
    } catch (error) {
      identityLost =
        error instanceof NewApiSessionIdentityError ||
        isAuthenticationRequiredError(error)
      return false
    }
  }
  let blocked = false
  const beforeDispatch = async () => {
    // The POST owns the slot. Charge each tab read at delivery, including
    // retries, then discard the proof if a cooldown began during validation.
    let isCurrent: (() => boolean) | undefined
    const beforeRead = async () => {
      isCurrent = await reserveSiteRequestTokenInLease(
        request.baseUrl,
        request.abortSignal,
        request.requestScheduling,
      )
    }
    while (await admitted(beforeRead)) {
      if (!isCurrent) break
      if (isCurrent()) return
    }
    blocked = true
    throw new Error("Rule confirmation is no longer admitted")
  }
  return {
    admitted,
    beforeDispatch,
    wasBlocked: () => blocked,
    identityLost: () => identityLost,
  }
}

/** Confirm only the observed version, then follow the dashboard's fresh status gate. */
export async function confirmCheckInRule(
  account: SiteAccount,
  request: ApiServiceRequest,
  rule: XmiaomRule,
  beforeRecoveredMutation: AdmissionGuard,
): Promise<CheckinResult | undefined> {
  const { version } = rule
  const failed = async () =>
    requireCheckInRuleConfirmation(await resolveCheckInUrl(account))
  if (
    !(typeof version === "string" && version.trim()) &&
    !Number.isFinite(version)
  )
    return failed()
  const loginRequired = (code: unknown) =>
    code === XMIAOM_REWARD_REFUSALS.LoginRequired
      ? requireDailyLogin()
      : createTerminalFailureResult({
          reasonCode: AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED,
        })
  const guard = createRuleConfirmationGuard(
    account,
    request,
    beforeRecoveredMutation,
  )
  const unavailable = (identityLost = guard.identityLost()) =>
    unavailableDashboardAccount(account, identityLost)
  const inLoginTab =
    request.fetchContext?.kind === API_TRANSPORT_FETCH_CONTEXT_KINDS.CURRENT_TAB
  try {
    // This is not a reward dispatch. Never reconcile a lost reply as a grant.
    const submit = (target: ApiServiceRequest) =>
      confirmXmiaomRule(
        target,
        version,
        inLoginTab ? guard.beforeDispatch : undefined,
      )
    const response = inLoginTab
      ? await submit(request)
      : await submitDashboardMutation(
          account,
          request,
          beforeRecoveredMutation,
          submit,
        )
    if (request.abortSignal?.aborted) return unavailable()
    if (
      response.success === false &&
      "error_code" in response &&
      isXmiaomLoginRequired(response.error_code)
    )
      return loginRequired(response.error_code)
    if (response.success !== true) return failed()
    const status = await fetchCheckedInTodayStatus(
      account,
      undefined,
      undefined,
      false,
      request.abortSignal,
      true,
      request,
    )
    if ((inLoginTab || status?.checkedInToday) && !(await guard.admitted()))
      return unavailable()
    const checked = resolveNewApiCheckInReadback(status, { account })
    if (checked) return checked
    if (status?.enabled !== true || status.checkedInToday !== false)
      return unavailableCheckInStatus(status?.enabled)
    if (status.rule?.requires_confirmation !== false) return failed()
  } catch (error) {
    if (error instanceof NewApiSessionIdentityError) return unavailable(true)
    if (
      guard.wasBlocked() ||
      request.abortSignal?.aborted ||
      (error instanceof ApiError &&
        error.code === API_ERROR_CODES.REQUEST_PROOF_INVALID)
    )
      return unavailable()
    if (
      isDashboardHttpRefusal(error) &&
      error.endpoint === XMIAOM_RULE_CONFIRMATION &&
      isXmiaomLoginRequired(error.upstreamCode)
    )
      return loginRequired(error.upstreamCode)
    return failed()
  }
}

/** Reserve capacity only after verification has produced a token. */
export async function deliverVerifiedReward<T>(
  account: SiteAccount,
  request: ApiServiceRequest,
  beforeRecoveredMutation: AdmissionGuard,
  fetchUrl: string,
  send: TempContextFetchDelivery<T>,
  receivedAt = Date.now(),
) {
  const { scheduling: requestScheduling, check } = createVerificationGuard(
    fetchUrl,
    receivedAt,
  )
  return submitDashboardMutation(
    account,
    { ...request, requestScheduling },
    beforeRecoveredMutation,
    async (guarded) => {
      const recheck = async () => {
        await guarded.beforeDispatch()
        check()
      }
      await recheck()
      return send(recheck, (reply) => reportRemoteRateLimit(fetchUrl, reply))
    },
  )
}

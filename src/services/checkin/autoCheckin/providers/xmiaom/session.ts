import { CHECK_IN_PROVIDER_READINESS_REASONS } from "~/constants/checkIn"
import { getAccountLoginMethods } from "~/services/accountLogin/capabilities"
import {
  hasSameAccountLoginCredentials,
  isAccountLoginConfigured,
  resolveAccountLogin,
} from "~/services/accountLogin/configCodec"
import { accountBalanceScope } from "~/services/accounts/balanceSnapshot"
import { AWARD_KINDS } from "~/services/amounts/financialConstants"
import {
  NEW_API_SESSION_IDENTITY_ERRORS,
  NewApiSessionIdentityError,
  NewApiSessionResponseError,
  verifyNewApiSessionIdentity,
} from "~/services/apiAdapters/newApi/account/authenticatedSession"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import {
  AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS,
  getEffectiveAuthType,
} from "~/services/checkin/autoCheckin/providers/shared"
import { isCheckInObservationCurrent } from "~/services/checkin/statusObservation"
import { AuthTypeEnum, type SiteAccount } from "~/types"

/** The readiness list can check presence, never session validity. */
function dashboardCookie(account: SiteAccount) {
  return account.cookieAuth?.sessionCookie?.trim()
}

/**
 * Pin saved dashboard reads and writes to the account's private Cookie.
 * Never inherit a refresh request's management token, tab or header overrides.
 */
export function savedDashboardRequest(
  account: SiteAccount,
  source?: ApiServiceRequest,
): ApiServiceRequest {
  const cookieHeader = dashboardCookie(account)
  if (!cookieHeader || !account.account_info.id)
    throw new NewApiSessionIdentityError(
      NEW_API_SESSION_IDENTITY_ERRORS.Missing,
    )
  return {
    baseUrl: account.site_url,
    accountId: account.id,
    siteType: account.site_type,
    auth: { authType: AuthTypeEnum.Cookie, userId: account.account_info.id },
    cookieSession: { origin: new URL(account.site_url).origin, cookieHeader },
    directRequestReason: API_DIRECT_REQUEST_REASONS.CredentialIsolation,
    abortSignal: source?.abortSignal,
    requestScheduling: source?.requestScheduling,
    isRequestCurrent: source?.isRequestCurrent,
    beforeDispatch: source?.beforeDispatch,
  }
}

/** Identity failures must not trigger a route probe, a page click or a token retry. */
export async function verifySavedDashboardIdentity(
  account: SiteAccount,
  request: ApiServiceRequest,
) {
  try {
    await verifyNewApiSessionIdentity(request, String(account.account_info.id))
  } catch (error) {
    if (
      error instanceof NewApiSessionResponseError ||
      (error instanceof ApiError &&
        (error.statusCode === 401 ||
          error.statusCode === 403 ||
          error.code === API_ERROR_CODES.COOKIE_PERMISSION_REQUIRED ||
          error.code === API_ERROR_CODES.COOKIE_REQUEST_UNAVAILABLE))
    )
      throw new NewApiSessionIdentityError(
        NEW_API_SESSION_IDENTITY_ERRORS.Missing,
      )
    throw error
  }
}

/** An unavailable identity endpoint says nothing about support for the reward route. */
export async function confirmCalendarIdentity(
  account: SiteAccount,
  request: ApiServiceRequest,
  observedAt: number,
) {
  try {
    await verifySavedDashboardIdentity(account, request)
    return isCheckInObservationCurrent(observedAt)
  } catch {
    return false
  }
}

/** Login takes precedence over the private Cookie. Neither requires a live probe here. */
export function getDashboardReadiness(account: SiteAccount) {
  if (
    getEffectiveAuthType(account) !== AuthTypeEnum.AccessToken ||
    resolveDashboardLogin(account) ||
    dashboardCookie(account)
  )
    return { ready: true } as const
  return {
    ready: false,
    reason: CHECK_IN_PROVIDER_READINESS_REASONS.AuthenticationRequired,
    messageKey:
      AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.dashboardSessionRequired,
  } as const
}

/** A retained method ID alone cannot open a dashboard session. */
export function resolveDashboardLogin(account: SiteAccount) {
  const login = resolveAccountLogin(account)
  return login &&
    isAccountLoginConfigured(login, getAccountLoginMethods(account))
    ? login
    : undefined
}

/** Select credentials for passive reads, even when invoked by a token-based refresh. */
export function dashboardStatusRequest(
  account: SiteAccount,
  request?: ApiServiceRequest,
) {
  if (getEffectiveAuthType(account) === AuthTypeEnum.AccessToken)
    return savedDashboardRequest(account, request)
  return request?.auth.accessToken
    ? { ...request, auth: { ...request.auth, accessToken: undefined } }
    : request
}

/** The dashboard identifies temporary credits but supplies no absolute expiry. */
export function temporaryReward(account: SiteAccount) {
  return {
    kind: AWARD_KINDS.GiftCredit,
    scope: accountBalanceScope(
      { baseUrl: account.site_url, accountId: account.id },
      { walletId: "xmiaom:temporary-balance" },
    ),
  }
}

/** Compare normalized credentials, including changes within one login method. */
export function sameDashboardLogin(account: SiteAccount, latest: SiteAccount) {
  return hasSameAccountLoginCredentials(
    resolveDashboardLogin(account),
    resolveDashboardLogin(latest),
  )
}

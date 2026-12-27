import { defineCookieAccountRefresh } from "~/services/accountCredentialRecovery/savedRead"
import type {
  AccountData,
  ApiServiceAccountRequest,
} from "~/services/accounts/accountDataModel"
import { createUnsupportedTodayStatsAvailability } from "~/services/accounts/metrics/accountTodayStats"
import { CONSOLE_COOKIE_SESSIONS } from "~/services/accountSiteDefinitions/cookieSessions"
import { WORKBUDDY_WEB_ORIGIN } from "~/services/accountSiteDefinitions/identifiers"
import { parseDecimal } from "~/services/amounts/decimal"
import { createCookieOperationSession } from "~/services/apiTransport/cookieOperationSession"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { HTTP_METHODS } from "~/services/apiTransport/httpMethods"
import { fetchApi, fetchApiResponse } from "~/services/apiTransport/request"
import {
  API_OPERATION_SEMANTICS,
  type ApiServiceRequest,
} from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"
import { t } from "~/utils/i18n/core"

import { buildWorkBuddyBalance } from "./balance"
import {
  WORKBUDDY_ENDPOINTS as endpoints,
  WORKBUDDY_CHECK_IN,
  WORKBUDDY_CONSOLE,
  WORKBUDDY_PACKAGE_STATUS,
} from "./constants"
import { isWorkBuddyEnterprise, parseWorkBuddyIdentity } from "./identity"
import { readWorkBuddyData } from "./response"

const session = createCookieOperationSession(CONSOLE_COOKIE_SESSIONS.workbuddy)

/** Give the login redirect and explicit 401 the same recovery action. */
function signedOut(endpoint: string, redirect = false) {
  return new ApiError(
    t("messages:cookieTransport.sessionUnavailable"),
    WORKBUDDY_CONSOLE.Unauthorized,
    endpoint,
    API_ERROR_CODES.HTTP_401,
    redirect ? "workbuddy_identity_redirect" : undefined,
  )
}

/** Read identity or billing data. Keep them on the same Cookie snapshot as the identity GET. */
async function read(
  request: ApiServiceRequest,
  endpoint: (typeof endpoints)[keyof typeof endpoints],
  body?: Record<string, unknown>,
) {
  const prepared = await session.prepareRequest(
    request,
    new URL(endpoint, WORKBUDDY_WEB_ORIGIN),
  )
  try {
    return await fetchApi<unknown>(
      prepared.request,
      {
        endpoint,
        options: {
          cache: "no-store",
          redirect: "manual",
          ...(body
            ? { method: HTTP_METHODS.Post, body: JSON.stringify(body) }
            : {}),
        },
        ...prepared.transport,
      },
      false,
    )
  } catch (error) {
    // An expired web session redirects to the HTML OIDC sign-in page.
    if (
      error instanceof ApiError &&
      (error.code === API_ERROR_CODES.HTTP_REDIRECT ||
        error.code === API_ERROR_CODES.CONTENT_TYPE_MISMATCH ||
        error.code === API_ERROR_CODES.HTTP_401)
    )
      throw signedOut(
        endpoint,
        endpoint === endpoints.Identity &&
          error.code === API_ERROR_CODES.HTTP_REDIRECT,
      )
    throw error
  }
}

/** Verify the current personal account before reading its billing data. */
export function fetchWorkBuddyUserInfo(request: ApiServiceRequest) {
  return session.withSession(request, async (scoped) => {
    const body = await read(scoped, endpoints.Identity)
    if (isWorkBuddyEnterprise(body)) {
      throw new ApiError(
        t("account:workBuddy.personalOnly"),
        undefined,
        endpoints.Identity,
        API_ERROR_CODES.ACCOUNT_IDENTITY_MISMATCH,
      )
    }
    const user = parseWorkBuddyIdentity(body)
    if (!user) throw signedOut(endpoints.Identity)
    if (
      scoped.auth.userId !== undefined &&
      String(scoped.auth.userId) !== user.id
    )
      throw new ApiError(
        t("accountDialog:cookieValidation.identityMismatch"),
        undefined,
        endpoints.Identity,
        API_ERROR_CODES.ACCOUNT_IDENTITY_MISMATCH,
      )
    return user
  })
}

/** Bind each billing operation to a verified personal UID. Only the claim can signal a mutation. */
export function postWorkBuddyActivity(
  { observer, ...request }: ApiServiceRequest,
  { endpoint, admission }: WorkBuddyActivityRequest,
) {
  return session.withSession(request, async (scoped) => {
    if (!scoped.auth.userId) throw signedOut(endpoints.Identity)
    await fetchWorkBuddyUserInfo(scoped)
    const prepared = await session.prepareRequest(
      scoped,
      new URL(endpoint, WORKBUDDY_WEB_ORIGIN),
    )
    const claim = endpoint === WORKBUDDY_CHECK_IN.Claim
    const response = await fetchApiResponse(
      { ...prepared.request, observer: claim ? observer : undefined },
      {
        endpoint,
        beforeDispatch: admission?.beforeDispatch,
        operationSemantics: claim
          ? API_OPERATION_SEMANTICS.Mutation
          : API_OPERATION_SEMANTICS.Read,
        options: {
          dispatchDeadlineAt: admission?.dispatchDeadlineAt,
          method: HTTP_METHODS.Post,
          body: "{}",
          redirect: "manual",
          cache: "no-store",
        },
        ...prepared.transport,
      },
    ).catch((error: unknown) => {
      // The transport decodes before returning the status. An empty rejection
      // still carries the same recovery action as a JSON rejection.
      if (
        claim &&
        error instanceof ApiError &&
        error.code === API_ERROR_CODES.JSON_PARSE_ERROR &&
        (error.statusCode === WORKBUDDY_CONSOLE.Unauthorized ||
          error.statusCode === WORKBUDDY_CONSOLE.Forbidden)
      )
        return { ok: false, status: error.statusCode, body: undefined }
      throw error
    })
    if (response.status === WORKBUDDY_CONSOLE.Unauthorized)
      throw signedOut(endpoint)
    return response
  })
}

export type WorkBuddyActivityRequest =
  | { endpoint: typeof WORKBUDDY_CHECK_IN.Status; admission?: never }
  | {
      endpoint: typeof WORKBUDDY_CHECK_IN.Claim
      admission: WorkBuddyClaimAdmission
    }

export type WorkBuddyClaimAdmission = {
  beforeDispatch: () => Promise<void>
  dispatchDeadlineAt: number
}

/** A partial page or a missing package family cannot establish a global expiry. */
async function readPackages(request: ApiServiceRequest, packages: unknown) {
  if (!Array.isArray(packages) || !packages.length) return
  const codes = new Set<string>()
  for (const pkg of packages) {
    if (
      !isRecord(pkg) ||
      typeof pkg.PackageCode !== "string" ||
      !pkg.PackageCode.trim()
    )
      return
    codes.add(pkg.PackageCode)
  }
  const query = {
    PackageCodes: [...codes],
    PageNumber: 1,
    PageSize: WORKBUDDY_CONSOLE.PackagePageSize,
    Status: [WORKBUDDY_PACKAGE_STATUS.Valid, WORKBUDDY_PACKAGE_STATUS.UsedUp],
    IsDisplayTotalInfo: true,
    OnlyValidPeriod: true,
  }
  const rows: unknown[] = []
  for (const endpoint of [endpoints.FreePackages, endpoints.PaidPackages]) {
    const detail = await read(request, endpoint, query).catch((error) => {
      if (
        request.abortSignal?.aborted ||
        (error instanceof ApiError &&
          error.statusCode === WORKBUDDY_CONSOLE.Unauthorized)
      )
        throw error
      return null
    })
    const data = readWorkBuddyData(detail)
    if (!data) return
    const { Accounts, TotalCount } = data
    if (
      !Array.isArray(Accounts) ||
      Accounts.length >= query.PageSize ||
      (TotalCount !== undefined && Number(TotalCount) !== Accounts.length)
    )
      return
    rows.push(...Accounts)
  }
  return rows
}

/** The summary is authoritative. Package detail only supplies the next expiry. */
export async function fetchWorkBuddyAccountData(
  request: ApiServiceAccountRequest,
): Promise<AccountData> {
  return session.withSession(request, async (scoped) => {
    await fetchWorkBuddyUserInfo(scoped)
    return readBalance(scoped)
  })
}

/** Collect dashboard facts for the verified account. */
async function readBalance(
  scoped: ApiServiceAccountRequest,
): Promise<AccountData> {
  const response = await read(scoped, endpoints.Summary, {})
  const summary = readWorkBuddyData(response)
  const total = parseDecimal(summary?.TotalCredits)
  if (!summary || total === undefined)
    throw new ApiError(
      t("account:workBuddy.summaryUnavailable"),
      undefined,
      endpoints.Summary,
      API_ERROR_CODES.JSON_PARSE_ERROR,
    )
  const packages =
    total === "0" ? undefined : await readPackages(scoped, summary.Packages)
  return {
    ...buildWorkBuddyBalance(scoped, total, summary.CreditGroups, packages),
    today_quota_consumption: 0,
    today_prompt_tokens: 0,
    today_completion_tokens: 0,
    today_requests_count: 0,
    today_income: 0,
    todayStatsAvailability: createUnsupportedTodayStatsAvailability(),
    checkIn: scoped.checkIn,
  }
}

export const refreshAccount = defineCookieAccountRefresh({
  identity: fetchWorkBuddyUserInfo,
  readBalance,
  session,
  isRejected: (error) =>
    error instanceof ApiError &&
    error.upstreamCode === "workbuddy_identity_redirect",
  canReEnable: () => true,
})

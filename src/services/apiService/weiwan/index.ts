import { defineCookieAccountRefresh } from "~/services/accountCredentialRecovery/savedRead"
import type {
  AccountData,
  ApiServiceAccountRequest,
} from "~/services/accounts/accountDataModel"
import {
  accountBalanceObservation,
  accountBalanceScope,
} from "~/services/accounts/balanceSnapshot"
import { createUnsupportedTodayStatsAvailability } from "~/services/accounts/metrics/accountTodayStats"
import { balancePosition } from "~/services/amounts/balance"
import { parseDecimal } from "~/services/amounts/decimal"
import {
  ASSET_KINDS,
  BALANCE_FUNDING,
  BALANCE_LABEL_KEYS,
  BALANCE_NATURES,
  BALANCE_RELATIONS,
  EVIDENCE_KINDS,
  FINANCIAL_ENUMERATION,
} from "~/services/amounts/financialConstants"
import type { UserInfo } from "~/services/apiAdapters/contracts/accountBootstrap"
import {
  API_ERROR_CODES,
  ApiError,
  isAuthenticationRequiredError,
} from "~/services/apiTransport/errors"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"

import { WEIWAN_ENDPOINTS } from "./constants"
import {
  parseWeiwanAccount,
  parseWeiwanCheckIn,
  parseWeiwanSession,
} from "./parsers"
import {
  fetchWeiwanEnvelope,
  invalidWeiwanResponse,
  weiwanSavedSession,
  withWeiwanSession,
} from "./transport"

/** Read and validate the authenticated storefront identity. */
export async function fetchUserInfo(
  request: ApiServiceRequest,
): Promise<UserInfo> {
  const body = await fetchWeiwanEnvelope(request, WEIWAN_ENDPOINTS.Session)
  const user = parseWeiwanSession(body)
  if (!user) throw invalidWeiwanResponse(WEIWAN_ENDPOINTS.Session)
  if (request.auth.userId && String(request.auth.userId) !== user.id)
    throw new ApiError(
      "Weiwan account identity mismatch",
      undefined,
      WEIWAN_ENDPOINTS.Session,
      API_ERROR_CODES.ACCOUNT_IDENTITY_MISMATCH,
    )
  return { id: user.id, username: user.username, access_token: null }
}

/** Read the native count balance for the saved account identity. */
async function fetchAccount(request: ApiServiceRequest) {
  const body = await fetchWeiwanEnvelope(request, WEIWAN_ENDPOINTS.Account)
  const account = parseWeiwanAccount(body)
  if (!account) throw invalidWeiwanResponse(WEIWAN_ENDPOINTS.Account)
  return account
}

/** Read check-in state after the caller has already captured and verified a session. */
async function fetchCheckInStatusWithinSession(request: ApiServiceRequest) {
  const body = await fetchWeiwanEnvelope(request, WEIWAN_ENDPOINTS.CheckIn)
  const status = parseWeiwanCheckIn(body)
  if (!status) throw invalidWeiwanResponse(WEIWAN_ENDPOINTS.CheckIn)
  return status
}

/** Read the authoritative daily check-in state. */
export async function fetchCheckInStatus(request: ApiServiceRequest) {
  return withWeiwanSession(request, async (scoped) => {
    await fetchUserInfo(scoped)
    return fetchCheckInStatusWithinSession(scoped)
  })
}

/** Read status before one check-in mutation and retain its reward payload. */
export async function performCheckIn(request: ApiServiceRequest) {
  return withWeiwanSession(request, async (scoped) => {
    await fetchUserInfo(scoped)
    // Bound each observation to its own request, even if delivery crosses midnight.
    const statusRequestedAt = Date.now()
    const before = await fetchCheckInStatusWithinSession(scoped)
    if (before.already || before.checkedIn)
      return {
        alreadyChecked: true as const,
        status: before,
        observedAt: statusRequestedAt,
      }
    const claimRequestedAt = Date.now()
    const body = await fetchWeiwanEnvelope(scoped, WEIWAN_ENDPOINTS.CheckIn, {
      method: "POST",
      body: "{}",
    })
    const after = parseWeiwanCheckIn(body, "claim")
    if (!after || (!after.checkedIn && !after.already))
      throw invalidWeiwanResponse(WEIWAN_ENDPOINTS.CheckIn)
    return {
      alreadyChecked: after.already,
      status: after,
      observedAt: claimRequestedAt,
    }
  })
}

/** Balance positions and check-in awards share one deployment-scoped asset. */
export function weiwanQuotaAsset(siteId: string, unit: string) {
  return {
    kind: ASSET_KINDS.Quota,
    id: `weiwan:${siteId}:${unit}`,
    label: unit,
    displayLabel: unit,
    displayScale: 1,
  }
}

/** Build the shared account balance model from native storefront counts. */
export async function fetchAccountData(
  request: ApiServiceAccountRequest,
): Promise<AccountData> {
  return withWeiwanSession(request, async (scoped) => {
    await fetchUserInfo(scoped)
    return buildAccountData(scoped)
  })
}

type WeiwanProfile = { id: string }

export const refreshAccount = defineCookieAccountRefresh<WeiwanProfile>({
  session: weiwanSavedSession,
  identity: readWeiwanProfile,
  readBalance: (request) => buildAccountData(request),
  isRejected: isAuthenticationRequiredError,
})

/**
 * Storefront signed-out sessions answer HTTP 200 with
 * `{success:true,data:{authenticated:false}}`; only the saved refresh treats
 * that provider answer as an expired saved Cookie. Direct reads keep their
 * existing malformed-response classification.
 */
async function readWeiwanProfile(request: ApiServiceRequest) {
  const body = await fetchWeiwanEnvelope(request, WEIWAN_ENDPOINTS.Session)
  if (isRecord(body.data) && body.data.authenticated === false)
    throw new ApiError(
      "Weiwan account session expired",
      401,
      WEIWAN_ENDPOINTS.Session,
      API_ERROR_CODES.HTTP_401,
    )
  const user = parseWeiwanSession(body)
  if (!user) throw invalidWeiwanResponse(WEIWAN_ENDPOINTS.Session)
  if (request.auth.userId && String(request.auth.userId) !== user.id)
    throw new ApiError(
      "Weiwan account identity mismatch",
      undefined,
      WEIWAN_ENDPOINTS.Session,
      API_ERROR_CODES.ACCOUNT_IDENTITY_MISMATCH,
    )
  return { id: user.id }
}

/** Build storefront count positions from the verified account route. */
async function buildAccountData(
  request: ApiServiceAccountRequest,
): Promise<AccountData> {
  const account = await fetchAccount(request)
  const observedAt = Date.now()
  const scope = accountBalanceScope(request)
  const source = {
    adapter: "weiwan",
    operation: WEIWAN_ENDPOINTS.Account,
    contractVersion: "storefront-count/v1",
    kind: EVIDENCE_KINDS.Reported,
  }
  const asset = weiwanQuotaAsset(account.siteId, account.unit)
  const positions = [
    balancePosition({
      id: "available",
      collectionKey: "storefront",
      scope,
      asset,
      value: parseDecimal(account.remaining),
      nature: BALANCE_NATURES.Mixed,
      source,
      observedAt,
    }),
    balancePosition({
      id: "paid",
      labelKey: BALANCE_LABEL_KEYS.Permanent,
      collectionKey: "storefront",
      scope,
      asset,
      value: parseDecimal(account.paid),
      nature: BALANCE_NATURES.Prepaid,
      parentId: "available",
      relation: BALANCE_RELATIONS.Component,
      source,
      observedAt,
    }),
    balancePosition({
      id: "gift",
      labelKey: BALANCE_LABEL_KEYS.Daily,
      collectionKey: "storefront",
      scope,
      asset,
      value: parseDecimal(account.gift),
      nature: BALANCE_NATURES.Mixed,
      funding: BALANCE_FUNDING.Granted,
      parentId: "available",
      relation: BALANCE_RELATIONS.Component,
      source,
      observedAt,
    }),
  ]
  return {
    ...accountBalanceObservation(
      scope,
      positions,
      observedAt,
      FINANCIAL_ENUMERATION.Complete,
    ),
    today_quota_consumption: 0,
    today_prompt_tokens: 0,
    today_completion_tokens: 0,
    today_requests_count: 0,
    today_income: 0,
    todayStatsAvailability: createUnsupportedTodayStatsAvailability(),
    checkIn: request.checkIn,
  }
}

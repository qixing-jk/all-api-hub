import { ACCOUNT_USAGE_SCOPES } from "~/constants/accountUsage"
import { CURRENCIES } from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import type {
  AccountData,
  ApiServiceAccountRequest,
} from "~/services/accounts/accountDataModel"
import {
  accountBalanceObservation,
  accountBalanceScope,
} from "~/services/accounts/balanceSnapshot"
import { createUnavailableTodayStatsAvailability } from "~/services/accounts/metrics/accountTodayStats"
import { balancePosition, observeAmount } from "~/services/amounts/balance"
import {
  ASSET_KINDS,
  BALANCE_NATURES,
  BALANCE_VALIDITY_KINDS,
  EVIDENCE_KINDS,
  FINANCIAL_ENUMERATION,
  WALLET_BALANCE_COLLECTION_KEY,
} from "~/services/amounts/financialConstants"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import {
  ACCOUNT_TODAY_METRIC_REASONS,
  ACCOUNT_TODAY_METRIC_STATUSES,
} from "~/types/accountTodayStats"
import { formatLocalDayKey } from "~/utils/core/dayKey"
import { isRecord } from "~/utils/core/object"

import { BANANAROUTER_ENDPOINTS } from "./constants"
import { fetchBananaRouterIdentity } from "./identity"
import { fetchBananaRouterData, invalidBananaRouterResponse } from "./transport"

/** One window aggregate from `/api/user/stats/overview`. */
type BananaRouterOverview = {
  totalCost: number
  requestCount: number
  successRate: number
  avgLatencySec: number
}

/**
 * Reads the console's own window aggregate. The dashboard calls this with the
 * day window it displays, so the request mirrors that shape.
 */
async function fetchOverview(
  request: ApiServiceAccountRequest,
  startDate: string,
  endDate: string,
): Promise<BananaRouterOverview> {
  const endpoint = BANANAROUTER_ENDPOINTS.StatsOverview
  const body = await fetchBananaRouterData(
    request,
    `${endpoint}?startDate=${startDate}&endDate=${endDate}`,
  )
  if (!isRecord(body)) return invalidBananaRouterResponse(endpoint)
  const number = (value: unknown) => {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0)
      return invalidBananaRouterResponse(endpoint)
    return value
  }
  return {
    totalCost: number(body.totalCost),
    requestCount: number(body.requestCount),
    successRate: number(body.successRate),
    avgLatencySec: number(body.avgLatencySec),
  }
}

/**
 * Reads the request-log summary. It is the only route that publishes a
 * deployment-computed "today" counter (`todayRequestCount`), so the extension
 * uses it instead of inventing its own day split over request logs.
 */
async function fetchTodayRequestCount(
  request: ApiServiceAccountRequest,
): Promise<number> {
  const endpoint = BANANAROUTER_ENDPOINTS.RequestLogs
  const body = await fetchBananaRouterData(
    request,
    `${endpoint}?page=1&pageSize=1`,
  )
  if (!isRecord(body) || !isRecord(body.summary))
    return invalidBananaRouterResponse(endpoint)
  const today = body.summary.todayRequestCount
  if (typeof today !== "number" || !Number.isFinite(today) || today < 0)
    return invalidBananaRouterResponse(endpoint)
  return today
}

/**
 * Account dashboard data for BananaRouter.
 *
 * Balance is the console's stored CNY credit. The protocol publishes no
 * per-request token counts and no income concept anywhere, so those metrics are
 * reported unavailable rather than as zero.
 */
export async function fetchAccountData(
  request: ApiServiceAccountRequest,
): Promise<AccountData> {
  const identity = await fetchBananaRouterIdentity(request)
  const scope = accountBalanceScope(request)
  const observedAt = Date.now()
  const asset = { kind: ASSET_KINDS.Currency, code: CURRENCIES.CNY } as const
  const source = {
    adapter: SITE_TYPES.BANANAROUTER,
    operation: BANANAROUTER_ENDPOINTS.Profile,
    contractVersion: "cny-balance/v1",
    kind: EVIDENCE_KINDS.Reported,
  } as const
  const result: AccountData = {
    ...accountBalanceObservation(
      scope,
      [
        balancePosition({
          id: "balance",
          collectionKey: WALLET_BALANCE_COLLECTION_KEY,
          scope,
          observedAt,
          asset,
          source,
          value: identity.balance,
          nature: BALANCE_NATURES.Prepaid,
          validity: { kind: BALANCE_VALIDITY_KINDS.NoExpiry },
        }),
      ],
      observedAt,
      FINANCIAL_ENUMERATION.Complete,
    ),
    today_quota_consumption: 0,
    today_requests_count: 0,
    today_prompt_tokens: 0,
    today_completion_tokens: 0,
    today_income: 0,
    todayStatsAvailability: createUnavailableTodayStatsAvailability(
      ACCOUNT_TODAY_METRIC_REASONS.NotCollected,
    ),
    checkIn: request.checkIn,
  }
  for (const key of ["tokens", "income"] as const)
    result.todayStatsAvailability![key] = {
      status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
      reason: ACCOUNT_TODAY_METRIC_REASONS.Unsupported,
    }
  if (request.includeTodayCashflow === false) return result

  const today = formatLocalDayKey()
  const readStat = async <T>(read: () => Promise<T>) => {
    try {
      return { value: await read() }
    } catch (error) {
      if (
        request.abortSignal?.aborted ||
        (error instanceof ApiError &&
          (error.statusCode === 401 ||
            error.statusCode === 403 ||
            error.code === API_ERROR_CODES.ACCOUNT_IDENTITY_MISMATCH))
      )
        throw error
      return { error }
    }
  }
  const [overviewResult, requestsResult] = await Promise.all([
    readStat(() => fetchOverview(request, today, today)),
    readStat(() => fetchTodayRequestCount(request)),
  ])
  const unavailableReason = (error: unknown) =>
    error instanceof ApiError && error.code === API_ERROR_CODES.JSON_PARSE_ERROR
      ? ACCOUNT_TODAY_METRIC_REASONS.InvalidPayload
      : ACCOUNT_TODAY_METRIC_REASONS.RequestFailed
  const usage: NonNullable<AccountData["usage"]> = {
    scope: ACCOUNT_USAGE_SCOPES.SiteToday,
    reportedDay: today,
    observedAt,
  }
  if (overviewResult.value !== undefined) {
    usage.cost = {
      asset,
      scope,
      amount: observeAmount(
        overviewResult.value.totalCost,
        {
          ...source,
          operation: BANANAROUTER_ENDPOINTS.StatsOverview,
          contractVersion: "cny-usage/v1",
        },
        observedAt,
      ),
    }
    // Site-day summary costs follow the site's reporting-period contract.
    result.today_quota_consumption = overviewResult.value.totalCost
    result.todayStatsAvailability!.consumption = {
      status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
      reason: ACCOUNT_TODAY_METRIC_REASONS.WrongPeriod,
    }
  } else {
    result.todayStatsAvailability!.consumption = {
      status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
      reason: unavailableReason(overviewResult.error),
    }
  }
  if (requestsResult.value !== undefined) {
    usage.totalRequests = requestsResult.value
    result.today_requests_count = requestsResult.value
    result.todayStatsAvailability!.requests = {
      status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
      reason: ACCOUNT_TODAY_METRIC_REASONS.WrongPeriod,
    }
  } else {
    result.todayStatsAvailability!.requests = {
      status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
      reason: unavailableReason(requestsResult.error),
    }
  }
  if (overviewResult.value !== undefined || requestsResult.value !== undefined)
    result.usage = usage
  return result
}

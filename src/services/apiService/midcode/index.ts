import { CURRENCIES } from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import type {
  AccountData,
  ApiServiceAccountRequest,
} from "~/services/accounts/accountDataModel"
import {
  accountBalanceObservation,
  accountBalanceScope,
  accountReportingScope,
} from "~/services/accounts/balanceSnapshot"
import { createUnavailableTodayStatsAvailability } from "~/services/accounts/metrics/accountTodayStats"
import { balancePosition, observeAmount } from "~/services/amounts/balance"
import { normalizeDecimalUnits } from "~/services/amounts/decimal"
import {
  ASSET_KINDS,
  EVIDENCE_KINDS,
  FINANCIAL_COVERAGE,
  FINANCIAL_ENUMERATION,
  FINANCIAL_SETTLEMENT_STATUSES,
  WALLET_BALANCE_COLLECTION_KEY,
} from "~/services/amounts/financialConstants"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import {
  ACCOUNT_TODAY_METRIC_REASONS,
  ACCOUNT_TODAY_METRIC_STATUSES,
} from "~/types/accountTodayStats"
import { isRecord } from "~/utils/core/object"

import {
  MIDCODE_CREDITS_PER_CNY,
  MIDCODE_DAY_TIME_ZONE,
  MIDCODE_ENDPOINTS,
  MIDCODE_FINANCIAL_CONTRACT_VERSION,
} from "./constants"
import { fetchMidcodeBalance, fetchMidcodeIdentity } from "./identity"
import { fetchMidcodeObject, invalidMidcodeResponse } from "./transport"

const TOKEN_STATS_PAGE_SIZE = 100
const TOKEN_STATS_MAX_PAGES = 5
const TOKEN_STATS_PAGE_LIMIT = "page-limit"
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000
const MIDCODE_UTC_OFFSET_MS = 8 * 60 * 60 * 1000

/** Abort/authentication failures must not be downgraded to partial statistics. */
function statisticsFailureReason(
  error: unknown,
  request: ApiServiceAccountRequest,
) {
  if (
    request.abortSignal?.aborted ||
    (error instanceof ApiError &&
      (error.statusCode === 401 ||
        error.statusCode === 403 ||
        error.code === API_ERROR_CODES.ACCOUNT_IDENTITY_MISMATCH))
  )
    throw error
  return error instanceof ApiError &&
    error.code === API_ERROR_CODES.JSON_PARSE_ERROR
    ? ACCOUNT_TODAY_METRIC_REASONS.InvalidPayload
    : ACCOUNT_TODAY_METRIC_REASONS.RequestFailed
}

/** `daily_requests` rows are labelled `MM-DD` by the console. */
export function midcodeTodayLabel(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: MIDCODE_DAY_TIME_ZONE,
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now)
  const month = parts.find((part) => part.type === "month")?.value ?? ""
  const day = parts.find((part) => part.type === "day")?.value ?? ""
  return month && day ? `${month}-${day}` : ""
}

const readCount = (value: unknown) =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : undefined

/** Today's request count is the sum of that day's success and failed buckets. */
function parseMidcodeTodayRequests(
  body: Record<string, unknown>,
  todayLabel: string,
) {
  const rows = body.daily_requests
  if (!Array.isArray(rows)) return null
  const row = rows.find((entry) => isRecord(entry) && entry.day === todayLabel)
  if (!row || !isRecord(row)) return null
  const success = readCount(row.success)
  const failed = readCount(row.failed)
  return {
    count: (success ?? 0) + (failed ?? 0),
    complete: success !== undefined && failed !== undefined,
  }
}

type MidcodeTokenTotals = {
  prompt: number
  completion: number
  complete: boolean
}

/**
 * `/api/user/stats/tokens` groups the current day by model, so today's totals
 * are the sum of the returned rows. Responses are paginated: an incomplete
 * read is reported as such instead of a partial sum.
 */
async function fetchMidcodeTodayTokenTotals(
  request: ApiServiceAccountRequest,
): Promise<MidcodeTokenTotals | typeof TOKEN_STATS_PAGE_LIMIT> {
  let prompt = 0
  let completion = 0
  let complete = true
  for (let page = 1; page <= TOKEN_STATS_MAX_PAGES; page += 1) {
    const body = await fetchMidcodeObject(
      request,
      `${MIDCODE_ENDPOINTS.TokenStats}?page=${page}&page_size=${TOKEN_STATS_PAGE_SIZE}`,
    )
    const items = body.items
    if (!Array.isArray(items))
      return invalidMidcodeResponse(MIDCODE_ENDPOINTS.TokenStats)
    for (const item of items) {
      if (!isRecord(item)) {
        complete = false
        continue
      }
      const input = readCount(item.non_cached_input_tokens)
      const cacheRead = readCount(item.cache_read_tokens)
      const cacheWrite = readCount(item.cache_creation_tokens)
      const output = readCount(item.output_tokens)
      if (
        input === undefined ||
        cacheRead === undefined ||
        cacheWrite === undefined ||
        output === undefined
      )
        complete = false
      prompt += (input ?? 0) + (cacheRead ?? 0) + (cacheWrite ?? 0)
      completion += output ?? 0
    }
    const total = typeof body.total === "number" ? body.total : items.length
    if (items.length === 0 || page * TOKEN_STATS_PAGE_SIZE >= total)
      return { prompt, completion, complete }
  }
  return TOKEN_STATS_PAGE_LIMIT
}

/**
 * Stored credit plus the console's own today counters. MidCode has no
 * subscription or allowance concept, so the balance is the only monetary
 * asset; income is unsupported rather than zero.
 */
export async function fetchAccountData(
  request: ApiServiceAccountRequest,
): Promise<AccountData> {
  const [, balance] = await Promise.all([
    fetchMidcodeIdentity(request),
    fetchMidcodeBalance(request),
  ])
  const observedAt = Date.now()
  const scope = accountBalanceScope(request)
  const todayStatsAvailability = createUnavailableTodayStatsAvailability(
    ACCOUNT_TODAY_METRIC_REASONS.NotCollected,
  )
  // Commission/referral earnings are not part of this account surface.
  todayStatsAvailability.income = {
    status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
    reason: ACCOUNT_TODAY_METRIC_REASONS.Unsupported,
  }
  const result: AccountData = {
    ...accountBalanceObservation(
      scope,
      [
        balancePosition({
          id: "balance_credits",
          collectionKey: WALLET_BALANCE_COLLECTION_KEY,
          scope,
          observedAt,
          asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.CNY },
          value: normalizeDecimalUnits(
            balance.credits,
            MIDCODE_CREDITS_PER_CNY,
          ),
          source: {
            adapter: SITE_TYPES.MIDCODE,
            operation: `${MIDCODE_ENDPOINTS.Balance}:balance_credits`,
            contractVersion: MIDCODE_FINANCIAL_CONTRACT_VERSION,
            kind: EVIDENCE_KINDS.Reported,
          },
        }),
      ],
      observedAt,
      FINANCIAL_ENUMERATION.Complete,
    ),
    today_requests_count: 0,
    today_prompt_tokens: 0,
    today_completion_tokens: 0,
    today_income: 0,
    todayStatsAvailability,
    checkIn: request.checkIn,
  }
  if (request.includeTodayCashflow === false) return result

  try {
    const stats = await fetchMidcodeObject(request, MIDCODE_ENDPOINTS.Stats)
    // Native daily consumption subtracts refunds posted today, including those
    // for earlier charges. Keep its signed net amount; balance rules differ.
    const todayConsumed = stats.today_consumed
    if (typeof todayConsumed !== "number" || !Number.isFinite(todayConsumed))
      return invalidMidcodeResponse(MIDCODE_ENDPOINTS.Stats)
    const usageObservedAt = Date.now()
    const day = new Date(usageObservedAt + MIDCODE_UTC_OFFSET_MS)
      .toISOString()
      .slice(0, 10)
    const start = Date.parse(`${day}T00:00:00+08:00`)
    result.settledConsumption = [
      {
        asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.CNY },
        amount: observeAmount(
          normalizeDecimalUnits(todayConsumed, MIDCODE_CREDITS_PER_CNY),
          {
            adapter: SITE_TYPES.MIDCODE,
            operation: `${MIDCODE_ENDPOINTS.Stats}:today_consumed`,
            contractVersion: MIDCODE_FINANCIAL_CONTRACT_VERSION,
            kind: EVIDENCE_KINDS.Reported,
          },
          usageObservedAt,
        ),
        scope: accountReportingScope(request),
        window: {
          start,
          end: start + MILLISECONDS_PER_DAY,
          timeZone: MIDCODE_DAY_TIME_ZONE,
        },
        settlement: FINANCIAL_SETTLEMENT_STATUSES.Settled,
        coverage: FINANCIAL_COVERAGE.Complete,
        cumulative: true,
      },
    ]
    todayStatsAvailability.consumption = {
      status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
      reason: ACCOUNT_TODAY_METRIC_REASONS.LegacyUnclassified,
    }
    const todayRequests = parseMidcodeTodayRequests(stats, midcodeTodayLabel())
    result.today_requests_count = todayRequests?.count ?? 0
    todayStatsAvailability.requests = todayRequests?.complete
      ? { status: ACCOUNT_TODAY_METRIC_STATUSES.Complete }
      : {
          status: ACCOUNT_TODAY_METRIC_STATUSES.Partial,
          reason: todayRequests
            ? ACCOUNT_TODAY_METRIC_REASONS.InvalidPayload
            : ACCOUNT_TODAY_METRIC_REASONS.SourcePartial,
        }
  } catch (error) {
    const reason = statisticsFailureReason(error, request)
    for (const key of ["consumption", "requests"] as const)
      todayStatsAvailability[key] = {
        status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
        reason,
      }
    return result
  }

  try {
    const totals = await fetchMidcodeTodayTokenTotals(request)
    if (totals === TOKEN_STATS_PAGE_LIMIT) {
      todayStatsAvailability.tokens = {
        status: ACCOUNT_TODAY_METRIC_STATUSES.Partial,
        reason: ACCOUNT_TODAY_METRIC_REASONS.PageLimit,
      }
      return result
    }
    result.today_prompt_tokens = totals.prompt
    result.today_completion_tokens = totals.completion
    todayStatsAvailability.tokens = totals.complete
      ? { status: ACCOUNT_TODAY_METRIC_STATUSES.Complete }
      : {
          status: ACCOUNT_TODAY_METRIC_STATUSES.Partial,
          reason: ACCOUNT_TODAY_METRIC_REASONS.InvalidPayload,
        }
  } catch (error) {
    todayStatsAvailability.tokens = {
      status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
      reason: statisticsFailureReason(error, request),
    }
  }
  return result
}

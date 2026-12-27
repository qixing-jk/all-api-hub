import { CURRENCIES, QUOTA_PER_USD } from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import { defineCurrentCookieRefresh } from "~/services/accountCredentialRecovery/savedRead"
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
import { parseDecimal } from "~/services/amounts/decimal"
import {
  ASSET_KINDS,
  BALANCE_NATURES,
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
import { getDayKeyFromUnixSeconds } from "~/utils/core/dayKey"
import { toOptionalFiniteNumber } from "~/utils/core/number"
import { isRecord } from "~/utils/core/object"

import { REFABLE_ENDPOINTS, REFABLE_WALLET_CONTRACT_VERSION } from "./constants"
import { fetchRefableIdentity } from "./identity"
import { withRefableSession } from "./session"
import { fetchRefableData, invalidRefableResponse } from "./transport"

/**
 * The console's day window is answered for the caller's offset with the
 * `+HH:MM` shape its own client sends (`+08:00` in China).
 */
export const refableTimezoneOffset = (): string => {
  const offsetMinutes = -new Date().getTimezoneOffset()
  const sign = offsetMinutes >= 0 ? "+" : "-"
  const absolute = Math.abs(offsetMinutes)
  const hours = String(Math.floor(absolute / 60)).padStart(2, "0")
  const minutes = String(absolute % 60).padStart(2, "0")
  return `${sign}${hours}:${minutes}`
}

const COLLECTED_TODAY_METRICS = ["consumption", "requests", "tokens"] as const

const nonNegativeNumber = (value: unknown): number | undefined => {
  const parsed = toOptionalFiniteNumber(value)
  return parsed !== undefined && parsed >= 0 ? parsed : undefined
}

/**
 * Stored cash balance is plain USD credit. Today's window comes from the same
 * `/api/usage/logs` summary the console's own Usage page reads, because it is
 * the only route that splits input from output tokens; `/api/usage/summary`
 * reports a single combined `totals.tokens` and no split, so reconstructing a
 * prompt/completion pair from it would invent numbers.
 */
export async function fetchAccountData(
  request: ApiServiceAccountRequest,
): Promise<AccountData> {
  return withRefableSession(request, async (scoped) => {
    const identity = await fetchRefableIdentity(scoped)
    return readBalance(scoped, identity)
  })
}

/** Collect dashboard facts for the verified account. */
async function readBalance(
  scoped: ApiServiceAccountRequest,
  identity: Awaited<ReturnType<typeof fetchRefableIdentity>>,
): Promise<AccountData> {
  const scope = accountBalanceScope(scoped, {
    walletId: String(identity.id),
  })
  const observedAt = Date.now()
  const todayStatsAvailability = createUnavailableTodayStatsAvailability(
    ACCOUNT_TODAY_METRIC_REASONS.NotCollected,
  )
  const result: AccountData = {
    ...accountBalanceObservation(
      scope,
      [
        balancePosition({
          id: "balance",
          collectionKey: WALLET_BALANCE_COLLECTION_KEY,
          scope,
          value: identity.balanceUsd,
          asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
          nature: BALANCE_NATURES.Prepaid,
          observedAt,
          source: {
            adapter: SITE_TYPES.REFABLE,
            operation: REFABLE_ENDPOINTS.AuthMe,
            contractVersion: REFABLE_WALLET_CONTRACT_VERSION,
            kind: EVIDENCE_KINDS.Reported,
            inputs: ["balance"],
          },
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
    todayStatsAvailability,
    checkIn: scoped.checkIn,
  }
  todayStatsAvailability.income = {
    status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
    reason: ACCOUNT_TODAY_METRIC_REASONS.Unsupported,
  }
  if (scoped.includeTodayCashflow === false) return result

  const offset = refableTimezoneOffset()
  // Older supported browsers accept IANA zones but reject numeric Intl zones.
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const requestedDay = getDayKeyFromUnixSeconds(Date.now() / 1000, timeZone)
  const endpoint = `${REFABLE_ENDPOINTS.UsageLogs}?range=today&tz=${encodeURIComponent(offset)}&page=1&size=1`
  try {
    const data = await fetchRefableData(scoped, endpoint)
    if (!isRecord(data) || !isRecord(data.summary))
      return invalidRefableResponse(endpoint)
    const summary = data.summary
    const parsedCost = parseDecimal(summary.cost)
    const cost = parsedCost?.startsWith("-") ? undefined : parsedCost
    const requests = nonNegativeNumber(summary.requests)
    const inputTokens = nonNegativeNumber(summary.input_tokens)
    const outputTokens = nonNegativeNumber(summary.output_tokens)
    if (
      cost === undefined ||
      requests === undefined ||
      inputTokens === undefined ||
      outputTokens === undefined
    )
      return invalidRefableResponse(endpoint)
    const costObservedAt = Date.now()
    // A fixed provider offset can describe a different midnight after a
    // clock change. The summary must match the whole device-local day.
    const start = Date.parse(`${requestedDay}T00:00:00`)
    if (
      getDayKeyFromUnixSeconds(costObservedAt / 1000, timeZone) !==
        requestedDay ||
      start !== Date.parse(`${requestedDay}T00:00:00${offset}`) ||
      costObservedAt <= start
    ) {
      for (const key of COLLECTED_TODAY_METRICS)
        todayStatsAvailability[key] = {
          status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
          reason: ACCOUNT_TODAY_METRIC_REASONS.WrongPeriod,
        }
      return result
    }
    result.today_quota_consumption = Number(cost) * QUOTA_PER_USD
    result.settledConsumption = [
      {
        asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
        scope: accountReportingScope(scoped, {
          walletId: String(identity.id),
        }),
        amount: observeAmount(
          cost,
          {
            adapter: SITE_TYPES.REFABLE,
            operation: REFABLE_ENDPOINTS.UsageLogs,
            contractVersion: REFABLE_WALLET_CONTRACT_VERSION,
            kind: EVIDENCE_KINDS.Reported,
            inputs: ["summary.cost"],
          },
          costObservedAt,
        ),
        window: { start, end: costObservedAt, timeZone },
        settlement: FINANCIAL_SETTLEMENT_STATUSES.Settled,
        coverage: FINANCIAL_COVERAGE.Complete,
        cumulative: true,
      },
    ]
    result.today_requests_count = requests
    result.today_prompt_tokens = inputTokens
    result.today_completion_tokens = outputTokens
    for (const key of COLLECTED_TODAY_METRICS)
      todayStatsAvailability[key] = {
        status: ACCOUNT_TODAY_METRIC_STATUSES.Complete,
      }
  } catch (error) {
    if (
      scoped.abortSignal?.aborted ||
      (error instanceof ApiError &&
        (error.statusCode === 401 ||
          // A console business refusal (feature disabled) carries the site's
          // own message; a Cloudflare HTML 403 stays unattributed and is
          // recorded as an unknown window instead of failing the balance.
          (error.statusCode === 403 && !error.unattributedMessage) ||
          error.code === API_ERROR_CODES.ACCOUNT_IDENTITY_MISMATCH))
    )
      throw error
    const reason =
      error instanceof ApiError &&
      error.code === API_ERROR_CODES.JSON_PARSE_ERROR
        ? ACCOUNT_TODAY_METRIC_REASONS.InvalidPayload
        : ACCOUNT_TODAY_METRIC_REASONS.RequestFailed
    for (const key of COLLECTED_TODAY_METRICS)
      todayStatsAvailability[key] = {
        status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
        reason,
      }
  }
  return result
}

export const refreshAccount = defineCurrentCookieRefresh({
  identity: fetchRefableIdentity,
  readBalance,
  withSession: withRefableSession,
})

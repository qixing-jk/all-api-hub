import { ACCOUNT_USAGE_SCOPES } from "~/constants/accountUsage"
import { CURRENCIES, QUOTA_PER_USD } from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import { defineCookieAccountRefresh } from "~/services/accountCredentialRecovery/savedRead"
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
  BALANCE_NATURES,
  EVIDENCE_KINDS,
  FINANCIAL_ENUMERATION,
} from "~/services/amounts/financialConstants"
import { isAuthenticationRequiredError } from "~/services/apiTransport/errors"
import type { AccountUsageSummary } from "~/types"
import {
  ACCOUNT_TODAY_METRIC_REASONS,
  ACCOUNT_TODAY_METRIC_STATUSES,
} from "~/types/accountTodayStats"
import { isRecord } from "~/utils/core/object"

import { ROUTERPARK_CENTS_PER_USD, ROUTERPARK_ENDPOINTS } from "./constants"
import {
  fetchRouterParkIdentity,
  withRouterParkAccountSession,
} from "./identity"
import {
  invalidRouterParkResponse,
  readRouterPark,
  routerParkCents,
  routerParkEnvelopeData,
  routerparkSavedSession,
} from "./transport"

/** Both published representations must agree within half a cent. */
function readReportedUsd(
  centsValue: unknown,
  usdValue: unknown,
  endpoint: string,
) {
  const cents = routerParkCents(centsValue, endpoint)
  if (typeof usdValue !== "string" || !/^\d+(\.\d+)?$/.test(usdValue.trim()))
    return invalidRouterParkResponse(endpoint)
  const usd = Number(usdValue)
  if (
    !Number.isFinite(usd) ||
    Math.abs(usd - cents / ROUTERPARK_CENTS_PER_USD) >
      0.5 / ROUTERPARK_CENTS_PER_USD
  )
    return invalidRouterParkResponse(endpoint)
  return { cents, displayUsd: usdValue }
}

/**
 * Account balance, today's counters and lifetime usage. `/api/user/stats`
 * reports all three; the separate `/api/user/balance` route answers the same
 * balance with a different envelope when an inference key authenticates it, so
 * it is not read here.
 *
 * The console renders these same fields under 今日用量 / 本月用量 / 总消费, so
 * `daily_*` is the site's own "today" rather than an unlabelled rolling window.
 * Verified 2026-11-03 against the console's 额度用量 tab.
 */
export async function fetchAccountData(
  request: ApiServiceAccountRequest,
): Promise<AccountData> {
  return withRouterParkAccountSession(request, (scoped) =>
    buildAccountData(scoped),
  )
}

type RouterParkProfile = { id: string }

export const refreshAccount = defineCookieAccountRefresh<RouterParkProfile>({
  session: routerparkSavedSession,
  identity: async (request) => ({
    id: (await fetchRouterParkIdentity(request)).id,
  }),
  readBalance: (request) => buildAccountData(request),
  isRejected: isAuthenticationRequiredError,
})

/** Build Router Park balance and usage facts from the verified stats route. */
async function buildAccountData(
  request: ApiServiceAccountRequest,
): Promise<AccountData> {
  const endpoint = ROUTERPARK_ENDPOINTS.Stats
  const data = routerParkEnvelopeData(
    await readRouterPark(request, endpoint),
    endpoint,
  )
  if (!isRecord(data) || !isRecord(data.balance) || !isRecord(data.usage))
    return invalidRouterParkResponse(endpoint)

  const balance = readReportedUsd(
    data.balance.amount,
    data.balance.amount_usd,
    endpoint,
  )

  const usage = data.usage
  const totalSpendCents = routerParkCents(usage.total_spend, endpoint)
  const totalRequests = routerParkCents(usage.total_requests, endpoint)
  const totalTokens = routerParkCents(usage.total_tokens, endpoint)
  const dailySpend = readReportedUsd(
    usage.daily_spend,
    usage.daily_spend_usd,
    endpoint,
  )
  const dailyRequests = routerParkCents(usage.daily_requests, endpoint)
  const dailyTokens = routerParkCents(usage.daily_tokens, endpoint)
  const todayStatsAvailability = createUnavailableTodayStatsAvailability(
    ACCOUNT_TODAY_METRIC_REASONS.Unsupported,
  )
  // The deployment reports its own day without a timezone or boundaries.
  // Keep those counters visible as a site report, outside local-day totals.
  // It publishes no per-day award total, so income remains unsupported.
  for (const metric of ["consumption", "requests", "tokens"] as const)
    todayStatsAvailability[metric] = {
      status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
      reason: ACCOUNT_TODAY_METRIC_REASONS.WrongPeriod,
    }

  const capturedAt = Date.now()
  const scope = accountBalanceScope(request)
  const asset = { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD } as const
  const source = {
    adapter: SITE_TYPES.ROUTERPARK,
    operation: endpoint,
    contractVersion: "1",
    kind: EVIDENCE_KINDS.Reported,
  } as const

  const lifetimeUsage: AccountUsageSummary = {
    scope: ACCOUNT_USAGE_SCOPES.Lifetime,
    observedAt: capturedAt,
    totalRequests,
    totalTokens,
    cost: {
      asset,
      scope: accountReportingScope(request),
      amount: observeAmount(
        normalizeDecimalUnits(totalSpendCents, ROUTERPARK_CENTS_PER_USD),
        { ...source, inputs: ["usage.total_spend"] },
        capturedAt,
      ),
    },
  }

  return {
    ...accountBalanceObservation(
      scope,
      [
        balancePosition({
          id: "balance",
          scope,
          asset,
          value: balance.displayUsd,
          nature: BALANCE_NATURES.Prepaid,
          source: { ...source, inputs: ["balance.amount_usd"] },
          observedAt: capturedAt,
        }),
      ],
      capturedAt,
      FINANCIAL_ENUMERATION.Complete,
    ),
    today_quota_consumption:
      (dailySpend.cents / ROUTERPARK_CENTS_PER_USD) * QUOTA_PER_USD,
    // The API reports one combined token count for the day; splitting it
    // between prompt and completion would invent a ratio.
    today_prompt_tokens: dailyTokens,
    today_completion_tokens: 0,
    today_requests_count: dailyRequests,
    today_income: 0,
    todayStatsAvailability,
    usage: lifetimeUsage,
    usageObservations: [
      lifetimeUsage,
      {
        scope: ACCOUNT_USAGE_SCOPES.SiteToday,
        observedAt: capturedAt,
        totalRequests: dailyRequests,
        totalTokens: dailyTokens,
        cost: {
          asset,
          scope: accountReportingScope(request),
          amount: observeAmount(
            dailySpend.displayUsd,
            { ...source, inputs: ["usage.daily_spend_usd"] },
            capturedAt,
          ),
        },
      },
    ],
    checkIn: request.checkIn,
  }
}

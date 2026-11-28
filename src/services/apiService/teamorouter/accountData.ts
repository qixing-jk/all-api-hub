import { ACCOUNT_USAGE_SCOPES } from "~/constants/accountUsage"
import { CURRENCIES } from "~/constants/money"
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
import { SITE_TYPES } from "~/services/accountSiteDefinitions/identifiers"
import { balancePosition, observeAmount } from "~/services/amounts/balance"
import {
  ASSET_KINDS,
  BALANCE_NATURES,
  BALANCE_ROLES,
  EVIDENCE_KINDS,
  FINANCIAL_ENUMERATION,
  WALLET_BALANCE_COLLECTION_KEY,
} from "~/services/amounts/financialConstants"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import {
  ACCOUNT_TODAY_METRIC_REASONS,
  ACCOUNT_TODAY_METRIC_STATUSES,
} from "~/types/accountTodayStats"
import { formatLocalDayKey } from "~/utils/core/dayKey"
import { isRecord } from "~/utils/core/object"

import { TEAMO_ROUTER_ENDPOINTS } from "./constants"
import { fetchTeamorouterIdentity } from "./identity"
import { fetchTeamorouterOrgId } from "./organization"
import {
  invalidTeamorouterResponse,
  parseNonNegativeInteger,
  requireUsdDecimal,
} from "./parsing"
import { fetchTeamorouterPayload } from "./transport"

export type TeamorouterBalance = {
  /** Whole wallet credit, including funds currently frozen. */
  totalUsd: string
  /** Authoritative spendable amount. */
  availableUsd: string
  frozenUsd: string
  lifetimeSpentUsd: string
  status: string
  currency: string
}

/** Reads the prepaid USD wallet. `currency` must stay USD to be compared or converted. */
function parseTeamorouterBalance(body: unknown): TeamorouterBalance {
  const endpoint = TEAMO_ROUTER_ENDPOINTS.Balance
  if (!isRecord(body)) return invalidTeamorouterResponse(endpoint)
  const currency = typeof body.currency === "string" ? body.currency : ""
  if (currency.toUpperCase() !== CURRENCIES.USD)
    return invalidTeamorouterResponse(endpoint)
  let totalUsd: string
  let availableUsd: string
  let frozenUsd: string
  let lifetimeSpentUsd: string
  try {
    totalUsd = requireUsdDecimal(body.total_balance)
    availableUsd = requireUsdDecimal(body.available_balance)
    frozenUsd = requireUsdDecimal(body.frozen_balance)
    lifetimeSpentUsd = requireUsdDecimal(body.lifetime_spent)
  } catch {
    return invalidTeamorouterResponse(endpoint)
  }
  return {
    totalUsd,
    availableUsd,
    frozenUsd,
    lifetimeSpentUsd,
    status: typeof body.status === "string" ? body.status : "",
    currency: currency.toUpperCase(),
  }
}

/** Reads the org-scoped wallet for the resolved organisation. */
async function fetchTeamorouterBalance(
  request: ApiServiceRequest,
  orgId: string,
): Promise<TeamorouterBalance> {
  return parseTeamorouterBalance(
    await fetchTeamorouterPayload(
      request,
      `${TEAMO_ROUTER_ENDPOINTS.Balance}?org_id=${encodeURIComponent(orgId)}`,
    ),
  )
}

export type TeamorouterUsageWindow = {
  costUsd: string
  promptTokens: number
  completionTokens: number
}

/**
 * Reads the token/cost totals for one time window. The console's own usage page
 * rolls up the same `daily`/`models` rows; the payload carries no request
 * counter (its "requests" column is a discount-sample count), so request totals
 * stay unreported instead of being derived from unrelated fields.
 * The gateway requires local `YYYY-MM-DD` dates; ISO timestamps return HTTP 400
 * (`invalid_request: invalid start`, verified 2026-11-02).
 */
async function fetchTeamorouterUsageWindow(
  request: ApiServiceRequest,
  orgId: string,
  start: Date,
  end: Date,
): Promise<TeamorouterUsageWindow> {
  const endpoint = TEAMO_ROUTER_ENDPOINTS.UsageSummary(orgId)
  const query = new URLSearchParams({
    start: formatLocalDayKey(start),
    end: formatLocalDayKey(end),
  })
  const data = await fetchTeamorouterPayload(
    request,
    `${endpoint}?${query.toString()}`,
  )
  if (!isRecord(data)) return invalidTeamorouterResponse(endpoint)
  let costUsd: string
  try {
    costUsd = requireUsdDecimal(data.total_cost)
  } catch {
    return invalidTeamorouterResponse(endpoint)
  }
  const promptTokens = parseNonNegativeInteger(data.total_prompt_tokens)
  const completionTokens = parseNonNegativeInteger(data.total_completion_tokens)
  if (promptTokens === null || completionTokens === null)
    return invalidTeamorouterResponse(endpoint)
  return { costUsd, promptTokens, completionTokens }
}

/** Preserves the spendable wallet and its native ledger/reservation facts separately. */
function toBalanceObservation(
  request: ApiServiceAccountRequest,
  orgId: string,
  balance: TeamorouterBalance,
) {
  const scope = accountBalanceScope(request, { organizationId: orgId })
  const observedAt = Date.now()
  const source = {
    adapter: SITE_TYPES.TEAMO_ROUTER,
    operation: TEAMO_ROUTER_ENDPOINTS.Balance,
    contractVersion: "usd-wallet/v1",
    kind: EVIDENCE_KINDS.Reported,
  } as const
  return accountBalanceObservation(
    scope,
    (
      [
        ["available_balance", BALANCE_ROLES.Available, balance.availableUsd],
        ["total_balance", BALANCE_ROLES.Ledger, balance.totalUsd],
        ["frozen_balance", BALANCE_ROLES.Reserved, balance.frozenUsd],
      ] as const
    ).map(([id, role, value]) =>
      balancePosition({
        id,
        role,
        value,
        collectionKey: WALLET_BALANCE_COLLECTION_KEY,
        scope,
        observedAt,
        asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
        nature: BALANCE_NATURES.Prepaid,
        source: { ...source, inputs: [id] },
      }),
    ),
    observedAt,
    FINANCIAL_ENUMERATION.Complete,
  )
}

const startOfLocalDay = (now: Date): Date => {
  const start = new Date(now.getTime())
  start.setHours(0, 0, 0, 0)
  return start
}

/** Fetches identity, org scope, wallet balance and today's usage in one refresh. */
export async function fetchAccountData(
  request: ApiServiceAccountRequest,
): Promise<AccountData> {
  const orgId = await fetchTeamorouterOrgId(request)
  // Identity verifies the credential still belongs to the saved account before
  // any org-scoped read is trusted.
  const [, balance] = await Promise.all([
    fetchTeamorouterIdentity(request),
    fetchTeamorouterBalance(request, orgId),
  ])

  const result: AccountData = {
    ...toBalanceObservation(request, orgId, balance),
    today_quota_consumption: 0,
    today_prompt_tokens: 0,
    today_completion_tokens: 0,
    today_requests_count: 0,
    today_income: 0,
    todayStatsAvailability: createUnavailableTodayStatsAvailability(
      ACCOUNT_TODAY_METRIC_REASONS.Unsupported,
    ),
    checkIn: request.checkIn,
  }
  if (request.includeTodayCashflow === false) return result

  try {
    const end = new Date()
    const usage = await fetchTeamorouterUsageWindow(
      request,
      orgId,
      startOfLocalDay(end),
      end,
    )
    // Calendar-day queries do not establish the gateway's timezone or settlement window.
    const observedAt = Date.now()
    result.usage = {
      scope: ACCOUNT_USAGE_SCOPES.SiteToday,
      observedAt,
      reportedDay: formatLocalDayKey(end),
      totalTokens: usage.promptTokens + usage.completionTokens,
      cost: {
        scope: accountReportingScope(request, { organizationId: orgId }),
        asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
        amount: observeAmount(
          usage.costUsd,
          {
            adapter: SITE_TYPES.TEAMO_ROUTER,
            operation: `${TEAMO_ROUTER_ENDPOINTS.UsageSummary(orgId)}:total_cost`,
            contractVersion: "calendar-day-usd/v1",
            kind: EVIDENCE_KINDS.Reported,
          },
          observedAt,
        ),
      },
    }
    result.today_prompt_tokens = usage.promptTokens
    result.today_completion_tokens = usage.completionTokens
    for (const key of ["consumption", "tokens"] as const)
      result.todayStatsAvailability![key] = {
        status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
        reason: ACCOUNT_TODAY_METRIC_REASONS.WrongPeriod,
      }
  } catch (error) {
    // Credential and account-scope failures must stay visible; only the optional
    // usage window degrades to unavailable metrics.
    if (
      request.abortSignal?.aborted ||
      (error instanceof ApiError &&
        (error.statusCode === 401 ||
          error.statusCode === 403 ||
          error.code === API_ERROR_CODES.ACCOUNT_IDENTITY_MISMATCH))
    )
      throw error
    const reason =
      error instanceof ApiError &&
      error.code === API_ERROR_CODES.JSON_PARSE_ERROR
        ? ACCOUNT_TODAY_METRIC_REASONS.InvalidPayload
        : ACCOUNT_TODAY_METRIC_REASONS.RequestFailed
    for (const key of ["consumption", "tokens"] as const)
      result.todayStatsAvailability![key] = {
        status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
        reason,
      }
  }
  return result
}

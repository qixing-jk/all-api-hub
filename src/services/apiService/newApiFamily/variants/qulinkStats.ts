import { ACCOUNT_USAGE_SCOPES } from "~/constants/accountUsage"
import { SITE_TYPES } from "~/constants/siteType"
import type {
  AccountData,
  ApiServiceAccountRequest,
  TodayIncomeDataWithAvailability,
  TodayUsageDataWithAvailability,
} from "~/services/accounts/accountDataModel"
import {
  accountBalanceObservation,
  accountBalanceScope,
  accountReportingScope,
} from "~/services/accounts/balanceSnapshot"
import { balancePosition, observeAmount } from "~/services/amounts/balance"
import {
  normalizeDecimalUnits,
  parseDecimal,
  sumDecimals,
} from "~/services/amounts/decimal"
import {
  BALANCE_LABEL_KEYS,
  BALANCE_RELATIONS,
  BALANCE_ROLES,
  EVIDENCE_KINDS,
  FINANCIAL_COVERAGE,
  FINANCIAL_ENUMERATION,
  FINANCIAL_SETTLEMENT_STATUSES,
  INCOME_CLASSIFICATIONS,
  WALLET_BALANCE_COLLECTION_KEY,
} from "~/services/amounts/financialConstants"
import type { TodayTimestampRange } from "~/services/apiService/newApiFamily/default/accountDataUtils"
import { NEW_API_FINANCIAL_CONTRACT_VERSIONS } from "~/services/apiService/newApiFamily/financialContractVersions"
import {
  newApiFinancialAmount,
  QULINK_POINTS_ASSET,
} from "~/services/apiService/newApiFamily/quotaAsset"
import { newApiFamilyRequests } from "~/services/apiService/newApiFamily/request"
import {
  QULINK_DAY_MS,
  QULINK_DAY_TIME_ZONE,
  QULINK_POINTS_WALLET_ENDPOINT,
  qulinkDay,
} from "~/services/apiService/newApiFamily/variants/qulinkPoints"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import {
  ACCOUNT_TODAY_METRIC_REASONS as reasons,
  ACCOUNT_TODAY_METRIC_STATUSES as statuses,
} from "~/types"

const WALLET_COMPONENTS = {
  Ordinary: "ordinary",
  Subscriptions: "subscriptions",
} as const

interface QulinkPointsWalletResponse {
  micro_per_point?: unknown
  wallets?: {
    ordinary?: { free?: unknown }
    subscriptions?: { free?: unknown }
    available?: {
      free?: unknown
    }
  }
}

interface QulinkPointsWalletBalance {
  microPerPoint?: string
  microPoints?: string
  points?: string
  components: {
    id: (typeof WALLET_COMPONENTS)[keyof typeof WALLET_COMPONENTS]
    raw?: string
    value?: string
  }[]
}

/** Read the available wallet total and normalize its declared micro-unit scale. */
export async function fetchQulinkPointsWalletBalance(
  request: ApiServiceRequest,
): Promise<QulinkPointsWalletBalance> {
  const response =
    await newApiFamilyRequests.payload<QulinkPointsWalletResponse>(request, {
      endpoint: QULINK_POINTS_WALLET_ENDPOINT,
    })
  const microPoints = parseDecimal(response?.wallets?.available?.free)
  const microPerPoint = parseDecimal(response?.micro_per_point)
  const scale = microPerPoint === undefined ? Number.NaN : Number(microPerPoint)
  const toPoints = (raw: string | undefined) =>
    raw !== undefined && Number.isSafeInteger(scale) && scale > 0
      ? normalizeDecimalUnits(raw, scale)
      : undefined
  const points = toPoints(microPoints)
  return {
    components: Object.values(WALLET_COMPONENTS).flatMap((id) => {
      const component = response?.wallets?.[id]
      if (component === undefined) return []
      const raw = parseDecimal(component?.free)
      return [{ id, raw, value: toPoints(raw) }]
    }),
    ...(microPoints !== undefined ? { microPoints } : {}),
    ...(microPerPoint !== undefined ? { microPerPoint } : {}),
    ...(points !== undefined ? { points } : {}),
  }
}

/** Preserve the source amounts even if the wallet scale cannot be normalized. */
export async function fetchQulinkBalance(
  request: ApiServiceAccountRequest,
  fallbackAdapter: string,
) {
  const [wallet, paid] = await Promise.all([
    fetchQulinkPointsWalletBalance(request),
    fetchPaidUsage(request).catch(() => undefined),
  ])
  const observedAt = Date.now()
  const scope = accountBalanceScope(request)
  const amountInputs =
    wallet.microPoints !== undefined && wallet.microPerPoint !== undefined
      ? {
          "wallets.available.free": wallet.microPoints,
          micro_per_point: wallet.microPerPoint,
        }
      : undefined
  const source = {
    adapter: request.siteType ?? fallbackAdapter,
    operation: QULINK_POINTS_WALLET_ENDPOINT,
    contractVersion: NEW_API_FINANCIAL_CONTRACT_VERSIONS.QulinkPointsWallet,
    kind: EVIDENCE_KINDS.Reported,
    inputs: ["wallets.available.free", "micro_per_point"],
    ...(amountInputs ? { amountInputs } : {}),
  }
  const pointBalance = balancePosition({
    id: "available-points",
    collectionKey: WALLET_BALANCE_COLLECTION_KEY,
    scope,
    asset: QULINK_POINTS_ASSET,
    value: wallet.points,
    source,
    observedAt,
  })
  const components = wallet.components.map(({ id, raw, value }) => {
    const path = "wallets." + id + ".free"
    return balancePosition({
      id,
      scope,
      asset: QULINK_POINTS_ASSET,
      value,
      observedAt,
      collectionKey: WALLET_BALANCE_COLLECTION_KEY,
      parentId: pointBalance.id,
      relation: BALANCE_RELATIONS.Component,
      labelKey:
        id === WALLET_COMPONENTS.Ordinary
          ? BALANCE_LABEL_KEYS.Normal
          : BALANCE_LABEL_KEYS.Subscription,
      source: {
        ...source,
        inputs: [path, "micro_per_point"],
        amountInputs:
          wallet.microPerPoint && raw !== undefined
            ? { [path]: raw, micro_per_point: wallet.microPerPoint }
            : undefined,
      },
    })
  })
  return {
    ...accountBalanceObservation(
      scope,
      [pointBalance, ...components, ...(paid ? [paid.position] : [])],
      observedAt,
      FINANCIAL_ENUMERATION.Complete,
    ),
    ...(paid?.usage ? { usage: paid.usage } : {}),
  }
}

/**
 * The distribution dashboard divides quota and used_quota by 500,000 before
 * currency display. Package spend is shown separately with no overlap guarantee.
 * Keep this ledger out of the points summary and Shanghai daily cashflow.
 */
async function fetchPaidUsage(request: ApiServiceAccountRequest) {
  const endpoint = "/api/dist/user/usage"
  const data = await newApiFamilyRequests.data<{
    quota?: unknown
    used_quota?: unknown
    request_count?: number
  }>(request, { endpoint })
  if (!data || Array.isArray(data)) return undefined
  const observedAt = Date.now()
  const balance = newApiFinancialAmount(
    data.quota,
    request.baseUrl,
    SITE_TYPES.QULINK,
  )
  const used = newApiFinancialAmount(
    data.used_quota,
    request.baseUrl,
    SITE_TYPES.QULINK,
  )
  const source = {
    adapter: SITE_TYPES.QULINK,
    operation: endpoint,
    contractVersion: balance.contractVersion,
    kind: EVIDENCE_KINDS.Reported,
  }
  const position = balancePosition({
    id: "paid-quota",
    scope: accountBalanceScope(request),
    role: BALANCE_ROLES.Ledger,
    asset: balance.asset,
    value: balance.value,
    observedAt,
    source: {
      ...source,
      inputs: ["quota"],
      amountInputs: balance.amountInputs,
    },
  })
  const totalRequests =
    typeof data.request_count === "number" &&
    Number.isSafeInteger(data.request_count) &&
    data.request_count >= 0
      ? data.request_count
      : undefined
  const usage =
    used.value !== undefined || totalRequests !== undefined
      ? {
          scope: ACCOUNT_USAGE_SCOPES.Lifetime,
          observedAt,
          totalRequests,
          ...(used.value !== undefined
            ? {
                cost: {
                  scope: accountReportingScope(request),
                  asset: used.asset,
                  amount: observeAmount(
                    used.value,
                    {
                      ...source,
                      inputs: ["used_quota"],
                      amountInputs: used.amountInputs
                        ? { used_quota: used.amountInputs.quota }
                        : undefined,
                    },
                    observedAt,
                  ),
                },
              }
            : {}),
        }
      : undefined
  return { position, usage }
}

const USAGE_ENDPOINT = "/api/points/usage"
const LEDGER_ENDPOINT = "/api/points/ledger"
const unavailable = {
  status: statuses.Unavailable,
  reason: reasons.RequestFailed,
} as const
const nativeOnly = {
  status: statuses.Unavailable,
  reason: reasons.LegacyUnclassified,
} as const
const complete = { status: statuses.Complete } as const

/** The console's usage filter accepts Shanghai calendar dates, not UTC timestamps. */
function pointsDay(now: number) {
  const day = qulinkDay(now)
  const start = Date.parse(day + "T00:00:00+08:00")
  return {
    day,
    window: {
      start,
      end: start + QULINK_DAY_MS,
      timeZone: QULINK_DAY_TIME_ZONE,
    },
  }
}

/** Attach the reporting wallet and the console calendar to a points amount. */
function dailyFact(
  request: ApiServiceAccountRequest,
  operation: string,
  value: string,
  now: number,
) {
  return {
    asset: QULINK_POINTS_ASSET,
    scope: accountReportingScope(
      request,
      request.auth.userId ? { walletId: "user:" + request.auth.userId } : {},
    ),
    amount: observeAmount(
      value,
      {
        adapter: "qulink",
        operation,
        contractVersion: NEW_API_FINANCIAL_CONTRACT_VERSIONS.QulinkPointsStats,
        kind: EVIDENCE_KINDS.Reported,
      },
      now,
    ),
    window: pointsDay(now).window,
    cumulative: true as const,
    coverage: FINANCIAL_COVERAGE.Complete,
  }
}

/** /dist/user/usage.quota is the paid balance. Only the points report describes these calls. */
export async function fetchPointsUsage(
  request: ApiServiceAccountRequest,
  local: TodayTimestampRange,
): Promise<
  TodayUsageDataWithAvailability & Pick<AccountData, "settledConsumption">
> {
  const now = Date.now()
  const { day, window } = pointsDay(now)
  // The legacy counters have no window metadata. Only include matching local days.
  const counterAvailability =
    window.start === local.start * 1000 && window.end === (local.end + 1) * 1000
      ? complete
      : { status: statuses.Unavailable, reason: reasons.WrongPeriod }
  const query = new URLSearchParams({
    page: "1",
    pageSize: "20",
    timezone: QULINK_DAY_TIME_ZONE,
    startDate: day,
    endDate: day,
  })
  try {
    const data = await newApiFamilyRequests.payload<{
      partial: boolean
      ambiguousFreeOverlap?: boolean
      micro_per_point: number
      summary: {
        requests: number
        inputTokens: number
        outputTokens: number
        freeMicro: number
        unverifiedChargeRequests: number
      }
    }>(request, { endpoint: USAGE_ENDPOINT + "?" + query })
    const {
      requests,
      inputTokens,
      outputTokens,
      freeMicro,
      unverifiedChargeRequests,
    } = data.summary
    if (
      data.partial ||
      data.ambiguousFreeOverlap === true ||
      ![requests, inputTokens, outputTokens].every(
        (v) => Number.isSafeInteger(v) && v >= 0,
      )
    )
      throw new Error("invalid_points_usage")
    const amount = normalizeDecimalUnits(freeMicro, data.micro_per_point)
    const valid = amount !== undefined && unverifiedChargeRequests === 0
    return {
      today_requests_count: requests,
      today_prompt_tokens: inputTokens,
      today_completion_tokens: outputTokens,
      today_quota_consumption: 0,
      todayStatsAvailability: {
        requests: counterAvailability,
        tokens: counterAvailability,
        consumption: valid ? nativeOnly : unavailable,
      },
      ...(valid
        ? {
            settledConsumption: [
              {
                ...dailyFact(request, USAGE_ENDPOINT, amount, now),
                settlement: FINANCIAL_SETTLEMENT_STATUSES.Settled,
              },
            ],
          }
        : {}),
    }
  } catch {
    return {
      today_requests_count: 0,
      today_prompt_tokens: 0,
      today_completion_tokens: 0,
      today_quota_consumption: 0,
      todayStatsAvailability: {
        requests: unavailable,
        tokens: unavailable,
        consumption: unavailable,
      },
    }
  }
}

/** The points ledger is newest first and uses raw quota per point, not wallet micro-units. */
export async function fetchPointsIncome(
  request: ApiServiceAccountRequest,
): Promise<
  TodayIncomeDataWithAvailability & Pick<AccountData, "reportedIncome">
> {
  const now = Date.now()
  const { window } = pointsDay(now)
  try {
    const values: string[] = []
    let cursor = ""
    for (;;) {
      const query = new URLSearchParams({
        page_size: "100",
        direction: "income",
      })
      if (cursor) query.set("cursor", cursor)
      const page = await newApiFamilyRequests.data<{
        items: { amount: number; created_at: number }[]
        next_cursor: string | null
        partial?: boolean
        raw_quota_per_point: number
      }>(request, { endpoint: LEDGER_ENDPOINT + "?" + query })
      if (page.partial || !Array.isArray(page.items))
        throw new Error("invalid_points_ledger")
      let earlier = false
      for (const row of page.items) {
        if (!Number.isFinite(row.created_at))
          throw new Error("invalid_points_date")
        if (row.created_at * 1000 < window.start) {
          earlier = true
          continue
        }
        if (row.created_at * 1000 >= window.end) continue
        const value = normalizeDecimalUnits(
          row.amount,
          page.raw_quota_per_point,
        )
        if (value === undefined) throw new Error("invalid_points_income")
        values.push(value)
      }
      if (earlier || page.next_cursor === null) break
      if (!(Number(page.next_cursor) > Number(cursor)))
        throw new Error("invalid_points_cursor")
      cursor = page.next_cursor
    }
    return {
      today_income: 0,
      todayStatsAvailability: { income: nativeOnly },
      reportedIncome: [
        {
          ...dailyFact(request, LEDGER_ENDPOINT, sumDecimals(values), now),
          classification: INCOME_CLASSIFICATIONS.Unclassified,
        },
      ],
    }
  } catch {
    return { today_income: 0, todayStatsAvailability: { income: unavailable } }
  }
}

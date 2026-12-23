import type {
  AccountAllowanceRefreshPart,
  AccountAllowanceSnapshot,
} from "~/services/accounts/allowances"
import type { ACCOUNT_REFRESH_FAILURE_MODES } from "~/services/accounts/refresh/constants"
import type {
  BalanceRefreshPart,
  BalanceSnapshot,
} from "~/services/amounts/balance"
import type { FinancialIncomeFact } from "~/services/amounts/income"
import type { FinancialConsumptionFact } from "~/services/amounts/usage"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import {
  type AccountIdentity,
  type AccountNativeBalance,
  type AccountSubscriptionSummary,
  type AccountTodayStatsAvailability,
  type AccountUsageRecord,
  type AccountUsageSummary,
  type CheckInConfig,
  type HealthStatusCode,
  type KimiOpenPlatformAuthConfig,
  type SiteAccount,
  type SiteHealthStatus,
  type Sub2ApiAuthConfig,
} from "~/types"

export interface TodayUsageData {
  today_quota_consumption: number
  today_prompt_tokens: number
  today_completion_tokens: number
  today_requests_count: number
}

export interface TodayIncomeData {
  today_income: number
}

export type TodayStatsData = TodayUsageData & TodayIncomeData

export type TodayUsageDataWithAvailability = TodayUsageData & {
  todayStatsAvailability: Pick<
    AccountTodayStatsAvailability,
    "consumption" | "requests" | "tokens"
  >
}

export type TodayIncomeDataWithAvailability = TodayIncomeData & {
  todayStatsAvailability: Pick<AccountTodayStatsAvailability, "income">
}

export interface AccountData extends Omit<
  TodayStatsData,
  "today_quota_consumption"
> {
  /** A precise native amount may have no equivalent legacy quota counter. */
  today_quota_consumption?: number
  reportedIncome?: FinancialIncomeFact[]
  allowances?: AccountAllowanceSnapshot
  allowanceRefreshParts?: AccountAllowanceRefreshPart[]
  settledConsumption?: FinancialConsumptionFact[]
  balance?: BalanceSnapshot
  balanceRefreshParts?: BalanceRefreshPart[]
  /** Accepted only from legacy fixtures/imports; current adapters emit balance. */
  quota?: number
  balanceUnavailable?: boolean
  nativeBalance?: AccountNativeBalance
  todayStatsAvailability?: AccountTodayStatsAvailability
  usage?: AccountUsageSummary
  usageObservations?: AccountUsageSummary[]
  subscription?: AccountSubscriptionSummary
  recentUsageRecords?: AccountUsageRecord[]
  checkIn: CheckInConfig
}

/**
 * Account-data related requests must include check-in config.
 *
 * Note: we keep `ApiServiceRequest` as the minimal/common request DTO, and only
 * extend it for flows that actually need extra fields (like check-in).
 */
export type ApiServiceAccountRequest = ApiServiceRequest & {
  checkIn: CheckInConfig
  siteType?: SiteAccount["site_type"]
  /**
   * Account-owned exchange rate (CNY per USD) used when parsing recharge/system
   * log text into quota units.
   *
   * The API service layer consumes this value but does not resolve it from
   * account storage.
   */
  exchangeRate?: number
  /**
   * Whether account refresh should include fetching "today cashflow" statistics
   * (today consumption/income plus token/request counts).
   *
   * When false, API services MUST skip the log pagination requests used solely
   * for today stats and return zeroed today fields instead.
   *
   * Default: true (when undefined).
   */
  includeTodayCashflow?: boolean
}

type RefreshAuthUpdate = {
  accessToken?: string
  userId?: AccountIdentity
  username?: string
  sub2apiAuth?: Sub2ApiAuthConfig
  kimiOpenPlatformAuth?: KimiOpenPlatformAuthConfig
}

type RefreshAccountResultBase = {
  healthStatus: HealthCheckResult
  /**
   * Optional auth/identity updates discovered during refresh.
   *
   * This is used by site implementations that can re-sync credentials from a
   * browser context (e.g., Sub2API JWT stored in localStorage) without
   * re-authenticating the user.
   */
  authUpdate?: RefreshAuthUpdate
}

export type RefreshAccountResult =
  | (RefreshAccountResultBase & {
      success: true
      data: AccountData
      /** Operation-local credentials for the selected status read, never persisted. */
      checkInRequest?: ApiServiceRequest
      /** A partial observation can be saved without restoring a disabled account. */
      canReEnable?: boolean
    })
  | (RefreshAccountResultBase & {
      success: false
      data?: never
      /** Mark saved observations stale only for the same credentials, without recording history. */
      failureMode?: typeof ACCOUNT_REFRESH_FAILURE_MODES.UnverifiedAccount
    })

export interface HealthCheckResult {
  status: SiteHealthStatus
  message: string
  /**
   * Optional machine-readable reason code for actionable UI.
   */
  code?: HealthStatusCode
}

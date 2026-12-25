import type { TFunction } from "i18next"

import { CURRENCIES, DEFAULT_USD_TO_CNY_RATE } from "~/constants/money"
import type { Amount, BalancePosition } from "~/services/amounts/balance"
import {
  compareDecimalProducts,
  parseDecimal,
} from "~/services/amounts/decimal"
import {
  ASSET_KINDS,
  type FINANCIAL_COVERAGE,
} from "~/services/amounts/financialConstants"
import type { AccountTodayMetricReason } from "~/types/accountTodayStats"

export const SITE_DAY_MODES = {
  Inline: "inline",
  Popover: "popover",
  Hotspot: "hotspot",
} as const

export type SiteDayMode = (typeof SITE_DAY_MODES)[keyof typeof SITE_DAY_MODES]

export type SiteDaySummaryMode = (typeof SITE_DAY_MODES)["Popover" | "Hotspot"]

export const SITE_DAY_GROUPS = {
  All: "all",
  Active: "active",
  Zero: "zero",
  Unknown: "unknown",
} as const

export type SiteDayGroup =
  (typeof SITE_DAY_GROUPS)[keyof typeof SITE_DAY_GROUPS]

export interface SiteDayUsagePanelReading {
  id: string
  label: string
  exchangeRate?: number
  lastKnown: boolean
  reportedDay?: string
  observedAt?: number
  window?: BalancePosition["window"]
  cost?: Amount
  costUnavailable?: boolean
  unavailableReason?: AccountTodayMetricReason
  accountId?: string
  costCoverage?: (typeof FINANCIAL_COVERAGE)[keyof typeof FINANCIAL_COVERAGE]
  requests?: number
  tokens?: number
}

export interface SiteDayBuckets {
  active: SiteDayUsagePanelReading[]
  zero: SiteDayUsagePanelReading[]
  unknown: SiteDayUsagePanelReading[]
}

export interface SiteDayBaseline {
  reportedDay?: string
  observedAt?: number
  window?: BalancePosition["window"]
  windowKey?: string
}

/** Splits readings into active, confirmed-zero and unknown groups. */
export function groupSiteDayReadings(
  readings: readonly SiteDayUsagePanelReading[],
): SiteDayBuckets {
  const active: SiteDayUsagePanelReading[] = []
  const zero: SiteDayUsagePanelReading[] = []
  const unknown: SiteDayUsagePanelReading[] = []
  for (const reading of readings) {
    const group = getSiteDayGroup(reading)
    if (group === SITE_DAY_GROUPS.Active) active.push(reading)
    else if (group === SITE_DAY_GROUPS.Zero) zero.push(reading)
    else unknown.push(reading)
  }
  active.sort(compareSiteDayUsage)
  return { active, zero, unknown }
}

/** Classifies one reading without treating unavailable amounts as zero. */
function getSiteDayGroup(reading: SiteDayUsagePanelReading): SiteDayGroup {
  const activityValues = [reading.requests, reading.tokens]
    .filter((value): value is number => value !== undefined)
    .map(Number)
  if (activityValues.some((value) => value > 0)) return SITE_DAY_GROUPS.Active
  if (reading.costUnavailable) return SITE_DAY_GROUPS.Unknown
  const values = [reading.cost?.value, reading.requests, reading.tokens]
    .filter((value): value is string | number => value !== undefined)
    .map(Number)
  if (values.some((value) => Number(value) > 0)) return SITE_DAY_GROUPS.Active
  if (values.length > 0 && values.every((value) => value === 0))
    return SITE_DAY_GROUPS.Zero
  return SITE_DAY_GROUPS.Unknown
}

/** Creates translated filter options with counts for each group. */
export function getSiteDayGroupOptions(
  buckets: SiteDayBuckets,
  t: TFunction,
  total: number,
) {
  return [
    {
      value: SITE_DAY_GROUPS.All,
      label: t("optionsOverview:usage.siteGroups.all", { number: total }),
    },
    {
      value: SITE_DAY_GROUPS.Active,
      label: t("optionsOverview:usage.siteGroups.active", {
        number: buckets.active.length,
      }),
    },
    {
      value: SITE_DAY_GROUPS.Zero,
      label: t("optionsOverview:usage.siteGroups.zero", {
        number: buckets.zero.length,
      }),
    },
    {
      value: SITE_DAY_GROUPS.Unknown,
      label: t("optionsOverview:usage.siteGroups.unknown", {
        number: buckets.unknown.length,
      }),
    },
  ] as const
}

/** Chooses the most common reporting context for the reading set. */
export function getSiteDayBaseline(
  readings: readonly SiteDayUsagePanelReading[],
): SiteDayBaseline {
  const reportedDay = getMostCommon(readings, (reading) => reading.reportedDay)
  const baseRows = reportedDay
    ? readings.filter((reading) => reading.reportedDay === reportedDay)
    : readings
  const observedAt = baseRows.reduce<number | undefined>(
    (latest, reading) =>
      reading.observedAt !== undefined &&
      (latest === undefined || reading.observedAt > latest)
        ? reading.observedAt
        : latest,
    undefined,
  )
  const windowKey = getMostCommon(readings, (reading) =>
    getWindowKey(reading.window),
  )
  return {
    reportedDay,
    observedAt,
    window: readings.find(
      (reading) => getWindowKey(reading.window) === windowKey,
    )?.window,
    windowKey,
  }
}

/** Returns the most frequent defined value selected from the readings. */
function getMostCommon<T>(
  readings: readonly SiteDayUsagePanelReading[],
  select: (reading: SiteDayUsagePanelReading) => T | undefined,
): T | undefined {
  const counts = new Map<T, number>()
  for (const reading of readings) {
    const value = select(reading)
    if (value !== undefined) counts.set(value, (counts.get(value) ?? 0) + 1)
  }
  return [...counts].sort((left, right) => right[1] - left[1])[0]?.[0]
}

/** Serializes the window fields used to compare reporting ranges. */
export function getWindowKey(
  window: BalancePosition["window"],
): string | undefined {
  return window ? `${window.start}:${window.end}:${window.timeZone}` : undefined
}

/** Orders exact currency values in CNY before tokens, requests and freshness. */
function compareSiteDayUsage(
  left: SiteDayUsagePanelReading,
  right: SiteDayUsagePanelReading,
): number {
  const costOrder = compareSiteDayCosts(left, right)
  if (costOrder !== 0) return costOrder
  const tokenOrder = (right.tokens ?? -1) - (left.tokens ?? -1)
  if (tokenOrder !== 0) return tokenOrder
  const requestOrder = (right.requests ?? -1) - (left.requests ?? -1)
  if (requestOrder !== 0) return requestOrder
  if (left.lastKnown !== right.lastKnown) return left.lastKnown ? 1 : -1
  const freshnessOrder = (right.observedAt ?? 0) - (left.observedAt ?? 0)
  return freshnessOrder || left.label.localeCompare(right.label)
}

/** Compares exact supported currency values before non-currency costs. */
function compareSiteDayCosts(
  left: SiteDayUsagePanelReading,
  right: SiteDayUsagePanelReading,
): number {
  const leftCurrency = getReferenceCurrencyProduct(left)
  const rightCurrency = getReferenceCurrencyProduct(right)
  if (leftCurrency && rightCurrency)
    return compareDecimalProducts(rightCurrency, leftCurrency)
  if (leftCurrency) return -1
  if (rightCurrency) return 1
  if (left.cost !== undefined && right.cost === undefined) return -1
  if (right.cost !== undefined && left.cost === undefined) return 1
  return 0
}

/** Converts supported currency costs to an exact CNY sorting product. */
function getReferenceCurrencyProduct(
  reading: SiteDayUsagePanelReading,
): readonly [string, string] | undefined {
  const cost = reading.cost
  if (cost?.asset.kind !== ASSET_KINDS.Currency) return undefined
  const value = parseDecimal(cost.value)
  if (value === undefined) return undefined
  if (cost.asset.code === CURRENCIES.CNY) return [value, "1"]
  if (cost.asset.code !== CURRENCIES.USD) return undefined
  const rawRate = reading.exchangeRate
  const rate =
    rawRate !== undefined && Number.isFinite(rawRate) && rawRate > 0
      ? parseDecimal(String(rawRate))
      : String(DEFAULT_USD_TO_CNY_RATE)
  return rate === undefined ? undefined : [value, rate]
}

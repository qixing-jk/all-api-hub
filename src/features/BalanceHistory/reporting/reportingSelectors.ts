import type { Asset } from "~/services/amounts/assets"
import {
  ASSET_KINDS,
  OBSERVATION_STATUSES,
} from "~/services/amounts/financialConstants"
import { DAILY_BALANCE_HISTORY_METRICS } from "~/services/history/dailyBalanceHistory/constants"
import {
  buildFinancialHistorySeries,
  type buildAccountRangeSummaries,
  type buildPerAccountDailyBalanceMoneySeries,
  type DailyBalanceHistoryMetric,
  type FinancialHistorySeries,
} from "~/services/history/dailyBalanceHistory/selectors"
import type { DailyBalanceHistoryStore } from "~/types/dailyBalanceHistory"
import { getDayKeyFromUnixSeconds } from "~/utils/core/dayKey"

import {
  HISTORY_CURRENCY_FILTERS,
  type HistoryCurrencyFilter,
} from "../contracts"
import type { BalanceHistoryAccountSummaryRow } from "./accountSummary"
import { lastObservedIndex } from "./financialHistorySelection"
import type { presentNativeHistoryActivity } from "./nativeHistoryActivity"
import { historyAccountLabel } from "./presentation"

type PerAccountSeries = ReturnType<
  typeof buildPerAccountDailyBalanceMoneySeries
>
type RangeSummaries = ReturnType<typeof buildAccountRangeSummaries>

/** Report each source's actual dates, including isolated observations. */
export function observedTrendRange(
  dayKeys: string[],
  series: { values: (number | null)[] }[],
) {
  const first = dayKeys.findIndex((_, index) =>
    series.some(({ values }) => Number.isFinite(values[index])),
  )
  if (first < 0) return
  const last = series.reduce(
    (end, { values }) => Math.max(end, lastObservedIndex(values)),
    first,
  )
  return { start: dayKeys[first]!, end: dayKeys[last]!, first, last }
}

/** Empty account buckets can survive pruning without any actual records. */
export function isHistoryStoreEmpty(
  store: DailyBalanceHistoryStore | null,
  accountIds?: string[],
) {
  if (!store) return true
  const financial = store.financialSnapshotsByAccountId ?? {}
  const reference = store.referenceSnapshotsByAccountId ?? {}
  return (
    !(accountIds ?? Object.keys(financial)).some(
      (id) => financial[id]?.length,
    ) &&
    !(accountIds ?? Object.keys(reference)).some(
      (id) => Object.keys(reference[id] ?? {}).length,
    )
  )
}

/** Sum available accounts while leaving wholly unobserved days as gaps. */
export function buildHistoryTrendTotals(
  effectiveAccountIds: string[],
  effectiveTrendMetric: DailyBalanceHistoryMetric,
  perAccountSeries: PerAccountSeries,
) {
  // Best-effort aggregation: sum accounts that have data for each day.
  // Keep gaps only when no selected accounts have a value for that day.
  const totals: Array<number | null> = perAccountSeries.dayKeys.map(() => null)

  for (let index = 0; index < perAccountSeries.dayKeys.length; index += 1) {
    let sum = 0
    let covered = 0

    for (const accountId of effectiveAccountIds) {
      const value =
        perAccountSeries.seriesByAccountId[accountId]?.[effectiveTrendMetric]?.[
          index
        ]

      if (typeof value !== "number" || !Number.isFinite(value)) continue
      covered += 1
      sum += value
    }

    totals[index] = covered > 0 ? sum : null
  }

  return totals
}

/** Coverage extrema describe recorded days, independently of missing days. */
export function buildHistoryTrendCoverage(
  totalAccounts: number,
  effectiveTrendMetric: DailyBalanceHistoryMetric,
  coverageByDay: PerAccountSeries["coverageByDay"],
) {
  const coverageCounts = coverageByDay.map((coverage) => {
    if (effectiveTrendMetric === DAILY_BALANCE_HISTORY_METRICS.Balance)
      return coverage.snapshotAccounts
    if (effectiveTrendMetric === DAILY_BALANCE_HISTORY_METRICS.EstimatedIncome)
      return coverage.estimatedIncomeAccounts
    if (effectiveTrendMetric === DAILY_BALANCE_HISTORY_METRICS.Income)
      return coverage.incomeAccounts
    if (effectiveTrendMetric === DAILY_BALANCE_HISTORY_METRICS.Outcome)
      return coverage.outcomeAccounts
    return coverage.cashflowAccounts
  })

  const availableCoverage = coverageCounts.filter((count) => count > 0)
  const availableDays = availableCoverage.length

  const minCovered = availableDays > 0 ? Math.min(...availableCoverage) : 0
  const maxCovered = availableDays > 0 ? Math.max(...availableCoverage) : 0

  const partialDays = availableCoverage.filter(
    (count) => count < totalAccounts,
  ).length

  return {
    totalAccounts,
    minCovered,
    maxCovered,
    partialDays,
  }
}

/** Each reference metric keeps its own count; absent totals stay null. */
export function buildHistoryOverviewTotals(
  totalAccounts: number,
  summaries: RangeSummaries["summaries"],
) {
  let endBalanceCovered = 0
  let endBalanceSum = 0
  let netCovered = 0
  let netSum = 0
  let incomeCovered = 0
  let incomeSum = 0
  let outcomeCovered = 0
  let outcomeSum = 0

  for (const summary of summaries) {
    if (typeof summary.endBalance === "number") {
      endBalanceCovered += 1
      endBalanceSum += summary.endBalance
    }

    if (typeof summary.netTotal === "number") {
      netCovered += 1
      netSum += summary.netTotal
    }

    if (typeof summary.incomeTotal === "number") {
      incomeCovered += 1
      incomeSum += summary.incomeTotal
    }

    if (typeof summary.outcomeTotal === "number") {
      outcomeCovered += 1
      outcomeSum += summary.outcomeTotal
    }
  }

  return {
    totalAccounts,
    endBalance: endBalanceCovered ? endBalanceSum : null,
    endBalanceCovered,
    rangeNet: netCovered ? netSum : null,
    rangeNetCovered: netCovered,
    incomeTotal: incomeCovered ? incomeSum : null,
    incomeCovered,
    outcomeTotal: outcomeCovered ? outcomeSum : null,
    outcomeCovered,
  }
}

/** Count known native and archived days once per account, across all positions. */
export function buildHistoryAccountSummaryRows(
  financialSeries: FinancialHistorySeries[],
  perAccountSeries: PerAccountSeries,
  summaries: RangeSummaries["summaries"],
  accountDisplayLabelById: Map<string, string>,
  accountEntries: ReturnType<
    typeof presentNativeHistoryActivity
  >["accountEntries"],
): BalanceHistoryAccountSummaryRow[] {
  const recordedDays = new Map<string, Set<string>>()
  for (const item of financialSeries) {
    const days = recordedDays.get(item.accountId) ?? new Set<string>()
    for (const observation of item.observations) {
      if (observation.status === OBSERVATION_STATUSES.Known) {
        days.add(getDayKeyFromUnixSeconds(observation.at / 1000))
      }
    }
    recordedDays.set(item.accountId, days)
  }
  for (const [accountId, days] of recordedDays) {
    perAccountSeries.seriesByAccountId[accountId]?.balance.forEach(
      (value, index) => {
        const day = perAccountSeries.dayKeys[index]
        if (day && value !== null) days.add(day)
      },
    )
  }
  return summaries.map((summary) => ({
    id: summary.accountId,
    label: historyAccountLabel(accountDisplayLabelById, summary.accountId),
    startBalance: summary.startBalance,
    endBalance: summary.endBalance,
    netTotal: summary.netTotal,
    incomeTotal: summary.incomeTotal,
    estimatedIncomeTotal: summary.estimatedIncomeTotal,
    outcomeTotal: summary.outcomeTotal,
    nativeActivity: accountEntries.get(summary.accountId),
    snapshotDays:
      recordedDays.get(summary.accountId)?.size ?? summary.snapshotDays,
    cashflowDays: summary.cashflowDays,
    estimatedIncomeDays: summary.estimatedIncomeDays,
    totalDays: summary.totalDays,
  }))
}

/** Apply the same native currency filter to the report and its retry readback. */
export function matchesHistoryCurrency(
  asset: Asset,
  currency: HistoryCurrencyFilter,
) {
  return (
    currency === HISTORY_CURRENCY_FILTERS.All ||
    (asset.kind === ASSET_KINDS.Currency && asset.code === currency)
  )
}

/** Unlimited windows are valid observations without a numeric remaining amount. */
function latestKnownDay(item: FinancialHistorySeries) {
  for (let i = item.observations.length - 1; i >= 0; i--) {
    const observation = item.observations[i]!
    if (observation.status === OBSERVATION_STATUSES.Known)
      return getDayKeyFromUnixSeconds(observation.at / 1000)
  }
  return undefined
}

/** An activity-only capture is a successful write but does not clear Pending. */
export function hasUpdatedHistory(
  store: DailyBalanceHistoryStore,
  accountIds: string[],
  currency: HistoryCurrencyFilter,
) {
  const asOf = Date.now()
  const today = getDayKeyFromUnixSeconds(asOf / 1000)
  const { series } = buildFinancialHistorySeries({
    store,
    accountIds,
    asOf,
    startDayKey: today,
    endDayKey: today,
  })
  const updated = new Set<string>()
  for (const item of series) {
    if (
      matchesHistoryCurrency(item.position.asset, currency) &&
      latestKnownDay(item) === today
    )
      updated.add(item.accountId)
  }
  return accountIds.every(
    (id) =>
      updated.has(id) ||
      Boolean(store.referenceSnapshotsByAccountId[id]?.[today]),
  )
}

/** Count observations independently of whether their amounts can be totaled. */
export function buildHistoryCoverage({
  financialHistory,
  hasActivity,
  tableRows,
  perAccountSeries,
  paused,
  endDayKey,
  maxDayKey,
}: {
  financialHistory: ReturnType<typeof buildFinancialHistorySeries>
  hasActivity: boolean
  tableRows: BalanceHistoryAccountSummaryRow[]
  perAccountSeries: PerAccountSeries
  paused: boolean
  endDayKey: string
  maxDayKey: string
}) {
  const latest = new Map<string, string>()
  const record = (id: string, day: string | undefined) => {
    if (day && day > (latest.get(id) ?? "")) latest.set(id, day)
  }
  for (const item of financialHistory.series)
    record(item.accountId, latestKnownDay(item))
  for (const { id } of tableRows)
    record(
      id,
      financialHistory.dayKeys[
        lastObservedIndex(perAccountSeries.seriesByAccountId[id]?.balance ?? [])
      ],
    )
  const lastDay = [...latest.values()].sort().at(-1)
  const archived =
    paused ||
    endDayKey !== maxDayKey ||
    (!financialHistory.series.length && !hasActivity && lastDay !== maxDayKey)
  const pending = archived
    ? []
    : tableRows
        .filter(({ id }) => latest.get(id) !== maxDayKey)
        .map((row) => row.id)
  return {
    archived,
    pending,
    latest,
    lastDay,
    updated: tableRows.length - pending.length,
  }
}

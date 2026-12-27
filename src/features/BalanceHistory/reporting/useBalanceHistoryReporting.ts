import { useMemo } from "react"
import { useTranslation } from "react-i18next"

import { FINANCIAL_METRIC_KINDS } from "~/components/financialMetricKinds"
import {
  BALANCE_HISTORY_BREAKDOWN_CHART_TYPES,
  BALANCE_HISTORY_TREND_CHART_TYPES,
  BALANCE_HISTORY_TREND_SERIES_SCOPES,
  HISTORY_CURRENCY_FILTERS,
  HISTORY_METRIC_PREFIXES,
  type BalanceHistoryBreakdownChartType,
  type BalanceHistoryTrendChartType,
  type BalanceHistoryTrendSeriesScope,
  type HistoryCurrencyFilter,
} from "~/features/BalanceHistory/contracts"
import {
  buildAccountBreakdownPieOption,
  buildMultiSeriesTrendOption,
  distinguishSeriesNames,
} from "~/features/BalanceHistory/reporting/echartsOptions"
import { getFinancialHistoryPresentation } from "~/features/BalanceHistory/reporting/financialHistoryPresentation"
import {
  buildNativeHistoryEstimates,
  presentNativeHistoryActivity,
} from "~/features/BalanceHistory/reporting/nativeHistoryActivity"
import {
  getBalanceHistoryMetricLabel,
  historyAccountLabel,
} from "~/features/BalanceHistory/reporting/presentation"
import { buildFinancialHistoryActivity } from "~/services/history/dailyBalanceHistory/activity"
import { DAILY_BALANCE_HISTORY_METRICS } from "~/services/history/dailyBalanceHistory/constants"
import {
  buildAccountRangeSummaries,
  buildFinancialHistorySeries,
  buildPerAccountDailyBalanceMoneySeries,
  type DailyBalanceHistoryMetric,
} from "~/services/history/dailyBalanceHistory/selectors"
import type { CurrencyType } from "~/types"
import type { DailyBalanceHistoryStore } from "~/types/dailyBalanceHistory"
import { subtractDaysFromDayKey } from "~/utils/core/dayKey"

import {
  buildWalletTotals,
  findHistoryConflicts,
} from "./financialHistorySelection"
import { buildNativeBalanceHistoryMetrics } from "./nativeBalanceHistoryMetrics"
import {
  buildHistoryAccountSummaryRows,
  buildHistoryOverviewTotals,
  buildHistoryTrendCoverage,
  buildHistoryTrendTotals,
  matchesHistoryCurrency,
  observedTrendRange,
} from "./reportingSelectors"

/** Derive chart and account-summary projections through existing history selectors. */
export function useBalanceHistoryReporting({
  store,
  asOf,
  allAccountIds,
  effectiveAccountIds: requestedIds,
  nativeCurrency = HISTORY_CURRENCY_FILTERS.All,
  effectiveRange,
  currencyType,
  exchangeRateByAccountId,
  estimatedTodayIncomeEnabled,
  manualBalanceAccountIds,
  effectiveTrendMetric,
  trendScope,
  accountDisplayLabelById,
  trendChartType,
  currencySymbol,
  formatAxisMoneyValue,
  formatTooltipMoneyValue,
  effectiveBreakdownMetric,
  breakdownBalanceDayKey,
  breakdownChartType,
  trendBalanceKey,
  breakdownBalanceKey,
}: {
  store: DailyBalanceHistoryStore | null
  asOf: number
  allAccountIds: string[]
  effectiveAccountIds: string[]
  nativeCurrency?: HistoryCurrencyFilter
  effectiveRange: { startDayKey: string; endDayKey: string }
  currencyType: CurrencyType
  exchangeRateByAccountId: Map<string, number>
  estimatedTodayIncomeEnabled: boolean
  manualBalanceAccountIds: Set<string>
  effectiveTrendMetric: DailyBalanceHistoryMetric
  trendScope: BalanceHistoryTrendSeriesScope
  accountDisplayLabelById: Map<string, string>
  trendChartType: BalanceHistoryTrendChartType
  currencySymbol: string
  formatAxisMoneyValue: (value: number | string, _index: number) => string
  formatTooltipMoneyValue: (
    value: number | string,
    _dataIndex: number,
  ) => string
  effectiveBreakdownMetric: DailyBalanceHistoryMetric
  breakdownBalanceDayKey: string
  breakdownChartType: BalanceHistoryBreakdownChartType
  trendBalanceKey?: string | null
  breakdownBalanceKey?: string | null
}) {
  const { t, i18n } = useTranslation("balanceHistory")
  const allHistory = useMemo(
    () =>
      buildFinancialHistorySeries({
        store,
        asOf,
        accountIds: allAccountIds,
        ...effectiveRange,
      }),
    [store, allAccountIds, effectiveRange, asOf],
  )
  const allActivity = useMemo(
    () => [
      ...buildFinancialHistoryActivity({
        store,
        accountIds: allAccountIds,
        dayKeys: allHistory.dayKeys,
        asOf,
      }),
      ...(estimatedTodayIncomeEnabled
        ? buildNativeHistoryEstimates(allHistory.series, allHistory.dayKeys)
        : []),
    ],
    [store, allAccountIds, allHistory, estimatedTodayIncomeEnabled, asOf],
  )

  const { financialHistory, activity, effectiveAccountIds } = useMemo(() => {
    const selected = new Set(requestedIds)
    const series = allHistory.series.filter(
      ({ accountId, position }) =>
        selected.has(accountId) &&
        matchesHistoryCurrency(position.asset, nativeCurrency),
    )
    const activity = allActivity.filter(
      ({ accountId, asset }) =>
        selected.has(accountId) &&
        matchesHistoryCurrency(asset, nativeCurrency),
    )
    const ids = new Set(
      [...series, ...activity].map(({ accountId }) => accountId),
    )
    return {
      financialHistory: { ...allHistory, series },
      activity,
      effectiveAccountIds:
        nativeCurrency === HISTORY_CURRENCY_FILTERS.All
          ? requestedIds
          : requestedIds.filter((id) => ids.has(id)),
    }
  }, [allHistory, allActivity, nativeCurrency, requestedIds])
  const perAccountSeries = useMemo(() => {
    return buildPerAccountDailyBalanceMoneySeries({
      store,
      accountIds: effectiveAccountIds,
      startDayKey: effectiveRange.startDayKey,
      endDayKey: effectiveRange.endDayKey,
      currencyType,
      exchangeRateByAccountId,
      estimatedTodayIncomeEnabled,
      manualBalanceAccountIds,
    })
  }, [
    currencyType,
    effectiveAccountIds,
    effectiveRange.endDayKey,
    effectiveRange.startDayKey,
    estimatedTodayIncomeEnabled,
    exchangeRateByAccountId,
    manualBalanceAccountIds,
    store,
  ])

  const historyPresentation = useMemo(
    () =>
      getFinancialHistoryPresentation(
        financialHistory.series,
        t,
        i18n.language,
      ),
    [financialHistory.series, i18n.language, t],
  )
  const conflicts = useMemo(() => {
    // Filtering a peer out of view cannot establish wallet independence.
    const all = findHistoryConflicts(allHistory.series, allActivity)
    return new Set(effectiveAccountIds.filter((id) => all.has(id)))
  }, [allHistory.series, allActivity, effectiveAccountIds])
  const walletTotals = useMemo(
    () =>
      buildWalletTotals(
        financialHistory.series,
        financialHistory.dayKeys,
        conflicts,
        exchangeRateByAccountId,
      ),
    [financialHistory, conflicts, exchangeRateByAccountId],
  )
  const nativeBalanceMetrics = useMemo(
    () =>
      buildNativeBalanceHistoryMetrics({
        conflicts,
        financialHistory: {
          series: financialHistory.series,
          dayKeys: financialHistory.dayKeys,
        },
        historyPresentation,
        accountDisplayLabelById,
        t,
      }),
    [
      conflicts,
      accountDisplayLabelById,
      financialHistory.dayKeys,
      financialHistory.series,
      historyPresentation,
      t,
    ],
  )
  const reportedActivity = useMemo(
    () =>
      presentNativeHistoryActivity({
        activity,
        conflicts,
        presentation: historyPresentation,
        accountLabels: accountDisplayLabelById,
        t,
      }),
    [conflicts, activity, historyPresentation, accountDisplayLabelById, t],
  )
  const nativeMetrics = useMemo(
    () => [...nativeBalanceMetrics, ...reportedActivity.metrics],
    [nativeBalanceMetrics, reportedActivity.metrics],
  )
  const nativeTrendMetrics = useMemo(
    () =>
      nativeMetrics.filter(({ series }) =>
        series.some(({ values }) => values.some(Number.isFinite)),
      ),
    [nativeMetrics],
  )
  const hasReferenceBalance = perAccountSeries.coverageByDay.some(
    (day) => day.snapshotAccounts > 0,
  )
  const referenceMetrics = (
    [
      DAILY_BALANCE_HISTORY_METRICS.Balance,
      DAILY_BALANCE_HISTORY_METRICS.Income,
      DAILY_BALANCE_HISTORY_METRICS.Outcome,
      DAILY_BALANCE_HISTORY_METRICS.Net,
      DAILY_BALANCE_HISTORY_METRICS.EstimatedIncome,
    ] satisfies DailyBalanceHistoryMetric[]
  ).filter((metric) =>
    effectiveAccountIds.some((id) =>
      perAccountSeries.seriesByAccountId[id]?.[metric]?.some(Number.isFinite),
    ),
  )
  const selectedNativeMetric = (
    key: string | null | undefined,
    metric: DailyBalanceHistoryMetric,
    options = nativeMetrics,
  ) => {
    if (key?.startsWith(HISTORY_METRIC_PREFIXES.Reference))
      return referenceMetrics.includes(metric) ? undefined : options[0]
    const explicit = options.find((item) => item.key === key)
    if (explicit) return explicit
    if (key) {
      const sameSource = options.find(
        (item) => "sourceKeys" in item && item.sourceKeys.includes(key),
      )
      if (sameSource) return sameSource
    }
    if (metric === DAILY_BALANCE_HISTORY_METRICS.Balance) {
      return key !== null
        ? (options.find(
            ({ kind, overviewEntries }) =>
              kind === FINANCIAL_METRIC_KINDS.Balance &&
              overviewEntries.some(({ amount }) => amount !== undefined),
          ) ?? (!hasReferenceBalance ? options[0] : undefined))
        : undefined
    }
    const matching = options.filter((option) => {
      const estimated = "estimated" in option && option.estimated
      return metric === DAILY_BALANCE_HISTORY_METRICS.EstimatedIncome
        ? estimated
        : metric === DAILY_BALANCE_HISTORY_METRICS.Net
          ? option.kind === FINANCIAL_METRIC_KINDS.Change && !estimated
          : option.kind ===
            (metric === DAILY_BALANCE_HISTORY_METRICS.Outcome
              ? FINANCIAL_METRIC_KINDS.Consumption
              : FINANCIAL_METRIC_KINDS.Income)
    })
    return (
      matching.find(({ currencyCode }) => currencyCode === currencyType) ??
      matching[0]
    )
  }
  const nativeTrend = selectedNativeMetric(
    trendBalanceKey,
    effectiveTrendMetric,
    nativeTrendMetrics,
  )
  const nativeBreakdown = selectedNativeMetric(
    breakdownBalanceKey,
    effectiveBreakdownMetric,
  )

  const totalTrendValues = useMemo(
    () =>
      buildHistoryTrendTotals(
        effectiveAccountIds,
        effectiveTrendMetric,
        perAccountSeries,
      ),
    [effectiveAccountIds, effectiveTrendMetric, perAccountSeries],
  )

  const totalTrendCoverageSummary = useMemo(
    () =>
      buildHistoryTrendCoverage(
        effectiveAccountIds.length,
        effectiveTrendMetric,
        perAccountSeries.coverageByDay,
      ),
    [
      effectiveAccountIds.length,
      effectiveTrendMetric,
      perAccountSeries.coverageByDay,
    ],
  )

  const rangeSummaries = useMemo(() => {
    return buildAccountRangeSummaries({
      store,
      accountIds: effectiveAccountIds,
      startDayKey: effectiveRange.startDayKey,
      endDayKey: effectiveRange.endDayKey,
      currencyType,
      exchangeRateByAccountId,
      estimatedTodayIncomeEnabled,
      manualBalanceAccountIds,
    })
  }, [
    currencyType,
    effectiveAccountIds,
    effectiveRange.endDayKey,
    effectiveRange.startDayKey,
    estimatedTodayIncomeEnabled,
    exchangeRateByAccountId,
    manualBalanceAccountIds,
    store,
  ])

  const trendSeries = useMemo(() => {
    const series: Array<{
      name: string
      values: Array<number | null>
      valueFormatter?: (value: number | string, day: number) => string
    }> = []

    if (trendScope === BALANCE_HISTORY_TREND_SERIES_SCOPES.Total) {
      const hasAnyData = totalTrendValues.some(Number.isFinite)

      return hasAnyData
        ? [
            {
              name: t("trend.scopes.total"),
              values: totalTrendValues,
            },
          ]
        : []
    }

    for (const accountId of effectiveAccountIds) {
      const values =
        perAccountSeries.seriesByAccountId[accountId]?.[effectiveTrendMetric] ??
        perAccountSeries.dayKeys.map(() => null)

      const hasAnyData = values.some(Number.isFinite)
      if (!hasAnyData) continue

      series.push({
        name: historyAccountLabel(accountDisplayLabelById, accountId),
        values,
        ...(effectiveTrendMetric ===
        DAILY_BALANCE_HISTORY_METRICS.EstimatedIncome
          ? {
              valueFormatter: (value: number | string, index: number) => {
                const text = formatTooltipMoneyValue(value, index)
                const day = perAccountSeries.dayKeys[index]
                const snapshots =
                  store?.referenceSnapshotsByAccountId[accountId]
                if (!day || !snapshots) return text
                const from =
                  snapshots[subtractDaysFromDayKey(day, 1)]?.capturedAt
                const to = snapshots[day]?.capturedAt
                if (!from || !to || from >= to) return text
                const start = new Date(from)
                const end = new Date(to)
                if (
                  !Number.isFinite(start.getTime()) ||
                  !Number.isFinite(end.getTime())
                )
                  return text
                const dates = new Intl.DateTimeFormat(i18n.language, {
                  dateStyle: "medium",
                  timeStyle: "short",
                }).formatRange(start, end)
                return `${text} · ${dates}`
              },
            }
          : {}),
      })
    }

    return series
  }, [
    accountDisplayLabelById,
    effectiveAccountIds,
    effectiveTrendMetric,
    formatTooltipMoneyValue,
    i18n.language,
    perAccountSeries.dayKeys,
    perAccountSeries.seriesByAccountId,
    store,
    t,
    totalTrendValues,
    trendScope,
  ])

  const nativeTotalSeries =
    nativeTrend && "totalSeries" in nativeTrend
      ? nativeTrend.totalSeries
      : undefined
  const nativeTrendCanSum = nativeTotalSeries !== undefined
  const nativeTrendWindow = useMemo(() => {
    if (!nativeTrend) return
    const total =
      trendScope === BALANCE_HISTORY_TREND_SERIES_SCOPES.Total &&
      nativeTotalSeries
    // Only compare account-level records. Neither a matching currency nor a
    // matching day identifies a wallet for an archived account total.
    const selected = new Set(effectiveAccountIds)
    const archive =
      !total && "isWallet" in nativeTrend && nativeTrend.isWallet
        ? allAccountIds.flatMap((id) => {
            if (!selected.has(id)) return []
            const values = perAccountSeries.seriesByAccountId[id]?.balance
            return values?.some(Number.isFinite)
              ? [
                  {
                    accountId: id,
                    name: historyAccountLabel(accountDisplayLabelById, id),
                    values,
                    valueFormatter: formatTooltipMoneyValue,
                    archived: true,
                  },
                ]
              : []
          })
        : []
    const dates = financialHistory.dayKeys
    const native = total
      ? [{ ...total, accountId: undefined }]
      : nativeTrend.series
    const nativeRange = observedTrendRange(dates, native)
    if (!nativeRange) return
    const archivedRange = archive.length
      ? observedTrendRange(dates, archive)
      : undefined
    const first = Math.min(
      nativeRange.first,
      archivedRange?.first ?? nativeRange.first,
    )
    const last = Math.max(
      nativeRange.last,
      archivedRange?.last ?? nativeRange.last,
    )
    const dayKeys = dates.slice(first, last + 1)
    // Number the union once in account order, even if a wallet or archive is missing.
    const names = new Map<string, string>()
    if (archivedRange) {
      const participants = new Set(
        [...nativeTrend.series, ...archive].map(({ accountId }) => accountId),
      )
      const ids = allAccountIds.filter((id) => participants.has(id))
      const labels = distinguishSeriesNames(
        ids.map((id) => historyAccountLabel(accountDisplayLabelById, id)),
      )
      ids.forEach((id, index) => names.set(id, labels[index]!))
    }
    const series = [...native, ...archive].map((entry) => ({
      ...entry,
      name:
        entry.accountId === undefined
          ? entry.name
          : (names.get(entry.accountId) ?? entry.name),
      values: entry.values.slice(first, last + 1),
      valueFormatter: (value: number | string, day: number) =>
        entry.valueFormatter(value, day + first),
    }))
    return {
      dayKeys,
      series,
      presentation: {
        comparison: archivedRange && {
          archive: archivedRange,
          wallet: nativeRange,
          legend: series.map((entry) => {
            const archived = "archived" in entry && entry.archived === true
            const value = entry.values[0]
            return {
              accountId: entry.accountId,
              archived,
              name: entry.name,
              amount:
                first === last && value != null
                  ? entry.valueFormatter(value, 0)
                  : undefined,
            }
          }),
        },
        start: dates[first]!,
        end: dates[last]!,
        isCropped: first > 0 || last < dates.length - 1,
        hasGaps: series.some(({ values }) => values.includes(null)),
        singleDayRows:
          first === last && !archive.length
            ? series.flatMap(({ name, values, valueFormatter }) => {
                const value = values[0]
                return value == null
                  ? []
                  : [{ account: name, amount: valueFormatter(value, 0) }]
              })
            : undefined,
      },
    }
  }, [
    accountDisplayLabelById,
    allAccountIds,
    effectiveAccountIds,
    financialHistory.dayKeys,
    formatTooltipMoneyValue,
    nativeTotalSeries,
    nativeTrend,
    perAccountSeries,
    trendScope,
  ])

  const trendOption = useMemo(() => {
    if (nativeTrend && nativeTrendWindow) {
      const { comparison } = nativeTrendWindow.presentation
      return buildMultiSeriesTrendOption({
        dayKeys: nativeTrendWindow.dayKeys,
        series: nativeTrendWindow.series,
        chartType: trendChartType,
        bridgeGaps: false,
        missingValueLabel: t("trend.noRecordForDay"),
        scaleY: trendChartType === BALANCE_HISTORY_TREND_CHART_TYPES.Line,
        yAxisLabel: nativeTrend.unit,
        comparison: comparison
          ? {
              walletStart: comparison.wallet.start,
              archiveEnd: comparison.archive.end,
              unit: currencyType,
              archive: t("trend.archive"),
              wallet: t("trend.wallet"),
            }
          : undefined,
      })
    }
    const metricLabel = getBalanceHistoryMetricLabel(t, effectiveTrendMetric)
    return buildMultiSeriesTrendOption({
      dayKeys: perAccountSeries.dayKeys,
      series: trendSeries,
      chartType: trendChartType,
      yAxisLabel: `${metricLabel} (${currencySymbol})`,
      axisLabelFormatter: formatAxisMoneyValue,
      missingValueLabel: t("trend.noRecordForDay"),
      valueFormatter: formatTooltipMoneyValue,
    })
  }, [
    currencySymbol,
    currencyType,
    nativeTrend,
    nativeTrendWindow,
    formatAxisMoneyValue,
    formatTooltipMoneyValue,
    perAccountSeries.dayKeys,
    t,
    effectiveTrendMetric,
    trendChartType,
    trendSeries,
  ])

  const latestBalanceDayKey = useMemo(() => {
    const { coverageByDay, dayKeys } = perAccountSeries
    for (let index = coverageByDay.length - 1; index >= 0; index -= 1) {
      const hasBalance = nativeBreakdown
        ? nativeBreakdown.series.some(({ values }) => values[index] != null)
        : (coverageByDay[index]?.snapshotAccounts ?? 0) > 0
      if (hasBalance) return dayKeys[index]
    }
    return undefined
  }, [nativeBreakdown, perAccountSeries])
  const breakdownReferenceDayKey =
    breakdownBalanceDayKey || latestBalanceDayKey || effectiveRange.endDayKey
  const breakdownData = useMemo(() => {
    const entries: Array<{
      accountId: string
      name: string
      value: number
      formattedValue: string
    }> = []

    if (nativeBreakdown) {
      const referenceIndex = financialHistory.dayKeys.indexOf(
        breakdownReferenceDayKey,
      )
      for (const entry of nativeBreakdown.series) {
        const rangeAmount =
          "rangeAmount" in entry ? entry.rangeAmount : undefined
        const value = rangeAmount
          ? rangeAmount.value
          : entry.values[referenceIndex]
        if (typeof value !== "number" || !Number.isFinite(value)) continue
        entries.push({
          accountId: entry.accountId,
          name: entry.name,
          value,
          formattedValue:
            rangeAmount?.formatted ??
            entry.valueFormatter(value, referenceIndex),
        })
      }
    } else if (
      effectiveBreakdownMetric === DAILY_BALANCE_HISTORY_METRICS.Balance
    ) {
      const referenceIndex = perAccountSeries.dayKeys.indexOf(
        breakdownReferenceDayKey,
      )

      for (const accountId of effectiveAccountIds) {
        const value =
          referenceIndex >= 0
            ? perAccountSeries.seriesByAccountId[accountId]?.balance?.[
                referenceIndex
              ]
            : null

        if (typeof value !== "number" || !Number.isFinite(value)) continue

        entries.push({
          accountId,
          name: historyAccountLabel(accountDisplayLabelById, accountId),
          value,
          formattedValue: formatTooltipMoneyValue(value, referenceIndex),
        })
      }
    } else {
      for (const summary of rangeSummaries.summaries) {
        const value =
          effectiveBreakdownMetric === DAILY_BALANCE_HISTORY_METRICS.Income
            ? summary.incomeTotal
            : effectiveBreakdownMetric === DAILY_BALANCE_HISTORY_METRICS.Outcome
              ? summary.outcomeTotal
              : effectiveBreakdownMetric ===
                  DAILY_BALANCE_HISTORY_METRICS.EstimatedIncome
                ? summary.estimatedIncomeTotal
                : summary.netTotal

        if (typeof value !== "number" || !Number.isFinite(value)) continue

        entries.push({
          accountId: summary.accountId,
          name: historyAccountLabel(accountDisplayLabelById, summary.accountId),
          value,
          formattedValue: formatTooltipMoneyValue(value, 0),
        })
      }
    }

    entries.sort((a, b) => b.value - a.value)

    const values = entries.map((entry) => entry.value)
    return {
      entries,
      categories: entries.map((entry) => entry.name),
      values,
      coveredAccounts: entries.length,
      totalAccounts: effectiveAccountIds.length,
      hasNegativeValues: values.some((value) => value < 0),
      canUsePie:
        (!nativeBreakdown || nativeBreakdown.totalSeries !== undefined) &&
        values.length > 1 &&
        values.some((value) => value !== 0),
    }
  }, [
    accountDisplayLabelById,
    breakdownReferenceDayKey,
    effectiveBreakdownMetric,
    effectiveAccountIds,
    financialHistory.dayKeys,
    formatTooltipMoneyValue,
    nativeBreakdown,
    perAccountSeries.dayKeys,
    perAccountSeries.seriesByAccountId,
    rangeSummaries.summaries,
  ])

  const breakdownOption = useMemo(() => {
    if (
      breakdownChartType !== BALANCE_HISTORY_BREAKDOWN_CHART_TYPES.Pie ||
      !breakdownData.canUsePie
    )
      return null

    const valueLabel =
      nativeBreakdown?.label ??
      `${getBalanceHistoryMetricLabel(t, effectiveBreakdownMetric)} (${currencySymbol})`
    return buildAccountBreakdownPieOption({
      categories: breakdownData.categories,
      values: breakdownData.values,
      valueLabel,
      valueFormatter: (value, index) =>
        breakdownData.entries[index]?.formattedValue ?? String(value),
    })
  }, [
    breakdownChartType,
    breakdownData.categories,
    breakdownData.entries,
    breakdownData.values,
    breakdownData.canUsePie,
    nativeBreakdown,
    currencySymbol,
    t,
    effectiveBreakdownMetric,
  ])

  const overviewTotals = useMemo(
    () =>
      buildHistoryOverviewTotals(
        effectiveAccountIds.length,
        rangeSummaries.summaries,
      ),
    [effectiveAccountIds.length, rangeSummaries.summaries],
  )

  const tableRows = useMemo(
    () =>
      buildHistoryAccountSummaryRows(
        financialHistory.series,
        perAccountSeries,
        rangeSummaries.summaries,
        accountDisplayLabelById,
        reportedActivity.accountEntries,
      ),
    [
      accountDisplayLabelById,
      financialHistory.series,
      perAccountSeries,
      rangeSummaries.summaries,
      reportedActivity.accountEntries,
    ],
  )

  return {
    walletTotals,
    conflicts,
    financialHistory,
    perAccountSeries,
    totalTrendValues,
    totalTrendCoverageSummary,
    trendOption,
    nativeTrendPresentation: nativeTrendWindow?.presentation,
    nativeTrendCanSum,
    breakdownData,
    breakdownReferenceDayKey,
    breakdownOption,
    overviewTotals,
    tableRows,
    nativeMetrics,
    nativeBalanceMetrics,
    nativeTrendMetrics,
    nativeActivity: reportedActivity.entries,
    nativeTrend,
    nativeBreakdown,
    hasReferenceBalance,
    referenceMetrics,
  }
}

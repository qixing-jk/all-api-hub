import { useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

import { ASSET_KINDS } from "~/services/amounts/financialConstants"
import {
  addToAggregate,
  addToLatencyAggregate,
  createEmptyUsageHistoryAggregate,
  getOrCreateLatencyAggregate,
} from "~/services/history/usageHistory/core"
import type {
  UsageHistoryAggregate,
  UsageHistoryLatencyAggregate,
} from "~/types/usageHistory"
import { parseDayKey } from "~/utils/core/dayKey"
import { getAssetLabel } from "~/utils/core/money"

import { USAGE_RANGE_DAYS } from "../filtering/ranges"
import {
  formatUsageTokenLabel,
  getAccountTotalsRows,
  resolveLatencyAggregateForSelection,
  resolveUsageSelection,
} from "../filtering/usageSelection"
import type { useUsageAnalyticsFilters } from "../filtering/useUsageAnalyticsFilters"
import {
  buildHeatmapOption,
  buildLatencyHistogramOption,
  buildUsageTrend,
  REFERENCE_COST_KEY,
  settledCostTotals,
} from "./echartsOptions"
import { TREND_METRICS, type TrendMetric } from "./metrics"
import {
  approximateLatency,
  groupUsagePeriods,
  USAGE_WEEK_DAYS,
  usageCost,
} from "./periods"
import { usageActivity } from "./usageActivity"

type Filters = Pick<
  ReturnType<typeof useUsageAnalyticsFilters>,
  | "exportPreview"
  | "selectedTokenIds"
  | "accountLabels"
  | "dayKeysInRange"
  | "startDay"
  | "endDay"
> & { range?: number | null }

/** Combine the selected daily records into a single total. */
function combine(days: Record<string, UsageHistoryAggregate>) {
  const total = createEmptyUsageHistoryAggregate()
  for (const value of Object.values(days)) addToAggregate(total, value)
  return total
}

/** Model latency by date is available per account, not in the fused export. */
function focusedLatency(
  {
    exportPreview,
    selectedTokenIds,
  }: Pick<Filters, "exportPreview" | "selectedTokenIds">,
  model: string,
) {
  const out: Record<string, UsageHistoryLatencyAggregate> = {}
  for (const account of Object.values(exportPreview?.accounts ?? {})) {
    const sources = selectedTokenIds.length
      ? selectedTokenIds.map(
          (token) => account.latencyDailyByTokenByModel[token]?.[model],
        )
      : [account.latencyDailyByModel[model]]
    for (const days of sources)
      for (const [day, item] of Object.entries(days ?? {}))
        addToLatencyAggregate(getOrCreateLatencyAggregate(out, day), item)
  }
  return out
}

/** Project one selection into linked metrics, rankings and chart options. */
export function useUsageAnalyticsCharts({ filters }: { filters: Filters }) {
  const { t } = useTranslation("usageAnalytics")
  const { exportPreview, selectedTokenIds, accountLabels, dayKeysInRange } =
    filters
  const [metric, setMetric] = useState<TrendMetric>(TREND_METRICS.Tokens)
  const [overlay, setOverlay] = useState(false)
  const [costKey, setCostKey] = useState<string>()
  const [model, setModel] = useState<string | null>(null)
  const [periodOverride, setPeriodOverride] = useState<{
    range: string
    weekly: boolean
  }>()
  const range =
    String(filters.range) + "/" + filters.startDay + "/" + filters.endDay
  const weekly =
    periodOverride?.range === range
      ? periodOverride.weekly
      : filters.range === USAGE_RANGE_DAYS.Quarter || dayKeysInRange.length > 31
  const selection = useMemo(
    () =>
      resolveUsageSelection({
        exportData: exportPreview,
        tokenIds: selectedTokenIds,
        accountLabels,
        otherLabel: t("charts.other"),
        unknownLabel: t("filters.unknownToken"),
      }),
    [exportPreview, selectedTokenIds, accountLabels, t],
  )
  const { fusedHourlyForTokens, fusedDailyByModelForTokens: byModel } =
    selection
  const focusModelName = model && Object.hasOwn(byModel, model) ? model : null
  if (model !== focusModelName) setModel(null)
  const toggleModel = (name: string | null) =>
    setModel((current) => (current === name ? null : name))
  const daily = focusModelName
    ? byModel[focusModelName]!
    : selection.fusedDailyForTokens
  const selectionTotals = useMemo(() => combine(daily), [daily])
  const accountTotalsFullRows = useMemo(
    () =>
      focusModelName && exportPreview
        ? getAccountTotalsRows({
            exportData: exportPreview,
            accountLabels,
            tokenIds: selectedTokenIds,
            modelName: focusModelName,
          })
        : selection.accountTotalsFullRows,
    [accountLabels, exportPreview, focusModelName, selectedTokenIds, selection],
  )
  const recordedCosts = useMemo(
    () => settledCostTotals(selectionTotals.consumption ?? []),
    [selectionTotals],
  )
  const activity = useMemo(
    () =>
      usageActivity(
        daily,
        focusModelName ? undefined : fusedHourlyForTokens,
        selectionTotals,
        recordedCosts,
      ),
    [
      daily,
      focusModelName,
      fusedHourlyForTokens,
      recordedCosts,
      selectionTotals,
    ],
  )
  const dailyCostChoices = recordedCosts.map(({ key, amount }) => ({
    key,
    label:
      amount.asset.kind === ASSET_KINDS.Quota
        ? amount.asset.displayLabel
        : getAssetLabel(amount.asset),
  }))
  const labelsByKey = dailyCostChoices.map((c) => c.label)
  for (const [index, choice] of dailyCostChoices.entries()) {
    if (
      labelsByKey.indexOf(choice.label) !==
      labelsByKey.lastIndexOf(choice.label)
    )
      choice.label += " #" + (index + 1)
  }
  if (selectionTotals.referenceCostUsd !== undefined)
    dailyCostChoices.push({
      key: REFERENCE_COST_KEY,
      label: t("summary.referenceCost") + " (USD)",
    })
  const selectedDailyCost =
    dailyCostChoices.find((c) => c.key === costKey) ?? dailyCostChoices[0]
  const latency = useMemo(
    () =>
      exportPreview
        ? resolveLatencyAggregateForSelection({
            exportData: exportPreview,
            tokenIds: selectedTokenIds,
            modelName: focusModelName,
          })
        : null,
    [exportPreview, focusModelName, selectedTokenIds],
  )
  const periods = useMemo(
    () =>
      groupUsagePeriods(
        dayKeysInRange,
        weekly,
        daily,
        focusModelName
          ? focusedLatency({ exportPreview, selectedTokenIds }, focusModelName)
          : selection.latencyDailyForTokens,
      ),
    [
      daily,
      dayKeysInRange,
      weekly,
      focusModelName,
      selection,
      exportPreview,
      selectedTokenIds,
    ],
  )
  const labels: Record<TrendMetric, string> = {
    tokens: t("summary.totalTokens"),
    requests: t("summary.requests"),
    p95: "≈ P95 (s)",
    cost: selectedDailyCost?.label ?? t("summary.cost"),
  }
  const trend = buildUsageTrend({
    days: periods.map((p) => p.label),
    values: periods.map(({ usage, latency }) => {
      switch (metric) {
        case TREND_METRICS.Tokens:
          return usage.totalTokens
        case TREND_METRICS.Requests:
          return usage.requests
        case TREND_METRICS.P95:
          return approximateLatency(latency, 0.95)
        case TREND_METRICS.Cost:
          return usageCost(usage, selectedDailyCost?.key)
      }
    }),
    label: labels[metric],
    requestLabel: labels.requests,
    requests:
      overlay && metric !== TREND_METRICS.Requests
        ? periods.map((p) => p.usage.requests)
        : undefined,
  })
  const models = useMemo(
    () =>
      Object.entries(byModel)
        .map(([name, days]) => {
          const total = combine(days)
          const stats =
            exportPreview &&
            resolveLatencyAggregateForSelection({
              exportData: exportPreview,
              modelName: name,
              tokenIds: selectedTokenIds,
            })
          return { name, total, stats }
        })
        .sort((a, b) => b.total.totalTokens - a.total.totalTokens),
    [byModel, exportPreview, selectedTokenIds],
  )
  const heatmapModels = focusModelName
    ? [focusModelName]
    : models.slice(0, 10).map((row) => row.name)
  const heatmapOption = buildHeatmapOption({
    dayKeys: periods.map((p) => p.label),
    modelNames: heatmapModels,
    valuesByModelAndDay: Object.fromEntries(
      heatmapModels.map((name) => {
        const data: Record<string, number> = {}
        dayKeysInRange.forEach((day, i) => {
          const label =
            periods[weekly ? Math.floor(i / USAGE_WEEK_DAYS) : i]!.label
          data[label] =
            (data[label] ?? 0) + (byModel[name]?.[day]?.totalTokens ?? 0)
        })
        return [name, data]
      }),
    ),
    seriesLabel: labels.tokens,
  })
  const slowTokens =
    focusModelName && exportPreview
      ? Object.entries(exportPreview.fused.latencyByTokenByModel)
          .filter(
            ([token]) =>
              !selectedTokenIds.length || selectedTokenIds.includes(token),
          )
          .map(([key, stats]) => ({
            key,
            label: formatUsageTokenLabel(
              key,
              exportPreview.fused.tokenNamesById[key],
              t("filters.unknownToken"),
            ),
            slowCount: stats[focusModelName]?.slowCount ?? 0,
          }))
      : selection.slowTokenRows
  const usageTimeHeatmapOption = useMemo(() => {
    const hours = Array.from({ length: 24 }, (_, index) =>
      String(index).padStart(2, "0"),
    )

    const weekdayLabels = [
      t("weekdays.mon"),
      t("weekdays.tue"),
      t("weekdays.wed"),
      t("weekdays.thu"),
      t("weekdays.fri"),
      t("weekdays.sat"),
      t("weekdays.sun"),
    ]

    const valuesByModelAndDay: Record<
      string,
      Record<string, number>
    > = Object.fromEntries(
      weekdayLabels.map((label) => [
        label,
        Object.fromEntries(hours.map((hour) => [hour, 0])),
      ]),
    )

    for (const [dayKey, hourly] of Object.entries(fusedHourlyForTokens)) {
      const parsed = parseDayKey(dayKey)
      if (!parsed) continue

      const weekday = new Date(
        Date.UTC(parsed.year, parsed.month - 1, parsed.day),
      ).getUTCDay()
      const weekdayIndex = (weekday + 6) % 7
      const weekdayLabel = weekdayLabels[weekdayIndex] ?? weekdayLabels[0]
      if (weekdayLabel === undefined) continue
      const weekdayValues = valuesByModelAndDay[weekdayLabel]
      if (weekdayValues === undefined) continue

      for (const [hourKey, aggregate] of Object.entries(hourly)) {
        weekdayValues[hourKey] =
          (weekdayValues[hourKey] ?? 0) + (aggregate.totalTokens ?? 0)
      }
    }

    return buildHeatmapOption({
      dayKeys: hours,
      modelNames: weekdayLabels,
      valuesByModelAndDay,
      seriesLabel: t("charts.usageTimeHeatmap.series.tokens"),
    })
  }, [fusedHourlyForTokens, t])

  return {
    metric,
    activity,
    periods,
    trendLabel: labels[metric],
    setMetric,
    overlay,
    setOverlay,
    weekly,
    setWeekly: (weekly: boolean) => setPeriodOverride({ range, weekly }),
    focusModelName,
    toggleModel,
    accountTotalsFullRows,
    selectionTotals,
    recordedCosts,
    dailyCostChoices,
    selectedDailyCost,
    setCostKey,
    trend,
    models,
    heatmapOption,
    usageTimeHeatmapOption,
    latency,
    slowTokens,
    heatmapModels,
    latencyHistogramOption:
      latency &&
      buildLatencyHistogramOption({
        latency,
        seriesLabel: t("charts.latencyHistogram.series.count"),
      }),
  }
}

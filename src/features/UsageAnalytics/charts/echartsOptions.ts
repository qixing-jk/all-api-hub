import { CHART_COLORS } from "~/components/charts/chartColors"
import type { EChartsOption } from "~/components/charts/echarts"
import { assetIdentity, type Asset } from "~/services/amounts/assets"
import { sumDecimals } from "~/services/amounts/decimal"
import {
  ASSET_KINDS,
  EVIDENCE_KINDS,
  FINANCIAL_SETTLEMENT_STATUSES,
  OBSERVATION_STATUSES,
} from "~/services/amounts/financialConstants"
import type { FinancialConsumptionFact } from "~/services/amounts/usage"
import {
  USAGE_HISTORY_LATENCY_BUCKET_UPPER_BOUNDS_SECONDS,
  USAGE_HISTORY_SLOW_THRESHOLD_SECONDS,
} from "~/services/history/usageHistory/core"
import type { UsageHistoryLatencyAggregate } from "~/types/usageHistory"

export const REFERENCE_COST_KEY = "reference"

/** Group actual charges by asset identity, preserving zero and excluding unknown fees. */
export function settledCostTotals(facts: FinancialConsumptionFact[]) {
  const byAsset = new Map<
    string,
    {
      asset: Exclude<Asset, { kind: typeof ASSET_KINDS.Unknown }>
      values: string[]
    }
  >()
  for (const fact of facts) {
    if (
      fact.asset.kind === ASSET_KINDS.Unknown ||
      fact.amount.status !== OBSERVATION_STATUSES.Known ||
      fact.settlement !== FINANCIAL_SETTLEMENT_STATUSES.Settled ||
      fact.amount.source.kind === EVIDENCE_KINDS.Legacy ||
      fact.amount.source.kind === EVIDENCE_KINDS.Manual
    )
      continue
    const key = assetIdentity(fact.asset)
    const group = byAsset.get(key) ?? { asset: fact.asset, values: [] }
    group.values.push(fact.amount.value)
    byAsset.set(key, group)
  }
  return Array.from(byAsset, ([key, { asset, values }]) => ({
    key,
    amount: { asset, value: sumDecimals(values) },
  })).sort((a, b) => a.key.localeCompare(b.key))
}

/**
 * Create human-readable bucket labels aligned with `USAGE_HISTORY_LATENCY_BUCKET_UPPER_BOUNDS_SECONDS`.
 */
export function getLatencyBucketLabels(): string[] {
  const bounds = USAGE_HISTORY_LATENCY_BUCKET_UPPER_BOUNDS_SECONDS
  const labels: string[] = []

  labels.push(`<${bounds[0]}s`)
  for (let index = 1; index < bounds.length; index += 1) {
    labels.push(`${bounds[index - 1]}–${bounds[index]}s`)
  }
  labels.push(`≥${bounds[bounds.length - 1]}s`)

  return labels
}

/** Render the chosen metric on one axis with an optional requests comparison. */
export function buildUsageTrend({
  days,
  label,
  values,
  requestLabel,
  requests,
}: {
  days: string[]
  label: string
  values: (number | null)[]
  requestLabel: string
  requests?: number[]
}): EChartsOption {
  const axis = {
    type: "value" as const,
    axisLabel: { color: CHART_COLORS.axis },
    splitLine: { lineStyle: { color: CHART_COLORS.grid } },
  }
  return {
    animation: false,
    tooltip: { trigger: "axis", confine: true },
    legend: requests
      ? { top: 0, selectedMode: false, textStyle: { color: CHART_COLORS.axis } }
      : undefined,
    grid: {
      left: 8,
      right: 16,
      top: requests ? 40 : 20,
      bottom: 12,
      containLabel: true,
    },
    xAxis: {
      type: "category",
      data: days,
      axisLabel: {
        color: CHART_COLORS.axis,
        hideOverlap: true,
        formatter: (value: string) => value.slice(5, 10),
      },
      axisLine: { lineStyle: { color: CHART_COLORS.border } },
    },
    yAxis: requests ? [axis, { ...axis, splitLine: { show: false } }] : [axis],
    series: [
      {
        type: "line",
        name: label,
        data: values,
        z: 4,
        symbolSize: 7,
        showSymbol:
          values.length < 15 || values.some((value) => value === null),
        smooth: 0.2,
        areaStyle: { opacity: 0.09 },
        lineStyle: { width: 2.5 },
      },
      ...(requests
        ? [
            {
              type: "line" as const,
              name: requestLabel,
              data: requests,
              yAxisIndex: 1,
              lineStyle: { type: "dashed" as const, width: 1.5, opacity: 0.8 },
              showSymbol: false,
            },
          ]
        : []),
    ],
  }
}

/**
 * Build a model-by-day heatmap chart option.
 *
 * `valuesByModelAndDay` is treated as sparse; any missing cell values are rendered as 0.
 */
export function buildHeatmapOption(params: {
  dayKeys: string[]
  modelNames: string[]
  valuesByModelAndDay: Record<string, Record<string, number>>
  seriesLabel: string
}): EChartsOption {
  const { dayKeys, modelNames, valuesByModelAndDay, seriesLabel } = params

  const data: Array<[number, number, number]> = []
  for (let y = 0; y < modelNames.length; y += 1) {
    const modelName = modelNames[y]
    if (modelName === undefined) continue
    const modelDaily = valuesByModelAndDay[modelName] ?? {}
    for (let x = 0; x < dayKeys.length; x += 1) {
      const dayKey = dayKeys[x]
      if (dayKey === undefined) continue
      data.push([x, y, modelDaily[dayKey] ?? 0])
    }
  }

  const maxValue = data.reduce((max, item) => Math.max(max, item[2]), 0)

  return {
    backgroundColor: "transparent",
    animation: false,
    tooltip: {
      confine: true,
      renderMode: "richText",
      formatter: (param) => {
        const data = Array.isArray(param) ? param[0]?.data : param.data
        return Array.isArray(data)
          ? [
              modelNames[Number(data[1])],
              dayKeys[Number(data[0])],
              seriesLabel + " " + Number(data[2]).toLocaleString(),
            ].join("\n")
          : ""
      },
    },
    // The calculable scale includes handles and numeric labels above its bar.
    grid: { left: 16, right: 24, top: 16, bottom: 88, containLabel: true },
    xAxis: {
      type: "category",
      data: dayKeys,
      axisLabel: {
        color: CHART_COLORS.axis,
        hideOverlap: true,
        formatter: (v: string) => (v.length >= 10 ? v.slice(5, 10) : v),
      },
      axisLine: { lineStyle: { color: CHART_COLORS.border } },
    },
    yAxis: {
      type: "category",
      data: modelNames,
      axisLabel: { color: CHART_COLORS.axis, width: 90, overflow: "truncate" },
      axisLine: { lineStyle: { color: CHART_COLORS.border } },
    },
    visualMap: {
      inRange: { color: [CHART_COLORS.heatmapLow, CHART_COLORS.heatmapHigh] },
      min: 0,
      max: Math.max(1, maxValue),
      formatter: (value) => Number(value).toLocaleString(),
      calculable: true,
      orient: "horizontal",
      left: "center",
      bottom: 0,
      textStyle: { color: CHART_COLORS.axis },
    },
    series: [
      {
        name: seriesLabel,
        type: "heatmap",
        data,
        emphasis: {
          itemStyle: {
            shadowBlur: 8,
            shadowColor: CHART_COLORS.shadow,
          },
        },
      },
    ],
  }
}

/**
 * Build a histogram option for latency bucket counts.
 *
 * Buckets are aligned with `getLatencyBucketLabels()`; missing bucket indices are treated as 0.
 */
export function buildLatencyHistogramOption(params: {
  latency: UsageHistoryLatencyAggregate
  seriesLabel: string
}): EChartsOption {
  const { latency, seriesLabel } = params
  const labels = getLatencyBucketLabels()
  const counts = labels.map((_, index) => {
    const value = latency.buckets[index] ?? 0
    const lower =
      USAGE_HISTORY_LATENCY_BUCKET_UPPER_BOUNDS_SECONDS[index - 1] ?? 0
    return lower >= USAGE_HISTORY_SLOW_THRESHOLD_SECONDS
      ? { value, itemStyle: { color: CHART_COLORS.warning } }
      : value
  })

  return {
    backgroundColor: "transparent",
    tooltip: { trigger: "axis" },
    grid: { left: 16, right: 16, top: 16, bottom: 24, containLabel: true },
    xAxis: {
      type: "category",
      data: labels,
      axisLabel: {
        color: CHART_COLORS.axis,
        rotate: 42,
        margin: 16,
        // The shared left-aligned minimum would rotate up into the first bar.
        alignMinLabel: "right",
        align: "right",
        fontSize: 11,
        interval: 0,
      },
      axisLine: { lineStyle: { color: CHART_COLORS.border } },
    },
    yAxis: {
      type: "value",
      axisLabel: { color: CHART_COLORS.axis },
      splitLine: { lineStyle: { color: CHART_COLORS.grid } },
    },
    series: [
      {
        name: seriesLabel,
        type: "bar",
        data: counts,
      },
    ],
  }
}

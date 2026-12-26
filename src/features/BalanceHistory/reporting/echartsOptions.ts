import type { LineSeriesOption } from "echarts"

import { CHART_COLORS, chartSeriesColor } from "~/components/charts/chartColors"
import type { EChartsOption } from "~/components/charts/echarts"

import {
  BALANCE_HISTORY_BREAKDOWN_CHART_TYPES,
  BALANCE_HISTORY_TREND_CHART_TYPES,
  type BalanceHistoryTrendChartType,
} from "../contracts"

/**
 * ECharts tooltip value can be a scalar or an array (multi-dimension values).
 * Normalize it to a scalar so our simple money formatter can handle it.
 */
function normalizeTooltipValue(value: unknown): number | string {
  if (typeof value === "number" || typeof value === "string") return value
  if (value instanceof Date) return value.valueOf()

  if (Array.isArray(value) && value.length > 0) {
    const first = value[0]
    if (typeof first === "number" || typeof first === "string") return first
    if (first instanceof Date) return first.valueOf()
  }

  return ""
}

const MAX_BRIDGED_MISSING_DAYS = 3
const GAP_LINE_STYLE = "dashed"
const MAX_INLINE_NARROW_SERIES = 2

/** Silent gap bridges share a legend entry with their account. */
export function getTrendLegendInfo(option: EChartsOption) {
  const series = Array.isArray(option.series) ? option.series : []
  return {
    hasGapBridge: series.some(
      (entry) =>
        entry.type === BALANCE_HISTORY_TREND_CHART_TYPES.Line &&
        entry.silent &&
        entry.lineStyle?.type === GAP_LINE_STYLE,
    ),
    crowdedLegend:
      series.filter((entry) => !entry.silent).length > MAX_INLINE_NARROW_SERIES,
  }
}

/** Leave room for recorded dates and gaps beside a scrolling legend. */
export function reserveTrendNoteSpace(
  trendOption: EChartsOption,
  wide: boolean,
): EChartsOption {
  if (Array.isArray(trendOption.legend)) return trendOption
  // With left set, ECharts ignores right. Limit the painted legend including its pager.
  return {
    ...trendOption,
    legend: {
      ...trendOption.legend,
      ...(wide
        ? { width: "48%" }
        : {
            width: "54%",
            itemWidth: 12,
            itemGap: 6,
            pageIconSize: 11,
            pageButtonItemGap: 3,
          }),
    },
  }
}

/** Keep account names and paging controls consistent in trend and pie charts. */
function scrollLegend() {
  const color = CHART_COLORS.axis
  return {
    type: "scroll" as const,
    left: 0,
    tooltip: { show: true },
    pageIconColor: color,
    pageTextStyle: { color },
    textStyle: {
      color,
      width: 140,
      overflow: "truncate" as const,
      ellipsis: "…",
    },
  }
}

/** Use only observed endpoints and leave longer gaps blank. */
function buildGapBridgeData(dayKeys: string[], values: Array<number | null>) {
  const data: Array<[string, number | null]> = []
  let hasLongGap = false
  let previous: { index: number; day: string; value: number } | undefined

  dayKeys.forEach((day, index) => {
    const value = values[index]
    if (value == null || !Number.isFinite(value)) return
    if (previous) {
      const missingDays = index - previous.index - 1
      if (missingDays > MAX_BRIDGED_MISSING_DAYS) {
        hasLongGap = true
      } else if (missingDays > 0) {
        // Separate each bridge so it cannot join a different pair of observations.
        if (data.length > 0) data.push([previous.day, null])
        data.push([previous.day, previous.value], [day, value])
      }
    }
    previous = { index, day, value }
  })

  return { data, hasLongGap }
}

export const COMPARISON_DOCK = { Above: "above", Below: "below" } as const
const NARROW_PLOT_PX = 480
const MIN_DOCK_HEIGHT_PX = 96
const TOOLTIP_OFFSET_PX = 12
const TOOLTIP_BOTTOM_INSET_PX = 48

/** Use one source-qualified name for the toggle, series and tooltip. */
export function comparisonName(source: string, account: string) {
  return `${source} · ${account}`
}

/** Same-unit lines must agree on height. Bars also need a common zero. */
function comparisonBounds(
  series: Array<{ values: Array<number | null> }>,
  bar: boolean,
) {
  let min = bar ? 0 : Infinity
  let max = bar ? 0 : -Infinity
  for (const { values } of series) {
    for (const value of values) {
      if (value == null || !Number.isFinite(value)) continue
      min = Math.min(min, value)
      max = Math.max(max, value)
    }
  }
  if (min > max) return {}
  if (min === max) {
    const padding = Math.abs(min) * 0.1 || 1
    return { min: min - padding, max: max + padding }
  }
  return { min, max }
}

/**
 * Build a multi-series trend option for per-account daily values (line or bar).
 *
 * Notes:
 * - Comparisons use wrapping HTML controls. Other charts use the scrolling legend.
 * - `null` values are treated as gaps per series to represent missing snapshots/cashflow.
 */
export function buildMultiSeriesTrendOption(params: {
  dayKeys: string[]
  series: Array<{
    name: string
    archived?: boolean
    values: Array<number | null>
    valueFormatter?: (value: number | string, dataIndex: number) => string
  }>
  chartType: BalanceHistoryTrendChartType
  comparison?: {
    unit: string
    archive: string
    wallet: string
    walletStart: string
    archiveEnd: string
  }
  bridgeGaps?: boolean
  missingValueLabel?: string
  scaleY?: boolean
  yAxisLabel?: string
  axisLabelFormatter?: (value: number | string, index: number) => string
  valueFormatter?: (value: number | string, dataIndex: number) => string
}): EChartsOption {
  const {
    dayKeys,
    series,
    chartType,
    comparison,
    yAxisLabel,
    axisLabelFormatter,
    missingValueLabel,
    valueFormatter,
  } = params

  const formatTrendTooltip = (
    formatValue: typeof valueFormatter,
    value: unknown,
    dataIndex: number,
  ) => {
    const normalized = normalizeTooltipValue(value)
    if (missingValueLabel && (normalized === "" || Number.isNaN(normalized))) {
      return missingValueLabel
    }
    return formatValue?.(normalized, dataIndex) ?? String(normalized)
  }

  const gapBridges: LineSeriesOption[] = []
  const resolvedSeries = series.map((entry, index) => {
    const identity = comparison
      ? {
          name: comparisonName(
            entry.archived ? comparison.archive : comparison.wallet,
            entry.name,
          ),
          color: chartSeriesColor(index),
          yAxisIndex: entry.archived ? 0 : 1,
        }
      : { name: entry.name }
    const tooltip = entry.valueFormatter
      ? {
          tooltip: {
            valueFormatter: (value: unknown, dataIndex: number) =>
              formatTrendTooltip(entry.valueFormatter, value, dataIndex),
          },
        }
      : {}
    if (chartType === BALANCE_HISTORY_TREND_CHART_TYPES.Line) {
      const bridge =
        comparison || params.bridgeGaps === false
          ? undefined
          : buildGapBridgeData(dayKeys, entry.values)
      if (bridge?.data.length) {
        gapBridges.push({
          // Sharing the name keeps color and visibility tied to the account legend.
          name: entry.name,
          type: BALANCE_HISTORY_TREND_CHART_TYPES.Line,
          data: bridge.data,
          encode: { x: 0, y: 1 },
          connectNulls: false,
          showSymbol: false,
          silent: true,
          tooltip: { show: false, trigger: "none" },
          emphasis: { disabled: true },
          lineStyle: { type: GAP_LINE_STYLE, width: 1.5, opacity: 0.45 },
          z: 1,
        })
      }
      return {
        ...identity,
        ...tooltip,
        type: BALANCE_HISTORY_TREND_CHART_TYPES.Line,
        data: entry.values,
        // Keep sparse points visible (single-day snapshots), but avoid heavy clutter.
        showSymbol: true,
        showAllSymbol: !bridge || bridge.hasLongGap ? true : ("auto" as const),
        symbol: entry.archived ? "emptyCircle" : "circle",
        symbolSize: entry.archived ? 6 : 4,
        ...(entry.archived && {
          lineStyle: { type: "dashed" as const, width: 1.5, opacity: 0.75 },
          itemStyle: { opacity: 0.8 },
          z: 1,
        }),
        smooth: true,
        connectNulls: false,
      }
    }

    return {
      ...identity,
      ...tooltip,
      type: BALANCE_HISTORY_TREND_CHART_TYPES.Bar,
      data: entry.values,
      barMaxWidth: 18,
      ...(entry.archived && {
        itemStyle: {
          opacity: 0.5,
          borderColor: CHART_COLORS.axis,
          borderType: "dashed" as const,
          borderWidth: 1,
        },
      }),
    }
  })

  const sharedScale = comparison && comparison.unit === yAxisLabel
  const axis = {
    type: "value" as const,
    ...(sharedScale &&
      comparisonBounds(
        series,
        chartType === BALANCE_HISTORY_TREND_CHART_TYPES.Bar,
      )),
    ...(params.scaleY === undefined ? {} : { scale: params.scaleY }),
    name: yAxisLabel,
    axisLabel: {
      ...(sharedScale && {
        showMinLabel: true,
        showMaxLabel: true,
      }),
      color: CHART_COLORS.axis,
      ...(axisLabelFormatter ? { formatter: axisLabelFormatter } : {}),
    },
    splitLine: { lineStyle: { color: CHART_COLORS.grid } },
  }
  const walletStart = comparison ? dayKeys.indexOf(comparison.walletStart) : -1
  const archiveEnd = comparison ? dayKeys.indexOf(comparison.archiveEnd) : -1
  return {
    backgroundColor: "transparent",
    tooltip: {
      trigger: "axis",
      ...(comparison && {
        transitionDuration: 0,
        enterable: true,
        extraCssText:
          "max-width:100%;white-space:normal;overflow-wrap:anywhere;overflow-y:auto;overscroll-behavior:contain;border-radius:var(--radius-sm);",
        position: (
          point,
          _params,
          element,
          _rect,
          { viewSize, contentSize },
        ) => {
          const [width, measuredHeight] = contentSize
          const [viewWidth, viewHeight] = viewSize
          const tip = element instanceof HTMLElement ? element : undefined
          // ECharts can reposition the previous (already capped) HTML tip.
          let height = measuredHeight
          if (tip?.style.maxHeight) {
            tip.style.maxHeight = ""
            height = tip.offsetHeight
          }
          // Keep small tips transparent to clicks on the controls underneath.
          if (tip) {
            tip.style.pointerEvents = "none"
            delete tip.dataset.scrollDock
          }
          if (
            tip?.parentElement &&
            (viewWidth < NARROW_PLOT_PX ||
              dayKeys.length === 1 ||
              height > viewHeight)
          ) {
            const top = tip.parentElement.getBoundingClientRect().top
            const gap = 4
            const above = Math.floor(top) - 2 * gap
            const below =
              Math.floor(window.innerHeight - top - viewHeight) - 2 * gap
            let x = Math.max(0, (viewWidth - width) / 2)
            const available = Math.max(above, below)
            // Prefer the top, then the bottom. Scroll on the roomier side
            // when the list of accounts would run outside the viewport.
            if (height > available) {
              tip.style.pointerEvents = "auto"
              // Extremely short windows leave too little room for a few rows.
              if (available < MIN_DOCK_HEIGHT_PX) {
                tip.style.maxHeight = `${window.innerHeight - 2 * gap}px`
                return [x, gap - top]
              }
              tip.style.maxHeight = `${available}px`
              // Keep a vertical path from the selected date to the scrollable list.
              if (dayKeys.length > 1) {
                x = Math.max(
                  0,
                  Math.min(point[0] - width / 2, viewWidth - width),
                )
                tip.dataset.scrollDock =
                  above >= below ? COMPARISON_DOCK.Above : COMPARISON_DOCK.Below
              }
            }
            const shown = Math.min(height, available)
            return [x, above >= shown ? -shown - gap : viewHeight + gap]
          }
          return [
            point[0] + width + TOOLTIP_OFFSET_PX <= viewWidth
              ? point[0] + TOOLTIP_OFFSET_PX
              : Math.max(0, point[0] - width - TOOLTIP_OFFSET_PX),
            Math.max(
              0,
              Math.min(point[1], viewHeight - height - TOOLTIP_BOTTOM_INSET_PX),
            ),
          ]
        },
      }),
      ...(valueFormatter || missingValueLabel
        ? {
            valueFormatter: (value: unknown, dataIndex: number) =>
              formatTrendTooltip(valueFormatter, value, dataIndex),
          }
        : {}),
    },
    legend: comparison ? { show: false } : { ...scrollLegend(), top: 0 },
    grid: {
      left: 16,
      right: 16,
      top: comparison ? 36 : yAxisLabel ? 62 : 40,
      bottom: 24,
      containLabel: true,
    },
    xAxis: {
      type: "category",
      data: dayKeys,
      axisLabel: {
        color: CHART_COLORS.axis,
        ...(comparison && {
          showMinLabel: true,
          showMaxLabel: true,
          formatter: (day: string) => day.slice(5).replace("-", "/"),
        }),
      },
      ...(comparison && {
        splitLine: {
          // Include the first tick, then suppress the two outer edges. ECharts
          // otherwise moves an isolated category tick to the edge of the grid.
          show: true,
          showMinLine: false,
          showMaxLine: false,
          interval: (index: number) =>
            index === 0 ||
            index === walletStart ||
            (archiveEnd >= walletStart && index === archiveEnd + 1),
          lineStyle: {
            color: CHART_COLORS.axis,
            opacity: 0.35,
            type: "dashed" as const,
          },
        },
      }),
      axisLine: {
        ...(comparison && { onZero: false }),
        lineStyle: { color: CHART_COLORS.border },
      },
    },
    yAxis: comparison
      ? [
          {
            ...axis,
            name: comparison.unit,
            position: "left",
            splitNumber: 3,
            splitLine: { show: false },
          },
          {
            ...axis,
            position: "right",
            splitNumber: 3,
            splitLine: { show: false },
          },
        ]
      : axis,
    series: [...resolvedSeries, ...gapBridges],
  }
}

/** ECharts shares colors and legend selection by name. Keep existing names reserved. */
export function distinguishSeriesNames(categories: string[]) {
  const reserved = new Set<string>()
  const duplicates = new Map<string, number>()
  for (const name of categories) {
    if (reserved.has(name)) duplicates.set(name, 1)
    reserved.add(name)
  }
  return categories.map((name) => {
    let ordinal = duplicates.get(name)
    if (ordinal === undefined) return name
    while (reserved.has(`#${ordinal} ${name}`)) ordinal++
    duplicates.set(name, ordinal + 1)
    return `#${ordinal} ${name}`
  })
}

/**
 * Build a donut-style pie option for per-account distribution views.
 */
export function buildAccountBreakdownPieOption(params: {
  categories: string[]
  values: number[]
  valueLabel?: string
  valueFormatter?: (value: number | string, dataIndex: number) => string
}): EChartsOption {
  const { categories, values, valueLabel, valueFormatter } = params

  const tooltipValueFormatter = valueFormatter
    ? (value: unknown, dataIndex: number) =>
        valueFormatter(normalizeTooltipValue(value), dataIndex)
    : undefined

  // ECharts drops negative pie values. Use magnitude only for slice geometry.
  const signedLabels = values.some((value) => value < 0)
    ? new Map<string, string>()
    : undefined
  const names = signedLabels ? distinguishSeriesNames(categories) : categories
  const data = names.map((name, index) => {
    const value = values[index] ?? 0
    if (!signedLabels) return { name, value }

    const amount = valueFormatter?.(value, index) ?? String(value)
    signedLabels.set(name, `${amount} · ${name}`)
    return {
      name,
      value: Math.abs(value),
      // Filtering via the legend can renumber the visible slices.
      tooltip: { valueFormatter: () => amount },
    }
  })

  return {
    backgroundColor: "transparent",
    tooltip: {
      trigger: "item",
      ...(tooltipValueFormatter
        ? { valueFormatter: tooltipValueFormatter }
        : {}),
    },
    legend: {
      ...scrollLegend(),
      bottom: 0,
      right: 0,
      formatter: signedLabels
        ? (name) => signedLabels.get(name) ?? name
        : undefined,
    },
    series: [
      {
        name: valueLabel ?? "",
        type: BALANCE_HISTORY_BREAKDOWN_CHART_TYPES.Pie,
        // A legend selection can leave only zero balances in a signed pie.
        ...(signedLabels ? { stillShowZeroSum: false } : {}),
        radius: ["35%", "70%"],
        center: ["50%", "44%"],
        avoidLabelOverlap: true,
        label: { show: false, position: "center" },
        emphasis: { label: { show: true, fontSize: 12, fontWeight: "bold" } },
        labelLine: { show: false },
        data,
      },
    ],
  }
}

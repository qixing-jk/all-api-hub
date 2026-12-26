import { describe, expect, it } from "vitest"

import { CURRENCIES } from "~/constants/money"
import { BALANCE_HISTORY_TREND_CHART_TYPES } from "~/features/BalanceHistory/contracts"
import {
  buildAccountBreakdownPieOption,
  buildMultiSeriesTrendOption,
  getTrendLegendInfo,
  reserveTrendNoteSpace,
} from "~/features/BalanceHistory/reporting/echartsOptions"

describe("BalanceHistory echartsOptions", () => {
  it("marks both limits of an overlap without drawing bridges or a shared money grid", () => {
    const option = buildMultiSeriesTrendOption({
      dayKeys: ["first", "gap", "both", "last"],
      series: [
        { name: "Alpha", values: [null, null, 4, 5] },
        { name: "Alpha", archived: true, values: [2, null, 3, null] },
      ],
      comparison: {
        wallet: "Wallet",
        archive: "Archive",
        unit: CURRENCIES.USD,
        walletStart: "both",
        archiveEnd: "both",
      },
      yAxisLabel: CURRENCIES.CNY,
      chartType: BALANCE_HISTORY_TREND_CHART_TYPES.Line,
    })
    expect(getTrendLegendInfo(option).hasGapBridge).toBe(false)
    expect(option.series).toHaveLength(2)
    expect(option.yAxis).toMatchObject([
      { name: "USD", splitLine: { show: false } },
      { name: "CNY", splitLine: { show: false } },
    ])
    const axis = option.xAxis as {
      splitLine: { interval: (index: number) => boolean }
    }
    expect([0, 1, 2, 3].filter(axis.splitLine.interval)).toEqual([0, 2, 3])
    expect(axis.splitLine).toMatchObject({
      showMinLine: false,
      showMaxLine: false,
    })
  })
  it.each([
    BALANCE_HISTORY_TREND_CHART_TYPES.Bar,
    BALANCE_HISTORY_TREND_CHART_TYPES.Line,
  ])("aligns equal currencies without merging the %s series", (chartType) => {
    const option = buildMultiSeriesTrendOption({
      dayKeys: ["first", "both", "last"],
      series: [
        { name: "Alpha", values: [null, 170, 165] },
        { name: "Alpha", archived: true, values: [120, 180, null] },
      ],
      comparison: {
        wallet: "Wallet",
        archive: "Archive",
        unit: CURRENCIES.USD,
        walletStart: "both",
        archiveEnd: "both",
      },
      yAxisLabel: CURRENCIES.USD,
      scaleY: chartType === BALANCE_HISTORY_TREND_CHART_TYPES.Line,
      chartType,
    })
    const axes = option.yAxis as Array<{ min: number; max: number }>
    const bars = chartType === BALANCE_HISTORY_TREND_CHART_TYPES.Bar
    expect(axes[0]!.min).toBeLessThanOrEqual(bars ? 0 : 120)
    expect(axes[0]!.max).toBeGreaterThanOrEqual(180)
    expect(axes[1]).toMatchObject({ min: axes[0]!.min, max: axes[0]!.max })
    expect(option.series).toHaveLength(2)
    if (bars) {
      expect(option.series).toMatchObject([
        {},
        {
          itemStyle: {
            borderType: "dashed",
            borderColor: expect.any(String),
          },
        },
      ])
    }
    expect(option.xAxis).toMatchObject({
      axisLabel: { showMinLabel: true, showMaxLabel: true },
    })
  })

  it("reserves room beside a scrolling legend and preserves custom legends", () => {
    const option = buildMultiSeriesTrendOption({
      dayKeys: ["a"],
      series: [{ name: "Alpha", values: [1] }],
      chartType: BALANCE_HISTORY_TREND_CHART_TYPES.Line,
    })
    expect(reserveTrendNoteSpace(option, true).legend).toMatchObject({
      type: "scroll",
      width: "48%",
    })
    expect(reserveTrendNoteSpace(option, false).legend).toMatchObject({
      type: "scroll",
      width: "54%",
      pageIconSize: 11,
    })
    const custom = { legend: [{ left: 42 }] }
    expect(reserveTrendNoteSpace(custom, false)).toEqual(custom)
    expect(getTrendLegendInfo(custom)).toEqual({
      crowdedLegend: false,
      hasGapBridge: false,
    })
  })

  it.each([
    [76.583, null, -2],
    [null, 4500, null],
  ])(
    "keeps isolated native observations visible without bridging gaps: %j",
    (...values) => {
      const option = buildMultiSeriesTrendOption({
        dayKeys: ["first", "gap", "last"],
        series: [{ name: "Native", values }],
        chartType: BALANCE_HISTORY_TREND_CHART_TYPES.Line,
        bridgeGaps: false,
      }) as any
      expect(option.series).toHaveLength(1)
      expect(option.series[0]).toMatchObject({
        showSymbol: true,
        showAllSymbol: true,
        symbol: "circle",
        connectNulls: false,
        data: values,
      })
      expect(option.series[0].symbolSize).toBeGreaterThan(0)
    },
  )
  it("can preserve native unknown days as unbridged gaps", () => {
    const option = buildMultiSeriesTrendOption({
      dayKeys: ["a", "b", "c"],
      series: [{ name: "Token", values: [5, null, 3] }],
      chartType: BALANCE_HISTORY_TREND_CHART_TYPES.Line,
      bridgeGaps: false,
    }) as any
    expect(option.series).toHaveLength(1)
    expect(option.series[0].connectNulls).toBe(false)
  })
  it("builds line-series trend charts and normalizes tooltip values for formatters", () => {
    const option = buildMultiSeriesTrendOption({
      dayKeys: ["2026-01-01"],
      series: [{ name: "Alpha", values: [42] }],
      chartType: BALANCE_HISTORY_TREND_CHART_TYPES.Line,
      yAxisLabel: "Balance",
      axisLabelFormatter: (value) => `$${value}`,
      valueFormatter: (value, index) => `${index}:${value}`,
    }) as any

    expect(option.series[0]).toMatchObject({
      type: "line",
      showSymbol: true,
      connectNulls: false,
    })
    expect(option.grid.top).toBeGreaterThanOrEqual(56)
    expect(option.yAxis.axisLabel.formatter(12, 0)).toBe("$12")
    expect(
      option.tooltip.valueFormatter(new Date("2026-01-01T00:00:00Z"), 2),
    ).toBe(`2:${Date.parse("2026-01-01T00:00:00Z")}`)
    expect(option.tooltip.valueFormatter(["7"], 1)).toBe("1:7")
    expect(option.xAxis.axisLabel.color).toBe("var(--chart-axis)")
  })

  it("bridges only internal line gaps using recorded endpoints, without tooltip entries", () => {
    const dayKeys = Array.from(
      { length: 9 },
      (_, index) => `2026-01-0${index + 1}`,
    )
    const values = [null, 0, null, 12, 15, null, null, 5, null]
    const option = buildMultiSeriesTrendOption({
      dayKeys,
      series: [
        { name: "Alpha", values },
        { name: "Beta", values: [null, 2, 3, null] },
      ],
      chartType: BALANCE_HISTORY_TREND_CHART_TYPES.Line,
    })

    // The dashed bridge belongs to Alpha, so the legend still has just two accounts.
    expect(getTrendLegendInfo(option)).toEqual({
      hasGapBridge: true,
      crowdedLegend: false,
    })
    expect(option.series).toEqual([
      expect.objectContaining({
        name: "Alpha",
        data: values,
        connectNulls: false,
      }),
      expect.objectContaining({ name: "Beta" }),
      expect.objectContaining({
        name: "Alpha",
        type: "line",
        data: [
          ["2026-01-02", 0],
          ["2026-01-04", 12],
          ["2026-01-05", null],
          ["2026-01-05", 15],
          ["2026-01-08", 5],
        ],
        silent: true,
        showSymbol: false,
        tooltip: { show: false, trigger: "none" },
        lineStyle: expect.objectContaining({ type: "dashed" }),
      }),
    ])
  })

  it("reserves a separate narrow row for notes starting at three accounts", () => {
    const option = buildMultiSeriesTrendOption({
      dayKeys: ["2026-01-01"],
      series: ["Alpha", "Beta", "Gamma"].map((name) => ({ name, values: [5] })),
      chartType: BALANCE_HISTORY_TREND_CHART_TYPES.Bar,
    })
    expect(getTrendLegendInfo(option)).toEqual({
      hasGapBridge: false,
      crowdedLegend: true,
    })
  })

  it("shows the observed points on either side of a long gap without joining them", () => {
    const option = buildMultiSeriesTrendOption({
      dayKeys: ["a", "b", "c", "d", "e", "f"],
      series: [{ name: "Archive", values: [0, null, null, null, null, 5] }],
      chartType: BALANCE_HISTORY_TREND_CHART_TYPES.Line,
    })
    expect(option.series).toEqual([
      expect.objectContaining({ showAllSymbol: true, connectNulls: false }),
    ])
  })

  it("labels missing tooltip values while preserving recorded zero and exact native amounts", () => {
    const option = buildMultiSeriesTrendOption({
      dayKeys: ["a", "b", "c"],
      series: [
        { name: "Archive", values: [0, null, 5] },
        {
          name: "Native",
          values: [null, 0.1, null],
          valueFormatter: () => "0.100000000000001 CNY",
        },
      ],
      chartType: BALANCE_HISTORY_TREND_CHART_TYPES.Line,
      missingValueLabel: "No record that day",
      valueFormatter: (value) => `$${value}`,
    }) as any

    expect(option.tooltip.valueFormatter(NaN, 1)).toBe("No record that day")
    expect(option.tooltip.valueFormatter(0, 0)).toBe("$0")
    expect(option.series[1].tooltip.valueFormatter(NaN, 0)).toBe(
      "No record that day",
    )
    expect(option.series[1].tooltip.valueFormatter(0.1, 1)).toBe(
      "0.100000000000001 CNY",
    )
  })

  it("builds bar-series trend charts without line-only markers", () => {
    const option = buildMultiSeriesTrendOption({
      dayKeys: ["2026-01-01", "2026-01-02", "2026-01-03"],
      series: [{ name: "Bravo", values: [1, null, 2] }],
      chartType: BALANCE_HISTORY_TREND_CHART_TYPES.Bar,
    }) as any

    expect(option.series[0]).toMatchObject({
      type: "bar",
      data: [1, null, 2],
      barMaxWidth: 18,
    })
    expect(option.series).toHaveLength(1)
    expect(option.series[0]).not.toHaveProperty("connectNulls")
  })

  it("builds donut charts with zero-filled values and scalar tooltip formatting", () => {
    const option = buildAccountBreakdownPieOption({
      categories: ["Alpha", "Bravo"],
      values: [9],
      valueLabel: "Quota",
      valueFormatter: (value, index) => `${index}:${value}`,
    }) as any

    expect(option.series[0].data).toEqual([
      { name: "Alpha", value: 9 },
      { name: "Bravo", value: 0 },
    ])
    expect(option.tooltip.valueFormatter([12], 0)).toBe("0:12")
    expect(option.series[0]).not.toHaveProperty("stillShowZeroSum")
    expect(option.legend.textStyle.color).toBe("var(--chart-axis)")
  })

  function signedPie(
    params: Parameters<typeof buildAccountBreakdownPieOption>[0],
  ) {
    const option = buildAccountBreakdownPieOption(params)
    // Narrow the generic ECharts options to the signed pie contract under test.
    const [series] = option.series as Array<{
      data: Array<{
        name: string
        value: number
        tooltip: { valueFormatter: (value: number, index: number) => string }
      }>
    }>
    const legend = option.legend as { formatter: (name: string) => string }
    return { slices: series!.data, formatLegend: legend.formatter }
  }

  it("sizes slices by magnitude and keeps signed amounts even after hiding the first account", () => {
    const { slices, formatLegend } = signedPie({
      categories: ["Alpha", "Bravo"],
      values: [3, -9],
      valueFormatter: (value) => `${value} CNY`,
    })

    expect(slices).toMatchObject([
      { name: "Alpha", value: 3 },
      { name: "Bravo", value: 9 },
    ])
    expect(formatLegend("Bravo")).toContain("-9 CNY")
    expect(slices[1]!.tooltip.valueFormatter(9, 0)).toBe("-9 CNY")
  })

  it("keeps raw signed amounts without a formatter and preserves unknown legend names", () => {
    const { slices, formatLegend } = signedPie({
      categories: ["Alpha", "Bravo"],
      values: [3, -9],
    })

    expect(formatLegend("Bravo")).toBe("-9 · Bravo")
    expect(slices[1]!.tooltip.valueFormatter(9, 0)).toBe("-9")
    expect(formatLegend("Other")).toBe("Other")
  })

  it("gives same-named wallets separate legend selections and signed amounts", () => {
    const name = "New API · alice"
    const { slices, formatLegend } = signedPie({
      categories: [name, name, `#1 ${name}`],
      values: [30, -10, -10],
      valueFormatter: (value) => `${value} CNY`,
    })

    const names = slices.map((slice) => slice.name)
    expect(names).toEqual([`#2 ${name}`, `#3 ${name}`, `#1 ${name}`])
    expect(names.map(formatLegend)).toEqual([
      `30 CNY · ${names[0]}`,
      `-10 CNY · ${names[1]}`,
      `-10 CNY · ${names[2]}`,
    ])
  })

  it("falls back to empty series names and omits tooltip formatters when no formatter is provided", () => {
    const trend = buildMultiSeriesTrendOption({
      dayKeys: ["2026-01-01"],
      series: [{ name: "Alpha", values: [1] }],
      chartType: BALANCE_HISTORY_TREND_CHART_TYPES.Line,
    }) as any
    expect(trend.tooltip).toEqual({ trigger: "axis" })

    const pie = buildAccountBreakdownPieOption({
      categories: ["Alpha"],
      values: [1],
    }) as any
    expect(pie.series[0].name).toBe("")
    expect(pie.tooltip).toEqual({ trigger: "item" })
  })
})

it("retains independent exact tooltip amounts when comparing native account series", () => {
  const option = buildMultiSeriesTrendOption({
    dayKeys: ["2026-01-01"],
    chartType: BALANCE_HISTORY_TREND_CHART_TYPES.Line,
    bridgeGaps: false,
    series: [
      {
        name: "First",
        values: [0.1],
        valueFormatter: () => "0.100000000000000001 CNY",
      },
      {
        name: "Second",
        values: [0.2],
        valueFormatter: () => "0.200000000000000002 CNY",
      },
    ],
  })
  const plots = option.series as Array<{
    tooltip: { valueFormatter: (value: number, index: number) => string }
  }>
  expect(plots[0]?.tooltip.valueFormatter(0.1, 0)).toBe(
    "0.100000000000000001 CNY",
  )
  expect(plots[1]?.tooltip.valueFormatter(0.2, 0)).toBe(
    "0.200000000000000002 CNY",
  )
})

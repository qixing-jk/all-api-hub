import { describe, expect, it } from "vitest"

import { REFERENCE_COST_KEY } from "~/features/UsageAnalytics/charts/echartsOptions"
import { TREND_METRICS } from "~/features/UsageAnalytics/charts/metrics"
import { usageCost } from "~/features/UsageAnalytics/charts/periods"
import { useUsageAnalyticsCharts } from "~/features/UsageAnalytics/charts/useUsageAnalyticsCharts"
import { createUsageAnalyticsPreview } from "~/features/UsageAnalytics/data/createUsageAnalyticsPreview"
import { USAGE_RANGE_DAYS } from "~/features/UsageAnalytics/filtering/ranges"
import { computeUsageHistoryExport } from "~/services/history/usageHistory/analytics"
import {
  createEmptyUsageHistoryAccountStore,
  createEmptyUsageHistoryLatencyAggregate,
} from "~/services/history/usageHistory/core"
import {
  USAGE_HISTORY_STORE_SCHEMA_VERSION,
  type UsageHistoryAggregate,
} from "~/types/usageHistory"
import { getDayKeyFromUnixSeconds } from "~/utils/core/dayKey"
import { buildFinancialPeriodFact } from "~~/tests/test-utils/accountTodayStats"
import { act, renderHook, waitFor } from "~~/tests/test-utils/render"

function costFilters(costs: string[], referenceOnly = false) {
  const day = getDayKeyFromUnixSeconds(Date.now() / 1000)
  const account = createEmptyUsageHistoryAccountStore()
  const aggregate = (value: string): UsageHistoryAggregate => ({
    requests: 1,
    promptTokens: 10,
    completionTokens: 5,
    totalTokens: 15,
    ...(referenceOnly
      ? { referenceCostUsd: Number(value) }
      : {
          consumption: [
            buildFinancialPeriodFact({ accountId: "alpha", value }),
          ],
        }),
  })
  account.dailyByModel = Object.fromEntries(
    costs.map((value, index) => [
      ["first", "second"][index] ?? `model-${index}`,
      { [day]: aggregate(value) },
    ]),
  )
  account.daily = {
    [day]: {
      ...aggregate("0"),
      requests: 2,
      totalTokens: 30,
      ...(referenceOnly
        ? {
            referenceCostUsd: costs.reduce(
              (sum, value) => sum + Number(value),
              0,
            ),
          }
        : {
            consumption: costs.map((value) =>
              buildFinancialPeriodFact({ accountId: "alpha", value }),
            ),
          }),
    },
  }
  const exportPreview = computeUsageHistoryExport({
    store: {
      schemaVersion: USAGE_HISTORY_STORE_SCHEMA_VERSION,
      accounts: { alpha: account },
    },
    selection: { accountIds: ["alpha"], startDay: day, endDay: day },
  })
  return {
    exportPreview,
    selectedTokenIds: [],
    accountLabels: {},
    dayKeysInRange: [day],
    minDay: day,
    maxDay: day,
    startDay: day,
    endDay: day,
    setStartDay: () => {},
    setEndDay: () => {},
  }
}

describe("Usage Analytics model cost charts", () => {
  it("breaks peak-hour ties chronologically and hides the peak for model selections", async () => {
    const filters = costFilters(["1", "2"])
    const { startDay: day, exportPreview } = filters
    const hour = { ...exportPreview.fused.daily[day]!, requests: 1 }
    exportPreview.fused.hourly[day] = {
      "10": { ...hour, requests: 0 },
      "12": hour,
      "08": hour,
      "09": hour,
    }
    const { result } = renderHook(() => useUsageAnalyticsCharts({ filters }))
    await waitFor(() =>
      expect(result.current.activity.busiestHour).toBe(day + " 08:00"),
    )
    act(() => result.current.toggleModel("first"))
    expect(result.current.activity.busiestHour).toBeUndefined()
  })

  it("only divides complete single-asset costs by valid denominators", async () => {
    const filters = costFilters(["1", "2"])
    const day = filters.startDay
    filters.exportPreview.fused.hourly[day] = {
      "08": { ...filters.exportPreview.fused.daily[day]!, requests: 2 },
    }
    const { result, rerender } = renderHook(
      (filters) => useUsageAnalyticsCharts({ filters }),
      { initialProps: filters },
    )
    await waitFor(() =>
      expect(result.current.activity).toMatchObject({
        activeDays: 1,
        busiestHour: day + " 08:00",
        peakRequests: 2,
        perRequest: 1.5,
        perMillion: 100000,
      }),
    )
    const incomplete = structuredClone(filters.exportPreview)
    incomplete.fused.daily[day]!.consumptionIncomplete = true
    rerender({ ...filters, exportPreview: incomplete })
    expect(result.current.activity.perRequest).toBeUndefined()
    expect(result.current.activity.perMillion).toBeUndefined()
    const noTokens = structuredClone(filters.exportPreview)
    noTokens.fused.daily[day]!.totalTokens = 0
    rerender({ ...filters, exportPreview: noTokens })
    expect(result.current.activity.perMillion).toBeUndefined()
    expect(result.current.activity.perRequest).toBe(1.5)
    noTokens.fused.daily[day]!.totalTokens = 20
    noTokens.fused.daily[day]!.tokensIncomplete = true
    rerender({ ...filters, exportPreview: structuredClone(noTokens) })
    expect(result.current.activity.perMillion).toBeUndefined()
    rerender(costFilters(["1", "2"], true))
    expect(result.current.activity.perRequest).toBeUndefined()
  })
  it("scopes account totals and P95 to one token and model, preserving missing days", async () => {
    const { store, accounts } = createUsageAnalyticsPreview("mixed")
    const days = Object.keys(store.accounts[accounts[0]!.id]!.daily)
      .sort()
      .slice(-7)
    const exportPreview = computeUsageHistoryExport({
      store,
      selection: {
        accountIds: accounts.map((a) => a.id),
        startDay: days[0]!,
        endDay: days.at(-1)!,
      },
    })
    const filters = {
      ...costFilters([]),
      dayKeysInRange: days,
      exportPreview,
      selectedTokenIds: ["1", "missing"],
    }
    const { result } = renderHook(() => useUsageAnalyticsCharts({ filters }))
    await waitFor(() => expect(result.current.models).toHaveLength(1))
    act(() => {
      result.current.toggleModel("gpt-4.1-mini")
      result.current.setMetric(TREND_METRICS.P95)
      result.current.setOverlay(true)
    })
    expect(result.current.latency?.count).toBe(12)
    expect(
      exportPreview.fused.latencyByTokenByModel["1"]?.["gpt-4.1-mini"],
    ).toMatchObject({
      firstTokenMs: { count: 3, sum: 750, max: 400 },
      firstResponseMs: { count: 5, eligible: 6, sum: 1090, max: 400 },
    })
    expect(result.current.latency?.firstResponseMs?.eligible).toBe(6)
    expect(
      result.current.periods.map((p) => p.latency.firstTokenMs?.max),
    ).toEqual([400, undefined, undefined, 250, undefined, undefined, 100])
    expect(
      result.current.accountTotalsFullRows.map((row) => row.totalTokens),
    ).toEqual([7450, 7450, 7450, 7450])
    expect(result.current.trend.series).toMatchObject([
      { data: [7, null, null, 4, null, null, 1] },
      { data: [4, 0, 0, 4, 0, 0, 4] },
    ])
  })
  it("separates identically labelled quotas and keeps unavailable costs distinct from zero", async () => {
    const filters = costFilters([])
    const daily = filters.exportPreview.fused.daily[filters.startDay]!
    daily.consumption = ["alpha", "beta"].map((id, index) =>
      buildFinancialPeriodFact({
        accountId: id,
        value: String(index * 1000),
        asset: {
          kind: "quota",
          id,
          label: "Token",
          displayScale: 1000,
          displayLabel: "K Token",
        },
      }),
    )
    const { result } = renderHook(() => useUsageAnalyticsCharts({ filters }))
    await waitFor(() =>
      expect(result.current.activity.perRequest).toBeUndefined(),
    )
    await waitFor(() =>
      expect(result.current.dailyCostChoices.map((c) => c.label)).toEqual([
        "K Token #1",
        "K Token #2",
      ]),
    )
    expect(usageCost(daily, result.current.dailyCostChoices[0]!.key)).toBe(0)
    expect(usageCost(daily, result.current.dailyCostChoices[1]!.key)).toBe(1)
    expect(usageCost(daily, REFERENCE_COST_KEY)).toBeNull()
    const unpriced = { ...daily, consumption: undefined }
    expect(
      usageCost(unpriced, result.current.dailyCostChoices[1]!.key),
    ).toBeNull()
  })

  it("clears a focus missing from a narrower selection even after broadening it", async () => {
    const filters = costFilters(["1", "2"])
    const { result, rerender } = renderHook(
      (current) => useUsageAnalyticsCharts({ filters: current }),
      { initialProps: filters },
    )
    await waitFor(() => expect(result.current.models).toHaveLength(2))
    act(() => result.current.toggleModel("second"))
    expect(result.current.selectionTotals.totalTokens).toBe(15)
    rerender(costFilters(["1"]))
    expect(result.current.focusModelName).toBeNull()
    rerender(filters)
    expect(result.current.selectionTotals.totalTokens).toBe(30)
  })
  it("ranks real slow tokens without a combined remainder", async () => {
    const filters = costFilters(["1"])
    filters.exportPreview.fused.latencyByToken = Object.fromEntries(
      Array.from({ length: 20 }, (_, i) => [
        String(i),
        {
          ...createEmptyUsageHistoryLatencyAggregate(),
          slowCount: 1,
          count: 1,
        },
      ]),
    )
    const { result } = renderHook(() => useUsageAnalyticsCharts({ filters }))
    await waitFor(() => expect(result.current.slowTokens).toHaveLength(20))
    expect(result.current.slowTokens.every((row) => row.slowCount === 1)).toBe(
      true,
    )
  })

  it("starts 90-day reports in weeks even when history is short and honors manual overrides", async () => {
    const filters = {
      ...costFilters(["1"], false),
      range: USAGE_RANGE_DAYS.Quarter,
    }
    const { result } = renderHook(() => useUsageAnalyticsCharts({ filters }))
    await waitFor(() => expect(result.current.weekly).toBe(true))
    act(() => result.current.setWeekly(false))
    expect(result.current.weekly).toBe(false)
  })

  it.each([false, true])(
    "preserves positive, signed and zero rows beyond the first twelve (reference %s)",
    async (reference) => {
      const filters = costFilters(
        [...Array<string>(12).fill("1"), "-1", "0"],
        reference,
      )
      const { result } = renderHook(() => useUsageAnalyticsCharts({ filters }))
      await waitFor(() => expect(result.current.models).toHaveLength(14))
      const amounts = result.current.models.map((m) =>
        usageCost(m.total, result.current.selectedDailyCost?.key),
      )
      expect(amounts.slice(-2)).toEqual([-1, 0])
      act(() => result.current.toggleModel("model-12"))
      expect(result.current.selectionTotals.requests).toBe(1)
      expect(
        usageCost(
          result.current.selectionTotals,
          result.current.selectedDailyCost?.key,
        ),
      ).toBe(-1)
      expect(result.current.heatmapModels).toEqual(["model-12"])
      act(() => result.current.toggleModel(null))
      expect(result.current.focusModelName).toBeNull()
    },
  )
})

import { act } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import UsageAnalytics from "~/entrypoints/options/pages/UsageAnalytics"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import {
  ASSET_KINDS,
  EVIDENCE_KINDS,
  FINANCIAL_COVERAGE,
  FINANCIAL_SETTLEMENT_STATUSES,
  FINANCIAL_SUBJECT_KINDS,
  OBSERVATION_STATUSES,
  SCOPE_SELECTION_KINDS,
} from "~/services/amounts/financialConstants"
import {
  createEmptyUsageHistoryAccountStore,
  createEmptyUsageHistoryLatencyAggregate,
} from "~/services/history/usageHistory/core"
import { usageHistoryStorage } from "~/services/history/usageHistory/storage"
import { USAGE_HISTORY_STORE_SCHEMA_VERSION } from "~/types/usageHistory"
import { buildSiteAccount } from "~~/tests/test-utils/factories"
import { render, screen, waitFor, within } from "~~/tests/test-utils/render"

const { useUserPreferencesContextMock } = vi.hoisted(() => ({
  useUserPreferencesContextMock: vi.fn(),
}))

const echartsInstances: Array<{
  container: HTMLElement
  setOption: ReturnType<typeof vi.fn>
  resize: ReturnType<typeof vi.fn>
  dispose: ReturnType<typeof vi.fn>
  on: ReturnType<typeof vi.fn>
  off: ReturnType<typeof vi.fn>
}> = []

vi.mock("~/components/charts/echarts", async () => {
  return {
    echarts: {
      init: vi.fn((container: HTMLElement) => {
        const instance = {
          container,
          setOption: vi.fn(),
          resize: vi.fn(),
          dispose: vi.fn(),
          on: vi.fn(),
          off: vi.fn(),
        }
        echartsInstances.push(instance)
        return instance
      }),
      use: vi.fn(),
    },
  }
})

const chartForCard = (key: string) =>
  echartsInstances.find(({ container }) =>
    container.closest('[data-slot="card"]')?.textContent?.includes(key),
  )

vi.mock("~/services/accounts/accountStorage/accountQueries", () => ({
  accountQueries: { getAllAccountsOrThrow: vi.fn() },
}))

vi.mock("~/services/history/usageHistory/storage", () => ({
  usageHistoryStorage: { getStore: vi.fn() },
}))

vi.mock("~/contexts/UserPreferencesContext", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/contexts/UserPreferencesContext")>()

  return {
    ...actual,
    useUserPreferencesContext: () => useUserPreferencesContextMock(),
  }
})

describe("UsageAnalytics charts", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    echartsInstances.length = 0
    useUserPreferencesContextMock.mockReturnValue({
      currencyType: "USD",
      preferences: { usageHistory: { enabled: false } },
    })
  })

  const createDailyAggregate = (
    totalTokens: number,
    quotaConsumed: number,
    requests = 1,
  ) => ({
    requests,
    promptTokens: Math.max(totalTokens - 5, 0),
    completionTokens: Math.min(5, totalTokens),
    totalTokens,
    ...(quotaConsumed > 0 ? { referenceCostUsd: quotaConsumed / 500_000 } : {}),
  })

  const attachLatency = (
    accountStore: ReturnType<typeof createEmptyUsageHistoryAccountStore>,
    dayKey: string,
  ) => {
    const latency = createEmptyUsageHistoryLatencyAggregate()
    latency.count = 1
    latency.sum = 1
    latency.max = 1
    latency.slowCount = 0
    accountStore.latencyDaily[dayKey] = latency
  }

  it("shows original-currency settled charges and their partial coverage beside independent token counts", async () => {
    useUserPreferencesContextMock.mockReturnValue({ currencyType: "USD" })
    vi.mocked(accountQueries.getAllAccountsOrThrow).mockResolvedValue([
      {
        id: "a1",
        site_name: "A",
        exchange_rate: 99,
        account_info: { username: "A" },
      },
      { id: "a2", site_name: "B", account_info: { username: "B" } },
    ] as any)
    const account = createEmptyUsageHistoryAccountStore()
    account.daily["2026-01-01"] = {
      ...createDailyAggregate(20, 500_000),
      consumption: [
        {
          asset: { kind: ASSET_KINDS.Currency, code: "CNY" },
          amount: {
            status: OBSERVATION_STATUSES.Known,
            value: "3.25",
            observedAt: Date.UTC(2026, 0, 1, 1),
            source: {
              adapter: "fixture",
              operation: "logs",
              contractVersion: "2",
              kind: EVIDENCE_KINDS.Reported,
            },
          },
          scope: {
            subject: { kind: FINANCIAL_SUBJECT_KINDS.Account, accountId: "a1" },
            authority: "https://example.com",
            projects: { kind: SCOPE_SELECTION_KINDS.All },
            models: { kind: SCOPE_SELECTION_KINDS.All },
            groups: { kind: SCOPE_SELECTION_KINDS.All },
            keys: { kind: SCOPE_SELECTION_KINDS.All },
          },
          window: {
            start: Date.UTC(2026, 0, 1),
            end: Date.UTC(2026, 0, 1, 1),
            timeZone: "UTC",
          },
          settlement: FINANCIAL_SETTLEMENT_STATUSES.Settled,
          coverage: FINANCIAL_COVERAGE.Partial,
        },
      ],
    }
    const day = "2026-01-01"
    account.dailyByModel["gpt-4"] = { [day]: account.daily[day]! }
    const second = createEmptyUsageHistoryAccountStore()
    const fromAnotherAccount = structuredClone(account.daily[day]!)
    const charge = fromAnotherAccount.consumption![0]!
    charge.scope.subject = {
      kind: FINANCIAL_SUBJECT_KINDS.Account,
      accountId: "a2",
    }
    charge.amount.source.adapter = "another-adapter"
    const usdCharge = structuredClone(charge)
    usdCharge.asset = { kind: ASSET_KINDS.Currency, code: "USD" }
    fromAnotherAccount.consumption!.push(usdCharge)
    second.daily[day] = fromAnotherAccount
    second.dailyByModel["gpt-4"] = { [day]: fromAnotherAccount }
    vi.mocked(usageHistoryStorage.getStore).mockResolvedValue({
      schemaVersion: USAGE_HISTORY_STORE_SCHEMA_VERSION,
      accounts: { a1: account, a2: second },
    })
    render(<UsageAnalytics />)
    expect(await screen.findByText(/CNY.*6\.5/)).toBeInTheDocument()
    expect(
      screen.getByText("usageAnalytics:summary.partial"),
    ).toBeInTheDocument()
    const card = screen.getByRole("button", {
      name: "usageAnalytics:summary.cost",
    })
    expect(card).toHaveAccessibleDescription(/CNY.*6\.5.*USD.*3\.25/)
    expect(within(card).getByText(/USD.*3\.25/)).toBeVisible()
    const user = userEvent.setup()
    await user.click(card)
    const chart = chartForCard("usageAnalytics:dashboard.trend")
    expect(chart?.setOption.mock.lastCall?.[0].series[0].data).toEqual([6.5])
    await user.click(
      screen.getByRole("combobox", {
        name: "usageAnalytics:charts.common.costUnit",
      }),
    )
    await user.click(screen.getByRole("option", { name: "USD" }))
    await waitFor(() =>
      expect(chart?.setOption.mock.lastCall?.[0].series[0].data).toEqual([
        3.25,
      ]),
    )
  })
  const findTimeHeatmapOption = () =>
    echartsInstances
      .flatMap((instance) =>
        instance.setOption.mock.calls.map((call) => call[0] as any),
      )
      .filter(
        (option) =>
          option?.series?.[0]?.type === "heatmap" &&
          option?.xAxis?.data?.length === 24,
      )
      .at(-1)

  it("switches from duration to separate sampled trends with coverage and missing days", async () => {
    const day = "2026-01-02"
    const account = createEmptyUsageHistoryAccountStore()
    account.daily[day] = createDailyAggregate(24, 0, 4)
    account.daily["2026-01-01"] = createDailyAggregate(10, 0, 1)
    account.latencyDaily[day] = {
      ...createEmptyUsageHistoryLatencyAggregate(),
      legacyRefableCount: 1,
      legacyUnverifiedCount: 1,
      firstTokenMs: {
        count: 1,
        sum: 6300,
        max: 6300,
        buckets: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0],
      },
      firstResponseMs: {
        eligible: 3,
        count: 2,
        sum: 920,
        max: 880,
        buckets: [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0],
      },
    }
    vi.mocked(accountQueries.getAllAccountsOrThrow).mockResolvedValue([
      buildSiteAccount({ id: "a" }),
    ])
    vi.mocked(usageHistoryStorage.getStore).mockResolvedValue({
      schemaVersion: USAGE_HISTORY_STORE_SCHEMA_VERSION,
      accounts: { a: account },
    })
    render(<UsageAnalytics />)
    expect(
      await screen.findByText("usageAnalytics:timing.excluded"),
    ).toBeVisible()
    expect(screen.getByText("usageAnalytics:activity.active")).toBeVisible()
    expect(screen.getByText("usageAnalytics:timing.unverified")).toBeVisible()
    const duration = within(
      screen
        .getByText("usageAnalytics:timing.duration")
        .closest<HTMLElement>('[data-slot="card"]')!,
    )
    for (const percentile of ["≈ P50", "≈ P95"]) {
      expect(duration.getByText(percentile).parentElement).toHaveTextContent(
        "—",
      )
    }
    await userEvent.click(screen.getByText("usageAnalytics:timing.response"))
    for (const text of ["50 ms", "880 ms", "460 ms", "2 / 3"])
      expect(screen.getByText(text)).toBeVisible()
    expect(
      chartForCard("usageAnalytics:timing.responseHint")?.setOption.mock
        .lastCall?.[0].series[0].data,
    ).toEqual([null, 880])
    expect(
      screen.queryByText("usageAnalytics:charts.slowModels.title"),
    ).toBeNull()
    await userEvent.click(screen.getByText("usageAnalytics:timing.token"))
    expect(screen.getAllByText(/6,?300 ms/)).toHaveLength(3)
    expect(screen.queryByText("2 / 3")).toBeNull()
    await userEvent.click(screen.getByText("usageAnalytics:timing.duration"))
    expect(
      screen.getByText("usageAnalytics:charts.slowModels.title"),
    ).toBeVisible()
  })
  it("focuses a model from the heatmap and keeps missing costs unpriced", async () => {
    const day = "2026-01-01"
    const account = createEmptyUsageHistoryAccountStore()
    account.daily[day] = {
      ...createDailyAggregate(30, 0, 3),
      tokensIncomplete: true,
    }
    account.dailyByModel["first"] = { [day]: createDailyAggregate(15, 0) }
    account.dailyByModel["second"] = {
      [day]: { ...createDailyAggregate(15, 0, 2), tokensIncomplete: true },
    }
    vi.mocked(accountQueries.getAllAccountsOrThrow).mockResolvedValue([
      buildSiteAccount({ id: "a" }),
    ])
    vi.mocked(usageHistoryStorage.getStore).mockResolvedValue({
      schemaVersion: USAGE_HISTORY_STORE_SCHEMA_VERSION,
      accounts: { a: account },
    })
    render(<UsageAnalytics />)
    const unpriced = await screen.findByRole("button", {
      name: "usageAnalytics:summary.cost",
    })
    expect(screen.queryByText("usageAnalytics:activity.input")).toBeNull()
    expect(screen.queryByText("usageAnalytics:activity.output")).toBeNull()
    await userEvent.click(screen.getByRole("button", { name: "≈ P95" }))
    expect(screen.getByRole("button", { name: "≈ P95" })).toHaveAttribute(
      "aria-pressed",
      "true",
    )
    await userEvent.click(unpriced)
    expect(screen.getAllByText("usageAnalytics:summary.unpriced")).toHaveLength(
      2,
    )
    await userEvent.click(screen.getByText("usageAnalytics:dashboard.cost"))
    expect(
      within(
        screen
          .getByText("usageAnalytics:charts.modelDistribution.title")
          .closest<HTMLElement>('[data-slot="card"]')!,
      ).getByText("balanceHistory:filters.noDataInRange"),
    ).toBeVisible()
    const chart = chartForCard("usageAnalytics:dashboard.matrix")
    const click = chart?.on.mock.calls.find(([name]) => name === "click")?.[1]
    act(() => click({ data: [0, 0, 15] }))
    expect(
      screen.getByRole("button", { name: "usageAnalytics:summary.requests" }),
    ).toHaveAccessibleDescription("1")
    expect(screen.getByText("usageAnalytics:activity.input")).toBeVisible()
    expect(screen.getByText("usageAnalytics:activity.output")).toBeVisible()
    await userEvent.click(screen.getByText("usageAnalytics:dashboard.week"))
    await userEvent.click(screen.getByText("usageAnalytics:timing.response"))
    expect(screen.getByText("usageAnalytics:timing.empty")).toBeVisible()
    expect(
      screen.getByText(/usageAnalytics:dashboard.week · first/),
    ).toBeVisible()
  })

  it("widens a report with no recent usage to recover an older active day", async () => {
    const account = createEmptyUsageHistoryAccountStore()
    account.daily["2026-01-01"] = createDailyAggregate(15, 0)
    account.daily["2026-01-30"] = createDailyAggregate(0, 0, 0)
    vi.mocked(accountQueries.getAllAccountsOrThrow).mockResolvedValue([
      buildSiteAccount({ id: "a" }),
    ])
    vi.mocked(usageHistoryStorage.getStore).mockResolvedValue({
      schemaVersion: USAGE_HISTORY_STORE_SCHEMA_VERSION,
      accounts: { a: account },
    })
    render(<UsageAnalytics />)
    const hint = await screen.findByText("usageAnalytics:dashboard.noMatchHint")
    await userEvent.click(
      within(hint.closest("section")!).getByText(
        "usageAnalytics:dashboard.days",
      ),
    )
    expect(
      screen.getByRole("button", { name: "usageAnalytics:summary.requests" }),
    ).toHaveAccessibleDescription("1")
    await userEvent.click(
      screen.getAllByText("usageAnalytics:dashboard.days")[0]!,
    )
    expect(
      screen.getByText("usageAnalytics:dashboard.noMatchHint"),
    ).toBeVisible()
  })

  it("plots hourly token totals on the usage-time heatmap", async () => {
    vi.mocked(accountQueries.getAllAccountsOrThrow).mockResolvedValue([
      {
        id: "a1",
        site_name: "Site A",
        exchange_rate: 7.2,
        account_info: {
          username: "User A",
        },
      },
    ] as any)

    const accountStore = createEmptyUsageHistoryAccountStore()
    accountStore.daily["2026-01-01"] = createDailyAggregate(15, 3)
    accountStore.hourly["2026-01-01"] = { "09": createDailyAggregate(15, 3) }
    attachLatency(accountStore, "2026-01-01")

    vi.mocked(usageHistoryStorage.getStore).mockResolvedValue({
      schemaVersion: USAGE_HISTORY_STORE_SCHEMA_VERSION,
      accounts: { a1: accountStore },
    } as any)

    render(<UsageAnalytics />)
    await screen.findByText("usageAnalytics:charts.usageTimeHeatmap.title")

    // 2026-01-01 is a Thursday, the fourth weekday label after Monday, at the "09" hour.
    await waitFor(() => {
      expect(findTimeHeatmapOption()?.series?.[0]?.data).toContainEqual([
        9, 3, 15,
      ])
    })
  })
})

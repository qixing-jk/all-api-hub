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
      schemaVersion: 3,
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
      schemaVersion: 3,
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

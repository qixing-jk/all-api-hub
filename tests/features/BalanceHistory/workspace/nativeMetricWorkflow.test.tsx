import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import * as charts from "~/components/charts/EChart"
import { CURRENCIES } from "~/constants/money"
import {
  BALANCE_HISTORY_TREND_CHART_TYPES,
  HISTORY_METRIC_PREFIXES,
} from "~/features/BalanceHistory/contracts"
import { createBalanceHistoryPreview } from "~/features/BalanceHistory/data/createBalanceHistoryPreview"
import { BalanceHistoryOverview } from "~/features/BalanceHistory/reporting/BalanceHistoryOverview"
import { BalanceHistoryTrend } from "~/features/BalanceHistory/reporting/BalanceHistoryTrend"
import { FinancialHistoryRecords } from "~/features/BalanceHistory/reporting/FinancialHistoryRecords"
import { BALANCE_HISTORY_TEST_IDS } from "~/features/BalanceHistory/testIds"
import { useBalanceHistoryViewModel } from "~/features/BalanceHistory/workspace/useBalanceHistoryViewModel"
import { REPORT_PREVIEW_SCENARIOS } from "~/features/DevPanel/reportPreviewScenarios"
import {
  accountAllowanceObservation,
  ALLOWANCE_IDENTITY_KINDS,
} from "~/services/accounts/allowances"
import {
  accountBalanceScope,
  accountBalanceSnapshot,
} from "~/services/accounts/balanceSnapshot"
import { balancePosition, observeAmount } from "~/services/amounts/balance"
import { budgetConstraint } from "~/services/amounts/budgets"
import {
  ASSET_KINDS,
  BALANCE_INSTRUMENTS,
  BALANCE_RELATIONS,
  BALANCE_ROLES,
  BALANCE_VALIDITY_KINDS,
  BUDGET_LIMIT_STATES,
  EVIDENCE_KINDS,
  FINANCIAL_COVERAGE,
  FINANCIAL_ENUMERATION,
  FINANCIAL_SETTLEMENT_STATUSES,
  INCOME_CLASSIFICATIONS,
  OBSERVATION_STATUSES,
} from "~/services/amounts/financialConstants"
import { DAILY_BALANCE_HISTORY_METRICS } from "~/services/history/dailyBalanceHistory/constants"
import { DAILY_BALANCE_HISTORY_CAPTURE_SOURCES } from "~/types/dailyBalanceHistory"
import {
  getDayKeyFromUnixSeconds,
  subtractDaysFromDayKey,
} from "~/utils/core/dayKey"
import { comparisonPreview } from "~~/tests/test-utils/balanceHistoryComparison"
import {
  act,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "~~/tests/test-utils/render"

const DAY_MS = 86_400_000

it("identifies a cross-year archive and explains its CNY conversion on the bar chart", async ({
  onTestFinished,
}) => {
  vi.useFakeTimers({ toFake: ["Date"] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  vi.setSystemTime(new Date(2026, 0, 1, 12))
  const canvas = vi.spyOn(charts, "EChart").mockImplementation(() => <canvas />)
  onTestFinished(() => canvas.mockRestore())
  const preview = comparisonPreview(1, 2)
  const { result } = renderHook(() => useBalanceHistoryViewModel(preview))
  await waitFor(() =>
    expect(result.current?.nativeTrendPresentation?.comparison).toBeDefined(),
  )
  act(() => {
    result.current.handleCurrencyChange(CURRENCIES.CNY)
    result.current.setTrendChartType(BALANCE_HISTORY_TREND_CHART_TYPES.Bar)
  })
  render(<BalanceHistoryTrend model={result.current} wide={false} />)
  expect(await screen.findByText(/trend.leftArchive.*2025.*2026/)).toBeVisible()
  expect(screen.getByText(/trend.archiveRate/)).toBeVisible()
  expect(screen.getByText(/trend.independentScales/)).toBeVisible()
  expect(
    screen.getByRole("button", { name: /trend.archive · Site 1/ }),
  ).toHaveAttribute("aria-pressed", "true")
})

it("does not transfer a hidden archive to a different account with the same name", async ({
  onTestFinished,
}) => {
  // JSDOM cannot paint the canvas. The real legend and its state stay mounted.
  const canvas = vi.spyOn(charts, "EChart").mockImplementation(() => <canvas />)
  onTestFinished(() => canvas.mockRestore())
  const preview = comparisonPreview(2)
  const { result } = renderHook(() => useBalanceHistoryViewModel(preview))
  await waitFor(() =>
    expect(result.current?.nativeTrendPresentation?.comparison).toBeDefined(),
  )
  act(() => result.current.setSelectedAccountIds([preview.accounts[0]!.id]))
  const trend = () => (
    <BalanceHistoryTrend model={result.current} wide={false} />
  )
  const { rerender } = render(trend())
  const archive = () =>
    screen.findByRole("button", { name: /trend.archive · Same/ })
  await userEvent.setup().click(await archive())
  expect(await archive()).toHaveAttribute("aria-pressed", "false")
  act(() => result.current.setSelectedAccountIds([preview.accounts[1]!.id]))
  rerender(trend())
  expect(screen.getByRole("img")).toHaveAccessibleName(/171 USD/)
  expect(await archive()).toHaveAttribute("aria-pressed", "true")
})

it("builds the mixed preview with archived days, native balances and distinct activity", () => {
  vi.useFakeTimers({ toFake: ["Date"] })
  try {
    const now = new Date(2026, 10, 2, 12).getTime()
    vi.setSystemTime(now)
    const { accounts, store } = createBalanceHistoryPreview(
      REPORT_PREVIEW_SCENARIOS.Mixed,
    )
    const accountIds = accounts.map(({ id }) => id)
    const [first, second, quota] = accountIds
    expect(Object.keys(store.referenceSnapshotsByAccountId)).toEqual([
      first,
      second,
    ])
    expect(
      Object.keys(store.referenceSnapshotsByAccountId[first!]!),
    ).toHaveLength(6)
    const snapshots = store.financialSnapshotsByAccountId!
    expect(snapshots[first!]).toHaveLength(20)
    expect(snapshots[first!]?.at(-1)).toMatchObject({
      balance: {
        capturedAt: now,
        positions: expect.arrayContaining([
          expect.objectContaining({ id: "bonus-credits" }),
        ]),
      },
      reportedIncome: [
        expect.objectContaining({
          amount: expect.objectContaining({ value: "2.5" }),
        }),
      ],
    })
    expect(snapshots[second!]?.at(-1)?.settledConsumption).toEqual([
      expect.objectContaining({
        amount: expect.objectContaining({ value: "0.42" }),
      }),
    ])
    expect(snapshots[quota!]?.at(-1)?.balance?.positions[0]?.asset.kind).toBe(
      "quota",
    )
  } finally {
    vi.useRealTimers()
  }
})

function activityPreview() {
  const preview = createBalanceHistoryPreview(REPORT_PREVIEW_SCENARIOS.Empty)
  preview.accounts = preview.accounts.slice(0, 2)
  const now = Date.now()
  const start = new Date(now).setHours(0, 0, 0, 0)
  preview.accounts.forEach((account, index) => {
    const scope = accountBalanceScope({
      baseUrl: account.site_url,
      accountId: account.id,
    })
    const asset = {
      kind: ASSET_KINDS.Currency,
      code: index ? CURRENCIES.CNY : CURRENCIES.USD,
    } as const
    const source = {
      adapter: "fixture",
      operation: "cashflow",
      contractVersion: "1",
      kind: EVIDENCE_KINDS.Reported,
    }
    const observation = {
      asset,
      scope,
      window: {
        start,
        end: now,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      },
      coverage: FINANCIAL_COVERAGE.Complete,
    }
    preview.store.financialSnapshotsByAccountId![account.id] = [
      {
        source: DAILY_BALANCE_HISTORY_CAPTURE_SOURCES.Refresh,
        balance: accountBalanceSnapshot(
          scope,
          [
            balancePosition({
              id: "wallet",
              scope,
              asset,
              value: index ? "9" : "8",
              source,
              observedAt: now,
            }),
          ],
          now,
          "complete",
        ),
        reportedIncome: [
          {
            ...observation,
            amount: observeAmount(index ? "31" : "4", source, now),
            classification: INCOME_CLASSIFICATIONS.Unclassified,
          },
        ],
        settledConsumption: [
          {
            ...observation,
            amount: observeAmount(index ? "3" : "2", source, now),
            settlement: FINANCIAL_SETTLEMENT_STATUSES.Settled,
          },
        ],
      },
    ]
  })
  const today = getDayKeyFromUnixSeconds(now / 1000)
  preview.store.referenceSnapshotsByAccountId[preview.accounts[0]!.id] = {
    [subtractDaysFromDayKey(today, 1)]: {
      balanceUsd: 10,
      incomeUsd: 1.25,
      consumptionUsd: 0.75,
      capturedAt: now - DAY_MS,
      source: DAILY_BALANCE_HISTORY_CAPTURE_SOURCES.Refresh,
    },
  }
  return preview
}

describe("Balance History native metric workflow", () => {
  it.each([
    DAILY_BALANCE_HISTORY_METRICS.Income,
    "consumption",
    "site-day",
  ] as const)(
    "allows filtering an account with only in-range %s history",
    async (kind) => {
      const preview = activityPreview()
      const account = preview.accounts[0]!
      const snapshot =
        preview.store.financialSnapshotsByAccountId![account.id]![0]!
      const charge = snapshot.settledConsumption![0]!
      snapshot.balance = undefined
      snapshot.reportedIncome =
        kind === "income" ? snapshot.reportedIncome : undefined
      snapshot.settledConsumption =
        kind === "consumption" ? [charge] : undefined
      snapshot.reportedDayCosts =
        kind === "site-day"
          ? [
              {
                asset: charge.asset,
                amount: charge.amount,
                scope: charge.scope,
                window: charge.window,
                dayKey: getDayKeyFromUnixSeconds(charge.window.start / 1000),
              },
            ]
          : undefined
      preview.store.referenceSnapshotsByAccountId = {}
      preview.store.financialSnapshotsByAccountId = { [account.id]: [snapshot] }
      const { result } = renderHook(() => useBalanceHistoryViewModel(preview))
      await waitFor(() => expect(result.current.nativeActivity).toHaveLength(1))
      expect(
        result.current.accountOptions.find(({ value }) => value === account.id)
          ?.disabled,
      ).toBe(false)
      expect(
        result.current.accountOptions.find(
          ({ value }) => value === preview.accounts[1]!.id,
        )?.disabled,
      ).toBe(true)
      act(() => {
        result.current.setSelectedAccountIds([account.id])
        result.current.selectBreakdownMetric(
          kind === "income"
            ? DAILY_BALANCE_HISTORY_METRICS.Income
            : DAILY_BALANCE_HISTORY_METRICS.Outcome,
        )
      })
      expect(result.current.breakdownData.values).toEqual([
        kind === "income" ? 4 : 2,
      ])
      act(() => {
        result.current.setSelectedAccountIds([])
        result.current.setEndDayKey(
          subtractDaysFromDayKey(result.current.maxDayKey, 1),
        )
      })
      expect(
        result.current.accountOptions.find(({ value }) => value === account.id)
          ?.disabled,
      ).toBe(true)
    },
  )

  it.each([
    ["income", 4, 31],
    ["consumption", 2, 3],
    ["change", 2, 28],
  ])(
    "keeps %s selected when account filtering changes the available asset group",
    async (kind, usd, cny) => {
      vi.useFakeTimers({ toFake: ["Date"] })
      vi.setSystemTime(new Date(2026, 10, 2, 12))
      try {
        const preview = activityPreview()
        const { result } = renderHook(() => useBalanceHistoryViewModel(preview))
        await waitFor(() =>
          expect(result.current?.nativeMetrics?.length).toBeGreaterThan(0),
        )
        const metric = result.current.nativeMetrics.find(
          (metric) =>
            metric.kind === kind && metric.currencyCode === CURRENCIES.USD,
        )!
        act(() => {
          result.current.selectTrendMetric(metric.key)
          result.current.selectBreakdownMetric(metric.key)
        })
        expect(result.current.breakdownData.values).toEqual([usd])
        act(() =>
          result.current.setSelectedAccountIds([preview.accounts[1]!.id]),
        )
        expect(result.current.nativeTrend?.currencyCode).toBe("CNY")
        expect(result.current.nativeTrend?.kind).toBe(kind)
        expect(result.current.trendOption.series).toContainEqual(
          expect.objectContaining({ data: [cny] }),
        )
        expect(result.current.breakdownData.values).toEqual([cny])
      } finally {
        vi.useRealTimers()
      }
    },
  )

  it("routes common metrics by the selected currency and preserves explicit archive access", async () => {
    const preview = activityPreview()
    const { result } = renderHook(() => useBalanceHistoryViewModel(preview))
    await waitFor(() =>
      expect(result.current?.nativeMetrics?.length).toBeGreaterThan(0),
    )
    act(() => {
      result.current.selectTrendMetric(DAILY_BALANCE_HISTORY_METRICS.Income)
      result.current.selectBreakdownMetric(
        DAILY_BALANCE_HISTORY_METRICS.Outcome,
      )
    })
    expect(result.current.nativeTrend?.currencyCode).toBe("USD")
    expect(result.current.breakdownData.values).toEqual([2])
    act(() => result.current.handleCurrencyChange(CURRENCIES.CNY))
    expect(result.current.nativeTrend?.currencyCode).toBe("CNY")
    expect(result.current.trendOption.series).toContainEqual(
      expect.objectContaining({ data: [31] }),
    )
    expect(result.current.breakdownData.values).toEqual([3])
    act(() => {
      result.current.handleCurrencyChange(CURRENCIES.USD)
      result.current.selectTrendMetric(
        HISTORY_METRIC_PREFIXES.Reference +
          DAILY_BALANCE_HISTORY_METRICS.Income,
      )
      result.current.selectBreakdownMetric(
        HISTORY_METRIC_PREFIXES.Reference +
          DAILY_BALANCE_HISTORY_METRICS.Outcome,
      )
    })
    expect(result.current.nativeTrend).toBeUndefined()
    expect(result.current.trendOption.series).toContainEqual(
      expect.objectContaining({
        data: expect.arrayContaining([1.25]),
      }),
    )
    expect(result.current.breakdownData.values).toEqual([0.75])
  })
})

it("keeps undated site readings attributed and applies native currency without changing reference settings", async () => {
  const preview = activityPreview()
  const id = preview.accounts[0]!.id
  const snapshot = preview.store.financialSnapshotsByAccountId![id]![0]!
  const { asset, scope, amount, window } = snapshot.settledConsumption![0]!
  snapshot.reportedDayCosts = [{ asset, scope, amount, window }]
  const { result } = renderHook(() => useBalanceHistoryViewModel(preview))
  await waitFor(() => expect(result.current?.nativeActivity).toBeDefined())
  expect(result.current.nativeTrendPresentation?.comparison).toBeDefined()
  const reading = result.current.nativeActivity.find((entry) => entry.siteDay)
  expect(reading).toMatchObject({
    accountId: id,
    accountLabel: result.current.accountDisplayLabelById.get(id),
    latestReading: true,
    observedAt: window.end,
  })
  const reference = result.current.currencyType
  act(() => result.current.setNativeCurrency(CURRENCIES.CNY))
  expect(result.current.currencyType).toBe(reference)
  expect(result.current.nativeTrendPresentation?.singleDayRows).toHaveLength(1)
  expect(result.current.nativeTrendPresentation?.comparison).toBeUndefined()
  expect(result.current.tableRows).toHaveLength(1)
  expect(result.current.walletTotals.map((row) => row.code)).toEqual(["CNY"])
  expect(
    result.current.nativeActivity.every(
      (entry) => entry.currencyCode === CURRENCIES.CNY,
    ),
  ).toBe(true)
  act(() => result.current.resetFilters())
  expect(result.current.walletTotals).toHaveLength(2)
})

it("treats a range with only old reference snapshots as archived, without a pending refresh list", async () => {
  const preview = activityPreview()
  preview.store.financialSnapshotsByAccountId = {}
  const { result } = renderHook(() => useBalanceHistoryViewModel(preview))
  await waitFor(() =>
    expect(result.current?.coverage).toMatchObject({
      archived: true,
      pending: [],
      lastDay: subtractDaysFromDayKey(
        getDayKeyFromUnixSeconds(Date.now() / 1000),
        1,
      ),
    }),
  )
})

function unlimitedPreview() {
  const preview = activityPreview()
  preview.accounts = preview.accounts.slice(0, 1)
  const id = preview.accounts[0]!.id
  const snapshot = preview.store.financialSnapshotsByAccountId![id]![0]!
  const { asset, scope, amount, window } = snapshot.settledConsumption![0]!
  const source = amount.source
  const now = window.end
  preview.store.referenceSnapshotsByAccountId = {}
  preview.store.financialSnapshotsByAccountId![id] = [
    {
      source: DAILY_BALANCE_HISTORY_CAPTURE_SOURCES.Refresh,
      reportedDayCosts: [{ asset, scope, amount, window }],
      allowances: accountAllowanceObservation(
        scope,
        [
          {
            source,
            collectionKey: "plans",
            enumeration: FINANCIAL_ENUMERATION.Complete,
            entries: ["5H", "7D", "30D"].map((label) => ({
              id: label,
              label,
              identityKind: ALLOWANCE_IDENTITY_KINDS.Upstream,
              collectionKey: "plans",
              validity: { kind: BALANCE_VALIDITY_KINDS.Unknown },
              constraint: budgetConstraint({
                scope,
                asset,
                source,
                observedAt: now,
                limitState: BUDGET_LIMIT_STATES.Unlimited,
              }),
            })),
          },
        ],
        now,
      ).allowances,
    },
  ]
  return { preview, id, now }
}

it("keeps the finite plan name on historical amounts when the current plan is unlimited", async () => {
  const { preview, id, now } = unlimitedPreview()
  const snapshots = preview.store.financialSnapshotsByAccountId![id]!
  const current = snapshots[0]!.allowances!
  const entry = current.entries[0]!
  entry.label = "Pro · 5H"
  const yesterday = now - DAY_MS
  const { scope, asset, stateObservation } = entry.constraint
  snapshots.unshift({
    source: DAILY_BALANCE_HISTORY_CAPTURE_SOURCES.Refresh,
    allowances: {
      ...current,
      capturedAt: yesterday,
      entries: [
        {
          ...entry,
          label: "Lite · 5H",
          constraint: budgetConstraint({
            scope,
            asset,
            source: stateObservation.source,
            observedAt: yesterday,
            limitState: BUDGET_LIMIT_STATES.Finite,
            remaining: "0.75",
          }),
        },
      ],
    },
  })
  const { model } = await renderOverview(preview)
  expect(model.coverage.updated).toBe(1)
  expect(screen.queryByText(/dashboard.extras/)).not.toBeInTheDocument()
  const metric = model.nativeBalanceMetrics[0]!
  expect(metric.latest[0]!.amount).toBeUndefined()
  expect(metric.series[0]!.values.slice(-2)).toEqual([0.75, null])
  expect(metric.label).toContain("Lite · 5H")
  const item = metric.latest[0]!.item
  expect(item.allowance?.label).toBe("Pro · 5H")
  render(
    <FinancialHistoryRecords
      item={item}
      title="Pro · 5H"
      showNetInflow={false}
    />,
  )
  const table = await screen.findByRole("table", { name: "Pro · 5H" })
  expect(within(table).getByRole("row", { name: /0[.]75/ })).toHaveTextContent(
    "Lite · 5H",
  )
})

it("counts known unlimited windows as observations without inventing a monetary balance", async () => {
  const { preview, id, now } = unlimitedPreview()
  const { result } = renderHook(() => useBalanceHistoryViewModel(preview))
  await waitFor(() => expect(result.current?.tableRows).toHaveLength(1))
  expect(result.current.coverage.latest.get(id)).toBe(
    getDayKeyFromUnixSeconds(now / 1000),
  )
  expect(result.current.coverage.pending).toEqual([])
  expect(result.current.walletTotals).toEqual([])

  render(<BalanceHistoryTrend model={result.current} wide={false} />)
  const trend = within(
    await screen.findByRole("region", { name: /trend.title/ }),
  )
  expect(trend.getByText(/trend.emptyMetric/)).toBeVisible()
  expect(trend.queryAllByRole("button")).toHaveLength(0)
  expect(trend.queryByRole("radiogroup")).not.toBeInTheDocument()
})

async function renderOverview(
  preview: ReturnType<typeof activityPreview>,
  cashflowWarning = false,
) {
  const { result } = renderHook(() => useBalanceHistoryViewModel(preview))
  await waitFor(() => expect(result.current?.nativeActivity).toBeDefined())
  const model = {
    ...result.current,
    shouldShowCashflowWarning: cashflowWarning,
  }
  render(
    <BalanceHistoryOverview
      model={model}
      onViewTrend={vi.fn()}
      onJump={vi.fn()}
    />,
  )
  await screen.findByTestId(BALANCE_HISTORY_TEST_IDS.overview)
  return { model, user: userEvent.setup() }
}

it("reconciles a single day of recorded cashflow by currency even when collection is now off", async () => {
  const preview = activityPreview()
  const first =
    preview.store.financialSnapshotsByAccountId![preview.accounts[0]!.id]![0]!
  const cost = first.settledConsumption![0]!
  cost.amount = observeAmount("6", cost.amount.source, cost.window.end)
  const { user } = await renderOverview(preview, true)
  const net = screen.getByRole("button", { name: /-.*2[.,]00/ })
  expect(within(net).getByText(/2[.,]00/)).toHaveClass("text-cashflow-expense")
  await user.click(net)
  const dialog = screen.getByRole("dialog")
  expect(dialog).not.toHaveTextContent("dashboard.singleDay")
  expect(
    within(dialog)
      .getAllByText(/^[+-]?[0-9]+ (USD|CNY)$/)
      .map((node) => node.textContent),
  ).toEqual(["4 USD", "6 USD", "-2 USD", "31 CNY", "3 CNY", "+28 CNY"])
})

it("distinguishes wallet mirrors from a voucher and a separate allowance", async () => {
  const preview = activityPreview()
  const positions =
    preview.store.financialSnapshotsByAccountId![preview.accounts[0]!.id]![0]!
      .balance!.positions
  const root = positions[0]!
  positions.push(
    { ...root, id: "ledger", role: BALANCE_ROLES.Ledger },
    {
      ...root,
      id: "summary",
      parentId: "ledger",
      relation: BALANCE_RELATIONS.Summary,
    },
    {
      ...root,
      id: "voucher",
      instrument: BALANCE_INSTRUMENTS.Voucher,
      label: "Voucher",
    },
    { ...root, id: "hours", role: BALANCE_ROLES.Allowance, label: "5H" },
  )
  const { user } = await renderOverview(preview)
  const usd = screen.getByRole("button", { name: /^USD/ })
  expect(usd).toHaveTextContent("+2")
  await user.click(usd)
  const dialog = screen.getByRole("dialog")
  for (const name of ["Voucher", "5H"])
    expect(
      within(dialog).getByText(new RegExp(name), { selector: "span" }),
    ).toBeVisible()
})

it("identifies the last converted record when a mixed report lacks an end balance or cashflow", async () => {
  const preview = activityPreview()
  const account = preview.accounts[0]!
  const refs = preview.store.referenceSnapshotsByAccountId[account.id]!
  const day = Object.keys(refs)[0]!
  refs[day]!.incomeUsd = null
  refs[day]!.consumptionUsd = null
  const { model, user } = await renderOverview(preview)
  await user.click(screen.getByRole("button", { name: /legacy.title/ }))
  const dialog = screen.getByRole("dialog")
  expect(dialog).toHaveTextContent("legacy.missingEnd")
  expect(dialog).toHaveTextContent(day)
  expect(dialog).toHaveTextContent(
    model.accountDisplayLabelById.get(account.id)!,
  )
  expect(within(dialog).getByText(/legacy.totalsHint$/)).toBeVisible()
  expect(within(dialog).getByText(model.currencyType)).toBeVisible()
  expect(within(dialog).queryByText(/overview.kpis/)).not.toBeInTheDocument()
})

it("offers recovery from a cashflow drawer without suggesting the trend requires another day", async () => {
  const preview = activityPreview()
  for (const snapshots of Object.values(
    preview.store.financialSnapshotsByAccountId!,
  )) {
    snapshots[0]!.settledConsumption = []
    snapshots[0]!.reportedIncome = []
  }
  const { user } = await renderOverview(preview)
  await user.click(screen.getByRole("button", { name: /dashboard.noFlow/ }))
  const dialog = screen.getByRole("dialog")
  expect(
    within(dialog).getByRole("button", { name: /openSettings/ }),
  ).toBeVisible()
  expect(within(dialog).getByRole("button", { name: /90d/ })).toBeVisible()
  expect(dialog).not.toHaveTextContent("dashboard.singleDay")
})

it("explains a fully excluded wallet selection and offers targeted refresh from coverage", async () => {
  const preview = activityPreview()
  for (const snapshots of Object.values(
    preview.store.financialSnapshotsByAccountId!,
  )) {
    const snapshot = snapshots[0]!
    snapshot.balance!.positions[0]!.scope.authority = "same.example"
    snapshot.balance!.capturedAt -= DAY_MS
    const amount = snapshot.balance!.positions[0]!.amount
    if (amount.status === OBSERVATION_STATUSES.Known)
      amount.observedAt -= DAY_MS
  }
  const { user } = await renderOverview(preview)
  await user.click(
    screen.getByRole("button", { name: /dashboard.sharedWallet/ }),
  )
  const dialog = screen.getByRole("dialog")
  expect(within(dialog).getAllByText(/excludedCount/)).toHaveLength(1)
  expect(
    within(dialog).getByRole("button", { name: /retryMissing/ }),
  ).toBeVisible()
  expect(dialog).toHaveTextContent("dashboard.explanation")
})

it("summarizes multiple observations on one date with exact native values", async () => {
  const preview = activityPreview()
  preview.store.referenceSnapshotsByAccountId = {}
  const second =
    preview.store.financialSnapshotsByAccountId![preview.accounts[1]!.id]![0]!
  second.balance!.positions[0]!.asset = {
    kind: ASSET_KINDS.Currency,
    code: CURRENCIES.USD,
  }
  const { result } = renderHook(() => useBalanceHistoryViewModel(preview))
  await waitFor(() =>
    expect(result.current?.nativeTrendPresentation).toBeDefined(),
  )
  expect(
    result.current.nativeTrendPresentation?.singleDayRows?.map(
      (row) => row.amount,
    ),
  ).toEqual(["8 USD", "9 USD"])
})

it("rounds only approximate conversions and retains the precise calculation", async () => {
  const preview = activityPreview()
  preview.accounts[1]!.exchange_rate = 7
  const { user } = await renderOverview(preview)
  await user.click(screen.getByRole("button", { name: /^CNY/ }))
  const dialog = screen.getByRole("dialog")
  expect(dialog).toHaveTextContent("9 CNY")
  expect(dialog).toHaveTextContent("≈ 1.29 USD")
  expect(dialog).not.toHaveTextContent("1.2857142857")
  expect(
    within(dialog).getByTitle(/9 CNY .* 7 .*1.2857142857 USD/),
  ).toBeVisible()
})

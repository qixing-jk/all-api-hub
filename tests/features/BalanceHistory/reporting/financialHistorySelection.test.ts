import { expect, it } from "vitest"

import { CURRENCIES } from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import {
  buildWalletTotals,
  canSumFinancialHistory,
  findHistoryConflicts,
  getFinancialHistoryDayEntries,
  isSupplementaryBalance,
  latestHistoryIndex,
} from "~/features/BalanceHistory/reporting/financialHistorySelection"
import { buildDevSiteFinancialScenarios } from "~/features/DevPanel/fixtureSiteBalances"
import { accountBalanceScope } from "~/services/accounts/balanceSnapshot"
import { balancePosition, staleObservation } from "~/services/amounts/balance"
import {
  ASSET_KINDS,
  BALANCE_INSTRUMENTS,
  BALANCE_ROLES,
  EVIDENCE_KINDS,
  FINANCIAL_OBSERVATION_REASONS,
  OBSERVATION_STATUSES,
  WALLET_BALANCE_COLLECTION_KEY,
} from "~/services/amounts/financialConstants"
import {
  FINANCIAL_HISTORY_LIFECYCLE_STATUSES,
  type FinancialHistorySeries,
} from "~/services/history/dailyBalanceHistory/selectors"

it("makes a history total available for independently identified organizations and workspaces", () => {
  for (const identity of ["organizationId", "workspaceId"] as const) {
    const series: FinancialHistorySeries[] = ["one", "two"].map(
      (id, index) => ({
        key: id,
        accountId: id,
        position: balancePosition({
          id: "available",
          scope: accountBalanceScope(
            { accountId: id, baseUrl: "https://vercel.com" },
            { [identity]: id },
          ),
          asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
          value: String(index + 1),
          observedAt: 1,
          source: {
            adapter: "fixture",
            operation: "balance",
            contractVersion: "1",
            kind: EVIDENCE_KINDS.Reported,
          },
        }),
        values: [String(index + 1)],
        observations: [],
      }),
    )
    expect(canSumFinancialHistory(series)).toBe(true)
    expect(findHistoryConflicts(series, [])).toEqual(new Set())
    expect(getFinancialHistoryDayEntries(series, 0)).toEqual([
      { value: "3", covered: 2, total: 2 },
    ])
    series[1]!.position.scope[identity] = "one"
    expect(canSumFinancialHistory(series)).toBe(false)
    delete series[1]!.position.scope[identity]
    expect(canSumFinancialHistory(series)).toBe(false)
  }
})

function historyItem(
  id: string,
  value: string,
  observedAt = 1,
): FinancialHistorySeries {
  return {
    key: id,
    accountId: "a",
    position: balancePosition({
      id,
      scope: accountBalanceScope({
        accountId: "a",
        baseUrl: "https://voapi.example.invalid",
      }),
      collectionKey: WALLET_BALANCE_COLLECTION_KEY,
      asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
      value,
      observedAt,
      source: {
        adapter: "voapi-v2",
        operation: "/api/user/info",
        contractVersion: "usd/v1",
        kind: EVIDENCE_KINDS.Reported,
        inputs: [id],
      },
    }),
    values: [value],
    observations: [
      { at: observedAt, status: OBSERVATION_STATUSES.Known, value },
    ],
  }
}

it("adds independent available fields within one collection but never combines competing wallet sources", () => {
  const basic = historyItem("basicBalance", "-2.000001")
  const bound = historyItem("bindBalance", "10.000009")
  const totals = () =>
    buildWalletTotals([basic, bound], ["2026-12-17"], new Set(), new Map())
  expect(totals()).toMatchObject([{ code: "USD", value: "8.000008" }])
  bound.position.amount.source.operation = "other"
  expect(totals()).toEqual([])
})

it("counts the current wallet after a collection switch without dropping prior readings", () => {
  const old = historyItem("available", "20")
  const current = historyItem("available", "0", 2)
  old.position.amount = staleObservation(
    old.position.amount,
    FINANCIAL_OBSERVATION_REASONS.NotRequested,
  )
  old.position.amount.source.operation = "inference/balance"
  current.position.amount.source.operation = "console/account"
  old.values.push(null)
  old.observations.push({
    at: 2,
    status: OBSERVATION_STATUSES.Stale,
    value: "20",
    observedAt: 1,
  })
  current.values.unshift(null)
  const days = ["2026-10-01", "2026-10-02"]
  expect(buildWalletTotals([old], days, new Set(), new Map())).toMatchObject([
    { value: "20" },
  ])
  expect(
    buildWalletTotals([old, current], days, new Set(), new Map()),
  ).toMatchObject([{ value: "0", rows: [{ day: days[1] }] }])
  // A subsequent outage keeps the replacement as the most recent valid reading.
  current.position.amount = staleObservation(
    current.position.amount,
    FINANCIAL_OBSERVATION_REASONS.RefreshUnavailable,
  )
  expect(
    buildWalletTotals([old, current], days, new Set(), new Map()),
  ).toMatchObject([{ value: "0" }])
  expect(getFinancialHistoryDayEntries([old], 0)).toMatchObject([
    { value: "20" },
  ])
})

it("keeps individual amounts available when adding them exceeds decimal bounds", () => {
  const full = "9".repeat(256)
  const items = [historyItem("basic", full), historyItem("extra", "1")]
  expect(
    buildWalletTotals(items, ["2026-10-01"], new Set(), new Map()),
  ).toEqual([])
  expect(getFinancialHistoryDayEntries(items, 0, true)).toMatchObject([
    { value: full },
    { value: "1" },
  ])
  expect(getFinancialHistoryDayEntries(items, 1, true)).toEqual([
    { value: null, covered: 0, total: 2 },
  ])
})

it("retains a native total if the converted subtotal overflows", () => {
  const items = ["first", "second"].map((id) => {
    const item = historyItem(id, "8".repeat(255))
    item.position.asset = { kind: ASSET_KINDS.Currency, code: CURRENCIES.CNY }
    return item
  })
  const [wallet] = buildWalletTotals(
    items,
    ["2026-10-01"],
    new Set(),
    new Map([["a", 0.1]]),
  )
  expect(wallet?.rows).toHaveLength(2)
  expect(wallet?.rows[0]?.usd).toBe("8".repeat(255) + "0")
  expect(wallet?.usd).toBeUndefined()
})

it("prefers available funds over a competing ledger but includes independent wallets", () => {
  const first = historyItem("available", "9")
  const ledger = historyItem("ledger", "15")
  ledger.position.role = BALANCE_ROLES.Ledger
  const total = () =>
    buildWalletTotals([first, ledger], ["2026-10-01"], new Set(), new Map())
  expect(total()).toMatchObject([{ value: "9" }])
  first.position.scope.walletId = "first"
  ledger.position.scope.walletId = "second"
  expect(total()).toMatchObject([{ value: "24" }])
})

it("lists standalone assets without repeating Kimi vouchers, Dahl allocations or Novita liabilities", () => {
  const scenarios = buildDevSiteFinancialScenarios(Date.now())
  const item = historyItem("voucher", "10")
  const extras = (site: string) =>
    scenarios
      .find(({ siteType }) => siteType === site)!
      .balance.positions.filter((position) =>
        isSupplementaryBalance({ ...item, position }),
      )
      .map(({ id }) => id)

  expect({
    kimi: extras(SITE_TYPES.KIMI),
    global: extras(SITE_TYPES.KIMI_GLOBAL),
    novita: extras(SITE_TYPES.NOVITA),
    dahl: extras(SITE_TYPES.DAHL),
  }).toEqual({
    kimi: [],
    global: [],
    novita: ["credit-limit"],
    dahl: ["total"],
  })

  item.position.instrument = BALANCE_INSTRUMENTS.Voucher
  expect(isSupplementaryBalance(item)).toBe(true)
  item.position.parentId = "available"
  expect(isSupplementaryBalance(item)).toBe(false)
})

it("stops at a known unlimited plan without erasing the prior day or treating missing days as resets", () => {
  const item = historyItem("h5", "0.75")
  item.values.push(null)
  expect(latestHistoryIndex(item)).toBe(0)

  item.observations.push({
    at: 3,
    status: OBSERVATION_STATUSES.Known,
    value: null,
  })
  item.values.push(null)
  expect(latestHistoryIndex(item)).toBe(-1)
  expect(getFinancialHistoryDayEntries([item], 0)[0]?.value).toBe("0.75")

  item.observations.push({
    at: 4,
    status: OBSERVATION_STATUSES.Known,
    value: "0",
  })
  item.values.push("0")
  expect(latestHistoryIndex(item)).toBe(3)
})

it.each(Object.values(FINANCIAL_HISTORY_LIFECYCLE_STATUSES))(
  "does not restore previous funds on a stale receipt after %s",
  (status) => {
    const item = historyItem("allowance", "5")
    item.observations.push(
      { at: 2, status, value: null },
      { at: 3, status: OBSERVATION_STATUSES.Stale, value: "5", observedAt: 1 },
    )
    item.values.push(null, null)
    expect(latestHistoryIndex(item)).toBe(-1)
    item.observations.push({
      at: 4,
      status: OBSERVATION_STATUSES.Known,
      value: "0",
    })
    item.values.push("0")
    expect(latestHistoryIndex(item)).toBe(3)
  },
)

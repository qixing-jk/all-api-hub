import { http, HttpResponse } from "msw"
import { assert, beforeEach, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { getFinancialSummary } from "~/features/AccountManagement/components/AccountList/rows/financialSummary"
import {
  ACCOUNT_BROWSER_SESSION_SOURCES,
  resolveAccountBrowserSession,
} from "~/services/accountBrowserSession"
import { accountConfigStore } from "~/services/accounts/accountStorage/accountConfigStore"
import { accountMutations } from "~/services/accounts/accountStorage/accountMutations"
import { accountPresentation } from "~/services/accounts/accountStorage/accountPresentation"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { AccountUpdateUserTimestampMode } from "~/services/accounts/editing/accountDefaults"
import { getDisplayBalancePortfolio } from "~/services/accounts/metrics/balanceProjection"
import { CURRENT_CONFIG_VERSION } from "~/services/accounts/migrations/accountDataMigration"
import { refreshStoredAccount } from "~/services/accounts/refresh/refreshStoredAccount"
import { getSelectedCheckInStatus } from "~/services/checkin/autoCheckin/discovery/inspection"
import { dailyBalanceHistoryStorage } from "~/services/history/dailyBalanceHistory/storage"
import { usageHistoryScheduler } from "~/services/history/usageHistory/scheduler"
import { SiteHealthStatus, type SiteAccount } from "~/types"
import { server } from "~~/tests/msw/server"
import { createCheckInConfig } from "~~/tests/services/apiAdapters/checkInFixtures"
import { buildSiteAccount } from "~~/tests/test-utils/factories"
import { testI18n } from "~~/tests/test-utils/i18n"

vi.mock("~/services/accountBrowserSession", async (original) => ({
  ...(await original<typeof import("~/services/accountBrowserSession")>()),
  resolveAccountBrowserSession: vi.fn(),
}))
vi.mock("~/services/history/usageHistory/scheduler", () => ({
  usageHistoryScheduler: {
    runAfterRefreshSync: vi.fn().mockResolvedValue(null),
  },
}))

const siteType = SITE_TYPES.VO_API_V2
const baseUrl = "https://voapi.example.invalid"
const accountId = "saved"
const readAccount = () => accountQueries.getAccountById(accountId)
const readSavedAccount = async () => {
  const account = await readAccount()
  assert(account, "Expected the saved VoAPI v2 account to exist")
  return account
}
const readHistory = async () =>
  (await dailyBalanceHistoryStorage.getStore()).financialSnapshotsByAccountId?.[
    accountId
  ]
const refresh = () => refreshStoredAccount(accountId, true)
const browserSession = (userId: string) => ({
  source: ACCOUNT_BROWSER_SESSION_SOURCES.EXISTING_TAB,
  siteType,
  userId,
  user: { username: "browser-user" },
  accessToken: "browser-token",
})
const profile = (id: number | undefined, basicBalance: string) =>
  HttpResponse.json({ code: 0, data: { id, basicBalance, bindBalance: "0" } })
const profileTokens: (string | null)[] = []

beforeEach(async () => {
  vi.mocked(resolveAccountBrowserSession).mockReset()
  const account = buildSiteAccount({
    id: accountId,
    configVersion: CURRENT_CONFIG_VERSION,
    site_type: siteType,
    site_url: baseUrl,
    checkIn: createCheckInConfig(siteType),
  })
  account.account_info = {
    ...account.account_info,
    id: "7",
    access_token: "saved-token",
    username: "saved-user",
  }
  delete account.account_info.quota
  await accountConfigStore.mutate((config) => {
    config.accounts = [account]
    return { result: undefined, changed: true }
  })
  server.use(
    http.get(baseUrl + "/api/user/info", () => profile(7, "12")),
    http.get(baseUrl + "/api/dash/statistics", () =>
      HttpResponse.json({
        code: 0,
        data: {
          d: { requests: 2, usedBasicBalance: "1", usedBindBalance: "0" },
        },
      }),
    ),
    http.get(baseUrl + "/api/check_in/stats", ({ request }) =>
      HttpResponse.json({
        code: 0,
        data: {
          todaySigned: request.headers.get("authorization") === "browser-token",
        },
      }),
    ),
  )
  expect(await refresh()).toMatchObject({
    refreshed: true,
    balanceHistoryCaptured: true,
    checkInStatusRefreshOutcome: "read",
  })
  expect(await readHistory()).toHaveLength(1)
  vi.clearAllMocks()
  profileTokens.length = 0
})

function expireSavedToken(retryProfile?: number | "expired" | "unavailable") {
  server.use(
    http.get(baseUrl + "/api/user/info", ({ request }) => {
      const token = request.headers.get("authorization")
      profileTokens.push(token)
      if (token === "saved-token" || retryProfile === "expired") {
        return HttpResponse.json({ code: 2, data: null, msg: "Auth expire" })
      }
      if (retryProfile === "unavailable") {
        return HttpResponse.json(
          { msg: "Backend unavailable" },
          { status: 500 },
        )
      }
      return profile(retryProfile, "88")
    }),
  )
}

/** Project the persisted account through both consumers of balance freshness. */
function financialDisplay(account: SiteAccount) {
  const site = accountPresentation.convertToDisplayData(account)
  const row = getFinancialSummary(
    { snapshot: site.balanceSnapshot, disabled: !!site.disabled },
    Date.now(),
    testI18n.getFixedT("en", "account"),
    "en",
  )
  return { row, portfolio: getDisplayBalancePortfolio([site]) }
}

async function expectRejectedRefresh(tokens: string[]) {
  const before = await readSavedAccount()
  const history = await readHistory()
  const result = await refresh()
  const stored = await readSavedAccount()
  const { balance, settledConsumption, ...unchanged } = before.account_info
  const info = stored.account_info
  expect.soft(info).toMatchObject(unchanged)
  expect.soft(stored.checkIn).toEqual(before.checkIn)
  const original = balance?.positions.find(
    ({ id }) => id === "basicBalance",
  )?.amount
  const consumption = settledConsumption?.[0]?.amount
  assert(balance && original && "observedAt" in original)
  assert(consumption && "observedAt" in consumption)
  expect(original.value).toBe("12")
  expect(consumption.value).toBe("1")
  expect.soft(info.balance).toMatchObject({
    coverage: "partial",
    positions: balance.positions.map(({ id, amount }) => ({
      id,
      amount: { ...amount, status: "stale" },
    })),
  })
  expect
    .soft(info.settledConsumption)
    .toMatchObject([{ amount: { ...consumption, status: "stale" } }])
  const { row, portfolio } = financialDisplay(stored)
  expect.soft(row.warning).toBe("account:financial.lastKnown")
  expect.soft(row.history?.time?.timestamp).toBe(original.observedAt)
  expect.soft(portfolio).toMatchObject({
    amounts: [{ asset: { code: "USD" }, value: "12" }],
    lastKnownCount: 1,
  })
  expect.soft(await readHistory()).toEqual(history)
  expect.soft(stored.health.status).toBe(SiteHealthStatus.Warning)
  expect.soft(profileTokens).toEqual(tokens)
  expect.soft(usageHistoryScheduler.runAfterRefreshSync).not.toHaveBeenCalled()
  expect(result).toBeNull()
}

it.each([
  ["different user", browserSession("8")],
  ["missing browser ID", browserSession("")],
  ["no session", null],
] as const)(
  "retains last-known amounts without appending history with %s",
  async (_, session) => {
    expireSavedToken(8)
    vi.mocked(resolveAccountBrowserSession).mockResolvedValue(session)
    await expectRejectedRefresh(["saved-token"])
    expect(resolveAccountBrowserSession).toHaveBeenCalledOnce()
  },
)

it.each([8, undefined, "expired", "unavailable"] as const)(
  "rejects a matching browser claim when the retry profile is %s",
  async (id) => {
    expireSavedToken(id)
    vi.mocked(resolveAccountBrowserSession).mockResolvedValue(
      browserSession("7"),
    )
    await expectRejectedRefresh(["saved-token", "browser-token"])
  },
)

it("rejects another user's profile even when the saved JWT has not expired", async () => {
  server.use(
    http.get(baseUrl + "/api/user/info", ({ request }) => {
      profileTokens.push(request.headers.get("authorization"))
      return profile(8, "88")
    }),
  )
  await expectRejectedRefresh(["saved-token"])
  expect(resolveAccountBrowserSession).not.toHaveBeenCalled()
})

it("keeps ordinary refresh compatible with a profile that omits its ID", async () => {
  server.use(
    http.get(baseUrl + "/api/user/info", () => profile(undefined, "14")),
  )
  expect(await refresh()).toMatchObject({ refreshed: true })
  expect((await readSavedAccount()).account_info).toMatchObject({
    id: "7",
    access_token: "saved-token",
  })
  expect(resolveAccountBrowserSession).not.toHaveBeenCalled()
})

it("leaves a saved account without an ID for manual repair without reading a browser JWT", async () => {
  await accountConfigStore.mutateAccount(accountId, (account) => {
    account.account_info.id = ""
    return { nextAccount: account, result: undefined, changed: true }
  })
  expireSavedToken(8)
  vi.mocked(resolveAccountBrowserSession).mockResolvedValue(browserSession("8"))
  expect((await readSavedAccount()).account_info.id).toBe("")
  await expectRejectedRefresh(["saved-token"])
  expect(resolveAccountBrowserSession).not.toHaveBeenCalled()
})

it("keeps the saved username when the verified browser session has no name", async () => {
  expireSavedToken(7)
  vi.mocked(resolveAccountBrowserSession).mockResolvedValue({
    ...browserSession("7"),
    user: { id: "7" },
  })

  expect(await refresh()).toMatchObject({ refreshed: true })
  expect((await readSavedAccount()).account_info).toMatchObject({
    id: "7",
    access_token: "browser-token",
    username: "saved-user",
  })
})

it("clears last-known warnings after repeated failures when a same-user token is verified", async () => {
  expireSavedToken(7)
  vi.mocked(resolveAccountBrowserSession).mockResolvedValue(null)
  await expectRejectedRefresh(["saved-token"])
  await expectRejectedRefresh(["saved-token", "saved-token"])
  vi.clearAllMocks()
  profileTokens.length = 0
  vi.mocked(resolveAccountBrowserSession).mockImplementation(
    async ({ isUsableSession }) =>
      [
        { ...browserSession("8"), accessToken: "other-token" },
        browserSession("7"),
      ].find((session) => isUsableSession?.(session)) ?? null,
  )
  expect(await refresh()).toMatchObject({
    refreshed: true,
    balanceHistoryCaptured: true,
  })
  const stored = await readSavedAccount()
  expect(stored.account_info).toMatchObject({
    id: "7",
    access_token: "browser-token",
    username: "browser-user",
    balance: {
      positions: expect.arrayContaining([
        expect.objectContaining({
          id: "basicBalance",
          amount: expect.objectContaining({ status: "known", value: "88" }),
        }),
      ]),
    },
  })
  expect(stored.health.status).toBe(SiteHealthStatus.Healthy)
  expect(stored.account_info.settledConsumption?.[0]?.amount.status).toBe(
    "known",
  )
  const { row, portfolio } = financialDisplay(stored)
  expect(row.warning).toBeUndefined()
  expect(row.history).toBeUndefined()
  expect(portfolio).toMatchObject({
    amounts: [{ asset: { code: "USD" }, value: "88" }],
    lastKnownCount: 0,
  })
  expect(
    getSelectedCheckInStatus({ config: stored.checkIn, siteType }),
  ).toMatchObject({ today: "checked" })
  const history = await readHistory()
  expect(history).toHaveLength(2)
  expect(history?.[1]?.balance).toEqual(stored.account_info.balance)
  expect(profileTokens).toEqual(["saved-token", "browser-token"])
  expect(resolveAccountBrowserSession).toHaveBeenCalledOnce()
  expect(usageHistoryScheduler.runAfterRefreshSync).toHaveBeenCalledWith([
    accountId,
  ])
})

it.each(["edit", "delete"])(
  "discards a late same-user recovery after a concurrent %s",
  async (operation) => {
    expireSavedToken(7)
    const history = await readHistory()
    let latest: SiteAccount | null | undefined
    vi.mocked(resolveAccountBrowserSession).mockImplementationOnce(async () => {
      if (operation === "delete") {
        await accountMutations.deleteAccount(accountId)
      } else {
        await accountMutations.updateAccount(
          accountId,
          {
            account_info: {
              id: "9",
              username: "edited",
              access_token: "edited-token",
            },
          },
          { userTimestampMode: AccountUpdateUserTimestampMode.Touch },
        )
      }
      latest = await readAccount()
      return browserSession("7")
    })
    expect(await refresh()).toBeNull()
    expect(profileTokens).toEqual(["saved-token", "browser-token"])
    if (operation === "delete") expect(latest).toBeNull()
    else
      expect(latest).toMatchObject({
        account_info: { id: "9", access_token: "edited-token" },
      })
    expect(await readAccount()).toEqual(latest)
    expect(await readHistory()).toEqual(history)
    expect(usageHistoryScheduler.runAfterRefreshSync).not.toHaveBeenCalled()
  },
)

it("does not mark a manually replaced credential as expired when the old token recovery fails", async () => {
  expireSavedToken(8)
  const history = await readHistory()
  const before = await readSavedAccount()
  vi.mocked(resolveAccountBrowserSession).mockImplementationOnce(async () => {
    await accountMutations.updateAccount(
      accountId,
      {
        account_info: { access_token: "edited-token" },
      },
      { userTimestampMode: AccountUpdateUserTimestampMode.Touch },
    )
    return browserSession("8")
  })
  expect(await refresh()).toBeNull()
  expect(await readSavedAccount()).toMatchObject({
    account_info: {
      id: "7",
      access_token: "edited-token",
      balance: before.account_info.balance,
      settledConsumption: before.account_info.settledConsumption,
    },
    health: { status: SiteHealthStatus.Healthy },
  })
  expect(await readHistory()).toEqual(history)
})

it("ignores a rejected session after a newer refresh has been reserved", async () => {
  expireSavedToken(8)
  const before = await readSavedAccount()
  const history = await readHistory()
  vi.mocked(resolveAccountBrowserSession).mockImplementationOnce(async () => {
    await accountMutations.beginBalanceRefresh(accountId, before)
    return null
  })
  expect(await refresh()).toBeNull()
  const stored = await readSavedAccount()
  assert(before.balanceRefreshGeneration !== undefined)
  expect(stored.balanceRefreshGeneration).toBeGreaterThan(
    before.balanceRefreshGeneration,
  )
  expect(stored.account_info).toEqual(before.account_info)
  expect(stored.health).toEqual(before.health)
  expect(await readHistory()).toEqual(history)
  expect(usageHistoryScheduler.runAfterRefreshSync).not.toHaveBeenCalled()
})

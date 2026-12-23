import { http, HttpResponse } from "msw"
import { assert, beforeEach, expect, it, onTestFinished, vi } from "vitest"

import { RuntimeActionIds } from "~/constants/runtimeActions"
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
import { VOAPI_V2_ENDPOINTS } from "~/services/apiService/voapiV2/type"
import { tempWindowBackgroundRuntime } from "~/services/browsingContext/tempPage/runtime"
import { executeAuthorizedTempContextTask } from "~/services/browsingContext/tempPage/taskDispatch"
import { getSelectedCheckInStatus } from "~/services/checkin/autoCheckin/discovery/inspection"
import { dailyBalanceHistoryStorage } from "~/services/history/dailyBalanceHistory/storage"
import { usageHistoryScheduler } from "~/services/history/usageHistory/scheduler"
import { withProtectionBypassUserCommand } from "~/services/protectionBypass/client"
import {
  isTempContextTask,
  PROTECTION_BYPASS_USER_COMMANDS,
  TEMP_CONTEXT_TASK_KINDS,
} from "~/services/protectionBypass/contracts"
import { SiteHealthStatus, type SiteAccount } from "~/types"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { isRecord } from "~/utils/core/object"
import { server } from "~~/tests/msw/server"
import { createCheckInConfig } from "~~/tests/services/apiAdapters/checkInFixtures"
import { buildSiteAccount } from "~~/tests/test-utils/factories"
import { testI18n } from "~~/tests/test-utils/i18n"
import { pauseSiteRequests } from "~~/tests/test-utils/siteRequestLease"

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
    http.get(baseUrl + VOAPI_V2_ENDPOINTS.UserInfo, () => profile(7, "12")),
    http.get(baseUrl + VOAPI_V2_ENDPOINTS.DashboardStatistics, () =>
      HttpResponse.json({
        code: 0,
        data: {
          d: { requests: 2, usedBasicBalance: "1", usedBindBalance: "0" },
        },
      }),
    ),
    http.get(baseUrl + VOAPI_V2_ENDPOINTS.CheckInStats, ({ request }) =>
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
    http.get(baseUrl + VOAPI_V2_ENDPOINTS.UserInfo, ({ request }) => {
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

const refreshFromOptions = () =>
  withProtectionBypassUserCommand(
    PROTECTION_BYPASS_USER_COMMANDS.RefreshAccount,
    TEMP_WINDOW_REQUEST_SOURCES.Options,
    (execution) =>
      refreshStoredAccount(accountId, true, {
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Options,
        protectionBypassExecution: execution,
      }),
  )

/** Clone the runtime envelope, then use the background's actual tab dispatch and retry path. */
function installOptionsFallback(
  endpoint: string,
  data: unknown,
  whileWaiting?: () => Promise<void>,
) {
  const direct = vi.fn(() => HttpResponse.json({}, { status: 403 }))
  server.use(http.get(baseUrl + endpoint, direct))
  const forwarded: string[] = []
  const send = browser.runtime.sendMessage.bind(browser.runtime)
  vi.spyOn(browser.runtime, "sendMessage").mockImplementation(
    async (...args) => {
      const message: unknown = args[0]
      if (
        !isRecord(message) ||
        message.action !== RuntimeActionIds.ProtectionBypassExecuteTask
      )
        return send(...args)
      const { task } = structuredClone(message)
      assert(isTempContextTask(task))
      assert(task.kind === TEMP_CONTEXT_TASK_KINDS.ApiFallbackFetch)
      forwarded.push(new URL(task.params.fetchUrl).pathname)
      let result: unknown
      await executeAuthorizedTempContextTask(
        task,
        TEMP_WINDOW_REQUEST_SOURCES.Options,
        async () => {
          throw new Error("Acquisition is stubbed")
        },
        (response) => {
          result = response
        },
      )
      return structuredClone(result)
    },
  )
  vi.spyOn(tempWindowBackgroundRuntime, "acquire").mockImplementation(
    async () => {
      await whileWaiting?.()
      return { tabId: 42 } as Awaited<
        ReturnType<typeof tempWindowBackgroundRuntime.acquire>
      >
    },
  )
  vi.spyOn(tempWindowBackgroundRuntime, "release").mockResolvedValue(undefined)
  const tab = vi.spyOn(browser.tabs, "sendMessage").mockResolvedValue({
    success: true,
    status: 200,
    headers: { "content-type": "application/json" },
    data: { code: 0, data },
  })
  onTestFinished(() => {
    vi.restoreAllMocks()
  })
  return { direct, forwarded, tab }
}

it.each([
  [
    VOAPI_V2_ENDPOINTS.UserInfo,
    { id: 7, basicBalance: "88", bindBalance: "0" },
  ],
  [
    VOAPI_V2_ENDPOINTS.DashboardStatistics,
    { d: { requests: 23, usedBasicBalance: "1", usedBindBalance: "0" } },
  ],
  [VOAPI_V2_ENDPOINTS.CheckInStats, { todaySigned: true }],
] as const)(
  "uses the protected background read after an options 403 on %s",
  async (endpoint, data) => {
    const { direct, forwarded, tab } = installOptionsFallback(endpoint, data)
    const result = await refreshFromOptions()
    expect(direct).toHaveBeenCalledOnce()
    expect(forwarded).toEqual([endpoint])
    expect(tab).toHaveBeenCalledOnce()
    expect(tab.mock.calls[0]?.[1]).not.toHaveProperty("savedReadFingerprint")
    expect(result).toMatchObject({
      refreshed: true,
      checkInStatusRefreshOutcome: "read",
    })
    const saved = await readSavedAccount()
    if (endpoint === VOAPI_V2_ENDPOINTS.UserInfo)
      expect(saved.account_info.balance?.positions[0]?.amount).toMatchObject({
        status: "known",
        value: "88",
      })
    if (endpoint === VOAPI_V2_ENDPOINTS.DashboardStatistics)
      expect(saved.account_info.today_requests_count).toBe(23)
  },
)

it.each([
  ["disable", VOAPI_V2_ENDPOINTS.UserInfo],
  ["delete", VOAPI_V2_ENDPOINTS.DashboardStatistics],
  ["replace", VOAPI_V2_ENDPOINTS.CheckInStats],
] as const)(
  "stops after %s while waiting for background dispatch of %s",
  async (change, endpoint) => {
    let latest: SiteAccount | null | undefined
    let history: Awaited<ReturnType<typeof readHistory>>
    const { forwarded, tab } = installOptionsFallback(
      endpoint,
      {},
      async () => {
        if (change === "disable")
          await accountMutations.setAccountDisabled(accountId, true)
        else if (change === "delete")
          await accountMutations.deleteAccount(accountId)
        else
          await accountMutations.updateAccount(
            accountId,
            { account_info: { access_token: "edited-token" } },
            { userTimestampMode: AccountUpdateUserTimestampMode.Touch },
          )
        latest = await readAccount()
        history = await readHistory()
      },
    )
    const result = await refreshFromOptions()
    expect(forwarded).toEqual([endpoint])
    if (change === "disable") expect(latest?.disabled).toBe(true)
    else if (change === "delete") expect(latest).toBeNull()
    else expect(latest?.account_info.access_token).toBe("edited-token")
    expect(tab).not.toHaveBeenCalled()
    expect(result).toBeNull()
    expect(await readAccount()).toEqual(latest)
    expect(await readHistory()).toEqual(history)
    expect(usageHistoryScheduler.runAfterRefreshSync).not.toHaveBeenCalled()
  },
)

it("rechecks the saved account before a fallback retry to a newly ready tab", async () => {
  const { tab } = installOptionsFallback(VOAPI_V2_ENDPOINTS.UserInfo, {
    id: 7,
    basicBalance: "88",
    bindBalance: "0",
  })
  const history = await readHistory()
  let disabled: SiteAccount | undefined
  tab.mockImplementationOnce(async () => {
    await accountMutations.setAccountDisabled(accountId, true)
    disabled = await readSavedAccount()
    throw new Error("Receiving end does not exist")
  })
  expect(await refreshFromOptions()).toBeNull()
  expect(tab).toHaveBeenCalledOnce()
  expect(disabled?.disabled).toBe(true)
  expect(await readSavedAccount()).toEqual(disabled)
  expect(await readHistory()).toEqual(history)
})

it("checks the original saved credential when a verified replacement fallback reads status", async () => {
  expireSavedToken(7)
  vi.mocked(resolveAccountBrowserSession).mockResolvedValueOnce(
    browserSession("7"),
  )
  const { tab } = installOptionsFallback(VOAPI_V2_ENDPOINTS.CheckInStats, {
    todaySigned: true,
  })
  expect(await refreshFromOptions()).toMatchObject({
    refreshed: true,
    checkInStatusRefreshOutcome: "read",
  })
  expect(tab).toHaveBeenCalledOnce()
  const message = tab.mock.calls[0]?.[1]
  assert(isRecord(message) && isRecord(message.fetchOptions))
  expect(
    new Headers(message.fetchOptions.headers as HeadersInit).get(
      "authorization",
    ),
  ).toBe("browser-token")
  expect((await readSavedAccount()).account_info.access_token).toBe(
    "browser-token",
  )
})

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
    http.get(baseUrl + VOAPI_V2_ENDPOINTS.UserInfo, ({ request }) => {
      profileTokens.push(request.headers.get("authorization"))
      return profile(8, "88")
    }),
  )
  await expectRejectedRefresh(["saved-token"])
  expect(resolveAccountBrowserSession).not.toHaveBeenCalled()
})

it("keeps ordinary refresh compatible with a profile that omits its ID", async () => {
  server.use(
    http.get(baseUrl + VOAPI_V2_ENDPOINTS.UserInfo, () =>
      profile(undefined, "14"),
    ),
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

/** Record actual requests, including an unexpected status read after cancellation. */
function recordUsageAndStatus() {
  const reads: (string | null)[] = []
  server.use(
    http.get(
      baseUrl + VOAPI_V2_ENDPOINTS.DashboardStatistics,
      ({ request }) => {
        reads.push(request.headers.get("authorization"))
        return HttpResponse.json({ code: 0, data: { d: { requests: 1 } } })
      },
    ),
    http.get(baseUrl + VOAPI_V2_ENDPOINTS.CheckInStats, () => {
      reads.push("status")
      return HttpResponse.json({ code: 0, data: { todaySigned: true } })
    }),
  )
  return reads
}

it.each([
  { step: "parallel saved reads", first: 1, count: 2, profiles: [], usage: [] },
  {
    step: "replacement profile",
    first: 3,
    profiles: ["saved-token"],
    usage: ["saved-token"],
  },
  {
    step: "replacement usage",
    first: 4,
    profiles: ["saved-token", "browser-token"],
    usage: ["saved-token"],
  },
  {
    step: "status",
    first: 5,
    profiles: ["saved-token", "browser-token"],
    usage: ["saved-token", "browser-token"],
  },
])(
  "stops queued $step after disabling the account",
  async ({ first, count, profiles, usage }) => {
    expireSavedToken(7)
    vi.mocked(resolveAccountBrowserSession).mockResolvedValueOnce(
      browserSession("7"),
    )
    const reads = recordUsageAndStatus()
    const history = await readHistory()
    const queue = pauseSiteRequests(first, count)
    const running = refresh()
    await queue.queued
    await accountMutations.setAccountDisabled(accountId, true)
    const disabled = await readSavedAccount()
    queue.release()
    expect(await running).toBeNull()
    expect(disabled.disabled).toBe(true)
    expect(await readSavedAccount()).toEqual(disabled)
    expect(await readHistory()).toEqual(history)
    expect(usageHistoryScheduler.runAfterRefreshSync).not.toHaveBeenCalled()
    expect({ profiles: profileTokens, usage: reads }).toEqual({
      profiles,
      usage,
    })
  },
)

it.each(["edit", "delete", "disable"])(
  "stops before sending the browser JWT after a concurrent %s",
  async (operation) => {
    expireSavedToken(7)
    const history = await readHistory()
    const usage = recordUsageAndStatus()
    let latest: SiteAccount | null | undefined
    vi.mocked(resolveAccountBrowserSession).mockImplementationOnce(async () => {
      if (operation === "delete") {
        await accountMutations.deleteAccount(accountId)
      } else if (operation === "disable") {
        await accountMutations.setAccountDisabled(accountId, true)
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
    expect(profileTokens).toEqual(["saved-token"])
    expect(usage).toEqual(["saved-token"])
    if (operation === "delete") expect(latest).toBeNull()
    else if (operation === "disable") expect(latest?.disabled).toBe(true)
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

it("does not read statistics under an unverified browser JWT", async () => {
  expireSavedToken(8)
  vi.mocked(resolveAccountBrowserSession).mockResolvedValue(browserSession("7"))
  const tokens: (string | null)[] = []
  server.use(
    http.get(
      baseUrl + VOAPI_V2_ENDPOINTS.DashboardStatistics,
      ({ request }) => {
        tokens.push(request.headers.get("authorization"))
        return HttpResponse.json({ code: 0, data: {} })
      },
    ),
  )
  await expectRejectedRefresh(["saved-token", "browser-token"])
  expect(tokens).toEqual(["saved-token"])
})

it("does not retry an already rejected JWT returned by the browser", async () => {
  expireSavedToken(7)
  vi.mocked(resolveAccountBrowserSession).mockResolvedValue({
    ...browserSession("7"),
    accessToken: "saved-token",
  })
  await expectRejectedRefresh(["saved-token"])
})

it("refreshes again from the verified stored JWT without a browser session", async () => {
  expireSavedToken(7)
  vi.mocked(resolveAccountBrowserSession).mockResolvedValueOnce(
    browserSession("7"),
  )
  expect(await refresh()).toMatchObject({ refreshed: true })
  vi.mocked(resolveAccountBrowserSession).mockReset().mockResolvedValue(null)
  expect(await refresh()).toMatchObject({
    refreshed: true,
    checkInStatusRefreshOutcome: "read",
  })
  expect(profileTokens).toEqual([
    "saved-token",
    "browser-token",
    "browser-token",
  ])
  expect(resolveAccountBrowserSession).not.toHaveBeenCalled()
})

it("drops the entire observation when a credential changes during the recovered status read", async () => {
  expireSavedToken(7)
  vi.mocked(resolveAccountBrowserSession).mockResolvedValue(browserSession("7"))
  const history = await readHistory()
  let latest: SiteAccount | undefined
  server.use(
    http.get(baseUrl + VOAPI_V2_ENDPOINTS.CheckInStats, async () => {
      await accountMutations.updateAccount(
        accountId,
        {
          account_info: { access_token: "manually-updated" },
        },
        { userTimestampMode: AccountUpdateUserTimestampMode.Touch },
      )
      latest = await readSavedAccount()
      return HttpResponse.json({ code: 0, data: { todaySigned: true } })
    }),
  )
  const result = await refresh()
  expect(latest?.account_info.access_token).toBe("manually-updated")
  expect(result).toBeNull()
  expect(await readSavedAccount()).toEqual(latest)
  expect(await readHistory()).toEqual(history)
  expect(usageHistoryScheduler.runAfterRefreshSync).not.toHaveBeenCalled()
})

it("does not acquire a browser credential for a superseded refresh", async () => {
  const before = await readSavedAccount()
  const history = await readHistory()
  server.use(
    http.get(baseUrl + VOAPI_V2_ENDPOINTS.UserInfo, async () => {
      await accountMutations.beginBalanceRefresh(accountId, before)
      return HttpResponse.json({ code: 2, data: null, msg: "Auth expire" })
    }),
  )
  expect(await refresh()).toBeNull()
  expect(resolveAccountBrowserSession).not.toHaveBeenCalled()
  expect(await readHistory()).toEqual(history)
})

it.each([
  { cookieStoreId: "firefox-container-1", incognito: false, allowed: false },
  { cookieStoreId: "1", incognito: true, allowed: false },
  { cookieStoreId: "0", incognito: false, allowed: true },
  { cookieStoreId: "firefox-default", incognito: false, allowed: true },
])(
  "filters $cookieStoreId before reading a tab or saving its JWT",
  async ({ cookieStoreId, incognito, allowed }) => {
    expireSavedToken(7)
    // Exercise the real selector and the persistence path together.
    const sessions = await vi.importActual<
      typeof import("~/services/accountBrowserSession")
    >("~/services/accountBrowserSession")
    vi.mocked(resolveAccountBrowserSession).mockImplementationOnce(
      sessions.resolveAccountBrowserSession,
    )
    const query = vi.spyOn(browser.tabs, "query").mockResolvedValue([
      {
        id: 21,
        index: 0,
        highlighted: true,
        active: true,
        pinned: false,
        url: baseUrl,
        incognito,
        cookieStoreId,
      },
    ])
    const read = vi.spyOn(browser.tabs, "sendMessage").mockResolvedValue({
      success: true,
      data: { siteType, userId: "7", accessToken: "browser-token" },
    })
    try {
      const result = await refresh()
      expect(query).toHaveBeenCalled()
      expect(read).toHaveBeenCalledTimes(allowed ? 1 : 0)
      expect(profileTokens).toEqual(
        allowed ? ["saved-token", "browser-token"] : ["saved-token"],
      )
      expect(!!result?.refreshed).toBe(allowed)
      expect((await readSavedAccount()).account_info.access_token).toBe(
        allowed ? "browser-token" : "saved-token",
      )
    } finally {
      query.mockRestore()
      read.mockRestore()
    }
  },
)

it.each(["candidate", "missing", "error", "status"])(
  "preserves the exact disabled snapshot when disabled during recovery (%s)",
  async (phase) => {
    expireSavedToken(7)
    const history = await readHistory()
    let disabled: SiteAccount | undefined
    const disable = async () => {
      expect(await accountMutations.setAccountDisabled(accountId, true)).toBe(
        true,
      )
      disabled = await readSavedAccount()
    }
    vi.mocked(resolveAccountBrowserSession).mockImplementationOnce(async () => {
      if (phase !== "status") await disable()
      if (phase === "error") throw new Error("browser unavailable")
      return phase === "missing" ? null : browserSession("7")
    })
    if (phase === "status") {
      server.use(
        http.get(baseUrl + VOAPI_V2_ENDPOINTS.CheckInStats, async () => {
          await disable()
          return HttpResponse.json({ code: 0, data: { todaySigned: true } })
        }),
      )
    }
    const result = await refresh()
    expect(disabled?.disabled).toBe(true)
    expect(result).toBeNull()
    expect(await readSavedAccount()).toEqual(disabled)
    expect(await readHistory()).toEqual(history)
    expect(usageHistoryScheduler.runAfterRefreshSync).not.toHaveBeenCalled()
  },
)

it("can explicitly probe a disabled account and restore it after a verified recovery", async () => {
  expireSavedToken(7)
  expect(await accountMutations.setAccountDisabled(accountId, true)).toBe(true)
  vi.mocked(resolveAccountBrowserSession).mockResolvedValueOnce(
    browserSession("7"),
  )
  expect(
    await refreshStoredAccount(accountId, true, {
      allowDisabled: true,
      reEnableOnSuccess: true,
    }),
  ).toMatchObject({ refreshed: true, reEnabled: true })
  expect(await readSavedAccount()).toMatchObject({
    disabled: false,
    account_info: { access_token: "browser-token" },
  })
})

it.each([
  { status: 200, replacement: false },
  { status: 503, replacement: false },
  { status: 200, replacement: true },
])(
  "stops follow-up reads when disabled during profile HTTP $status (replacement $replacement)",
  async ({ status, replacement }) => {
    let disabled: SiteAccount | undefined
    const history = await readHistory()
    const reads = recordUsageAndStatus()
    vi.mocked(resolveAccountBrowserSession).mockResolvedValueOnce(
      browserSession("7"),
    )
    server.use(
      http.get(baseUrl + VOAPI_V2_ENDPOINTS.UserInfo, async ({ request }) => {
        const token = request.headers.get("authorization")
        profileTokens.push(token)
        if (replacement && token === "saved-token")
          return HttpResponse.json({ code: 2, data: null, msg: "Auth expire" })
        await accountMutations.setAccountDisabled(accountId, true)
        disabled = await readSavedAccount()
        return status === 200
          ? profile(7, "99")
          : HttpResponse.json({ msg: "Unavailable" }, { status })
      }),
    )
    const result = await refresh()
    expect(disabled?.disabled).toBe(true)
    expect(result).toBeNull()
    expect(await readSavedAccount()).toEqual(disabled)
    expect(await readHistory()).toEqual(history)
    expect(usageHistoryScheduler.runAfterRefreshSync).not.toHaveBeenCalled()
    expect(profileTokens).toEqual(
      replacement ? ["saved-token", "browser-token"] : ["saved-token"],
    )
    // Normal usage starts in parallel. Neither replacement usage nor status may start later.
    expect(reads).toEqual(["saved-token"])
  },
)

it.each([
  {
    scenario: "drops queued optional usage without a selected status",
    pauseUsage: true,
  },
  {
    scenario: "does not record a skipped status as unavailable",
    pauseUsage: false,
  },
])("$scenario after a manual JWT replacement", async ({ pauseUsage }) => {
  if (pauseUsage) {
    await accountConfigStore.mutate((config) => {
      config.accounts[0]!.checkIn = createCheckInConfig(siteType, {
        matched: false,
      })
      return { result: undefined, changed: true }
    })
  }
  const queue = pauseUsage ? pauseSiteRequests(2) : undefined
  const reads = recordUsageAndStatus()
  const history = await readHistory()
  let latest: SiteAccount | undefined
  server.use(
    http.get(baseUrl + VOAPI_V2_ENDPOINTS.UserInfo, async () => {
      if (queue) await queue.queued
      await accountMutations.updateAccount(
        accountId,
        { account_info: { access_token: "manually-updated" } },
        { userTimestampMode: AccountUpdateUserTimestampMode.Touch },
      )
      latest = await readSavedAccount()
      queue?.release()
      return profile(7, "99")
    }),
  )
  const result = await refresh()
  expect(latest?.account_info.access_token).toBe("manually-updated")
  if (pauseUsage) expect(latest?.checkIn.selection.methodId).toBeUndefined()
  expect(reads).toEqual(pauseUsage ? [] : ["saved-token"])
  expect(await readSavedAccount()).toEqual(latest)
  expect(await readHistory()).toEqual(history)
  expect(usageHistoryScheduler.runAfterRefreshSync).not.toHaveBeenCalled()
  expect(result).toBeNull()
})

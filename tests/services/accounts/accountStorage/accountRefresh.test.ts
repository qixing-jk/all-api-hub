import { beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import type { RefreshAccountResult } from "~/services/accounts/accountDataModel"
import { accountMutations } from "~/services/accounts/accountStorage/accountMutations"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { accountRefresh } from "~/services/accounts/accountStorage/accountRefresh"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { usageHistoryScheduler } from "~/services/history/usageHistory/scheduler"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import { userPreferences } from "~/services/preferences/userPreferences"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { AuthTypeEnum, SiteHealthStatus, type SiteAccount } from "~/types"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { createDeferred } from "~~/tests/test-utils/deferred"

vi.mock("~/services/accounts/accountStorage/accountQueries", () => ({
  accountQueries: {
    getAccountById: vi.fn(),
    getEnabledAccounts: vi.fn(),
    getAllAccounts: vi.fn(),
  },
}))
vi.mock("~/services/preferences/userPreferences", () => ({
  userPreferences: { getPreferences: vi.fn() },
}))
vi.mock("~/services/apiAdapters/registry", () => ({
  getSiteTypeCapabilities: vi.fn(),
}))
vi.mock("~/services/history/usageHistory/scheduler", () => ({
  usageHistoryScheduler: { runAfterRefreshSync: vi.fn() },
}))
vi.mock("~/services/history/dailyBalanceHistory/capture", () => ({
  maybeCaptureDailyBalanceSnapshot: vi.fn().mockResolvedValue(undefined),
}))
vi.mock("~/services/accounts/accountStorage/accountMutations", () => ({
  accountMutations: {
    beginBalanceRefresh: vi.fn().mockResolvedValue(1),
    updateAccountFromRefresh: vi.fn(),
    updateAccount: vi.fn().mockResolvedValue(true),
  },
}))

const refreshFromSite = vi.fn<() => Promise<RefreshAccountResult>>()
const createAccount = (id: string): SiteAccount =>
  ({
    id,
    site_type: SITE_TYPES.NEW_API,
    site_url: "https://example.com",
    site_name: "Example",
    authType: AuthTypeEnum.AccessToken,
    account_info: { id: "1", access_token: "test-token" },
    checkIn: {
      automaticExecutionEnabled: false,
      selection: { mode: "automatic" },
      methodKnowledge: { methods: {} },
    },
  }) as SiteAccount

describe("accountRefresh usage-history coordination", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(accountQueries.getAccountById).mockImplementation(async (id) =>
      createAccount(id),
    )
    vi.mocked(accountQueries.getEnabledAccounts).mockResolvedValue([
      createAccount("acc-1"),
      createAccount("acc-2"),
    ])
    vi.mocked(userPreferences.getPreferences).mockResolvedValue(
      DEFAULT_PREFERENCES,
    )
    vi.mocked(accountMutations.updateAccountFromRefresh).mockImplementation(
      async (id) => createAccount(id),
    )
    vi.mocked(usageHistoryScheduler.runAfterRefreshSync).mockResolvedValue(null)
    refreshFromSite.mockResolvedValue({
      success: true,
      healthStatus: { status: SiteHealthStatus.Healthy, message: "OK" },
      data: { quota: 100 },
    } as RefreshAccountResult)
    vi.mocked(getSiteTypeCapabilities).mockReturnValue({
      account: { refresh: { refreshAccount: refreshFromSite } },
    } as unknown as ReturnType<typeof getSiteTypeCapabilities>)
  })

  it("skips a refresh when the balance reservation finds a replaced account", async () => {
    vi.mocked(accountMutations.beginBalanceRefresh).mockResolvedValueOnce(null)
    expect(await accountRefresh.refreshAccount("acc-1", true)).toMatchObject({
      skippedReason: "account_identity_changed",
      refreshed: false,
    })
    expect(refreshFromSite).not.toHaveBeenCalled()
    expect(usageHistoryScheduler.runAfterRefreshSync).not.toHaveBeenCalled()
  })

  it("forwards the caller's request context to each queued refresh", async () => {
    const options = {
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
      protectionBypassExecution: userCommandExecution(
        PROTECTION_BYPASS_USER_COMMANDS.RefreshAllAccounts,
      ),
    }
    const refresh = vi.spyOn(accountRefresh, "refreshAccount")
    try {
      await accountRefresh.refreshAllAccounts(true, options)
      expect(refresh).toHaveBeenCalledTimes(2)
      for (const [id, , actual] of refresh.mock.calls) {
        expect(actual).toMatchObject(options)
        expect(actual?.matchesBatchAccount?.(createAccount(id))).toBe(true)
        expect(actual?.matchesBatchAccount?.(createAccount("another"))).toBe(
          false,
        )
      }
    } finally {
      refresh.mockRestore()
    }
  })

  it("skips a replacement account when a batch slot opens", async () => {
    const original = createAccount("selected")
    vi.mocked(accountQueries.getEnabledAccounts).mockResolvedValue([original])
    vi.mocked(accountQueries.getAccountById)
      .mockResolvedValueOnce(original)
      .mockResolvedValueOnce({
        ...original,
        site_url: "https://replacement.invalid",
      })
    expect(await accountRefresh.refreshAllAccounts(true)).toMatchObject({
      success: 1,
      failed: 0,
      refreshedCount: 0,
    })
    expect(refreshFromSite).not.toHaveBeenCalled()
    expect(accountMutations.beginBalanceRefresh).not.toHaveBeenCalled()
  })

  it("bounds refresh work and replaces a finished account without waiting for the batch", async () => {
    const accounts = Array.from({ length: 33 }, (_, index) =>
      createAccount(String(index)),
    )
    vi.mocked(accountQueries.getEnabledAccounts).mockResolvedValue(accounts)
    const hold = createDeferred<void>()
    const first = createDeferred<void>()
    const refresh = vi
      .spyOn(accountRefresh, "refreshAccount")
      .mockImplementation(async (id) => {
        if (id === "0") {
          await first.promise
          throw new Error("failed refresh")
        }
        await hold.promise
        return { account: createAccount(id), refreshed: true }
      })
    const run = accountRefresh.refreshAllAccounts(true)
    try {
      await vi.waitFor(() => expect(refresh).toHaveBeenCalled())
      expect(refresh).toHaveBeenCalledTimes(32)
      first.resolve()
      await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(33))
    } finally {
      first.resolve()
      hold.resolve()
      await run
      refresh.mockRestore()
    }
    expect(await run).toMatchObject({
      success: 32,
      failed: 1,
      refreshedCount: 32,
    })
  })

  it("reports check-in query failures separately from refreshed account data", async () => {
    const refresh = vi.spyOn(accountRefresh, "refreshAccount")
    refresh.mockResolvedValueOnce({
      account: createAccount("acc-1"),
      refreshed: true,
      checkInStatusRefreshOutcome: "unavailable",
    })
    refresh.mockResolvedValueOnce({
      account: createAccount("acc-2"),
      refreshed: true,
      checkInStatusRefreshOutcome: "unsupported",
    })
    try {
      expect(await accountRefresh.refreshAllAccounts(true)).toMatchObject({
        success: 2,
        failed: 0,
        refreshedCount: 2,
        checkInStatusFailedCount: 1,
      })
    } finally {
      refresh.mockRestore()
    }
  })

  it("syncs only the refreshed account after its data is persisted", async () => {
    const persistence = createDeferred<SiteAccount | null>()
    vi.mocked(accountMutations.updateAccountFromRefresh).mockReturnValueOnce(
      persistence.promise,
    )
    const refresh = accountRefresh.refreshAccount("acc-1", true)
    await vi.waitFor(() =>
      expect(accountMutations.updateAccountFromRefresh).toHaveBeenCalled(),
    )
    expect(usageHistoryScheduler.runAfterRefreshSync).not.toHaveBeenCalled()

    persistence.resolve(createAccount("acc-1"))
    const result = await refresh
    expect(result?.refreshed).toBe(true)
    expect(
      usageHistoryScheduler.runAfterRefreshSync,
    ).toHaveBeenCalledExactlyOnceWith(["acc-1"])
  })

  it("passes the saved account guard to queued history sync", async () => {
    const matchesBatchAccount = () => true
    await accountRefresh.refreshAccount("acc-1", true, {
      discoverCheckInAfterSave: true,
      matchesBatchAccount,
    })
    expect(usageHistoryScheduler.runAfterRefreshSync).toHaveBeenCalledWith(
      ["acc-1"],
      matchesBatchAccount,
    )
  })

  it("syncs each refreshed account once during a batch, without a second global sync", async () => {
    const result = await accountRefresh.refreshAllAccounts(true)

    expect(result.refreshedCount).toBe(2)
    expect(
      vi.mocked(usageHistoryScheduler.runAfterRefreshSync).mock.calls,
    ).toEqual([[["acc-1"]], [["acc-2"]]])
  })

  it.each(["disabled", "minimum-interval"])(
    "does not sync accounts skipped for %s",
    async (reason) => {
      vi.mocked(accountQueries.getAccountById).mockResolvedValue({
        ...createAccount("acc-1"),
        ...(reason === "disabled"
          ? { disabled: true }
          : { last_sync_time: Date.now() }),
      })

      const result = await accountRefresh.refreshAccount("acc-1")
      expect(result?.refreshed).toBe(false)
      expect(usageHistoryScheduler.runAfterRefreshSync).not.toHaveBeenCalled()
    },
  )

  it("does not sync after an unsuccessful site response", async () => {
    refreshFromSite.mockResolvedValueOnce({
      success: false,
      healthStatus: { status: SiteHealthStatus.Error, message: "Unauthorized" },
    })

    expect(await accountRefresh.refreshAccount("acc-1", true)).toBeNull()
    expect(accountMutations.updateAccountFromRefresh).toHaveBeenCalledOnce()
    expect(usageHistoryScheduler.runAfterRefreshSync).not.toHaveBeenCalled()
  })

  it("counts an unsuccessful site response as a failure when its health update was persisted", async () => {
    refreshFromSite.mockResolvedValueOnce({
      success: false,
      healthStatus: { status: SiteHealthStatus.Error, message: "Unauthorized" },
    })
    expect(await accountRefresh.refreshAllAccounts(true)).toMatchObject({
      success: 1,
      failed: 1,
      refreshedCount: 1,
    })
    expect(
      usageHistoryScheduler.runAfterRefreshSync,
    ).toHaveBeenCalledExactlyOnceWith(["acc-2"])
  })

  it("does not sync if the refreshed data was not persisted", async () => {
    vi.mocked(accountMutations.updateAccountFromRefresh).mockResolvedValueOnce(
      null,
    )

    expect(await accountRefresh.refreshAccount("acc-1", true)).toBeNull()
    expect(usageHistoryScheduler.runAfterRefreshSync).not.toHaveBeenCalled()
  })

  it("syncs an account successfully re-enabled by the disabled-account refresh", async () => {
    const disabled = { ...createAccount("acc-1"), disabled: true }
    vi.mocked(accountQueries.getAllAccounts).mockResolvedValueOnce([disabled])
    vi.mocked(accountQueries.getAccountById)
      .mockResolvedValueOnce(disabled)
      .mockResolvedValueOnce(disabled)
    vi.mocked(accountMutations.updateAccountFromRefresh).mockResolvedValueOnce({
      ...disabled,
      disabled: false,
    })

    const result = await accountRefresh.refreshDisabledAccounts(true)
    expect(result.reEnabledCount).toBe(1)
    expect(
      usageHistoryScheduler.runAfterRefreshSync,
    ).toHaveBeenCalledExactlyOnceWith(["acc-1"])
  })

  it("syncs only successful accounts in a partially failed batch", async () => {
    refreshFromSite.mockRejectedValueOnce(new Error("Network error"))

    const result = await accountRefresh.refreshAllAccounts(true)
    expect(result.failed).toBe(1)
    expect(
      usageHistoryScheduler.runAfterRefreshSync,
    ).toHaveBeenCalledExactlyOnceWith(["acc-2"])
  })

  it.each(["resolve", "reject"])(
    "waits for opted-in batch history synchronization to %s without failing refresh",
    async (outcome) => {
      const sync = createDeferred<null>()
      vi.mocked(usageHistoryScheduler.runAfterRefreshSync).mockReturnValueOnce(
        sync.promise,
      )
      const settled = vi.fn()
      const refresh = accountRefresh
        .refreshAllAccounts(true, {
          awaitUsageHistory: true,
        })
        .then((result) => {
          settled()
          return result
        })
      await vi.waitFor(() =>
        expect(usageHistoryScheduler.runAfterRefreshSync).toHaveBeenCalledTimes(
          2,
        ),
      )
      expect(settled).not.toHaveBeenCalled()
      if (outcome === "reject")
        sync.reject(new Error("Log endpoint unavailable"))
      else sync.resolve(null)
      expect((await refresh).refreshedCount).toBe(2)
    },
  )

  it("does not wait for history sync or let its failure fail the refresh", async () => {
    const sync = createDeferred<null>()
    vi.mocked(usageHistoryScheduler.runAfterRefreshSync).mockReturnValueOnce(
      sync.promise,
    )

    const result = await accountRefresh.refreshAccount("acc-1", true)
    expect(result?.refreshed).toBe(true)
    expect(
      usageHistoryScheduler.runAfterRefreshSync,
    ).toHaveBeenCalledExactlyOnceWith(["acc-1"])
    sync.reject(new Error("Log endpoint unavailable"))
    await Promise.resolve()
  })
})

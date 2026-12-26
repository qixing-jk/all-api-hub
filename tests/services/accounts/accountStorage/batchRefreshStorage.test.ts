import { beforeEach, expect, it, vi } from "vitest"

import { Storage } from "@plasmohq/storage"

import { SITE_TYPES } from "~/constants/siteType"
import { accountMutations } from "~/services/accounts/accountStorage/accountMutations"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { accountRefresh } from "~/services/accounts/accountStorage/accountRefresh"
import { createRefreshStorageBatch } from "~/services/accounts/accountStorage/refreshStorageBatch"
import {
  accountBalanceScope,
  accountBalanceSnapshot,
} from "~/services/accounts/balanceSnapshot"
import {
  AccountUpdateUserTimestampMode,
  createDefaultAccountStorageConfig,
} from "~/services/accounts/editing/accountDefaults"
import {
  ACCOUNT_STORAGE_KEYS,
  STORAGE_LOCKS,
  sub2ApiRefreshLockName,
  USER_PREFERENCES_STORAGE_KEYS,
} from "~/services/core/storageKeys"
import { withExtensionStorageWriteLock } from "~/services/core/storageWriteLock"
import { dailyBalanceHistoryStorage } from "~/services/history/dailyBalanceHistory/storage"
import { SiteHealthStatus } from "~/types"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

const refresh = vi.hoisted(() => vi.fn())
vi.mock("~/services/apiAdapters/registry", () => ({
  getSiteTypeCapabilities: () => ({
    account: { refresh: { refreshAccount: refresh } },
  }),
}))
vi.mock("~/services/history/usageHistory/scheduler", () => ({
  usageHistoryScheduler: {
    runAfterRefreshSync: vi.fn().mockResolvedValue(null),
  },
}))

const originalSyncTime = buildSiteAccount().last_sync_time
const ids = ["one", "two", "three", "four", "five", "six"]
beforeEach(async () => {
  const config = createDefaultAccountStorageConfig()
  config.accounts = ids.map((id) =>
    buildSiteAccount({ id, site_type: SITE_TYPES.NEW_API }),
  )
  await new Storage({ area: "local" }).set(
    ACCOUNT_STORAGE_KEYS.ACCOUNTS,
    config,
  )
  await accountQueries.getAllAccounts()
  refresh.mockReset()
  refresh.mockImplementation(async () => ({
    success: true,
    data: { quota: 4321 },
    healthStatus: { status: SiteHealthStatus.Healthy },
  }))
})

it("shares envelope IO for concurrent refreshes while reserving distinct generations", async () => {
  const writes = vi.spyOn(browser.storage.local, "set")
  const reads = vi.spyOn(browser.storage.local, "get")
  try {
    expect(await accountRefresh.refreshAllAccounts(true)).toMatchObject({
      success: 6,
      failed: 0,
      refreshedCount: 6,
    })
    const key = ACCOUNT_STORAGE_KEYS.ACCOUNTS
    expect(
      writes.mock.calls.filter(([values]) => key in values).length,
    ).toBeLessThan(ids.length)
    expect(
      reads.mock.calls.filter(([keys]) => JSON.stringify(keys)?.includes(key))
        .length,
    ).toBeLessThan(ids.length * 2)
  } finally {
    writes.mockRestore()
    reads.mockRestore()
  }
  const saved = await accountQueries.getAllAccounts()
  expect(
    new Set(saved.map((account) => account.balanceRefreshGeneration)).size,
  ).toBe(ids.length)
  expect(
    saved.every((account) => account.last_sync_time > originalSyncTime),
  ).toBe(true)
})

function failSecondRead(key: string) {
  const get = browser.storage.local.get.bind(browser.storage.local)
  let reads = 0
  return vi
    .spyOn(browser.storage.local, "get")
    .mockImplementation(async (keys) => {
      if (JSON.stringify(keys)?.includes(key) && ++reads === 2) {
        throw new Error("Storage unavailable after batch selection")
      }
      return get(keys)
    })
}

it("skips history but still refreshes when the shared policy read fails", async () => {
  refresh.mockImplementation(async ({ accountId, baseUrl, auth }) => ({
    success: true,
    data: {
      balance: accountBalanceSnapshot(
        accountBalanceScope({ accountId, baseUrl, auth }),
        [],
        Date.now(),
      ),
    },
    healthStatus: { status: SiteHealthStatus.Healthy },
  }))
  const append = vi
    .spyOn(dailyBalanceHistoryStorage, "appendFinancialSnapshot")
    .mockResolvedValue(true)
  const reads = failSecondRead(USER_PREFERENCES_STORAGE_KEYS.USER_PREFERENCES)
  try {
    const result = await accountRefresh.refreshAllAccounts(true)
    expect(result.refreshedCount).toBe(ids.length)
    expect(result.balanceHistoryCapturedCount).toBeUndefined()
    expect(append).not.toHaveBeenCalled()
    const recovered = await accountRefresh.refreshAllAccounts(true)
    expect(recovered.balanceHistoryCapturedCount).toBe(ids.length)
  } finally {
    reads.mockRestore()
    append.mockRestore()
  }
})

it("stops before reserving Sub2API generations when the shared lock lookup fails", async () => {
  const config = createDefaultAccountStorageConfig()
  config.accounts = ids.map((id) =>
    buildSiteAccount({
      id,
      site_type: SITE_TYPES.SUB2API,
      sub2apiAuth: { refreshToken: "fixture-refresh" },
    }),
  )
  await new Storage({ area: "local" }).set(
    ACCOUNT_STORAGE_KEYS.ACCOUNTS,
    config,
  )
  const selected = await accountQueries.getAllAccounts()
  const reads = vi
    .spyOn(accountQueries, "getAllAccountsOrThrow")
    .mockResolvedValueOnce(selected)
    .mockRejectedValueOnce(new Error("Account storage unavailable"))
  try {
    const result = await accountRefresh.refreshAllAccounts(true)
    expect(result.failed).toBe(ids.length)
    expect(refresh).not.toHaveBeenCalled()
    const saved = await accountQueries.getAllAccounts()
    expect(saved.map((a) => a.balanceRefreshGeneration)).toEqual(
      config.accounts.map((a) => a.balanceRefreshGeneration),
    )
  } finally {
    reads.mockRestore()
  }
  expect((await accountRefresh.refreshAllAccounts(true)).refreshedCount).toBe(
    ids.length,
  )
})

it("keeps reservation results aligned when a disabled account is skipped in the middle", async () => {
  const accounts = (await accountQueries.getAllAccounts()).slice(0, 3)
  await accountMutations.setAccountDisabled("two", true)
  const batch = createRefreshStorageBatch()
  const generations = await Promise.all(
    accounts.map((account) =>
      accountMutations.beginBalanceRefresh(account.id, account, {
        requireEnabled: true,
        batch,
      }),
    ),
  )
  expect(generations).toEqual([expect.any(Number), null, expect.any(Number)])
  expect(generations[2]).toBe(generations[0]! + 1)
  const saved = await accountQueries.getAllAccounts()
  expect(saved[0]!.balanceRefreshGeneration).toBe(generations[0])
  expect(saved[1]!.balanceRefreshGeneration).toBe(
    accounts[1]!.balanceRefreshGeneration,
  )
  expect(saved[2]!.balanceRefreshGeneration).toBe(generations[2])
})

it("skips the result write when every refresh has been superseded", async () => {
  const release = createDeferred<void>()
  const respond = refresh.getMockImplementation()!
  refresh.mockImplementation(async () => {
    await release.promise
    return respond()
  })
  const batch = accountRefresh.refreshAllAccounts(true)
  const writes = vi.spyOn(browser.storage.local, "set")
  try {
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(ids.length))
    for (const account of await accountQueries.getAllAccounts()) {
      await accountMutations.beginBalanceRefresh(account.id, account)
    }
    writes.mockClear()
    release.resolve()
    expect(await batch).toMatchObject({
      success: 0,
      failed: ids.length,
      refreshedCount: 0,
    })
    expect(
      writes.mock.calls.some(
        ([values]) => ACCOUNT_STORAGE_KEYS.ACCOUNTS in values,
      ),
    ).toBe(false)
    const saved = await accountQueries.getAllAccounts()
    expect(
      saved.every((account) => account.last_sync_time === originalSyncTime),
    ).toBe(true)
  } finally {
    release.resolve()
    await batch.catch(() => undefined)
    writes.mockRestore()
  }
})

it("merges against edits, deletion, disablement, supersession and a failed site while requests are pending", async () => {
  const release = createDeferred<void>()
  const respond = refresh.getMockImplementation()!
  refresh.mockImplementation(async ({ accountId }) => {
    await release.promise
    if (accountId === "five") throw new Error("site offline")
    return respond()
  })
  const batch = accountRefresh.refreshAllAccounts(true)
  try {
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(ids.length))
    expect(
      await accountMutations.updateAccount(
        "one",
        { notes: "other page" },
        { userTimestampMode: AccountUpdateUserTimestampMode.Touch },
      ),
    ).toBe(true)
    await accountMutations.deleteAccount("two")
    await accountMutations.setAccountDisabled("three", true)
    const current = await accountQueries.getAccountById("four")
    await accountMutations.beginBalanceRefresh("four", current!)
  } finally {
    release.resolve()
    await batch.catch(() => undefined)
  }
  expect(await batch).toMatchObject({
    success: 3,
    failed: 3,
    refreshedCount: 3,
  })
  expect(await accountQueries.getAccountById("one")).toMatchObject({
    notes: "other page",
  })
  expect(await accountQueries.getAccountById("two")).toBeNull()
  expect(await accountQueries.getAccountById("three")).toMatchObject({
    disabled: true,
  })
  expect(await accountQueries.getAccountById("four")).toMatchObject({
    last_sync_time: originalSyncTime,
  })
  expect(
    (await accountQueries.getAccountById("six"))?.last_sync_time,
  ).toBeGreaterThan(originalSyncTime)
})

it("skips a late refresh when disablement already queued behind another reservation", async () => {
  const config = createDefaultAccountStorageConfig()
  config.accounts = [
    buildSiteAccount({ id: "first", site_type: SITE_TYPES.NEW_API }),
    buildSiteAccount({
      id: "late",
      site_type: SITE_TYPES.SUB2API,
      sub2apiAuth: { refreshToken: "fixture-refresh" },
    }),
  ]
  await new Storage({ area: "local" }).set(
    ACCOUNT_STORAGE_KEYS.ACCOUNTS,
    config,
  )
  await accountQueries.getAllAccounts()

  // Model a busy store and a second account waiting for its own refresh lock.
  const store = createDeferred<void>()
  const late = createDeferred<void>()
  const held = Promise.all([
    withExtensionStorageWriteLock(
      STORAGE_LOCKS.ACCOUNT_STORAGE,
      () => store.promise,
    ),
    withExtensionStorageWriteLock(
      sub2ApiRefreshLockName("late"),
      () => late.promise,
    ),
  ])
  const reservations = vi.spyOn(accountMutations, "beginBalanceRefresh")
  const batch = accountRefresh.refreshAllAccounts(true)
  let disabled: Promise<boolean> | undefined
  try {
    await vi.waitFor(() => expect(reservations).toHaveBeenCalledTimes(1))
    disabled = accountMutations.setAccountDisabled("late", true)
    late.resolve()
    await vi.waitFor(() => expect(reservations).toHaveBeenCalledTimes(2))
  } finally {
    late.resolve()
    store.resolve()
    await Promise.allSettled([held, batch, disabled])
    reservations.mockRestore()
  }
  await held
  expect(await disabled).toBe(true)
  const result = await batch
  expect(refresh.mock.calls.map(([request]) => request.accountId)).toEqual([
    "first",
  ])
  expect(result).toMatchObject({ success: 2, failed: 0, refreshedCount: 1 })
  expect(await accountQueries.getAccountById("late")).toMatchObject({
    disabled: true,
    last_sync_time: originalSyncTime,
  })
})

it("isolates an invalid financial observation from the other accounts", async () => {
  refresh.mockResolvedValueOnce({
    success: true,
    data: { balance: { positions: [null] } },
    healthStatus: { status: SiteHealthStatus.Healthy },
  })
  expect(await accountRefresh.refreshAllAccounts(true)).toMatchObject({
    success: 5,
    failed: 1,
    refreshedCount: 5,
  })
})

it.each([1, 2])(
  "reports the whole group on a failed envelope write #%i and recovers on the next run",
  async (failAt) => {
    const set = browser.storage.local.set.bind(browser.storage.local)
    let attempts = 0
    const writes = vi
      .spyOn(browser.storage.local, "set")
      .mockImplementation(async (values) => {
        if (ACCOUNT_STORAGE_KEYS.ACCOUNTS in values && ++attempts === failAt) {
          throw new Error("Account storage unavailable")
        }
        return set(values)
      })
    try {
      expect(await accountRefresh.refreshAllAccounts(true)).toMatchObject({
        success: 0,
        failed: ids.length,
        refreshedCount: 0,
      })
      expect(attempts).toBe(failAt)
      expect(refresh).toHaveBeenCalledTimes(failAt === 1 ? 0 : ids.length)
      const accounts = await accountQueries.getAllAccounts()
      expect(accounts).toHaveLength(ids.length)
      expect(accounts.every((a) => a.last_sync_time === originalSyncTime)).toBe(
        true,
      )
    } finally {
      writes.mockRestore()
    }
    expect(await accountRefresh.refreshAllAccounts(true)).toMatchObject({
      success: ids.length,
      failed: 0,
      refreshedCount: ids.length,
    })
  },
)

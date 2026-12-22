// Install shared mocks before loading scheduler dependencies.
import "~~/tests/services/autoCheckin/schedulerTestHarness"

import { beforeEach, describe, expect, it, vi } from "vitest"

import { accountCheckinRunWorkflow } from "~/services/checkin/autoCheckin/execution/runAccountWorkflow"
import { usageHistoryScheduler } from "~/services/history/usageHistory/scheduler"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import {
  createDeferred,
  mockedAccountStorage,
} from "~~/tests/services/autoCheckin/schedulerTestHarness"
import { type accountStorageTestSurface as accountStorage } from "~~/tests/test-utils/accountStorageTestSurface"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

vi.mock("~/services/history/usageHistory/scheduler", () => ({
  usageHistoryScheduler: {
    runAfterRefreshSync: vi.fn(),
  },
}))

const success = (accountId: string) => ({
  result: {
    accountId,
    accountName: accountId,
    timestamp: 1,
    status: "success" as const,
  },
  matchesRefreshAccount: () => true,
})

describe("execution/postRunRefresh", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("limits simultaneous refreshes after deduplicating successful check-ins", async () => {
    const ids = Array.from({ length: 40 }, (_, i) => String(i))
    let active = 0
    let peak = 0
    mockedAccountStorage.refreshAccount.mockImplementation(async () => {
      peak = Math.max(peak, ++active)
      await Promise.resolve()
      active--
      return null
    })
    await accountCheckinRunWorkflow.refreshAccountsAfterSuccessfulCheckins({
      outcomes: [...ids, ...ids].map(success),
    })
    expect(peak).toBe(32)
    expect(mockedAccountStorage.refreshAccount).toHaveBeenCalledTimes(
      ids.length,
    )
  })

  it("dispatches post-checkin refreshes concurrently with best-effort isolation", async () => {
    type ObservableRefreshResult = Pick<
      NonNullable<Awaited<ReturnType<typeof accountStorage.refreshAccount>>>,
      "refreshed"
    > | null
    const deferredRefreshes = Array.from({ length: 4 }, () =>
      createDeferred<ObservableRefreshResult>(),
    )
    let refreshIndex = 0
    mockedAccountStorage.refreshAccount.mockImplementation(
      () => atIndex(deferredRefreshes, refreshIndex++).promise,
    )

    const refreshPromise =
      accountCheckinRunWorkflow.refreshAccountsAfterSuccessfulCheckins({
        outcomes: ["a", "a", " ", "b", "c", "d"].map(success),
        force: false,
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
      })

    await vi.waitFor(() => {
      expect(mockedAccountStorage.refreshAccount).toHaveBeenCalledTimes(4)
    })

    expect(mockedAccountStorage.refreshAccount).toHaveBeenNthCalledWith(
      1,
      "a",
      false,
      {
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
        matchesBatchAccount: expect.any(Function),
      },
    )
    expect(mockedAccountStorage.refreshAccount).toHaveBeenNthCalledWith(
      2,
      "b",
      false,
      {
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
        matchesBatchAccount: expect.any(Function),
      },
    )
    expect(mockedAccountStorage.refreshAccount).toHaveBeenNthCalledWith(
      3,
      "c",
      false,
      {
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
        matchesBatchAccount: expect.any(Function),
      },
    )
    expect(mockedAccountStorage.refreshAccount).toHaveBeenNthCalledWith(
      4,
      "d",
      false,
      {
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
        matchesBatchAccount: expect.any(Function),
      },
    )

    atIndex(deferredRefreshes, 0).resolve({ refreshed: true })
    atIndex(deferredRefreshes, 1).resolve(null)
    atIndex(deferredRefreshes, 2).reject(new Error("refresh failed"))
    atIndex(deferredRefreshes, 3).resolve({ refreshed: false })

    await expect(refreshPromise).resolves.toBeUndefined()
    expect(usageHistoryScheduler.runAfterRefreshSync).not.toHaveBeenCalled()
  })

  it("defaults post-checkin refreshes to force=true when no force flag is provided", async () => {
    mockedAccountStorage.refreshAccount.mockResolvedValueOnce({
      refreshed: false,
    })

    await expect(
      accountCheckinRunWorkflow.refreshAccountsAfterSuccessfulCheckins({
        outcomes: ["account-1"].map(success),
      }),
    ).resolves.toBeUndefined()

    expect(mockedAccountStorage.refreshAccount).toHaveBeenCalledWith(
      "account-1",
      true,
      { matchesBatchAccount: expect.any(Function) },
    )
  })

  it("returns early when there are no valid accounts to refresh", async () => {
    await expect(
      accountCheckinRunWorkflow.refreshAccountsAfterSuccessfulCheckins({
        outcomes: ["", "   "].map(success),
      }),
    ).resolves.toBeUndefined()

    expect(mockedAccountStorage.refreshAccount).not.toHaveBeenCalled()
  })
})

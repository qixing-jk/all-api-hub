import { act, waitFor } from "@testing-library/react"
import type { TFunction } from "i18next"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { RuntimeMessageTypes } from "~/constants/runtimeActions"
import { SITE_TYPES } from "~/constants/siteType"
import { useRepairMissingKeysJob } from "~/features/KeyManagement/repair/useRepairMissingKeysJob"
import enKeyManagement from "~/locales/en/keyManagement.json"
import zhKeyManagement from "~/locales/zh-CN/keyManagement.json"
import {
  AccountKeyRepairMessageTypes,
  sendAccountKeyRepairMessage,
} from "~/services/accounts/accountKeyAutoProvisioning/messaging"
import {
  trackProductAnalyticsActionCompleted,
  trackProductAnalyticsActionStarted,
} from "~/services/productAnalytics/actions"
import {
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_STATUS_KINDS,
} from "~/services/productAnalytics/contracts"
import type { DisplaySiteData } from "~/types"
import { AuthTypeEnum, SiteHealthStatus } from "~/types"
import type { AccountKeyRepairProgress } from "~/types/accountKeyAutoProvisioning"
import {
  ACCOUNT_KEY_REPAIR_JOB_STATES,
  ACCOUNT_KEY_REPAIR_PROGRESS_SCHEMA_VERSION,
} from "~/types/accountKeyAutoProvisioning"
import { onRuntimeMessage } from "~/utils/browser/runtimeMessages"
import { buildCompleteTodayStatsAvailability } from "~~/tests/test-utils/accountTodayStats"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { createResourceTestI18n, testI18n } from "~~/tests/test-utils/i18n"
import { renderHook } from "~~/tests/test-utils/render"

vi.mock("~/services/accounts/accountKeyAutoProvisioning/messaging", () => ({
  AccountKeyRepairMessageTypes: {
    Start: "accountKeyRepair:start",
    Cancel: "accountKeyRepair:cancel",
    GetProgress: "accountKeyRepair:getProgress",
    DeleteInvalidResources: "accountKeyRepair:deleteInvalidResources",
  },
  sendAccountKeyRepairMessage: vi.fn(),
}))

vi.mock("~/services/productAnalytics/actions", () => ({
  trackProductAnalyticsActionCompleted: vi.fn(),
  trackProductAnalyticsActionStarted: vi.fn(),
}))

vi.mock("~/utils/browser/runtimeMessages", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/utils/browser/runtimeMessages")>()),
  onRuntimeMessage: vi.fn(() => vi.fn()),
}))

const sendAccountKeyRepairMessageMock = vi.mocked(sendAccountKeyRepairMessage)
const trackProductAnalyticsActionCompletedMock = vi.mocked(
  trackProductAnalyticsActionCompleted,
)
const trackProductAnalyticsActionStartedMock = vi.mocked(
  trackProductAnalyticsActionStarted,
)

function buildAccount(
  overrides: Partial<DisplaySiteData> = {},
): DisplaySiteData {
  return {
    id: "account-1",
    name: "Account 1",
    username: "user@example.invalid",
    balance: { USD: 0, CNY: 0 },
    todayConsumption: { USD: 0, CNY: 0 },
    todayIncome: { USD: 0, CNY: 0 },
    todayTokens: { upload: 0, download: 0 },
    todayStatsAvailability: buildCompleteTodayStatsAvailability(),
    health: { status: SiteHealthStatus.Healthy },
    siteType: SITE_TYPES.NEW_API,
    baseUrl: "https://one.example.invalid",
    token: "token",
    userId: "user-1",
    authType: AuthTypeEnum.AccessToken,
    disabled: false,
    checkIn: buildCheckInConfig(),
    ...overrides,
  }
}

function buildProgress(
  overrides: Partial<AccountKeyRepairProgress> = {},
): AccountKeyRepairProgress {
  return {
    schemaVersion: ACCOUNT_KEY_REPAIR_PROGRESS_SCHEMA_VERSION,
    jobId: "job-1",
    state: ACCOUNT_KEY_REPAIR_JOB_STATES.Running,
    totals: {
      enabledAccounts: 2,
      eligibleAccounts: 2,
      processedAccounts: 1,
    },
    summary: {
      complete: 1,
      partial: 0,
      blocked: 0,
      skipped: 0,
      failed: 0,
      requirements: 1,
      coveredRequirements: 1,
      createdRequirements: 0,
      blockedRequirements: 0,
      rejectedRequirements: 0,
      uncertainRequirements: 0,
      invalidResources: 0,
      renameApplied: 0,
      renameRejected: 0,
      renameUncertain: 0,
      deleteApplied: 0,
      deleteRejected: 0,
      deleteUncertain: 0,
    },
    results: [],
    ...overrides,
  }
}

const languageI18n = await createResourceTestI18n({
  en: { keyManagement: enKeyManagement },
  "zh-CN": { keyManagement: zhKeyManagement },
})

describe("useRepairMissingKeysJob", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("sends the chosen account ids to the background and prevents an empty selection from starting", async () => {
    sendAccountKeyRepairMessageMock.mockResolvedValue({
      success: true,
      data: buildProgress(),
    })
    const { result, rerender } = renderHook(
      ({ accountIds }) =>
        useRepairMissingKeysJob({
          accounts: [buildAccount()],
          accountIds,
          isOpen: true,
          startOnOpen: false,
          t: testI18n.t,
        }),
      { initialProps: { accountIds: ["account-1"] } },
    )
    await waitFor(() => expect(result.current?.progress).toBeTruthy())
    await act(async () => result.current.handleStartAudit())
    expect(sendAccountKeyRepairMessageMock).toHaveBeenCalledWith(
      AccountKeyRepairMessageTypes.Start,
      { renameAutoTemplateTokens: true, accountIds: ["account-1"] },
    )
    await act(async () =>
      result.current.handleStartAudit(["account-1"], "old-job"),
    )
    expect(sendAccountKeyRepairMessageMock).toHaveBeenCalledWith(
      AccountKeyRepairMessageTypes.Start,
      {
        renameAutoTemplateTokens: true,
        accountIds: ["account-1"],
        sourceJobId: "old-job",
      },
    )
    await act(async () =>
      result.current.handleStartAudit(
        ["account-1"],
        undefined,
        "interrupted-job",
      ),
    )
    expect(sendAccountKeyRepairMessageMock).toHaveBeenCalledWith(
      AccountKeyRepairMessageTypes.Start,
      {
        renameAutoTemplateTokens: true,
        accountIds: ["account-1"],
        replaceInterruptedJobId: "interrupted-job",
      },
    )
    sendAccountKeyRepairMessageMock.mockClear()
    rerender({ accountIds: [] })
    await act(async () => result.current.handleStartAudit())
    expect(sendAccountKeyRepairMessageMock).not.toHaveBeenCalledWith(
      AccountKeyRepairMessageTypes.Start,
      expect.anything(),
    )
  })

  it.each(["rejected", "stale"])(
    "keeps previous progress after a %s recovery request",
    async (mode) => {
      const previous = buildProgress({
        state: ACCOUNT_KEY_REPAIR_JOB_STATES.Cancelled,
      })
      sendAccountKeyRepairMessageMock.mockResolvedValue({
        success: true,
        data: previous,
      })
      const { result } = renderHook(() =>
        useRepairMissingKeysJob({
          accounts: [buildAccount()],
          isOpen: true,
          startOnOpen: false,
          t: testI18n.t,
        }),
      )
      await waitFor(() => expect(result.current.progress).toEqual(previous))
      if (mode === "rejected")
        sendAccountKeyRepairMessageMock.mockRejectedValueOnce(
          new Error("offline"),
        )
      else
        sendAccountKeyRepairMessageMock.mockResolvedValueOnce({
          success: false,
          error: "stale_repair_selection",
        })
      await act(async () =>
        result.current.handleStartAudit(["account-1"], previous.jobId),
      )
      expect(result.current.progress).toEqual(previous)
      expect(result.current.error).toContain("startFailed")
    },
  )

  it("ignores a delayed older job without replacing the current job", async () => {
    const current = buildProgress({
      jobId: "new",
      startedAt: 30,
      updatedAt: 31,
    })
    sendAccountKeyRepairMessageMock.mockResolvedValue({
      success: true,
      data: current,
    })
    const { result } = renderHook(() =>
      useRepairMissingKeysJob({
        accounts: [buildAccount()],
        isOpen: true,
        startOnOpen: false,
        t: testI18n.t,
      }),
    )
    await waitFor(() => expect(result.current.progress).toEqual(current))
    act(() => {
      vi.mocked(onRuntimeMessage).mock.calls.at(-1)![0](
        {
          type: RuntimeMessageTypes.AccountKeyRepairProgress,
          payload: buildProgress({
            jobId: "old",
            startedAt: 10,
            updatedAt: 11,
            state: ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
          }),
        },
        {} as never,
        vi.fn(),
      )
    })
    expect(result.current.progress).toEqual(current)
  })

  it("does not overlap a reopened dialog's initial read with polling", async () => {
    let finishRead!: (value: {
      success: true
      data: AccountKeyRepairProgress
    }) => void
    const running = buildProgress()
    sendAccountKeyRepairMessageMock
      .mockResolvedValueOnce({ success: true, data: running })
      .mockImplementation(
        () =>
          new Promise((resolve) => {
            finishRead = resolve
          }),
      )
    const { result, rerender, unmount } = renderHook(
      ({ isOpen }) =>
        useRepairMissingKeysJob({
          accounts: [buildAccount()],
          isOpen,
          startOnOpen: false,
          t: testI18n.t,
        }),
      { initialProps: { isOpen: true } },
    )
    await waitFor(() => expect(result.current.progress).toEqual(running))
    rerender({ isOpen: false })
    vi.useFakeTimers()
    try {
      await act(async () => {
        rerender({ isOpen: true })
      })
      await act(async () => {
        await vi.advanceTimersByTimeAsync(6000)
      })
      expect(sendAccountKeyRepairMessageMock).toHaveBeenCalledTimes(2)
      await act(async () => {
        finishRead({ success: true, data: running })
      })
    } finally {
      unmount()
      vi.useRealTimers()
    }
  })

  it("preserves local changes when an equal-version snapshot is delivered again", async () => {
    const progress = buildProgress({
      updatedAt: 20,
      state: ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
    })
    sendAccountKeyRepairMessageMock.mockResolvedValue({
      success: true,
      data: progress,
    })
    const { result } = renderHook(() =>
      useRepairMissingKeysJob({
        accounts: [buildAccount()],
        isOpen: true,
        startOnOpen: false,
        t: testI18n.t,
      }),
    )
    await waitFor(() => expect(result.current.progress).toEqual(progress))
    act(() => {
      result.current.setProgress(
        (current) =>
          current && {
            ...current,
            summary: { ...current.summary, deleteApplied: 1 },
          },
      )
    })
    act(() => {
      result.current.setProgress(progress)
    })
    expect(result.current.progress?.summary.deleteApplied).toBe(1)
  })

  it.each([
    AccountKeyRepairMessageTypes.GetProgress,
    AccountKeyRepairMessageTypes.Start,
  ])(
    "keeps completion received before the %s response",
    async (messageType) => {
      let resolveLoad!: (value: {
        success: true
        data: AccountKeyRepairProgress
      }) => void
      sendAccountKeyRepairMessageMock.mockImplementation((type) =>
        type === messageType
          ? new Promise((resolve) => {
              resolveLoad = resolve
            })
          : Promise.resolve({ success: true, data: buildProgress() }),
      )
      const { result } = renderHook(() =>
        useRepairMissingKeysJob({
          accounts: [buildAccount()],
          isOpen: true,
          startOnOpen: messageType === AccountKeyRepairMessageTypes.Start,
          t: testI18n.t,
        }),
      )
      const completed = buildProgress({
        state: ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
        updatedAt: 20,
      })
      await waitFor(() => expect(onRuntimeMessage).toHaveBeenCalled())
      await act(async () => {
        const listener = vi.mocked(onRuntimeMessage).mock.calls.at(-1)![0]
        listener(
          {
            type: RuntimeMessageTypes.AccountKeyRepairProgress,
            payload: completed,
          },
          {} as never,
          vi.fn(),
        )
      })
      await act(async () => {
        resolveLoad({ success: true, data: buildProgress({ updatedAt: 10 }) })
      })
      expect(result.current.progress).toEqual(completed)
      if (messageType === AccountKeyRepairMessageTypes.Start) {
        expect(trackProductAnalyticsActionCompletedMock).toHaveBeenCalledTimes(
          1,
        )
      }
    },
  )

  it("reports the original job once if it finishes while the dialog is closed", async () => {
    const running = buildProgress({ jobId: "active", updatedAt: 10 })
    const terminal = buildProgress({
      ...running,
      state: ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
      updatedAt: 20,
    })
    sendAccountKeyRepairMessageMock.mockResolvedValue({
      success: true,
      data: running,
    })
    const { result, rerender } = renderHook(
      ({ isOpen }) =>
        useRepairMissingKeysJob({
          accounts: [buildAccount()],
          isOpen,
          startOnOpen: false,
          t: testI18n.t,
        }),
      { initialProps: { isOpen: true } },
    )
    await waitFor(() => expect(result.current.progress).toEqual(running))
    await act(async () => {
      await result.current.handleStartAudit()
    })
    rerender({ isOpen: false })
    sendAccountKeyRepairMessageMock.mockResolvedValue({
      success: true,
      data: terminal,
    })
    rerender({ isOpen: true })
    await waitFor(() => expect(result.current.progress).toEqual(terminal))
    expect(trackProductAnalyticsActionCompletedMock).toHaveBeenCalledOnce()
    rerender({ isOpen: false })
    const newer = { ...terminal, updatedAt: 30 }
    sendAccountKeyRepairMessageMock.mockResolvedValue({
      success: true,
      data: newer,
    })
    rerender({ isOpen: true })
    await waitFor(() => expect(result.current.progress).toEqual(newer))
    expect(trackProductAnalyticsActionCompletedMock).toHaveBeenCalledOnce()
  })

  it.each(["start", "reopen"])(
    "accepts the current job after clock rollback on %s and ignores the old job afterwards",
    async (source) => {
      const previous = buildProgress({
        jobId: "previous",
        startedAt: 1000,
        updatedAt: 1001,
        state: ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
      })
      sendAccountKeyRepairMessageMock.mockResolvedValueOnce({
        success: true,
        data: previous,
      })
      const { result, rerender } = renderHook(
        ({ isOpen }) =>
          useRepairMissingKeysJob({
            accounts: [buildAccount()],
            isOpen,
            startOnOpen: false,
            t: testI18n.t,
          }),
        { initialProps: { isOpen: true } },
      )
      await waitFor(() => expect(result.current.progress).toEqual(previous))
      const clock = vi.spyOn(Date, "now").mockReturnValue(500)
      try {
        const next = buildProgress({
          jobId: "next",
          startedAt: Date.now(),
          updatedAt: Date.now(),
        })
        sendAccountKeyRepairMessageMock.mockResolvedValue({
          success: true,
          data: next,
        })
        if (source === "start") {
          await act(async () => {
            await result.current.handleStartAudit()
          })
        } else {
          rerender({ isOpen: false })
          await act(async () => {
            rerender({ isOpen: true })
          })
        }
        expect(result.current.progress).toEqual(next)
        act(() => {
          result.current.setProgress(previous)
        })
        expect(result.current.progress).toEqual(next)
        const completed = {
          ...next,
          updatedAt: 501,
          state: ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
        }
        act(() => {
          result.current.setProgress(completed)
        })
        expect(result.current.progress).toEqual(completed)
      } finally {
        clock.mockRestore()
      }
    },
  )

  it("does not overlap progress queries or apply their results after closing", async () => {
    let resolvePoll!: (value: {
      success: true
      data: AccountKeyRepairProgress
    }) => void
    const running = buildProgress()
    sendAccountKeyRepairMessageMock
      .mockResolvedValueOnce({ success: true, data: running })
      .mockImplementation(
        () =>
          new Promise((resolve) => {
            resolvePoll = resolve
          }),
      )
    const { result, rerender, unmount } = renderHook(
      ({ isOpen }) =>
        useRepairMissingKeysJob({
          accounts: [buildAccount()],
          isOpen,
          startOnOpen: false,
          t: testI18n.t,
        }),
      { initialProps: { isOpen: false } },
    )
    await waitFor(() => expect(result.current).toBeTruthy())
    vi.useFakeTimers()
    try {
      await act(async () => {
        rerender({ isOpen: true })
      })
      await act(async () => {
        await vi.advanceTimersByTimeAsync(12000)
      })
      expect(sendAccountKeyRepairMessageMock).toHaveBeenCalledTimes(2)
      rerender({ isOpen: false })
      await act(async () => {
        resolvePoll({
          success: true,
          data: buildProgress({
            state: ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
          }),
        })
        await vi.advanceTimersByTimeAsync(12000)
      })
      expect(result.current.progress).toEqual(running)
      expect(sendAccountKeyRepairMessageMock).toHaveBeenCalledTimes(2)
    } finally {
      unmount()
      vi.useRealTimers()
    }
  })

  it.each(["rejected", "unsuccessful"])(
    "recovers from a %s progress query without losing the current result",
    async (failureKind) => {
      const running = buildProgress()
      sendAccountKeyRepairMessageMock.mockResolvedValueOnce({
        success: true,
        data: running,
      })
      if (failureKind === "rejected") {
        sendAccountKeyRepairMessageMock.mockRejectedValueOnce(
          new Error("read failed"),
        )
      } else {
        sendAccountKeyRepairMessageMock.mockResolvedValueOnce({
          success: false,
          error: "read failed",
        })
      }
      sendAccountKeyRepairMessageMock.mockResolvedValue({
        success: true,
        data: running,
      })
      const { result, rerender, unmount } = renderHook(
        ({ isOpen }) =>
          useRepairMissingKeysJob({
            accounts: [buildAccount()],
            isOpen,
            startOnOpen: false,
            t: testI18n.t,
          }),
        { initialProps: { isOpen: false } },
      )
      await waitFor(() => expect(result.current).toBeTruthy())
      vi.useFakeTimers()
      try {
        await act(async () => {
          rerender({ isOpen: true })
        })
        await act(async () => {
          await vi.advanceTimersByTimeAsync(3000)
        })
        expect(result.current.error).toBe(
          testI18n.t("keyManagement:repairMissingKeys.messages.loadFailed"),
        )
        expect(result.current.progress).toEqual(running)
        await act(async () => {
          await vi.advanceTimersByTimeAsync(3000)
        })
        expect(result.current.error).toBe("")
        expect(result.current.progress).toEqual(running)
      } finally {
        unmount()
        vi.useRealTimers()
      }
    },
  )

  it("recovers completion when the runtime notification is missed", async () => {
    const running = buildProgress()
    const completed = buildProgress({
      state: ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
    })
    sendAccountKeyRepairMessageMock
      .mockResolvedValueOnce({ success: true, data: running })
      .mockResolvedValue({ success: true, data: completed })
    const { result, unmount, rerender } = renderHook(
      ({ isOpen }) =>
        useRepairMissingKeysJob({
          accounts: [buildAccount()],
          isOpen,
          startOnOpen: false,
          t: testI18n.t,
        }),
      { initialProps: { isOpen: false } },
    )
    await waitFor(() => expect(result.current).toBeTruthy())
    vi.useFakeTimers()
    try {
      await act(async () => {
        rerender({ isOpen: true })
      })
      expect(result.current.progress).toEqual(running)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000)
      })
      expect(result.current.progress).toEqual(completed)
      const calls = sendAccountKeyRepairMessageMock.mock.calls.length
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10000)
      })
      expect(sendAccountKeyRepairMessageMock).toHaveBeenCalledTimes(calls)
    } finally {
      unmount()
      vi.useRealTimers()
    }
  })

  it("retranslates cancellation failure while preserving progress without reading it again", async () => {
    const progress = buildProgress()
    sendAccountKeyRepairMessageMock.mockImplementation(async (type) =>
      type === AccountKeyRepairMessageTypes.GetProgress
        ? { success: true, data: progress }
        : { success: false, error: "cancel failed" },
    )
    const options = {
      accounts: [buildAccount()],
      isOpen: true,
      startOnOpen: false,
    }
    const { result, rerender } = renderHook(
      ({ t }: { t: TFunction }) => useRepairMissingKeysJob({ ...options, t }),
      { initialProps: { t: languageI18n.getFixedT("en") } },
    )
    await waitFor(() => expect(result.current.progress).toEqual(progress))
    await act(async () => result.current.handleCancelAudit())
    rerender({ t: languageI18n.getFixedT("zh-CN") })
    expect(result.current.error).toBe(
      languageI18n.getFixedT("zh-CN")(
        "keyManagement:repairMissingKeys.messages.cancelFailed",
      ),
    )
    expect(result.current.progress).toEqual(progress)
    expect(sendAccountKeyRepairMessageMock).toHaveBeenCalledTimes(2)
  })

  it("shows the load failure message when progress loading returns an unsuccessful response", async () => {
    sendAccountKeyRepairMessageMock.mockResolvedValue({
      success: false,
      error: "load failed",
    })

    const { result } = renderHook(() =>
      useRepairMissingKeysJob({
        accounts: [buildAccount()],
        isOpen: true,
        startOnOpen: false,
        t: testI18n.t,
      }),
    )

    await waitFor(() => {
      expect(result.current.error).toBe(
        "keyManagement:repairMissingKeys.messages.loadFailed",
      )
    })
    expect(sendAccountKeyRepairMessageMock).toHaveBeenCalledWith(
      AccountKeyRepairMessageTypes.GetProgress,
    )
  })

  it("loads existing progress successfully when opened", async () => {
    const progress = buildProgress({
      jobId: "existing-job",
      totals: {
        enabledAccounts: 3,
        eligibleAccounts: 2,
        processedAccounts: 2,
      },
    })
    sendAccountKeyRepairMessageMock.mockResolvedValue({
      success: true,
      data: progress,
    })

    const { result } = renderHook(() =>
      useRepairMissingKeysJob({
        accounts: [buildAccount()],
        isOpen: true,
        startOnOpen: false,
        t: testI18n.t,
      }),
    )

    await waitFor(() => {
      expect(result.current.progress).toEqual(progress)
    })
    expect(result.current.error).toBe("")
    expect(sendAccountKeyRepairMessageMock).toHaveBeenCalledWith(
      AccountKeyRepairMessageTypes.GetProgress,
    )
  })

  it("ignores a rejected read after the dialog closes", async () => {
    let fail!: () => void
    sendAccountKeyRepairMessageMock.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          fail = () => reject(new Error("late failure"))
        }),
    )
    const { result, rerender } = renderHook(
      ({ isOpen }) =>
        useRepairMissingKeysJob({
          accounts: [buildAccount()],
          isOpen,
          startOnOpen: false,
          t: testI18n.t,
        }),
      { initialProps: { isOpen: true } },
    )
    await waitFor(() => expect(fail).toBeTypeOf("function"))
    rerender({ isOpen: false })
    await act(async () => fail())
    expect(result.current.error).toBeFalsy()
  })

  it("shows the load failure message when progress loading rejects", async () => {
    sendAccountKeyRepairMessageMock.mockRejectedValue(new Error("network down"))

    const { result } = renderHook(() =>
      useRepairMissingKeysJob({
        accounts: [buildAccount()],
        isOpen: true,
        startOnOpen: false,
        t: testI18n.t,
      }),
    )

    await waitFor(() => {
      expect(result.current.error).toBe(
        "keyManagement:repairMissingKeys.messages.loadFailed",
      )
    })
  })

  it("auto-starts on open and tracks failed terminal progress with warning status", async () => {
    sendAccountKeyRepairMessageMock.mockImplementation(async (type) => {
      if (type === AccountKeyRepairMessageTypes.Start) {
        return {
          success: true,
          data: buildProgress({ jobId: "started-job" }),
        }
      }

      return {
        success: true,
        data: buildProgress({ jobId: "existing-job" }),
      }
    })

    const { result } = renderHook(() =>
      useRepairMissingKeysJob({
        accounts: [buildAccount()],
        isOpen: true,
        startOnOpen: true,
        t: testI18n.t,
      }),
    )

    await waitFor(() => {
      expect(trackProductAnalyticsActionStartedMock).toHaveBeenCalledTimes(1)
    })
    await waitFor(() => {
      expect(result.current.progress?.jobId).toBe("started-job")
    })

    act(() => {
      result.current.setProgress(
        buildProgress({
          jobId: "started-job",
          state: ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
          totals: {
            enabledAccounts: 3,
            eligibleAccounts: 3,
            processedAccounts: 3,
          },
          summary: {
            ...buildProgress().summary,
            complete: 2,
            failed: 1,
          },
        }),
      )
    })

    await waitFor(() => {
      expect(trackProductAnalyticsActionCompletedMock).toHaveBeenCalledWith(
        expect.objectContaining({
          result: PRODUCT_ANALYTICS_RESULTS.Failure,
          insights: expect.objectContaining({
            itemCount: 3,
            selectedCount: 3,
            successCount: 2,
            failureCount: 1,
            statusKind: PRODUCT_ANALYTICS_STATUS_KINDS.Warning,
          }),
        }),
      )
    })
  })

  it("does not auto-start again when start options change while the dialog stays open", async () => {
    sendAccountKeyRepairMessageMock.mockImplementation((type) => {
      if (type === AccountKeyRepairMessageTypes.Start) {
        return Promise.resolve({
          success: true,
          data: buildProgress({ jobId: "started-job" }),
        })
      }

      return Promise.resolve({
        success: true,
        data: buildProgress({ jobId: "existing-job" }),
      })
    })

    const { rerender } = renderHook(
      ({ renameAutoTemplateTokens }) =>
        useRepairMissingKeysJob({
          accounts: [buildAccount()],
          isOpen: true,
          startOnOpen: true,
          renameAutoTemplateTokens,
          t: testI18n.t,
        }),
      {
        initialProps: {
          renameAutoTemplateTokens: true,
        },
      },
    )

    await waitFor(() => {
      expect(sendAccountKeyRepairMessageMock).toHaveBeenCalledWith(
        AccountKeyRepairMessageTypes.Start,
        {
          renameAutoTemplateTokens: true,
        },
      )
    })

    rerender({ renameAutoTemplateTokens: false })

    await waitFor(() => {
      expect(
        sendAccountKeyRepairMessageMock.mock.calls.filter(
          ([type]) => type === AccountKeyRepairMessageTypes.Start,
        ),
      ).toHaveLength(1)
    })
  })

  it("tracks an unsuccessful start after close without showing an error in the hidden dialog", async () => {
    const gate = createDeferred<void>()
    const previous = buildProgress({
      state: ACCOUNT_KEY_REPAIR_JOB_STATES.Completed,
    })
    sendAccountKeyRepairMessageMock.mockImplementation(async (type) => {
      if (type === AccountKeyRepairMessageTypes.Start) {
        await gate.promise
        return { success: false, error: "repair_interrupted" }
      }
      return { success: true, data: previous }
    })
    const { result, rerender } = renderHook(
      ({ isOpen }) =>
        useRepairMissingKeysJob({
          accounts: [buildAccount()],
          isOpen,
          startOnOpen: false,
          t: testI18n.t,
        }),
      { initialProps: { isOpen: true } },
    )
    await waitFor(() => expect(result.current.progress).toEqual(previous))
    let pending!: Promise<void>
    act(() => {
      pending = result.current.handleStartAudit()
    })
    rerender({ isOpen: false })
    await act(async () => {
      gate.resolve()
      await pending
    })
    expect(result.current.error).toBe("")
    expect(result.current.progress).toEqual(previous)
    expect(trackProductAnalyticsActionStartedMock).not.toHaveBeenCalled()
    expect(
      trackProductAnalyticsActionCompletedMock,
    ).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ result: PRODUCT_ANALYTICS_RESULTS.Failure }),
    )
  })

  it("ignores duplicate start requests while a start is already in flight", async () => {
    let resolveStart:
      | ((value: { success: true; data: AccountKeyRepairProgress }) => void)
      | undefined

    sendAccountKeyRepairMessageMock.mockImplementation((type) => {
      if (type === AccountKeyRepairMessageTypes.Start) {
        return new Promise((resolve) => {
          resolveStart = resolve
        })
      }

      return Promise.resolve({
        success: true,
        data: buildProgress(),
      })
    })

    const { result } = renderHook(() =>
      useRepairMissingKeysJob({
        accounts: [buildAccount()],
        isOpen: false,
        startOnOpen: false,
        t: testI18n.t,
      }),
    )

    await waitFor(() => {
      expect(result.current?.handleStartAudit).toBeTypeOf("function")
    })

    await act(async () => {
      const firstStart = result.current.handleStartAudit()
      const secondStart = result.current.handleStartAudit()

      resolveStart?.({
        success: true,
        data: buildProgress({ jobId: "started-once" }),
      })

      await Promise.all([firstStart, secondStart])
    })

    expect(sendAccountKeyRepairMessageMock).toHaveBeenCalledTimes(1)
    expect(sendAccountKeyRepairMessageMock.mock.calls[0]?.[0]).toBe(
      AccountKeyRepairMessageTypes.Start,
    )
  })

  it("sends the auto-template rename preference when starting repair", async () => {
    sendAccountKeyRepairMessageMock.mockImplementation((type) => {
      if (type === AccountKeyRepairMessageTypes.Start) {
        return Promise.resolve({
          success: true,
          data: buildProgress({ jobId: "started-with-options" }),
        })
      }

      return Promise.resolve({
        success: true,
        data: buildProgress(),
      })
    })

    const { result } = renderHook(() =>
      useRepairMissingKeysJob({
        accounts: [buildAccount()],
        isOpen: false,
        startOnOpen: false,
        renameAutoTemplateTokens: false,
        t: testI18n.t,
      }),
    )

    await waitFor(() => {
      expect(result.current?.handleStartAudit).toBeTypeOf("function")
    })

    await act(async () => {
      await result.current.handleStartAudit()
    })

    expect(sendAccountKeyRepairMessageMock).toHaveBeenCalledWith(
      AccountKeyRepairMessageTypes.Start,
      {
        renameAutoTemplateTokens: false,
      },
    )
  })

  it("reports a deferred cancellation once after closing without updating the hidden dialog", async () => {
    const running = buildProgress({ jobId: "cancel-after-close" })
    const cancelled = buildProgress({
      ...running,
      state: ACCOUNT_KEY_REPAIR_JOB_STATES.Cancelled,
      finishedAt: 123,
    })
    const gate = createDeferred<void>()
    let snapshot = running
    sendAccountKeyRepairMessageMock.mockImplementation(async (type) => {
      if (type === AccountKeyRepairMessageTypes.Cancel) {
        await gate.promise
        snapshot = cancelled
      }
      return { success: true, data: snapshot }
    })
    const { result, rerender } = renderHook(
      ({ isOpen }) =>
        useRepairMissingKeysJob({
          accounts: [buildAccount()],
          isOpen,
          startOnOpen: false,
          t: testI18n.t,
        }),
      { initialProps: { isOpen: true } },
    )
    await waitFor(() => expect(result.current.progress).toEqual(running))
    let pending!: Promise<void>
    act(() => {
      pending = result.current.handleCancelAudit()
    })
    rerender({ isOpen: false })
    await act(async () => {
      gate.resolve()
      await pending
    })
    expect(result.current.progress).toEqual(running)
    expect(
      trackProductAnalyticsActionCompletedMock,
    ).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ result: PRODUCT_ANALYTICS_RESULTS.Cancelled }),
    )
    rerender({ isOpen: true })
    await waitFor(() => expect(result.current.progress).toEqual(cancelled))
    expect(trackProductAnalyticsActionCompletedMock).toHaveBeenCalledOnce()
  })

  it("sends a cancel request and stores the cancelled progress", async () => {
    const runningProgress = buildProgress({ jobId: "running-job" })
    const cancelledProgress = buildProgress({
      jobId: "running-job",
      state: ACCOUNT_KEY_REPAIR_JOB_STATES.Cancelled,
      finishedAt: 123,
    })
    sendAccountKeyRepairMessageMock.mockImplementation(async (type) => {
      if (type === AccountKeyRepairMessageTypes.Cancel) {
        return {
          success: true,
          data: cancelledProgress,
        }
      }

      return {
        success: true,
        data: runningProgress,
      }
    })

    const { result } = renderHook(() =>
      useRepairMissingKeysJob({
        accounts: [buildAccount()],
        isOpen: true,
        startOnOpen: false,
        t: testI18n.t,
      }),
    )

    await waitFor(() => {
      expect(result.current.progress).toEqual(runningProgress)
    })

    // The admitted job is also observed by the terminal progress effect.
    await act(async () => {
      await result.current.handleStartAudit()
    })
    await act(async () => {
      await result.current.handleCancelAudit()
    })

    expect(sendAccountKeyRepairMessageMock).toHaveBeenCalledWith(
      AccountKeyRepairMessageTypes.Cancel,
    )
    expect(result.current.progress).toEqual(cancelledProgress)
    expect(result.current.error).toBe("")
    expect(
      trackProductAnalyticsActionCompletedMock,
    ).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        result: PRODUCT_ANALYTICS_RESULTS.Cancelled,
        insights: expect.objectContaining({
          itemCount: 2,
          selectedCount: 1,
          successCount: 1,
          failureCount: 0,
          statusKind: PRODUCT_ANALYTICS_STATUS_KINDS.Healthy,
        }),
      }),
    )
  })

  it.each([
    [ACCOUNT_KEY_REPAIR_JOB_STATES.Completed, false],
    [ACCOUNT_KEY_REPAIR_JOB_STATES.Cancelled, false],
    [ACCOUNT_KEY_REPAIR_JOB_STATES.Completed, true],
    [ACCOUNT_KEY_REPAIR_JOB_STATES.Failed, true],
  ] as const)(
    "tracks only new terminal records returned by cancel before start settles (%s, admitted %s)",
    async (state, admitted) => {
      const previous = buildProgress({
        jobId: "prior",
        state,
      })
      const returned = admitted
        ? buildProgress({ jobId: "new", state })
        : previous
      let finish!: () => void
      sendAccountKeyRepairMessageMock.mockImplementation(async (type) => {
        if (type === AccountKeyRepairMessageTypes.Start) {
          await new Promise<void>((resolve) => {
            finish = resolve
          })
          if (!admitted)
            return { success: false, error: "repair_start_cancelled" }
        }
        return {
          success: true,
          data:
            type === AccountKeyRepairMessageTypes.GetProgress
              ? previous
              : returned,
        }
      })
      const { result } = renderHook(() =>
        useRepairMissingKeysJob({
          accounts: [buildAccount()],
          isOpen: true,
          startOnOpen: false,
          t: testI18n.t,
        }),
      )
      await waitFor(() => expect(result.current.progress).toEqual(previous))
      await act(async () => {
        const starting = result.current.handleStartAudit()
        await result.current.handleCancelAudit()
        finish()
        await starting
      })
      expect(result.current.progress).toEqual(returned)
      expect(trackProductAnalyticsActionStartedMock).not.toHaveBeenCalled()
      expect(trackProductAnalyticsActionCompletedMock).toHaveBeenCalledTimes(
        admitted ? 1 : 0,
      )
    },
  )

  it("keeps cancelled progress when an older start response settles after cancel", async () => {
    let resolveStart:
      | ((value: { success: true; data: AccountKeyRepairProgress }) => void)
      | undefined
    const runningProgress = buildProgress({ jobId: "running-job" })
    const startedProgress = buildProgress({ jobId: "started-job" })
    const cancelledProgress = buildProgress({
      jobId: "running-job",
      state: ACCOUNT_KEY_REPAIR_JOB_STATES.Cancelled,
      finishedAt: 123,
    })
    sendAccountKeyRepairMessageMock.mockImplementation((type) => {
      if (type === AccountKeyRepairMessageTypes.Start) {
        return new Promise((resolve) => {
          resolveStart = resolve
        })
      }

      if (type === AccountKeyRepairMessageTypes.Cancel) {
        return Promise.resolve({
          success: true,
          data: cancelledProgress,
        })
      }

      return Promise.resolve({
        success: true,
        data: runningProgress,
      })
    })

    const { result } = renderHook(() =>
      useRepairMissingKeysJob({
        accounts: [buildAccount()],
        isOpen: true,
        startOnOpen: false,
        t: testI18n.t,
      }),
    )

    await waitFor(() => {
      expect(result.current.progress).toEqual(runningProgress)
    })

    await act(async () => {
      const startPromise = result.current.handleStartAudit()
      await result.current.handleCancelAudit()

      resolveStart?.({
        success: true,
        data: startedProgress,
      })

      await startPromise
    })

    expect(result.current.progress).toEqual(cancelledProgress)
    expect(result.current.isStarting).toBe(false)
    expect(result.current.isCancelling).toBe(false)
  })

  it("shows the cancel failure message when cancelling returns an unsuccessful response", async () => {
    const runningProgress = buildProgress({ jobId: "running-job" })
    sendAccountKeyRepairMessageMock.mockImplementation((type) => {
      if (type === AccountKeyRepairMessageTypes.Cancel) {
        return Promise.resolve({
          success: false,
          error: "cancel failed",
        })
      }

      return Promise.resolve({
        success: true,
        data: runningProgress,
      })
    })

    const { result } = renderHook(() =>
      useRepairMissingKeysJob({
        accounts: [buildAccount()],
        isOpen: true,
        startOnOpen: false,
        t: testI18n.t,
      }),
    )

    await waitFor(() => {
      expect(result.current.progress).toEqual(runningProgress)
    })

    await act(async () => {
      await result.current.handleCancelAudit()
    })

    expect(result.current.error).toBe(
      "keyManagement:repairMissingKeys.messages.cancelFailed",
    )
    expect(result.current.isCancelling).toBe(false)
  })

  it("shows the cancel failure message when cancelling rejects", async () => {
    const runningProgress = buildProgress({ jobId: "running-job" })
    sendAccountKeyRepairMessageMock.mockImplementation((type) => {
      if (type === AccountKeyRepairMessageTypes.Cancel) {
        return Promise.reject(new Error("network down"))
      }

      return Promise.resolve({
        success: true,
        data: runningProgress,
      })
    })

    const { result } = renderHook(() =>
      useRepairMissingKeysJob({
        accounts: [buildAccount()],
        isOpen: true,
        startOnOpen: false,
        t: testI18n.t,
      }),
    )

    await waitFor(() => {
      expect(result.current.progress).toEqual(runningProgress)
    })

    await act(async () => {
      await result.current.handleCancelAudit()
    })

    expect(result.current.error).toBe(
      "keyManagement:repairMissingKeys.messages.cancelFailed",
    )
    expect(result.current.isCancelling).toBe(false)
  })

  it("deduplicates concurrent cancel requests", async () => {
    let resolveCancel:
      | ((value: { success: true; data: AccountKeyRepairProgress }) => void)
      | undefined
    const runningProgress = buildProgress({ jobId: "running-job" })
    const cancelledProgress = buildProgress({
      jobId: "running-job",
      state: ACCOUNT_KEY_REPAIR_JOB_STATES.Cancelled,
      finishedAt: 123,
    })
    sendAccountKeyRepairMessageMock.mockImplementation((type) => {
      if (type === AccountKeyRepairMessageTypes.Cancel) {
        return new Promise((resolve) => {
          resolveCancel = resolve
        })
      }

      return Promise.resolve({
        success: true,
        data: runningProgress,
      })
    })

    const { result } = renderHook(() =>
      useRepairMissingKeysJob({
        accounts: [buildAccount()],
        isOpen: true,
        startOnOpen: false,
        t: testI18n.t,
      }),
    )

    await waitFor(() => {
      expect(result.current.progress).toEqual(runningProgress)
    })

    await act(async () => {
      const firstCancel = result.current.handleCancelAudit()
      const secondCancel = result.current.handleCancelAudit()

      resolveCancel?.({
        success: true,
        data: cancelledProgress,
      })

      await Promise.all([firstCancel, secondCancel])
    })

    expect(sendAccountKeyRepairMessageMock).toHaveBeenCalledTimes(2)
    expect(sendAccountKeyRepairMessageMock).toHaveBeenCalledWith(
      AccountKeyRepairMessageTypes.GetProgress,
    )
    expect(sendAccountKeyRepairMessageMock).toHaveBeenCalledWith(
      AccountKeyRepairMessageTypes.Cancel,
    )
    expect(trackProductAnalyticsActionCompletedMock).toHaveBeenCalledTimes(1)
  })
})

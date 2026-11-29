import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"

import { RuntimeActionIds } from "~/constants/runtimeActions"
import AutoCheckin from "~/entrypoints/options/pages/AutoCheckin"
import toast from "~/lib/notify"
import { sendAutoCheckinMessage } from "~/services/checkin/autoCheckin/messaging"
import { AutoCheckinMessageTypes } from "~/services/runtimeMessaging/messageTypes"
import { CHECKIN_RESULT_STATUS } from "~/types/autoCheckin"
import { act, render, screen, waitFor } from "~~/tests/test-utils/render"

function createDeferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise
  })

  return { promise, resolve }
}

function createStatusResponse(accountId: string, accountName: string) {
  return {
    success: true as const,
    data: {
      perAccount: {
        [accountId]: {
          accountId,
          accountName,
          status: CHECKIN_RESULT_STATUS.SUCCESS,
          timestamp: 1700000000000,
          message: "ok",
        },
      },
    },
  }
}

vi.mock("~/lib/notify", () => ({
  default: {
    loading: vi.fn(),
    dismiss: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
  },
}))

vi.mock("~/services/checkin/autoCheckin/messaging", () => ({
  sendAutoCheckinMessage: vi.fn(),
}))

afterEach(() => {
  vi.restoreAllMocks()
})

describe("AutoCheckin status view refresh", () => {
  it("shows a manual execution error and refreshes without a completion event", async () => {
    const user = userEvent.setup()
    let runFailed = false
    vi.mocked(toast.error).mockClear()
    vi.mocked(toast.success).mockClear()
    vi.mocked(sendAutoCheckinMessage).mockImplementation(async (type) => {
      if (type === AutoCheckinMessageTypes.RunNow) {
        runFailed = true
        return {
          success: false,
          error: "Something went wrong. Try again later.",
        }
      }
      return createStatusResponse(
        "saved",
        runFailed ? "Refreshed account" : "Saved account",
      )
    })
    render(<AutoCheckin routeParams={{}} />)
    expect(await screen.findByText("Saved account")).toBeVisible()

    await user.click(
      await screen.findByRole("button", { name: /execution\.runNow/i }),
    )

    expect(toast.error).toHaveBeenCalledWith(
      "autoCheckin:messages.error.runFailed",
    )
    expect(toast.success).not.toHaveBeenCalled()
    expect(await screen.findByText("Refreshed account")).toBeVisible()
  })

  it.each([
    {
      successCount: 0,
      failedCount: 1,
      uncertainCount: 0,
      warningKey: "runCompletedWithFailures",
    },
    {
      successCount: 1,
      failedCount: 1,
      uncertainCount: 0,
      warningKey: "runCompletedWithFailures",
    },
    {
      successCount: 0,
      failedCount: 0,
      uncertainCount: 1,
      warningKey: "runCompletedPendingConfirmation",
    },
  ])(
    "warns when a batch has $failedCount failures and $uncertainCount uncertain results with $successCount successes",
    async ({ successCount, failedCount, uncertainCount, warningKey }) => {
      const executed = successCount + failedCount + uncertainCount
      const user = userEvent.setup()
      vi.mocked(toast.success).mockClear()
      vi.mocked(toast.warning).mockClear()
      vi.mocked(sendAutoCheckinMessage).mockImplementation(async (type) =>
        type === AutoCheckinMessageTypes.RunNow
          ? {
              success: true,
              summary: {
                totalEligible: executed,
                executed,
                successCount,
                failedCount,
                ...(uncertainCount > 0 ? { uncertainCount } : {}),
                skippedCount: 0,
                needsRetry: false,
              },
            }
          : createStatusResponse("saved", "Saved account"),
      )
      render(<AutoCheckin routeParams={{}} />)

      await user.click(
        await screen.findByRole("button", { name: /execution\.runNow/i }),
      )

      await waitFor(() =>
        expect(toast.warning).toHaveBeenCalledWith(
          `autoCheckin:messages.warning.${warningKey}`,
        ),
      )
      expect(toast.success).not.toHaveBeenCalled()
    },
  )

  it.each(["rejected", "thrown"])(
    "keeps the last accepted results visible and offers retry after a %s status load",
    async (failure) => {
      const user = userEvent.setup()
      let calls = 0
      vi.mocked(sendAutoCheckinMessage).mockImplementation(
        async (type: string) => {
          if (type !== "autoCheckin:getStatus") return { success: true }
          calls += 1
          if (calls === 2) {
            if (failure === "thrown")
              throw new Error("Unsupported stored award schema")
            return { success: false, error: "Unsupported stored award schema" }
          }
          return createStatusResponse(
            calls === 1 ? "saved" : "reloaded",
            calls === 1 ? "Saved account" : "Reloaded account",
          )
        },
      )
      render(<AutoCheckin routeParams={{}} />)
      expect(await screen.findByText("Saved account")).toBeVisible()
      await user.click(
        screen.getByRole("button", { name: "common:actions.refresh" }),
      )
      expect(
        await screen.findByText("autoCheckin:execution.statusLoadError"),
      ).toBeVisible()
      expect(screen.getByText("Saved account")).toBeVisible()
      await user.click(
        screen.getByRole("button", {
          name: "autoCheckin:execution.retryStatusLoad",
        }),
      )
      expect(await screen.findByText("Reloaded account")).toBeVisible()
      expect(
        screen.queryByText("autoCheckin:execution.statusLoadError"),
      ).not.toBeInTheDocument()
    },
  )

  it("reloads status when autoCheckin:runCompleted is received", async () => {
    const browserApi = await import("~/utils/browser/runtimeMessages")

    const sendAutoCheckinMessageSpy = vi
      .mocked(sendAutoCheckinMessage)
      .mockImplementation(async (type: string) => {
        if (type === "autoCheckin:getStatus") {
          return { success: true, data: { perAccount: {} } }
        }
        return { success: true }
      })

    let runtimeListener: ((message: any) => void) | null = null
    vi.spyOn(browserApi, "onRuntimeMessage").mockImplementation((listener) => {
      runtimeListener = listener as any
      return () => {}
    })

    render(<AutoCheckin routeParams={{}} />)

    await screen.findByRole("button", { name: /execution\.runNow/i })
    await waitFor(() => {
      expect(sendAutoCheckinMessageSpy).toHaveBeenCalledWith(
        "autoCheckin:getStatus",
      )
    })

    sendAutoCheckinMessageSpy.mockClear()
    expect(runtimeListener).toBeTypeOf("function")

    await act(async () => {
      runtimeListener!({
        action: RuntimeActionIds.AutoCheckinRunCompleted,
        runKind: "daily",
        updatedAccountIds: [],
        timestamp: Date.now(),
      })
    })

    await waitFor(() => {
      expect(sendAutoCheckinMessageSpy).toHaveBeenCalledWith(
        "autoCheckin:getStatus",
      )
    })
  })

  it("keeps overlapping loads locked, clears manual attribution independently, and ignores stale status", async () => {
    const user = userEvent.setup()
    const browserApi = await import("~/utils/browser/runtimeMessages")
    const manualStatus =
      createDeferred<ReturnType<typeof createStatusResponse>>()
    const staleRuntimeStatus =
      createDeferred<ReturnType<typeof createStatusResponse>>()
    const latestRuntimeStatus =
      createDeferred<ReturnType<typeof createStatusResponse>>()
    let getStatusCalls = 0

    vi.mocked(sendAutoCheckinMessage).mockImplementation(
      async (type: string) => {
        if (type !== "autoCheckin:getStatus") {
          return { success: true }
        }

        getStatusCalls += 1
        if (getStatusCalls === 1) {
          return createStatusResponse("initial", "Initial account")
        }
        if (getStatusCalls === 2) {
          return await manualStatus.promise
        }
        if (getStatusCalls === 3) {
          return await staleRuntimeStatus.promise
        }
        return await latestRuntimeStatus.promise
      },
    )

    let runtimeListener: ((message: any) => void) | null = null
    vi.spyOn(browserApi, "onRuntimeMessage").mockImplementation((listener) => {
      runtimeListener = listener as any
      return () => {}
    })

    render(<AutoCheckin routeParams={{}} />)

    await screen.findByText("Initial account")
    expect(runtimeListener).toBeTypeOf("function")

    await user.click(
      screen.getByRole("button", {
        name: "common:actions.refresh",
      }),
    )
    await waitFor(() => expect(getStatusCalls).toBe(2))

    const pendingManualRefreshButton = screen.getByRole("button", {
      name: "common:status.refreshing",
    })
    expect(pendingManualRefreshButton).toBeDisabled()
    expect(pendingManualRefreshButton).toHaveAttribute("aria-busy", "true")

    await act(async () => {
      runtimeListener!({
        action: RuntimeActionIds.AutoCheckinRunCompleted,
        runKind: "daily",
        updatedAccountIds: [],
        timestamp: Date.now(),
      })
    })
    await waitFor(() => expect(getStatusCalls).toBe(3))

    await act(async () => {
      manualStatus.resolve(
        createStatusResponse("manual", "Manual refresh account"),
      )
      await manualStatus.promise
    })

    await waitFor(() => {
      const aggregateLockedRefreshButton = screen.getByRole("button", {
        name: "common:actions.refresh",
      })
      expect(aggregateLockedRefreshButton).toBeDisabled()
      expect(aggregateLockedRefreshButton).not.toHaveAttribute("aria-busy")
    })

    await act(async () => {
      runtimeListener!({
        action: RuntimeActionIds.AutoCheckinRunCompleted,
        runKind: "daily",
        updatedAccountIds: [],
        timestamp: Date.now(),
      })
    })
    await waitFor(() => expect(getStatusCalls).toBe(4))

    await act(async () => {
      latestRuntimeStatus.resolve(
        createStatusResponse("latest", "Latest runtime account"),
      )
      await latestRuntimeStatus.promise
    })

    expect(await screen.findByText("Latest runtime account")).toBeVisible()
    expect(
      screen.getByRole("button", {
        name: "common:actions.refresh",
      }),
    ).toBeDisabled()

    await act(async () => {
      staleRuntimeStatus.resolve(
        createStatusResponse("stale", "Stale runtime account"),
      )
      await staleRuntimeStatus.promise
    })

    await waitFor(() => {
      const restoredRefreshButton = screen.getByRole("button", {
        name: "common:actions.refresh",
      })
      expect(restoredRefreshButton).toBeEnabled()
      expect(restoredRefreshButton).not.toHaveAttribute("aria-busy")
    })
    expect(screen.getByText("Latest runtime account")).toBeVisible()
    expect(screen.queryByText("Stale runtime account")).not.toBeInTheDocument()
  })
})

import { act, renderHook, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  useLatestProfileVerificationSummaries,
  useVerificationResultHistorySummaries,
} from "~/hooks/verification/useVerificationResultHistorySummaries"
import { API_TYPES } from "~/services/verification/aiApiVerification"
import {
  createProfileVerificationHistoryTarget,
  serializeVerificationHistoryTarget,
  type ApiVerificationHistorySummary,
  type ApiVerificationHistoryTarget,
} from "~/services/verification/verificationResultHistory"
import { requireHistoryTarget } from "~~/tests/test-utils/history"

const {
  getLatestProfileSummariesMock,
  getLatestSummariesMock,
  subscribeMock,
  unsubscribeMock,
  loggerErrorMock,
} = vi.hoisted(() => ({
  getLatestProfileSummariesMock: vi.fn(),
  getLatestSummariesMock: vi.fn(),
  subscribeMock: vi.fn(),
  unsubscribeMock: vi.fn(),
  loggerErrorMock: vi.fn(),
}))

vi.mock("~/services/verification/verificationResultHistory/storage", () => ({
  verificationResultHistoryStorage: {
    getLatestProfileSummaries: (...args: unknown[]) =>
      getLatestProfileSummariesMock(...args),
    getLatestSummaries: (...args: unknown[]) => getLatestSummariesMock(...args),
  },
  subscribeToVerificationResultHistoryChanges: (callback: () => void) => {
    subscribeMock(callback)
    return unsubscribeMock
  },
}))

vi.mock("~/utils/core/logger", () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: (...args: unknown[]) => loggerErrorMock(...args),
  }),
}))

/**
 * Create a deferred promise so reload timing can be controlled in tests.
 */
function createDeferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error?: unknown) => void
  const promise = new Promise<T>((nextResolve, nextReject) => {
    resolve = nextResolve
    reject = nextReject
  })

  return {
    promise,
    resolve,
    reject,
  }
}

/**
 * Build a minimal stored verification summary for hook tests.
 */
function buildSummary(
  target: ApiVerificationHistoryTarget,
  verifiedAt = 1,
): ApiVerificationHistorySummary {
  return {
    target,
    targetKey: serializeVerificationHistoryTarget(target),
    status: "pass",
    verifiedAt,
    apiType: API_TYPES.OPENAI_COMPATIBLE,
    probes: [
      {
        id: "models",
        status: "pass",
        latencyMs: 1,
        summary: `Stored summary ${verifiedAt}`,
      },
    ],
  }
}

describe("useVerificationResultHistorySummaries", () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  beforeEach(() => {
    getLatestProfileSummariesMock.mockReset()
    getLatestSummariesMock.mockReset()
    subscribeMock.mockReset()
    unsubscribeMock.mockReset()
    loggerErrorMock.mockReset()
  })

  it("deduplicates profile ids and reloads latest profile summaries on storage changes", async () => {
    const profileTarget = requireHistoryTarget(
      createProfileVerificationHistoryTarget("profile-a"),
    )
    const profileKey = serializeVerificationHistoryTarget(profileTarget)
    const firstSummary = buildSummary(profileTarget, 1)
    const secondSummary = buildSummary(profileTarget, 2)
    getLatestProfileSummariesMock
      .mockResolvedValueOnce({ [profileKey]: firstSummary })
      .mockResolvedValueOnce({ [profileKey]: secondSummary })

    const { result } = renderHook(() =>
      useLatestProfileVerificationSummaries([" profile-a ", "profile-a", ""]),
    )

    await waitFor(() => {
      expect(result.current.summariesByKey).toEqual({
        [profileKey]: firstSummary,
      })
    })
    expect(getLatestProfileSummariesMock).toHaveBeenCalledWith(["profile-a"])

    const callback = subscribeMock.mock.calls[0]?.[0] as
      (() => void) | undefined
    if (!callback) throw new Error("Expected storage listener callback")

    vi.useFakeTimers()
    act(() => callback())
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200)
    })
    expect(vi.getTimerCount()).toBe(0)
    vi.useRealTimers()

    await waitFor(() => {
      expect(result.current.summariesByKey).toEqual({
        [profileKey]: secondSummary,
      })
    })
  })

  it("clears summaries without reloading when targets become empty", async () => {
    const target = requireHistoryTarget(
      createProfileVerificationHistoryTarget("profile-1"),
    )
    const targetKey = serializeVerificationHistoryTarget(target)

    getLatestSummariesMock.mockResolvedValueOnce({
      [targetKey]: buildSummary(target),
    })

    const { result, rerender } = renderHook(
      ({ targets }: { targets: ApiVerificationHistoryTarget[] }) =>
        useVerificationResultHistorySummaries(targets),
      {
        initialProps: {
          targets: [target],
        },
      },
    )

    await waitFor(() => {
      expect(result.current.summariesByKey).toEqual({
        [targetKey]: buildSummary(target),
      })
    })

    expect(result.current.isReady).toBe(true)
    rerender({ targets: [] })
    expect(result.current.isReady).toBe(false)

    await waitFor(() => {
      expect(result.current.summariesByKey).toEqual({})
    })
    expect(getLatestSummariesMock).toHaveBeenCalledTimes(1)
  })

  it("logs and clears summaries when the latest reload fails", async () => {
    const target = requireHistoryTarget(
      createProfileVerificationHistoryTarget("profile-2"),
    )
    const targetKey = serializeVerificationHistoryTarget(target)
    const expectedError = new Error("load failed")

    getLatestSummariesMock
      .mockResolvedValueOnce({
        [targetKey]: buildSummary(target),
      })
      .mockRejectedValueOnce(expectedError)

    const { result } = renderHook(() =>
      useVerificationResultHistorySummaries([target]),
    )

    await waitFor(() => {
      expect(result.current.summariesByKey).toEqual({
        [targetKey]: buildSummary(target),
      })
    })

    await act(async () => {
      await result.current.reload()
    })

    expect(result.current.isReady).toBe(false)
    expect(loggerErrorMock).toHaveBeenCalledWith(
      "Failed to load verification result history",
      expectedError,
    )
    expect(result.current.summariesByKey).toEqual({})
  })

  it("subscribes to storage changes and reloads on change notifications", async () => {
    const target = requireHistoryTarget(
      createProfileVerificationHistoryTarget("profile-3"),
    )

    getLatestSummariesMock.mockResolvedValue({})

    const { unmount } = renderHook(() =>
      useVerificationResultHistorySummaries([target]),
    )

    await waitFor(() => {
      expect(getLatestSummariesMock).toHaveBeenCalledTimes(1)
    })

    expect(subscribeMock).toHaveBeenCalledTimes(1)

    const callback = subscribeMock.mock.calls[0]?.[0] as
      (() => void) | undefined
    if (!callback) {
      throw new Error("Expected storage listener callback")
    }

    vi.useFakeTimers()
    act(() => {
      callback()
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200)
    })
    expect(vi.getTimerCount()).toBe(0)
    vi.useRealTimers()

    await waitFor(() => {
      expect(getLatestSummariesMock).toHaveBeenCalledTimes(2)
    })

    unmount()
    expect(unsubscribeMock).toHaveBeenCalledTimes(1)
  })

  it("coalesces a burst of storage changes into one reload", async () => {
    const target = requireHistoryTarget(
      createProfileVerificationHistoryTarget("profile-burst"),
    )

    getLatestSummariesMock.mockResolvedValue({})

    renderHook(() => useVerificationResultHistorySummaries([target]))

    await waitFor(() => {
      expect(getLatestSummariesMock).toHaveBeenCalledTimes(1)
    })

    const callback = subscribeMock.mock.calls[0]?.[0] as
      (() => void) | undefined
    if (!callback) throw new Error("Expected storage listener callback")

    vi.useFakeTimers()
    act(() => {
      // A batch verification writes once per flushed batch; each write notifies.
      for (let index = 0; index < 20; index += 1) callback()
    })

    expect(getLatestSummariesMock).toHaveBeenCalledTimes(1)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(199)
    })
    expect(getLatestSummariesMock).toHaveBeenCalledTimes(1)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
    })
    expect(vi.getTimerCount()).toBe(0)
    vi.useRealTimers()
    await waitFor(() => {
      expect(getLatestSummariesMock).toHaveBeenCalledTimes(2)
    })
  })

  it("cancels a pending reload when the hook unmounts", async () => {
    const target = requireHistoryTarget(
      createProfileVerificationHistoryTarget("profile-unmount"),
    )

    getLatestSummariesMock.mockResolvedValue({})

    const { unmount } = renderHook(() =>
      useVerificationResultHistorySummaries([target]),
    )

    await waitFor(() => {
      expect(getLatestSummariesMock).toHaveBeenCalledTimes(1)
    })

    const callback = subscribeMock.mock.calls[0]?.[0] as
      (() => void) | undefined
    if (!callback) throw new Error("Expected storage listener callback")

    vi.useFakeTimers()
    act(() => {
      callback()
    })
    unmount()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(300)
    })
    expect(vi.getTimerCount()).toBe(0)

    expect(getLatestSummariesMock).toHaveBeenCalledTimes(1)
  })

  it("ignores an in-flight reload failure after the hook unmounts", async () => {
    const target = requireHistoryTarget(
      createProfileVerificationHistoryTarget("profile-unmount-in-flight"),
    )
    const pendingRequest =
      createDeferred<Record<string, ApiVerificationHistorySummary>>()

    getLatestSummariesMock.mockReturnValueOnce(pendingRequest.promise)

    const { unmount } = renderHook(() =>
      useVerificationResultHistorySummaries([target]),
    )

    await waitFor(() => {
      expect(getLatestSummariesMock).toHaveBeenCalledTimes(1)
    })

    unmount()

    await act(async () => {
      pendingRequest.reject(new Error("late failure"))
      await Promise.resolve()
    })

    expect(loggerErrorMock).not.toHaveBeenCalled()
  })

  it("ignores stale reload failures after a newer reload succeeds", async () => {
    const target = requireHistoryTarget(
      createProfileVerificationHistoryTarget("profile-4"),
    )
    const targetKey = serializeVerificationHistoryTarget(target)
    const staleError = new Error("stale failure")
    const firstRequest =
      createDeferred<Record<string, ApiVerificationHistorySummary>>()
    const secondRequest =
      createDeferred<Record<string, ApiVerificationHistorySummary>>()

    getLatestSummariesMock
      .mockReturnValueOnce(firstRequest.promise)
      .mockReturnValueOnce(secondRequest.promise)

    const { result } = renderHook(() =>
      useVerificationResultHistorySummaries([target]),
    )

    await waitFor(() => {
      expect(getLatestSummariesMock).toHaveBeenCalledTimes(1)
    })

    act(() => {
      void result.current.reload()
    })

    await waitFor(() => {
      expect(getLatestSummariesMock).toHaveBeenCalledTimes(2)
    })

    secondRequest.resolve({
      [targetKey]: buildSummary(target, 2),
    })

    await waitFor(() => {
      expect(result.current.summariesByKey).toEqual({
        [targetKey]: buildSummary(target, 2),
      })
    })

    await act(async () => {
      firstRequest.reject(staleError)
      await Promise.resolve()
    })

    expect(loggerErrorMock).not.toHaveBeenCalled()
    expect(result.current.summariesByKey).toEqual({
      [targetKey]: buildSummary(target, 2),
    })
  })

  it("reloads when target sets change even if joined keys would collide", async () => {
    const firstTargets = [
      requireHistoryTarget(
        createProfileVerificationHistoryTarget("a|profile:b"),
      ),
      requireHistoryTarget(createProfileVerificationHistoryTarget("c")),
    ]
    const secondTargets = [
      requireHistoryTarget(createProfileVerificationHistoryTarget("a")),
      requireHistoryTarget(
        createProfileVerificationHistoryTarget("b|profile:c"),
      ),
    ]

    getLatestSummariesMock.mockResolvedValue({})

    const { rerender } = renderHook(
      ({ targets }: { targets: ApiVerificationHistoryTarget[] }) =>
        useVerificationResultHistorySummaries(targets),
      {
        initialProps: {
          targets: firstTargets,
        },
      },
    )

    await waitFor(() => {
      expect(getLatestSummariesMock).toHaveBeenCalledTimes(1)
    })

    rerender({ targets: secondTargets })

    await waitFor(() => {
      expect(getLatestSummariesMock).toHaveBeenCalledTimes(2)
    })
  })

  it("deduplicates repeated targets and sorts them before loading summaries", async () => {
    const alpha = requireHistoryTarget(
      createProfileVerificationHistoryTarget("profile-a"),
    )
    const beta = requireHistoryTarget(
      createProfileVerificationHistoryTarget("profile-b"),
    )

    getLatestSummariesMock.mockResolvedValue({})

    renderHook(() => useVerificationResultHistorySummaries([beta, alpha, beta]))

    await waitFor(() => {
      expect(getLatestSummariesMock).toHaveBeenCalledTimes(1)
    })

    const callTargets = getLatestSummariesMock.mock.calls[0]?.[0] as
      ApiVerificationHistoryTarget[] | undefined
    expect(callTargets?.map(serializeVerificationHistoryTarget)).toEqual([
      serializeVerificationHistoryTarget(alpha),
      serializeVerificationHistoryTarget(beta),
    ])
  })

  it("ignores stale successful reloads after the target set is cleared", async () => {
    const target = requireHistoryTarget(
      createProfileVerificationHistoryTarget("profile-stale"),
    )
    const targetKey = serializeVerificationHistoryTarget(target)
    const firstRequest =
      createDeferred<Record<string, ApiVerificationHistorySummary>>()

    getLatestSummariesMock.mockReturnValueOnce(firstRequest.promise)

    const { result, rerender } = renderHook(
      ({ targets }: { targets: ApiVerificationHistoryTarget[] }) =>
        useVerificationResultHistorySummaries(targets),
      {
        initialProps: {
          targets: [target],
        },
      },
    )

    await waitFor(() => {
      expect(getLatestSummariesMock).toHaveBeenCalledTimes(1)
    })

    expect(result.current.isReady).toBe(false)
    rerender({ targets: [] })
    expect(result.current.isReady).toBe(false)

    await waitFor(() => {
      expect(result.current.summariesByKey).toEqual({})
    })

    await act(async () => {
      firstRequest.resolve({
        [targetKey]: buildSummary(target, 3),
      })
      await Promise.resolve()
    })

    expect(result.current.summariesByKey).toEqual({})
    expect(loggerErrorMock).not.toHaveBeenCalled()
  })
})

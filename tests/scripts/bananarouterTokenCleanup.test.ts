import { afterEach, beforeEach, expect, it, vi } from "vitest"

import {
  readBananarouterTokens,
  withBananarouterTokenCleanup,
} from "~~/scripts/suites/bananarouter/token-cleanup.mjs"

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

it("does not let a stale cleanup list erase ownership of a confirmed creation", async () => {
  const deleteToken = vi.fn().mockResolvedValue(undefined)
  await withBananarouterTokenCleanup({
    readTokens: async () => [{ id: 1, name: "preexisting" }],
    deleteToken,
    run: async ({ ownedTokenIds }) => {
      ownedTokenIds.add(2)
    },
  })
  expect(deleteToken).toHaveBeenCalledExactlyOnceWith(2, expect.any(Number))
})

it("still deletes confirmed owned ids when cleanup discovery fails", async () => {
  const baseline = [{ id: 1, name: "preexisting" }]
  let reads = 0
  const deleteToken = vi.fn().mockResolvedValue(undefined)
  await expect(
    withBananarouterTokenCleanup({
      readTokens: async () => {
        if (++reads === 2) throw new Error("inventory offline")
        return baseline
      },
      deleteToken,
      run: async ({ ownedTokenIds }) => {
        ownedTokenIds.add(2)
        throw new Error("UI failed")
      },
    }),
  ).rejects.toMatchObject({ errors: [expect.any(Error), expect.any(Error)] })
  expect(deleteToken).toHaveBeenCalledExactlyOnceWith(2, expect.any(Number))
})

it("discovers and removes an uncertain creation that appears during cleanup verification", async () => {
  const baseline = [{ id: 1, name: "preexisting" }]
  let reads = 0
  let deleted = false
  const deleteToken = vi.fn(async () => {
    deleted = true
  })
  const failure = new Error("uncertain create")
  await expect(
    withBananarouterTokenCleanup({
      readTokens: async () =>
        ++reads < 3 || deleted
          ? baseline
          : [...baseline, { id: 2, name: "late" }],
      deleteToken,
      cleanupTimeoutMs: 10,
      pollIntervalMs: 1,
      run: async ({ ownedTokenNames, pendingTokenNames }) => {
        ownedTokenNames.add("late")
        pendingTokenNames.add("late")
        throw failure
      },
    }),
  ).rejects.toBe(failure)
  expect(deleteToken).toHaveBeenCalledExactlyOnceWith(2, expect.any(Number))
})

it("recovers a created token after the UI fails before retaining its id", async () => {
  let tokens = [{ id: 1, name: "preexisting" }]
  const deleteToken = vi.fn(async (id: number) => {
    tokens = tokens.filter((token) => token.id !== id)
  })
  const failure = new Error("editor close timed out")
  await expect(
    withBananarouterTokenCleanup({
      readTokens: async () => tokens,
      deleteToken,
      cleanupTimeoutMs: 10,
      pollIntervalMs: 1,
      run: async ({ ownedTokenNames }) => {
        ownedTokenNames.add("unique-run-name")
        tokens.push({ id: 2, name: "unique-run-name" })
        throw failure
      },
    }),
  ).rejects.toBe(failure)
  expect(deleteToken).toHaveBeenCalledExactlyOnceWith(2, expect.any(Number))
  expect(tokens).toEqual([{ id: 1, name: "preexisting" }])
})

it("retains both scenario and cleanup errors and attempts every owned deletion", async () => {
  const tokens = [{ id: 1, name: "preexisting" }]
  const deleteToken = vi.fn().mockRejectedValue(new Error("delete failed"))
  const result = withBananarouterTokenCleanup({
    readTokens: async () => tokens,
    deleteToken,
    cleanupTimeoutMs: 10,
    pollIntervalMs: 1,
    run: async ({ ownedTokenNames }) => {
      ownedTokenNames.add("run-a")
      ownedTokenNames.add("run-b")
      tokens.push({ id: 2, name: "run-a" }, { id: 3, name: "run-b" })
      throw new Error("scenario failed")
    },
  })
  const rejected = expect(result).rejects.toMatchObject({
    errors: [
      expect.objectContaining({ message: "scenario failed" }),
      expect.any(Error),
    ],
  })
  await vi.advanceTimersByTimeAsync(10)
  await rejected
  expect(deleteToken.mock.calls.map(([id]) => id)).toEqual([2, 3, 2, 3])
})

it("continues after a temporary verification failure and retries a failed delete only with fresh ownership evidence", async () => {
  let reads = 0
  const token = { id: 3, name: "late" }
  const before = { id: 1, name: "late" }
  const deleteToken = vi
    .fn()
    .mockRejectedValueOnce(new Error("503"))
    .mockResolvedValue(undefined)
  const result = withBananarouterTokenCleanup({
    readTokens: async () => {
      reads++
      if (reads === 3) throw new Error("temporary verification failure")
      if (reads < 4 || reads > 6) return [before]
      return [before, token]
    },
    deleteToken,
    cleanupTimeoutMs: 100,
    pollIntervalMs: 10,
    run: async ({ ownedTokenNames, pendingTokenNames }) => {
      ownedTokenNames.add("late")
      pendingTokenNames.add("late")
    },
  })
  const rejected = expect(result).rejects.toMatchObject({
    errors: [
      expect.objectContaining({ message: "temporary verification failure" }),
      expect.objectContaining({ message: "Token 3 deletion unverified" }),
    ],
  })
  await vi.advanceTimersByTimeAsync(100)
  await rejected
  expect(deleteToken.mock.calls.map(([id]) => id)).toEqual([3, 3])
})

it("retains an owned ID first visible at expiry without starting an overdue delete", async () => {
  let reads = 0
  const deleteToken = vi.fn()
  const result = withBananarouterTokenCleanup({
    readTokens: async () => {
      if (++reads < 3) return []
      vi.setSystemTime(Date.now() + 10)
      return [{ id: 7, name: "late" }]
    },
    cleanupTimeoutMs: 10,
    deleteToken,
    run: async ({ ownedTokenNames, pendingTokenNames }) => {
      ownedTokenNames.add("late")
      pendingTokenNames.add("late")
    },
  })
  await expect(result).rejects.toMatchObject({
    errors: [
      expect.objectContaining({ message: expect.stringContaining("7") }),
    ],
  })
  expect(deleteToken).not.toHaveBeenCalled()
})

it("bounds a hung delete and reports an uncertain outcome without trusting stale inventory", async () => {
  const deleteToken = vi.fn(() => new Promise<void>(() => {}))
  const result = withBananarouterTokenCleanup({
    readTokens: async () => [],
    deleteToken,
    cleanupTimeoutMs: 50,
    run: async ({ ownedTokenIds }) => {
      ownedTokenIds.add(6)
    },
  })
  const rejection = expect(result).rejects.toMatchObject({
    errors: expect.arrayContaining([
      expect.objectContaining({
        message: expect.stringMatching(/6.*unverified/),
      }),
    ]),
  })
  await vi.advanceTimersByTimeAsync(50)
  expect(deleteToken).toHaveBeenCalledWith(6, 50)
  await rejection
})

it("caps pending creation polling at the remaining deadline", async () => {
  const readTokens = vi.fn(async () => [])
  const result = withBananarouterTokenCleanup({
    readTokens,
    deleteToken: vi.fn(),
    cleanupTimeoutMs: 20,
    pollIntervalMs: 500,
    run: async ({ pendingTokenNames }) => {
      pendingTokenNames.add("late")
    },
  })
  const rejection = expect(result).rejects.toThrow(/cleanup failed/)
  await vi.advanceTimersByTimeAsync(20)
  await rejection
  expect(readTokens).toHaveBeenCalledTimes(3)
})

it("derives pages from total, budgets every page and rejects an invalid inventory", async () => {
  const first = Array.from({ length: 100 }, (_, i) => ({ id: i + 1 }))
  const get = vi
    .fn()
    .mockResolvedValueOnce({ items: first, total: 101 })
    .mockResolvedValueOnce({ items: [{ id: 101 }], total: 101 })
    .mockResolvedValueOnce({ items: [] })
  const budget = vi.fn().mockReturnValueOnce(300).mockReturnValueOnce(130)
  expect(await readBananarouterTokens(get, budget)).toEqual([
    ...first,
    { id: 101 },
  ])
  expect(get.mock.calls).toEqual([
    ["/api/tokens?page=1&pageSize=100", 300],
    ["/api/tokens?page=2&pageSize=100", 130],
  ])
  await expect(readBananarouterTokens(get)).rejects.toThrow(/inventory/)
})

it.each([
  { first: [1], last: [2], total: 101 },
  {
    first: Array.from({ length: 100 }, (_, i) => i + 1),
    last: [1],
    total: 101,
  },
  {
    first: Array.from({ length: 100 }, (_, i) => i + 1),
    last: [101],
    total: 100,
  },
  {
    first: Array.from({ length: 100 }, (_, i) => i + 1),
    last: [0],
    total: 101,
  },
])(
  "rejects incomplete, duplicate, changed or invalid inventories %#",
  async ({ first, last, total }) => {
    const get = vi
      .fn()
      .mockResolvedValueOnce({ items: first.map((id) => ({ id })), total: 101 })
      .mockResolvedValueOnce({ items: last.map((id) => ({ id })), total })
    await expect(readBananarouterTokens(get)).rejects.toThrow(/inventory/i)
  },
)

it("rejects incomplete cleanup when the inventory stops responding", async () => {
  const readTokens = vi
    .fn()
    .mockResolvedValueOnce([])
    .mockImplementation(() => new Promise(() => {}))
  const result = withBananarouterTokenCleanup({
    readTokens,
    deleteToken: vi.fn(),
    cleanupTimeoutMs: 20,
    run: async () => {},
  })
  const rejection = expect(result).rejects.toMatchObject({
    errors: [
      expect.objectContaining({
        message: expect.stringMatching(/inventory read timed out/),
      }),
    ],
  })
  await vi.advanceTimersByTimeAsync(20)
  await rejection
})

it("requires a fresh inventory even if the last successful deletion consumed the budget", async () => {
  const result = withBananarouterTokenCleanup({
    readTokens: async () => [{ id: 1, name: "existing" }],
    deleteToken: async () => {
      vi.setSystemTime(Date.now() + 50)
    },
    cleanupTimeoutMs: 50,
    run: async ({ ownedTokenIds }) => {
      ownedTokenIds.add(1)
      ownedTokenIds.add(6)
      ownedTokenIds.add(7)
    },
  })
  await expect(result).rejects.toMatchObject({
    errors: [
      expect.objectContaining({
        message: expect.stringMatching(/6.*unverified/),
      }),
      expect.objectContaining({
        message: expect.stringMatching(/7.*not attempted/),
      }),
    ],
  })
})

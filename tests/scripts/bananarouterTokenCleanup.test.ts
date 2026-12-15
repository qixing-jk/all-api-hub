import { expect, it, vi } from "vitest"

import { withBananarouterTokenCleanup } from "~~/scripts/suites/bananarouter/token-cleanup.mjs"

it("does not let a stale cleanup list erase ownership of a confirmed creation", async () => {
  const deleteToken = vi.fn().mockResolvedValue(undefined)
  await withBananarouterTokenCleanup({
    readTokens: async () => [{ id: 1, name: "preexisting" }],
    deleteToken,
    run: async ({ ownedTokenIds }) => {
      ownedTokenIds.add(2)
    },
  })
  expect(deleteToken).toHaveBeenCalledExactlyOnceWith(2)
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
  expect(deleteToken).toHaveBeenCalledExactlyOnceWith(2)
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
      pollIntervalMs: 0,
      run: async ({ ownedTokenNames, pendingTokenNames }) => {
        ownedTokenNames.add("late")
        pendingTokenNames.add("late")
        throw failure
      },
    }),
  ).rejects.toBe(failure)
  expect(deleteToken).toHaveBeenCalledExactlyOnceWith(2)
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
      pollIntervalMs: 0,
      run: async ({ ownedTokenNames }) => {
        ownedTokenNames.add("unique-run-name")
        tokens.push({ id: 2, name: "unique-run-name" })
        throw failure
      },
    }),
  ).rejects.toBe(failure)
  expect(deleteToken).toHaveBeenCalledExactlyOnceWith(2)
  expect(tokens).toEqual([{ id: 1, name: "preexisting" }])
})

it("retains both scenario and cleanup errors and attempts every owned deletion", async () => {
  const tokens = [{ id: 1, name: "preexisting" }]
  const deleteToken = vi.fn().mockRejectedValue(new Error("delete failed"))
  const result = withBananarouterTokenCleanup({
    readTokens: async () => tokens,
    deleteToken,
    cleanupTimeoutMs: 10,
    pollIntervalMs: 0,
    run: async ({ ownedTokenNames }) => {
      ownedTokenNames.add("run-a")
      ownedTokenNames.add("run-b")
      tokens.push({ id: 2, name: "run-a" }, { id: 3, name: "run-b" })
      throw new Error("scenario failed")
    },
  })
  await expect(result).rejects.toMatchObject({
    errors: [
      expect.objectContaining({ message: "scenario failed" }),
      expect.any(Error),
    ],
  })
  expect(deleteToken.mock.calls).toEqual([[2], [3]])
})

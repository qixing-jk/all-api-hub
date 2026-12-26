import { afterEach, expect, it, vi } from "vitest"

import {
  AUTO_CHECKIN_STORAGE_KEYS,
  STORAGE_LOCKS,
} from "~/services/core/storageKeys"
import { withTemporaryCheckInResult } from "~~/scripts/cdp/sandbox.mjs"

afterEach(() => vi.unstubAllGlobals())

it("keeps concurrent results and retry changes when the login scenario fails", async () => {
  const key = AUTO_CHECKIN_STORAGE_KEYS.AUTO_CHECKIN_STATUS
  const store = {
    [key]: JSON.stringify({ perAccount: { existing: { timestamp: 1 } } }),
  }
  const lock = vi.fn(async (name, work) => {
    expect(name).toBe(STORAGE_LOCKS.AUTO_CHECKIN_STATUS)
    return work()
  })
  vi.stubGlobal("navigator", { locks: { request: lock } })
  vi.stubGlobal("chrome", {
    storage: {
      local: {
        get: async () => ({ ...store }),
        set: async (value: typeof store) => Object.assign(store, value),
      },
    },
  })
  const worker = {
    evaluate: async (fn: (arg: unknown) => unknown, arg: unknown) => fn(arg),
  }
  const result = { accountId: "fixture", timestamp: 3 }
  await expect(
    withTemporaryCheckInResult(worker, result, async () => {
      const seeded = JSON.parse(store[key])
      expect(seeded.perAccount).toEqual({
        existing: { timestamp: 1 },
        fixture: result,
      })
      seeded.perAccount.existing.timestamp = 2
      seeded.retryState = { pendingAccountIds: ["existing"] }
      store[key] = JSON.stringify(seeded)
      throw new Error("scenario failed")
    }),
  ).rejects.toThrow("scenario failed")
  expect(JSON.parse(store[key])).toEqual({
    perAccount: { existing: { timestamp: 2 } },
    retryState: { pendingAccountIds: ["existing"] },
  })
  expect(lock).toHaveBeenCalledTimes(2)
})

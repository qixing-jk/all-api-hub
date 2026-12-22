import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES, type AccountSiteType } from "~/constants/siteType"
import { executeAccountKeyRepair } from "~/services/accounts/accountKeyAutoProvisioning/accountRepairExecution"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import {
  ACCOUNT_KEY_RECONCILIATION_INVENTORY_STATUSES,
  ACCOUNT_KEY_RECONCILIATION_OUTCOMES,
} from "~/services/accounts/keys/accountKeyInventoryReconciliation"
import { fetchDisplayAccountKeyResourceInventory } from "~/services/accounts/keys/accountKeyResourceInventory"
import * as siteRequests from "~/services/apiTransport/siteRequestLimiter"
import { ACCOUNT_KEY_REPAIR_OUTCOMES } from "~/types/accountKeyAutoProvisioning"
import { createDeferred } from "~~/tests/test-utils/deferred"
import {
  buildDisplaySiteData,
  buildSiteAccount,
} from "~~/tests/test-utils/factories"

const origin = "https://repair.example.invalid"

function pauseSiteRequests(retryAfter: string) {
  const limit = siteRequests.createSiteRequestLeaseLimiter({
    requestsPerMinute: 60,
    burst: 4,
    maxConcurrentPerSite: 1,
  })
  const admission = vi
    .spyOn(siteRequests, "withSiteApiRequestLease")
    .mockImplementation(limit)
  limit.pause(origin, retryAfter)
  return { limit, admission }
}

function startRepair(siteType: AccountSiteType = SITE_TYPES.NEW_API) {
  const controller = new AbortController()
  const recordResult = vi.fn(async () => {})
  const account = buildSiteAccount({
    site_url: origin,
    site_type: siteType,
  })
  vi.spyOn(accountQueries, "getAccountById").mockResolvedValue(account)
  const run = executeAccountKeyRepair({
    jobId: "test",
    account,
    accountName: "Test",
    abortSignal: controller.signal,
    options: {},
    recordResult,
  })
  return { controller, recordResult, run }
}

function startVoApiRepair() {
  const groups = { groups: [{ id: 1, name: "Default" }] }
  const keys: unknown[] = []
  const readBack = createDeferred<Response>()
  const optionalGroups = createDeferred<Response>()
  const refresh = createDeferred<Response>()
  const started = createDeferred<void>()
  const success = (data: unknown) => Response.json({ code: 0, data })
  let firstGroups = true
  let firstKeys = true
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    if (init?.method === "POST") {
      keys.push({ ...JSON.parse(String(init.body)), id: keys.length + 1 })
      return success(null)
    }
    if (String(input).includes("/template")) {
      if (keys.length && firstGroups) {
        firstGroups = false
        started.resolve()
        return optionalGroups.promise
      }
      return success(groups)
    }
    if (!keys.length) return success([])
    if (firstKeys) {
      firstKeys = false
      return readBack.promise
    }
    return refresh.promise
  })
  return {
    ...startRepair(SITE_TYPES.VO_API_V2),
    started: started.promise,
    keys,
    readBack,
    optionalGroups,
    refresh,
    inventory: () => success(keys),
  }
}

describe("account key repair HTTP deadlines", () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it("leaves ordinary inventory reads outside repair unchanged", async () => {
    const response = createDeferred<Response>()
    const started = createDeferred<void>()
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(() => {
      started.resolve()
      return response.promise
    })
    const run = fetchDisplayAccountKeyResourceInventory(
      buildDisplaySiteData({ baseUrl: origin, siteType: SITE_TYPES.NEW_API }),
    )
    await started.promise
    await vi.advanceTimersByTimeAsync(16_000)
    expect(fetch.mock.calls[0]?.[1]?.signal?.aborted).not.toBe(true)
    response.resolve(Response.json({ success: true, data: [] }))
    await expect(run).resolves.toMatchObject({ items: [] })
  })

  it("cancels a queued read without dispatching it or marking it timed out", async () => {
    const { admission } = pauseSiteRequests("18")
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("unexpected dispatch"))
    const { controller, run, recordResult } = startRepair()
    await vi.dynamicImportSettled()
    await vi.advanceTimersByTimeAsync(16_000)
    expect(admission).toHaveBeenCalledOnce()
    controller.abort()
    await run
    await vi.advanceTimersByTimeAsync(5_000)
    expect(fetch).not.toHaveBeenCalled()
    expect(recordResult).not.toHaveBeenCalled()
  })

  it("allows slow bodies and retains the lease if the ten-minute step guard fires", async () => {
    const { limit } = pauseSiteRequests("3")
    const body = createDeferred<string>()
    const response = Response.json({})
    const reading = createDeferred<void>()
    vi.spyOn(response, "text").mockImplementation(() => {
      reading.resolve()
      return body.promise
    })
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(response)
    const { run, recordResult } = startRepair()

    await vi.dynamicImportSettled()
    await vi.advanceTimersByTimeAsync(2_999)
    expect(fetch).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    await reading.promise
    await vi.advanceTimersByTimeAsync(600_000 - 3_000 - 1)
    const signal = fetch.mock.calls[0]?.[1]?.signal
    expect(signal?.aborted).toBe(false)
    expect(recordResult).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    expect(signal?.aborted).toBe(true)
    expect(recordResult).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome: ACCOUNT_KEY_REPAIR_OUTCOMES.Failed,
        timedOut: true,
        invalidResources: [],
      }),
    )
    await run
    const next = vi.fn(() => ({
      result: Promise.resolve(),
      completion: Promise.resolve(),
    }))
    const queued = limit(origin, next)
    await vi.advanceTimersByTimeAsync(0)
    expect(next).not.toHaveBeenCalled()
    body.resolve('{"success":true,"data":[]}')
    await queued
    expect(next).toHaveBeenCalledOnce()
    expect(fetch).toHaveBeenCalledOnce()
    expect(recordResult).toHaveBeenCalledOnce()
    expect(recordResult).not.toHaveBeenCalledWith(
      expect.objectContaining({ failure: expect.anything() }),
    )
  })

  it.each([
    [SITE_TYPES.VO_API_V2, 2],
    [SITE_TYPES.SUB2API, 3],
  ] as const)(
    "stops parallel inventory reads for %s",
    async (siteType, count) => {
      const pending = createDeferred<Response>()
      const started = createDeferred<void>()
      const signals: AbortSignal[] = []
      vi.spyOn(globalThis, "fetch").mockImplementation((_url, init) => {
        if (init?.signal) signals.push(init.signal)
        if (signals.length === count) started.resolve()
        return pending.promise
      })
      const { run, recordResult } = startRepair(siteType)
      await started.promise
      await vi.advanceTimersByTimeAsync(600_000)
      expect(signals.every((signal) => signal.aborted)).toBe(true)
      expect(recordResult).toHaveBeenCalledWith(
        expect.objectContaining({ timedOut: true }),
      )
      pending.reject(new Error("late failure"))
      await run
      expect(signals).toHaveLength(count)
    },
  )

  it("limits a whole inspection to ten minutes even across multiple reads", async () => {
    const first = createDeferred<Response>()
    const second = createDeferred<Response>()
    const started = createDeferred<void>()
    const next = createDeferred<void>()
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockImplementationOnce(() => {
        started.resolve()
        return first.promise
      })
      .mockImplementationOnce(() => {
        next.resolve()
        return second.promise
      })
    const { run, recordResult } = startRepair()
    await started.promise
    await vi.advanceTimersByTimeAsync(10_000)
    first.resolve(Response.json({ success: true, data: [] }))
    await next.promise
    await vi.advanceTimersByTimeAsync(589_999)
    expect(recordResult).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(fetch.mock.calls[1]?.[1]?.signal?.aborted).toBe(true)
    expect(recordResult).toHaveBeenCalledWith(
      expect.objectContaining({ timedOut: true }),
    )
    second.resolve(Response.json({ success: true, data: {} }))
    await run
  })

  it("keeps a new inspection alive when the previous VoAPI group lookup fails late", async () => {
    const repair = startVoApiRepair()
    await repair.started
    await vi.advanceTimersByTimeAsync(12_000)
    repair.readBack.reject(new Error("failed key read-back"))
    await vi.advanceTimersByTimeAsync(4_000)
    repair.refresh.resolve(repair.inventory())
    repair.optionalGroups.reject(new Error("late group failure"))
    await repair.run

    expect(repair.recordResult).toHaveBeenCalledWith(
      expect.objectContaining({
        inventoryStatus: ACCOUNT_KEY_RECONCILIATION_INVENTORY_STATUSES.Complete,
        requirementResults: [
          expect.objectContaining({
            outcome: ACCOUNT_KEY_RECONCILIATION_OUTCOMES.CoveredAfterUncertain,
          }),
        ],
        createdRefs: [],
      }),
    )
    expect(repair.recordResult).not.toHaveBeenCalledWith(
      expect.objectContaining({ timedOut: true }),
    )
    expect(repair.keys).toHaveLength(1)
  })

  it("accepts a slow VoAPI creation read-back even when optional groups fail later", async () => {
    const repair = startVoApiRepair()
    await repair.started
    await vi.advanceTimersByTimeAsync(60_000)
    expect(repair.recordResult).not.toHaveBeenCalled()
    repair.readBack.resolve(repair.inventory())
    await vi.advanceTimersByTimeAsync(1_000)
    repair.optionalGroups.reject(new Error("late group failure"))
    await repair.run

    expect(repair.recordResult).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome: ACCOUNT_KEY_REPAIR_OUTCOMES.Repaired,
        requirementResults: [
          expect.objectContaining({
            outcome: ACCOUNT_KEY_RECONCILIATION_OUTCOMES.Created,
          }),
        ],
        createdRefs: [expect.objectContaining({ resourceId: "1" })],
      }),
    )
    expect(repair.recordResult).not.toHaveBeenCalledWith(
      expect.objectContaining({ timedOut: true }),
    )
    expect(repair.keys).toHaveLength(1)
  })

  it.each(["write", "read-back"])(
    "keeps the write uncertain without replay after a stalled %s",
    async (phase) => {
      const stalled = createDeferred<Response>()
      const started = createDeferred<void>()
      let writes = 0
      let readsAfterWrite = 0
      let signal: AbortSignal | null | undefined
      vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
        const write = init?.method === "POST"
        if (write) writes++
        else if (writes) readsAfterWrite++
        if (phase === "write" ? write : readsAfterWrite === 1) {
          signal = init?.signal
          started.resolve()
          return stalled.promise
        }
        const data = String(input).includes("/groups")
          ? { default: { ratio: 1 } }
          : []
        return Response.json({ success: true, data })
      })
      const { run, recordResult } = startRepair()
      await started.promise
      await vi.advanceTimersByTimeAsync(599_999)
      expect(signal?.aborted).toBe(false)
      expect(recordResult).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(signal?.aborted).toBe(true)
      await run
      expect(recordResult).toHaveBeenCalledWith(
        expect.objectContaining({
          timedOut: true,
          requirementResults: [
            expect.objectContaining({
              outcome: ACCOUNT_KEY_RECONCILIATION_OUTCOMES.Uncertain,
            }),
          ],
          createdRefs: [],
        }),
      )
      expect(writes).toBe(1)
      expect(readsAfterWrite).toBeGreaterThan(0)
      stalled.reject(new Error("late failure"))
    },
  )
})

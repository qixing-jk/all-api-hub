import { describe, expect, it, vi } from "vitest"

import { runPerKeySequential } from "~/services/accounts/accountKeyAutoProvisioning/perOriginQueue"
import { createDeferred } from "~~/tests/test-utils/deferred"

const flushPromises = () => new Promise((resolve) => setTimeout(resolve, 0))

describe("accountKeyRepair rate limiting", () => {
  it("admits another waiting site before repeating a site with many accounts", async () => {
    const started: string[] = []
    const blocked = createDeferred<void>()
    const run = runPerKeySequential({
      concurrency: 2,
      items: ["a1", "a2", "b1", "c1"],
      getKey: (id) => id.charAt(0),
      worker: async (id) => {
        started.push(id)
        if (id === "b1") await blocked.promise
      },
    })
    await flushPromises()
    blocked.resolve()
    await run
    expect(started).toEqual(["a1", "b1", "c1", "a2"])
  })

  it("bounds simultaneous origins for large checks and admits the next as one finishes", async () => {
    const gates = Array.from({ length: 451 }, () => createDeferred<void>())
    const started: number[] = []
    let cancelled = false
    const run = runPerKeySequential({
      concurrency: 8,
      items: gates.map((_, index) => index),
      getKey: String,
      shouldContinue: () => !cancelled,
      worker: async (index) => {
        started.push(index)
        await gates[index]?.promise
      },
    })
    await flushPromises()
    expect(started).toHaveLength(8)
    gates[2]?.resolve()
    await flushPromises()
    expect(started).toHaveLength(9)
    cancelled = true
    gates.forEach((gate) => gate.resolve())
    await run
    expect(started).toHaveLength(9)
  })

  it("serializes same-origin work but does not globally serialize different origins", async () => {
    const started: string[] = []
    const activeByOrigin = new Map<string, number>()

    const deferred = {
      a1: createDeferred<void>(),
      a2: createDeferred<void>(),
      b1: createDeferred<void>(),
    }

    const items = [
      { id: "a1", origin: "https://a.example.com" },
      { id: "a2", origin: "https://a.example.com" },
      { id: "b1", origin: "https://b.example.com" },
    ] as const

    const runPromise = runPerKeySequential({
      concurrency: 8,
      items: [...items],
      getKey: (item) => item.origin,
      worker: async (item) => {
        const active = (activeByOrigin.get(item.origin) ?? 0) + 1
        activeByOrigin.set(item.origin, active)
        if (active > 1) {
          throw new Error(`Overlap detected for origin ${item.origin}`)
        }

        started.push(item.id)
        await deferred[item.id].promise

        activeByOrigin.set(item.origin, active - 1)
      },
    })

    await flushPromises()

    expect(started).toEqual(expect.arrayContaining(["a1", "b1"]))
    expect(started).not.toContain("a2")

    deferred.a1.resolve()
    await flushPromises()
    expect(started).toContain("a2")

    deferred.a2.resolve()
    deferred.b1.resolve()

    await runPromise
  })

  it("stops dispatch after a worker error and waits for other active accounts", async () => {
    const active = createDeferred<void>()
    const started: string[] = []
    const failed = vi.fn()
    const run = runPerKeySequential({
      concurrency: 2,
      items: ["a1", "b1", "a2", "c1"],
      getKey: (id) => id.charAt(0),
      worker: async (id) => {
        started.push(id)
        if (id === "a1") throw new Error("storage unavailable")
        await active.promise
      },
    }).catch(failed)
    await flushPromises()
    expect(failed).not.toHaveBeenCalled()
    active.resolve()
    await run
    expect(failed).toHaveBeenCalledWith(new Error("storage unavailable"))
    expect(started).toEqual(["a1", "b1"])
  })

  it("does not start later queued items once continuation is cancelled", async () => {
    const started: string[] = []
    const first = createDeferred<void>()
    let shouldContinue = true

    const runPromise = runPerKeySequential({
      concurrency: 8,
      items: [
        { id: "a1", origin: "https://a.example.com" },
        { id: "a2", origin: "https://a.example.com" },
      ],
      getKey: (item) => item.origin,
      shouldContinue: () => shouldContinue,
      worker: async (item) => {
        started.push(item.id)
        await first.promise
      },
    })

    await flushPromises()
    expect(started).toEqual(["a1"])

    shouldContinue = false
    first.resolve()

    await runPromise
    expect(started).toEqual(["a1"])
  })
})

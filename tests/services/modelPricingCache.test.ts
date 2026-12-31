import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  MODEL_GROUP_ACCESS_EVIDENCE_KINDS,
  type ModelCatalogSnapshot,
} from "~/services/modelCatalog/snapshot"
import {
  MODEL_VENDOR_EVIDENCE_KINDS,
  type ModelVendorEvidence,
} from "~/services/models/modelDescriptor"
import { createDeferred } from "~~/tests/test-utils/deferred"

const createPricingResponse = (
  modelName: string,
  vendorEvidence?: ModelVendorEvidence,
): ModelCatalogSnapshot => ({
  success: true,
  groupRatios: {},
  groupAccess: {
    kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
    usableGroups: [],
  },
  data: [
    {
      model_name: modelName,
      ...(vendorEvidence === undefined ? {} : { vendorEvidence }),
      quota_type: 0,
      model_ratio: 1,
      model_price: 0,
      completion_ratio: 1,
      enable_groups: [],
      supported_endpoint_types: [],
    },
  ],
})

const mocks = vi.hoisted(() => {
  const storageMap = new Map<string, unknown>()
  const get = vi.fn(async (key: string) => structuredClone(storageMap.get(key)))
  const set = vi.fn(async (key: string, value: unknown) => {
    storageMap.set(key, value)
  })
  const logger = {
    error: vi.fn(),
  }

  class StorageMock {
    get = get
    set = set
  }

  return {
    storageMap,
    get,
    set,
    logger,
    StorageMock,
  }
})

vi.mock("@plasmohq/storage", () => ({
  Storage: mocks.StorageMock,
}))

vi.mock("~/utils/core/logger", () => ({
  createLogger: () => mocks.logger,
}))

describe("modelPricingCache", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.resetModules()
    vi.clearAllMocks()
    mocks.storageMap.clear()
  })

  it("reads the whole table once per concurrent wave with independent expiry", async () => {
    const { modelPricingCache } =
      await import("~/services/models/modelPricingCache")
    vi.spyOn(Date, "now").mockReturnValue(1000)
    const pricing = createPricingResponse("live")
    mocks.storageMap.set("modelCatalog_cache_v2", {
      current: { pricing, lastUpdated: 950 },
    })
    await expect(
      Promise.all([
        modelPricingCache.get("current", 100),
        modelPricingCache.get("current", 10),
        modelPricingCache.get("absent"),
        modelPricingCache.getEntry("current", 100),
        modelPricingCache.getEntry("current", 10),
      ]),
    ).resolves.toEqual([
      pricing,
      null,
      null,
      { pricing, lastUpdated: 950 },
      null,
    ])
    expect(mocks.get).toHaveBeenCalledTimes(1)
    mocks.storageMap.clear()
    await expect(modelPricingCache.get("current")).resolves.toBeNull()
    expect(mocks.get).toHaveBeenCalledTimes(2)
  })

  it("commits concurrent sets and invalidations in order with a single locked read and write", async () => {
    const { modelPricingCache } =
      await import("~/services/models/modelPricingCache")
    const pricing = createPricingResponse("latest")
    const duringWrite = createDeferred<void>()
    const release = createDeferred<void>()
    mocks.set.mockImplementationOnce(async (key, value) => {
      duringWrite.resolve()
      await release.promise
      mocks.storageMap.set(key, value)
    })
    const finished = vi.fn()
    const batch = Promise.all(
      [
        modelPricingCache.set("a", createPricingResponse("old")),
        modelPricingCache.invalidate("a"),
        modelPricingCache.set("b", pricing),
        modelPricingCache.set("a", pricing),
      ].map(async (pending) => {
        await pending
        finished()
      }),
    )
    await duringWrite.promise
    expect(finished).not.toHaveBeenCalled()
    const next = modelPricingCache.invalidate("b")
    release.resolve()
    await Promise.all([batch, next])
    expect(mocks.set).toHaveBeenCalledTimes(2)
    expect(mocks.get).toHaveBeenCalledTimes(2)
    await expect(modelPricingCache.get("a")).resolves.toEqual(pricing)
    await expect(modelPricingCache.get("b")).resolves.toBeNull()
  })

  it("queues a later quote behind an invalidation already waiting in another page", async () => {
    const { modelPricingCache: first } =
      await import("~/services/models/modelPricingCache")
    vi.resetModules()
    const { modelPricingCache: second } =
      await import("~/services/models/modelPricingCache")
    const release = createDeferred<void>()
    const queued = createDeferred<void>()
    let tail = release.promise
    let count = 0
    const request = (
      _name: string,
      _options: LockOptions,
      work: () => Promise<void>,
    ) => {
      tail = tail.then(work)
      if (++count === 2) queued.resolve()
      return tail
    }
    vi.stubGlobal("navigator", { locks: { request } })
    try {
      const old = first.set("a", createPricingResponse("old"))
      const clear = second.invalidate("a")
      await queued.promise
      const fresh = createPricingResponse("fresh")
      const latest = first.set("a", fresh)
      release.resolve()
      await Promise.all([old, clear, latest])
      await expect(second.get("a")).resolves.toEqual(fresh)
    } finally {
      release.resolve()
      vi.unstubAllGlobals()
    }
  })

  it("skips a canceled result during the locked read without losing other updates", async () => {
    const { modelPricingCache } =
      await import("~/services/models/modelPricingCache")
    const controller = new AbortController()
    const fresh = createPricingResponse("current")
    const read = createDeferred<unknown>()
    const started = createDeferred<void>()
    mocks.get.mockImplementationOnce(() => {
      started.resolve()
      return read.promise
    })
    const canceled = modelPricingCache.set(
      "same",
      createPricingResponse("old"),
      controller.signal,
    )
    const valid = modelPricingCache.set("other", fresh)
    await started.promise
    controller.abort()
    read.resolve({ same: { pricing: fresh, lastUpdated: Date.now() } })
    await Promise.all([canceled, valid])
    await expect(modelPricingCache.get("same")).resolves.toEqual(fresh)
    await expect(modelPricingCache.get("other")).resolves.toEqual(fresh)
  })

  it("does not rewrite storage when the whole batch is cancelled", async () => {
    const { modelPricingCache } =
      await import("~/services/models/modelPricingCache")
    const controller = new AbortController()
    const batch = ["a", "b"].map((key) =>
      modelPricingCache.set(key, createPricingResponse(key), controller.signal),
    )
    controller.abort()
    await Promise.all(batch)
    expect(mocks.set).not.toHaveBeenCalled()
  })

  it("accepts new writes after the browser rejects a lock request", async () => {
    const { modelPricingCache } =
      await import("~/services/models/modelPricingCache")
    const request = vi.fn().mockRejectedValueOnce(new Error("lock unavailable"))
    vi.stubGlobal("navigator", { locks: { request } })
    try {
      await modelPricingCache.set("failed", createPricingResponse("old"))
      expect(request).toHaveBeenCalledOnce()
      expect(mocks.set).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
    const fresh = createPricingResponse("fresh")
    await modelPricingCache.set("next", fresh)
    await expect(modelPricingCache.get("failed")).resolves.toBeNull()
    await expect(modelPricingCache.get("next")).resolves.toEqual(fresh)
  })

  it("isolates pending reads from writes and subsequent reads even if the old read resolves last", async () => {
    const { modelPricingCache } =
      await import("~/services/models/modelPricingCache")
    const old = createDeferred<unknown>()
    mocks.get.mockReturnValueOnce(old.promise)
    const before = modelPricingCache.get("a")
    const fresh = createPricingResponse("new")
    await modelPricingCache.set("a", fresh)
    await expect(modelPricingCache.get("a")).resolves.toEqual(fresh)
    old.resolve(undefined)
    await expect(before).resolves.toBeNull()
    await expect(modelPricingCache.get("a")).resolves.toEqual(fresh)
  })

  it("does not overwrite an unreadable table and releases a failed batch", async () => {
    const { modelPricingCache } =
      await import("~/services/models/modelPricingCache")
    const existing = createPricingResponse("existing")
    const pricing = createPricingResponse("new")
    mocks.storageMap.set("modelCatalog_cache_v2", {
      existing: { pricing: existing, lastUpdated: Date.now() },
    })
    mocks.get.mockRejectedValueOnce(new Error("unavailable"))
    await Promise.all([
      modelPricingCache.set("a", pricing),
      modelPricingCache.invalidate("existing"),
    ])
    expect(mocks.set).not.toHaveBeenCalled()
    await modelPricingCache.set("b", pricing)
    await expect(modelPricingCache.get("existing")).resolves.toEqual(existing)
    await expect(modelPricingCache.get("a")).resolves.toBeNull()
    await expect(modelPricingCache.get("b")).resolves.toEqual(pricing)
  })

  it("round-trips pricing rows with vendor evidence", async () => {
    vi.spyOn(Date, "now").mockReturnValue(1_000)

    const { modelPricingCache } =
      await import("~/services/models/modelPricingCache")

    const pricing = createPricingResponse("model-alpha", {
      kind: MODEL_VENDOR_EVIDENCE_KINDS.Publisher,
      name: "Example Publisher",
      externalId: "publisher-alpha",
    })

    await modelPricingCache.set("account-alpha", pricing)

    expect(mocks.set).toHaveBeenCalledWith(
      "modelCatalog_cache_v2",
      expect.objectContaining({
        "account-alpha": {
          pricing,
          lastUpdated: 1_000,
        },
      }),
    )

    await expect(modelPricingCache.get("account-alpha")).resolves.toEqual(
      pricing,
    )
  })

  it("accepts evidence-free pricing rows stored under the current key", async () => {
    const pricing = createPricingResponse("model-without-evidence")
    mocks.storageMap.set("modelCatalog_cache_v2", {
      "account-without-evidence": {
        pricing,
        lastUpdated: 1_000,
      },
    })
    vi.spyOn(Date, "now").mockReturnValue(1_000)

    const { modelPricingCache } =
      await import("~/services/models/modelPricingCache")

    await expect(
      modelPricingCache.get("account-without-evidence"),
    ).resolves.toEqual(pricing)
    expect(pricing.data[0]).not.toHaveProperty("vendorEvidence")
  })

  it.each([
    "v2",
    "v3",
    "v4",
    "v5",
    "v6",
    "v7",
    "v8",
    "v9",
    "v10",
    "v11",
    "v12",
    "v13",
    "v14",
    "v15",
    "v16",
    "v17",
    "v18",
    "v19",
    "v20",
    "v21",
    "v22",
    "v23",
    "v24",
    "v25",
    "v26",
    "v27",
    "v28",
  ])("ignores pricing entries stored under the %s key", async (version) => {
    mocks.storageMap.set(`modelPricing_cache_${version}`, {
      "account-legacy": {
        pricing: createPricingResponse("legacy-model"),
        lastUpdated: 1_000,
      },
    })
    vi.spyOn(Date, "now").mockReturnValue(1_000)

    const { modelPricingCache } =
      await import("~/services/models/modelPricingCache")

    await expect(modelPricingCache.get("account-legacy")).resolves.toBeNull()
    expect(mocks.get).toHaveBeenCalledWith("modelCatalog_cache_v2")
  })

  it("keeps independent vendor evidence for each account cache entry", async () => {
    vi.spyOn(Date, "now").mockReturnValue(1_000)

    const { modelPricingCache } =
      await import("~/services/models/modelPricingCache")
    const accountAlphaPricing = createPricingResponse("shared-model", {
      kind: MODEL_VENDOR_EVIDENCE_KINDS.Publisher,
      name: "Example Publisher",
    })
    const accountBetaPricing = createPricingResponse("shared-model", {
      kind: MODEL_VENDOR_EVIDENCE_KINDS.RoutingProvider,
      name: "Example Router",
    })

    await modelPricingCache.set("account-alpha", accountAlphaPricing)
    await modelPricingCache.set("account-beta", accountBetaPricing)

    expect(mocks.storageMap.get("modelCatalog_cache_v2")).toEqual({
      "account-alpha": {
        pricing: accountAlphaPricing,
        lastUpdated: 1_000,
      },
      "account-beta": {
        pricing: accountBetaPricing,
        lastUpdated: 1_000,
      },
    })
    await expect(modelPricingCache.get("account-alpha")).resolves.toEqual(
      accountAlphaPricing,
    )
    await expect(modelPricingCache.get("account-beta")).resolves.toEqual(
      accountBetaPricing,
    )
  })

  it("returns null for missing or expired cache entries", async () => {
    mocks.storageMap.set("modelCatalog_cache_v2", {
      missing: {
        pricing: { success: true, data: [] },
        lastUpdated: 1_000,
      },
      stale: {
        pricing: { success: true, data: [{ model_name: "stale-model" }] },
        lastUpdated: 1_000,
      },
    })

    vi.spyOn(Date, "now").mockReturnValue(1_000)

    const { MODEL_PRICING_CACHE_TTL_MS, modelPricingCache } =
      await import("~/services/models/modelPricingCache")

    await expect(modelPricingCache.get("absent")).resolves.toBeNull()

    vi.spyOn(Date, "now").mockReturnValue(
      1_000 + MODEL_PRICING_CACHE_TTL_MS + 1,
    )
    await expect(modelPricingCache.get("stale")).resolves.toBeNull()
  })

  it("preserves a concurrent healthy write during failed-account invalidation", async () => {
    const { modelPricingCache } =
      await import("~/services/models/modelPricingCache")
    const healthy = createPricingResponse("fresh")
    await modelPricingCache.set("failed", createPricingResponse("stale"))
    await Promise.all([
      modelPricingCache.set("healthy", healthy),
      modelPricingCache.invalidate("failed"),
    ])
    await expect(modelPricingCache.get("failed")).resolves.toBeNull()
    await expect(modelPricingCache.get("healthy")).resolves.toEqual(healthy)
  })

  it("invalidates only the requested account entry", async () => {
    mocks.storageMap.set("modelCatalog_cache_v2", {
      "account-1": {
        pricing: { success: true, data: [{ model_name: "gpt-4.1" }] },
        lastUpdated: 100,
      },
      "account-2": {
        pricing: { success: true, data: [{ model_name: "claude-3-7-sonnet" }] },
        lastUpdated: 200,
      },
    })

    const { modelPricingCache } =
      await import("~/services/models/modelPricingCache")

    await modelPricingCache.invalidate("account-1")

    expect(mocks.storageMap.get("modelCatalog_cache_v2")).toEqual({
      "account-2": {
        pricing: { success: true, data: [{ model_name: "claude-3-7-sonnet" }] },
        lastUpdated: 200,
      },
    })
  })

  it("swallows storage read failures and returns null", async () => {
    mocks.get.mockRejectedValueOnce(new Error("storage read failed"))

    const { modelPricingCache } =
      await import("~/services/models/modelPricingCache")

    await expect(modelPricingCache.get("account-1")).resolves.toBeNull()
    expect(mocks.logger.error).toHaveBeenCalledWith(
      "Failed to get cache",
      expect.any(Error),
    )
  })

  it("swallows storage write failures for set and invalidate operations", async () => {
    mocks.storageMap.set("modelCatalog_cache_v2", {
      "account-1": {
        pricing: { success: true, data: [] },
        lastUpdated: 100,
      },
    })
    mocks.set
      .mockRejectedValueOnce(new Error("storage write failed"))
      .mockRejectedValueOnce(new Error("storage delete failed"))

    const { modelPricingCache } =
      await import("~/services/models/modelPricingCache")

    await expect(
      modelPricingCache.set("account-2", {
        success: true,
        data: [{ model_name: "gpt-4.1" }],
      } as any),
    ).resolves.toBeUndefined()
    await expect(
      modelPricingCache.invalidate("account-1"),
    ).resolves.toBeUndefined()

    expect(mocks.logger.error).toHaveBeenCalledWith(
      "Failed to set cache",
      expect.any(Error),
    )
    expect(mocks.logger.error).toHaveBeenCalledWith(
      "Failed to invalidate cache",
      expect.any(Error),
    )
  })
})

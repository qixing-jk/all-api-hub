import { QueryClient } from "@tanstack/react-query"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { createModelPricingQueryKey } from "~/features/ModelList/catalog/modelDataQueryPolicy"
import { MODEL_LIST_QUERY_KEYS } from "~/features/ModelList/catalog/modelDataStates"
import * as apiAdapterRegistry from "~/services/apiAdapters/registry"
import { MODEL_LIST_DATA_ERROR_CODES } from "~/services/modelCatalog/errors"
import {
  createModelPricingCacheKey,
  loadAccountCatalogModelSource,
  loadAccountModelCatalog,
  loadAccountModelCatalogForModel,
} from "~/services/modelCatalog/loader"
import {
  MODEL_GROUP_ACCESS_EVIDENCE_KINDS,
  type ModelCatalogSnapshot,
} from "~/services/modelCatalog/snapshot"
import { modelPricingCache } from "~/services/models/modelPricingCache"
import { modelListExecution } from "~~/tests/services/protectionBypass/fixtures"
import { buildDisplaySiteData } from "~~/tests/test-utils/factories"

vi.mock("~/services/models/modelPricingCache", () => ({
  modelPricingCache: { get: vi.fn(), set: vi.fn(), invalidate: vi.fn() },
}))

describe("account catalog loader", () => {
  it("rejects account catalog loading when no supported source route exists", async () => {
    const account = buildDisplaySiteData({ siteType: SITE_TYPES.VO_API_V2 })
    await expect(
      loadAccountCatalogModelSource({ account, modelId: "gpt-4o" }),
    ).rejects.toMatchObject({
      code: MODEL_LIST_DATA_ERROR_CODES.UNSUPPORTED_SOURCE,
    })
  })

  it("loads only a requested model through the model-scoped pricing capability", async () => {
    const account = buildDisplaySiteData({ siteType: SITE_TYPES.NEW_API })
    const scopedPricing = {
      data: [{ model_name: "gpt-4o", model_ratio: 1 }],
      success: true,
      groupRatios: {},
      groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE },
    } as ModelCatalogSnapshot
    const fetchPricing = vi.fn()
    const fetchPricingForModel = vi.fn().mockResolvedValue(scopedPricing)

    const result = await loadAccountModelCatalogForModel({
      account,
      modelId: "gpt-4o",
      capability: { fetchPricing, fetchPricingForModel },
    })

    expect(fetchPricingForModel).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: account.id }),
      "gpt-4o",
    )
    expect(fetchPricing).not.toHaveBeenCalled()
    expect(result).toEqual(scopedPricing)
    expect(modelPricingCache.set).not.toHaveBeenCalled()
  })

  it("uses the whole-catalog adapter and returns only the requested model when needed", async () => {
    const account = buildDisplaySiteData({ siteType: SITE_TYPES.NEW_API })
    const catalog = {
      data: [
        { model_name: "gpt-4o", model_ratio: 1 },
        { model_name: "unrelated-model", model_ratio: 2 },
      ],
      success: true,
      groupRatios: {},
      groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE },
    } as ModelCatalogSnapshot
    const fetchPricing = vi.fn().mockResolvedValue(catalog)

    const result = await loadAccountModelCatalogForModel({
      account,
      modelId: "gpt-4o",
      capability: { fetchPricing },
    })

    expect(fetchPricing).toHaveBeenCalledOnce()
    expect(result).toBeDefined()
    expect(result!.data).toEqual([{ model_name: "gpt-4o", model_ratio: 1 }])
    expect(modelPricingCache.set).not.toHaveBeenCalled()
  })

  it("keeps all aliases of the refreshed model in response order", async () => {
    const token = { model_name: "gpt-4o-mini", model_ratio: 0.5 }
    const call = {
      model_name: "openai/gpt-4o-mini",
      quota_type: 1,
      model_price: 1,
    }
    const fetchPricing = vi.fn().mockResolvedValue({
      ...emptyPricing,
      data: [token, { model_name: "other" }, call],
    })
    const result = await loadAccountModelCatalogForModel({
      account: buildDisplaySiteData({ siteType: SITE_TYPES.NEW_API }),
      modelId: "gpt-4o-mini",
      identity: (name) => name.replace(/^openai\//, ""),
      capability: { fetchPricing },
    })
    expect(result).toBeDefined()
    expect(result!.data).toEqual([token, call])
    expect(fetchPricing).toHaveBeenCalledOnce()
    expect(modelPricingCache.set).not.toHaveBeenCalled()
  })

  it("classifies a successful catalog that omits the requested model as not found", async () => {
    const account = buildDisplaySiteData({ siteType: SITE_TYPES.NEW_API })
    const fetchPricing = vi.fn().mockResolvedValue({
      ...emptyPricing,
      data: [{ model_name: "other-model", model_ratio: 1 }],
    })
    const capabilities = apiAdapterRegistry.getSiteTypeCapabilities(
      account.siteType,
    )
    vi.spyOn(apiAdapterRegistry, "getSiteTypeCapabilities").mockReturnValue({
      ...capabilities,
      account: {
        ...capabilities.account,
        modelPricing: { fetchPricing },
      },
    })

    const result = await loadAccountCatalogModelSource({
      account,
      modelId: "gpt-4o",
    })

    expect(result.contexts).toEqual([])
    expect(result.notFoundSourceIds).toEqual([account.id])
    expect(result.failedSourceIds).toBeUndefined()
    expect(fetchPricing).toHaveBeenCalledOnce()
    vi.restoreAllMocks()
  })

  it.each([
    [SITE_TYPES.CUBENCE, undefined],
    [SITE_TYPES.RIGHT_CODE, undefined],
    [SITE_TYPES.RELAYFOR, "pricing-source-notes-v1"],
    [SITE_TYPES.RIX_API, undefined],
    [SITE_TYPES.QULINK, "points-routes-v1"],
  ] as const)(
    "retires old %s pricing snapshots after contract repairs",
    async (siteType, oldVersion) => {
      const account = buildDisplaySiteData({ siteType })
      const oldFields = [
        account.id,
        account.baseUrl,
        account.userId,
        account.siteType,
        account.authType,
        ...(oldVersion ? [oldVersion] : []),
      ]
      const stale: ModelCatalogSnapshot = {
        success: true,
        data: [],
        groupRatios: {},
        groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE },
      }
      vi.mocked(modelPricingCache.get).mockImplementation(async (key) =>
        key === oldFields.join("|") ? stale : null,
      )
      const fetchPricing = vi.fn().mockResolvedValue(stale)
      const result = await loadAccountModelCatalog({
        account,
        capability: { fetchPricing },
      })
      expect(result.cacheHit).toBe(false)
      expect(fetchPricing).toHaveBeenCalledOnce()
      const queryClient = new QueryClient()
      queryClient.setQueryData(
        [MODEL_LIST_QUERY_KEYS.PRICING, ...oldFields],
        stale,
      )
      expect(
        queryClient.getQueryData(createModelPricingQueryKey(account)),
      ).toBeUndefined()
      queryClient.clear()
    },
  )

  it("versions both persisted and in-memory pricing caches by adapter revision", () => {
    const legacy = buildDisplaySiteData({ siteType: SITE_TYPES.NEW_API })
    const versioned = buildDisplaySiteData({ siteType: SITE_TYPES.KRILL })
    expect(createModelPricingCacheKey(legacy)).not.toContain(
      "pricing-source-notes-v1",
    )
    expect(createModelPricingCacheKey(versioned)).toContain(
      "pricing-source-notes-v1",
    )
    expect(createModelPricingQueryKey(versioned)).toContain(
      "pricing-source-notes-v1",
    )
    expect(createModelPricingQueryKey(legacy)).not.toContain(
      "pricing-source-notes-v1",
    )
  })
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(modelPricingCache.get).mockResolvedValue(null)
  })

  const emptyPricing: ModelCatalogSnapshot = {
    data: [],
    success: true,
    groupRatios: {},
    groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE },
  }

  it.each([SITE_TYPES.NEW_API, SITE_TYPES.AIHUBMIX])(
    "allows %s account pricing reads to use the Model List policy",
    async (siteType) => {
      const fetchPricing = vi.fn().mockResolvedValue(emptyPricing)
      await loadAccountModelCatalog({
        account: buildDisplaySiteData({ siteType }),
        capability: { fetchPricing },
      })
      expect(fetchPricing).toHaveBeenCalledWith(
        expect.objectContaining({
          siteType,
          allowAccountCredentialRecovery: true,
          directRequestReason: undefined,
          protectionBypassExecution: modelListExecution,
        }),
      )
    },
  )

  it("leaves pricing admission to the adapter for incomplete display credentials", async () => {
    const account = buildDisplaySiteData({
      siteType: SITE_TYPES.NEW_API,
      token: "",
      userId: "",
    })
    const fetchPricing = vi.fn().mockResolvedValue(emptyPricing)
    await loadAccountModelCatalog({ account, capability: { fetchPricing } })
    expect(fetchPricing.mock.calls[0]?.[0]).toMatchObject({
      auth: { userId: "", accessToken: "" },
      accountId: account.id,
    })
  })

  it("rejects missing access evidence before caching a model array", async () => {
    const fetchPricing = vi
      .fn()
      .mockResolvedValue({ data: [], success: true, groupRatios: {} })
    await expect(
      loadAccountModelCatalog({
        account: buildDisplaySiteData(),
        capability: { fetchPricing },
      }),
    ).rejects.toMatchObject({ code: "INVALID_FORMAT" })
    expect(modelPricingCache.set).not.toHaveBeenCalled()
  })

  it("keeps authoritative empty access intact when caching a free group price", async () => {
    const pricing: ModelCatalogSnapshot = {
      data: [],
      success: true,
      groupRatios: { default: 0 },
      groupAccess: {
        kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
        usableGroups: [],
      },
    }
    const { signal } = new AbortController()
    const result = await loadAccountModelCatalog({
      account: buildDisplaySiteData(),
      capability: { fetchPricing: vi.fn().mockResolvedValue(pricing) },
      abortSignal: signal,
    })
    expect(result).toEqual({ pricing, cacheHit: false })
    expect(modelPricingCache.set).toHaveBeenCalledWith(
      expect.any(String),
      pricing,
      signal,
    )
  })
  it("does not publish or cache a late result after caller cancellation", async () => {
    const controller = new AbortController()
    const reason = new DOMException("Cancelled", "AbortError")
    const pricing: ModelCatalogSnapshot = {
      data: [],
      success: true,
      groupRatios: {},
      groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE },
    }
    await expect(
      loadAccountModelCatalog({
        account: buildDisplaySiteData(),
        abortSignal: controller.signal,
        capability: {
          fetchPricing: vi.fn().mockImplementation(async () => {
            controller.abort(reason)
            return pricing
          }),
        },
      }),
    ).rejects.toBe(reason)
    expect(modelPricingCache.set).not.toHaveBeenCalled()
  })
})

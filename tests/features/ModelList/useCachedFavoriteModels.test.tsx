import { act, renderHook, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { createAccountSource } from "~/features/ModelList/catalog/modelManagementSources"
import type { useModelListData } from "~/features/ModelList/catalog/useModelListData"
import type { CalculatedModelItem } from "~/features/ModelList/presentation/modelListItems"
import { useCachedFavoriteModels } from "~/features/ModelList/workbench/useCachedFavoriteModels"
import type { ModelCatalogSnapshot } from "~/services/modelCatalog/snapshot"
import { modelPricingCache } from "~/services/models/modelPricingCache"
import { buildDisplaySiteData } from "~~/tests/test-utils/factories"

const { filteredModels, useFilteredModelsMock } = vi.hoisted(() => {
  const filteredModels: CalculatedModelItem[] = []
  return { filteredModels, useFilteredModelsMock: vi.fn() }
})

vi.mock("~/features/ModelList/filtering/useFilteredModels", () => ({
  useFilteredModels: (...args: unknown[]) => useFilteredModelsMock(...args),
}))

vi.mock("~/services/modelCatalog/admission", () => ({
  hasValidCatalogFacts: () => true,
}))

vi.mock("~/services/modelList/providerCatalogAdmission", () => ({
  isValidProviderModelCatalogPricing: () => true,
}))

const filters = {
  modelMetadata: [],
} as unknown as ReturnType<typeof useModelListData>["favoritePricing"]

function testItem(accountId: string, modelName: string): CalculatedModelItem {
  const account = buildDisplaySiteData({
    id: accountId,
    siteType: SITE_TYPES.NEW_API,
  })
  return {
    model: { model_name: modelName },
    source: createAccountSource(account),
  } as CalculatedModelItem
}

function pricing(modelNames: string[]): ModelCatalogSnapshot {
  return {
    data: modelNames.map((model_name) => ({ model_name })),
  } as ModelCatalogSnapshot
}

describe("useCachedFavoriteModels", () => {
  beforeEach(() => {
    filteredModels.length = 0
    useFilteredModelsMock
      .mockReset()
      .mockImplementation((params: { selectedSource: unknown }) => ({
        filteredModels: params.selectedSource ? filteredModels : [],
      }))
    vi.restoreAllMocks()
  })

  it("leaves live models unchanged when no favorite has a cached observation", async () => {
    const accounts = [
      buildDisplaySiteData({ id: "north", siteType: SITE_TYPES.NEW_API }),
    ]
    const read = vi.spyOn(modelPricingCache, "getEntry").mockResolvedValue(null)
    const live = [testItem("north", "model")]
    const { result } = renderHook(() =>
      useCachedFavoriteModels(
        true,
        accounts,
        new Set(["model"]),
        (id) => id,
        filters,
        live,
      ),
    )
    await waitFor(() => expect(read).toHaveBeenCalledOnce())
    expect(result.current).toBe(live)
    expect(
      useFilteredModelsMock.mock.calls.at(-1)?.[0].pricingContexts,
    ).toEqual([])
  })

  it("deduplicates shared provider observations and drops cached non-favorite rows", async () => {
    const accounts = [
      buildDisplaySiteData({ id: "first", siteType: SITE_TYPES.OPENROUTER }),
      buildDisplaySiteData({ id: "second", siteType: SITE_TYPES.OPENROUTER }),
    ]
    vi.spyOn(modelPricingCache, "getEntry").mockResolvedValue({
      pricing: pricing(["favorite", "other-model"]),
      lastUpdated: 123,
    })
    renderHook(() =>
      useCachedFavoriteModels(
        true,
        accounts,
        new Set(["favorite"]),
        (id) => id,
        filters,
        [],
      ),
    )
    await waitFor(() =>
      expect(modelPricingCache.getEntry).toHaveBeenCalledTimes(2),
    )
    await waitFor(() =>
      expect(
        useFilteredModelsMock.mock.calls.at(-1)?.[0].pricingContexts,
      ).toHaveLength(1),
    )
    expect(
      useFilteredModelsMock.mock.calls.at(-1)?.[0].pricingContexts[0].pricing
        .data,
    ).toEqual([{ model_name: "favorite" }])
  })

  it("reads admitted direct-pricing cache, filters it to favorites, and merges unique sources", async () => {
    const account = buildDisplaySiteData({
      id: "north",
      siteType: SITE_TYPES.NEW_API,
    })
    const accounts = [account]
    const ids = new Set(["gpt-4o"])
    const identity = (id: string) => id.toLowerCase()
    const live = [testItem("north", "GPT-4o")]
    const cached = testItem("north", "gpt-4o")
    const cacheRead = vi
      .spyOn(modelPricingCache, "getEntry")
      .mockResolvedValue({
        pricing: pricing(["gpt-4o", "other-model"]),
        lastUpdated: 123,
      })
    filteredModels.push(cached)
    const { result } = renderHook(() =>
      useCachedFavoriteModels(true, accounts, ids, identity, filters, live),
    )

    await waitFor(() => expect(result.current).toHaveLength(1))
    expect(result.current).toEqual(live)
    expect(cacheRead).toHaveBeenCalledOnce()
    const parameters = useFilteredModelsMock.mock.calls.at(-1)?.[0]
    expect(parameters.pricingContexts).toHaveLength(1)
    expect(parameters.pricingContexts[0].pricing.data).toEqual([
      { model_name: "gpt-4o" },
    ])
    expect(parameters.searchTerm).toBe("")
  })

  it("ignores an outdated cache response after deactivation", async () => {
    const account = buildDisplaySiteData({
      id: "north",
      siteType: SITE_TYPES.NEW_API,
    })
    const accounts = [account]
    const ids = new Set(["gpt-4o"])
    const identity = (id: string) => id
    const live: CalculatedModelItem[] = []
    const finishReads: Array<
      (entry: { pricing: ModelCatalogSnapshot; lastUpdated: number }) => void
    > = []
    vi.spyOn(modelPricingCache, "getEntry").mockImplementation(
      () =>
        new Promise((resolve) => {
          finishReads.push(resolve)
        }),
    )
    filteredModels.push(testItem("north", "gpt-4o"))
    const { result, rerender } = renderHook(
      ({ enabled }) =>
        useCachedFavoriteModels(
          enabled,
          accounts,
          ids,
          identity,
          filters,
          live,
        ),
      { initialProps: { enabled: true } },
    )

    await waitFor(() => expect(finishReads).toHaveLength(1))
    rerender({ enabled: false })
    filteredModels.length = 0
    rerender({ enabled: true })
    await waitFor(() => expect(finishReads).toHaveLength(2))
    await act(async () => {
      finishReads[0]?.({ pricing: pricing(["gpt-4o"]), lastUpdated: 123 })
    })
    expect(result.current).toBe(live)
    expect(
      useFilteredModelsMock.mock.calls.at(-1)?.[0].pricingContexts,
    ).toEqual([])
    await act(async () => {
      finishReads[1]?.({ pricing: pricing(["gpt-4o"]), lastUpdated: 456 })
    })
    await waitFor(() =>
      expect(
        useFilteredModelsMock.mock.calls.at(-1)?.[0].pricingContexts,
      ).toHaveLength(1),
    )
  })

  it("uses the provider catalog identity and its shorter cache lifetime", async () => {
    const account = buildDisplaySiteData({
      id: "router-account",
      siteType: SITE_TYPES.OPENROUTER,
    })
    const accounts = [account]
    const ids = new Set(["provider/model"])
    const cacheRead = vi
      .spyOn(modelPricingCache, "getEntry")
      .mockResolvedValue({
        pricing: pricing(["provider/model"]),
        lastUpdated: 456,
      })
    const { result } = renderHook(() =>
      useCachedFavoriteModels(true, accounts, ids, (id) => id, filters, []),
    )

    await waitFor(() =>
      expect(
        useFilteredModelsMock.mock.calls.at(-1)?.[0].pricingContexts,
      ).toHaveLength(1),
    )
    expect(result.current).toEqual([])
    expect(cacheRead).toHaveBeenCalledWith(
      expect.stringContaining("provider-catalog"),
      expect.any(Number),
    )
    expect(
      useFilteredModelsMock.mock.calls.at(-1)?.[0].pricingContexts[0]
        .sourceIdentity,
    ).toMatchObject({
      kind: "provider-catalog",
      provider: SITE_TYPES.OPENROUTER,
    })
  })
})

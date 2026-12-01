import { describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { createAccountSource } from "~/features/ModelList/catalog/modelManagementSources"
import { projectModelListMetadata } from "~/features/ModelList/catalog/modelMetadataProjection"
import { prepareModelListSource } from "~/features/ModelList/catalog/sourcePreparation"
import { createModelMetadataIndex } from "~/features/ModelList/filtering/modelCapabilityFilters"
import { createModelListFilterPipeline } from "~/features/ModelList/filtering/modelFiltering"
import { MODEL_LIST_BILLING_MODES } from "~/features/ModelList/pricing/billingModes"
import { createKimiOpenPlatformProviderModelCatalog } from "~/services/apiAdapters/kimiOpenPlatform/providerModelCatalog"
import * as kimiService from "~/services/apiService/kimiOpenPlatform"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import type { KimiPricingDocEntry } from "~/services/kimiOpenPlatform/pricingDoc"
import {
  MODEL_CATALOG_SCOPES,
  MODEL_PRICE_PRECISION_KINDS,
  MODEL_PRICE_SOURCE_KINDS,
  MODEL_UNAVAILABLE_PRICE_REASONS,
} from "~/services/modelList/pricingModel"
import { isValidProviderModelCatalogPricing } from "~/services/modelList/providerCatalogAdmission"
import { quoteCanonicalModelPrice } from "~/services/modelPricing/quoteCanonicalModelPrice"
import { buildModelListAccountFixture } from "~~/tests/test-utils/modelListSource"

vi.mock("~/services/apiService/kimiOpenPlatform", () => ({
  fetchKimiAccountModelCatalog: vi.fn(),
  fetchKimiPricingDoc: vi.fn(),
}))

const usdEntry = (
  modelId: string,
  inputPrice: number,
  outputPrice: number,
  cacheReadPrice?: number,
): KimiPricingDocEntry => ({
  modelId,
  currency: "USD",
  inputPrice,
  outputPrice,
  ...(cacheReadPrice === undefined ? {} : { cacheReadPrice }),
})

const cnyEntry = (
  modelId: string,
  inputPrice: number,
  outputPrice: number,
): KimiPricingDocEntry => ({
  modelId,
  currency: "CNY",
  inputPrice,
  outputPrice,
})

const personalizedRequest = {
  accountId: "acc-1",
  credential: "console-jwt",
}

describe("kimiOpenPlatform provider model catalog", () => {
  it("filters known CNY token billing independently of legacy USD availability", async () => {
    vi.mocked(kimiService.fetchKimiPricingDoc).mockResolvedValueOnce([
      cnyEntry("kimi", 2, 8),
    ])
    const pricing = await createKimiOpenPlatformProviderModelCatalog(
      SITE_TYPES.KIMI,
    ).fetchPricing({})
    const model = pricing.data[0]!
    expect(
      quoteCanonicalModelPrice(
        model,
        { purpose: "token-index", usage: { input: 1, output: 0 } },
        { groupMultiplier: 1, cnyPerUsd: 7 },
      ).amount,
    ).toBeCloseTo(2 / 7)
    const prepared = prepareModelListSource({
      source: createAccountSource(
        buildModelListAccountFixture(SITE_TYPES.KIMI),
      ),
      pricing,
    })
    const items = projectModelListMetadata(
      prepared.items,
      createModelMetadataIndex([]),
    )
    const filter = (
      selectedBillingMode:
        | typeof MODEL_LIST_BILLING_MODES.PER_CALL
        | typeof MODEL_LIST_BILLING_MODES.TOKEN_BASED,
    ) =>
      createModelListFilterPipeline({
        items,
        filters: {
          searchTerm: "",
          selectedBillingMode,
          selectedGroups: [],
          selectedModelCapabilities: [],
        },
        supportsModelCapabilityFilter: false,
        isAllAccounts: false,
        accountFilterAccountIds: [],
        getGroupCandidates: () => undefined,
      }).accountFilteredBaseRawModels
    expect(filter(MODEL_LIST_BILLING_MODES.PER_CALL)).toHaveLength(0)
    expect(filter(MODEL_LIST_BILLING_MODES.TOKEN_BASED)).toHaveLength(1)
  })

  it("preserves published cache TTL rates and context limits", async () => {
    vi.mocked(kimiService.fetchKimiPricingDoc).mockResolvedValueOnce([
      {
        ...usdEntry("kimi-k3", 3, 15, 0.3),
        cacheWritePrice: 3,
        cacheWrite1hPrice: 6,
        contextLength: 1048576,
      },
    ])
    const capability = createKimiOpenPlatformProviderModelCatalog(
      SITE_TYPES.KIMI_GLOBAL,
    )
    const response = await capability.fetchPricing({})
    expect(response.data[0]).toMatchObject({
      token_price_usd_per_million: { cache_write: 3 },
      pricingPlan: {
        rates: {
          cacheWrite: { amount: 3, currency: "USD" },
          cacheWrite1h: { amount: 6, currency: "USD" },
        },
        limits: { totalTokens: 1048576 },
      },
    })
  })

  it("redacts network error credentials while preserving TypeError classification", async () => {
    vi.mocked(kimiService.fetchKimiAccountModelCatalog).mockRejectedValueOnce(
      new TypeError("cannot fetch console-jwt"),
    )
    const capability = createKimiOpenPlatformProviderModelCatalog(
      SITE_TYPES.KIMI_GLOBAL,
    )
    await expect(
      capability.personalized!.fetchPricing(personalizedRequest),
    ).rejects.toMatchObject({
      name: "TypeError",
      message: "cannot fetch [REDACTED]",
    })
  })

  it("propagates pricing cancellation instead of returning a fallback catalog", async () => {
    const error = new DOMException("aborted", "AbortError")
    vi.mocked(kimiService.fetchKimiAccountModelCatalog).mockResolvedValueOnce([
      { id: "kimi-k3" },
    ])
    vi.mocked(kimiService.fetchKimiPricingDoc).mockRejectedValueOnce(error)
    const capability = createKimiOpenPlatformProviderModelCatalog(
      SITE_TYPES.KIMI_GLOBAL,
    )
    await expect(
      capability.personalized!.fetchPricing(personalizedRequest),
    ).rejects.toBe(error)
  })
  it("redacts account credentials from disclosed catalog failures while preserving classification", async () => {
    vi.mocked(kimiService.fetchKimiAccountModelCatalog).mockRejectedValueOnce(
      new ApiError(
        "invalid console-jwt",
        401,
        "models",
        API_ERROR_CODES.HTTP_401,
      ),
    )
    const capability = createKimiOpenPlatformProviderModelCatalog(
      SITE_TYPES.KIMI_GLOBAL,
    )
    await expect(
      capability.personalized!.fetchPricing(personalizedRequest),
    ).rejects.toMatchObject({
      code: API_ERROR_CODES.HTTP_401,
      message: "invalid [REDACTED]",
    })
  })
  it("scopes its published source per deployment", () => {
    const global = createKimiOpenPlatformProviderModelCatalog(
      SITE_TYPES.KIMI_GLOBAL,
    )
    const china = createKimiOpenPlatformProviderModelCatalog(SITE_TYPES.KIMI)

    expect(global.source.provider).toBe(SITE_TYPES.KIMI_GLOBAL)
    expect(china.source.provider).toBe(SITE_TYPES.KIMI)
    expect(global.source.id).not.toBe(china.source.id)
  })

  it("refuses a site type that is not a Kimi deployment", () => {
    expect(() =>
      createKimiOpenPlatformProviderModelCatalog(SITE_TYPES.OPENROUTER),
    ).toThrow("unknown_kimi_site_type")
  })

  it("prices the account's own catalogue from the published USD table", async () => {
    vi.mocked(kimiService.fetchKimiAccountModelCatalog).mockResolvedValueOnce([
      { id: "kimi-k2.6" },
    ])
    vi.mocked(kimiService.fetchKimiPricingDoc).mockResolvedValueOnce([
      usdEntry("kimi-k2.6", 0.95, 4, 0.16),
      usdEntry("kimi-k3", 3, 15, 0.3),
    ])

    const capability = createKimiOpenPlatformProviderModelCatalog(
      SITE_TYPES.KIMI_GLOBAL,
    )
    const response =
      await capability.personalized!.fetchPricing(personalizedRequest)

    expect(
      isValidProviderModelCatalogPricing(response, SITE_TYPES.KIMI_GLOBAL),
    ).toBe(true)
    expect(response.model_list_source.catalogScope).toBe(
      MODEL_CATALOG_SCOPES.PERSONALIZED,
    )
    expect(response.model_list_source.actionPolicy).toMatchObject({
      supportsTokenCompatibility: true,
      supportsCredentialVerification: true,
      supportsBatchCredentialVerification: true,
      supportsCliVerification: true,
    })
    expect(response.model_list_source.supportsPricing).toBe(true)
    expect(response.data).toEqual([
      expect.objectContaining({
        model_name: "kimi-k2.6",
        token_price_usd_per_million: {
          input: 0.95,
          output: 4,
          cache_read: 0.16,
        },
        price_metadata: {
          source: MODEL_PRICE_SOURCE_KINDS.PROVIDER_CATALOG,
          precision: MODEL_PRICE_PRECISION_KINDS.EXACT,
        },
      }),
    ])
  })

  it("lists a model the published table does not price, without a price", async () => {
    vi.mocked(kimiService.fetchKimiAccountModelCatalog).mockResolvedValueOnce([
      { id: "kimi-k2.6" },
    ])
    vi.mocked(kimiService.fetchKimiPricingDoc).mockResolvedValueOnce([
      usdEntry("kimi-k3", 3, 15),
    ])

    const capability = createKimiOpenPlatformProviderModelCatalog(
      SITE_TYPES.KIMI_GLOBAL,
    )
    const response =
      await capability.personalized!.fetchPricing(personalizedRequest)

    expect(response.data[0]?.token_price_usd_per_million).toBeUndefined()
    expect(response.data[0]?.price_metadata).toEqual({
      source: MODEL_PRICE_SOURCE_KINDS.PROVIDER_CATALOG,
      precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
      unavailable_reason:
        MODEL_UNAVAILABLE_PRICE_REASONS.OFFICIAL_PRICE_MISSING,
    })
  })

  it("never relabels a table published in another currency as the USD price", async () => {
    vi.mocked(kimiService.fetchKimiAccountModelCatalog).mockResolvedValueOnce([
      { id: "kimi-k3" },
    ])
    vi.mocked(kimiService.fetchKimiPricingDoc).mockResolvedValueOnce([
      cnyEntry("kimi-k3", 20, 100),
    ])

    const capability = createKimiOpenPlatformProviderModelCatalog(
      SITE_TYPES.KIMI,
    )
    const response =
      await capability.personalized!.fetchPricing(personalizedRequest)

    expect(response.data[0]?.token_price_usd_per_million).toBeUndefined()
    expect(response.model_list_source.supportsPricing).toBe(true)
    expect(response.data[0]?.pricingPlan?.rates.input).toEqual({
      amount: 20,
      currency: "CNY",
      unit: "token",
      per: 1000000,
    })
    expect(
      quoteCanonicalModelPrice(
        response.data[0]!,
        { purpose: "request", usage: { input: 1000000, output: 0 } },
        { currency: "CNY" },
      ),
    ).toMatchObject({ amount: 20, currency: "CNY" })
    expect(response.data[0]?.price_metadata).toEqual({
      source: MODEL_PRICE_SOURCE_KINDS.PROVIDER_CATALOG,
      precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
      unavailable_reason:
        MODEL_UNAVAILABLE_PRICE_REASONS.PRICING_SOURCE_UNAVAILABLE,
    })
  })

  it("rejects an empty account catalog so the loader can use the public source", async () => {
    vi.mocked(kimiService.fetchKimiAccountModelCatalog).mockResolvedValueOnce(
      [],
    )
    const capability = createKimiOpenPlatformProviderModelCatalog(
      SITE_TYPES.KIMI_GLOBAL,
    )
    await expect(
      capability.personalized!.fetchPricing(personalizedRequest),
    ).rejects.toThrow("kimi_model_list_empty")
  })

  it("rejects an unrecognized public document instead of caching an empty success", async () => {
    vi.mocked(kimiService.fetchKimiPricingDoc).mockResolvedValueOnce([])
    const capability = createKimiOpenPlatformProviderModelCatalog(
      SITE_TYPES.KIMI_GLOBAL,
    )
    await expect(capability.fetchPricing({})).rejects.toThrow(
      "invalid_kimi_pricing_doc",
    )
  })

  it("keeps the account's models when the price table cannot be read", async () => {
    vi.mocked(kimiService.fetchKimiAccountModelCatalog).mockResolvedValueOnce([
      { id: "kimi-k2.6" },
    ])
    vi.mocked(kimiService.fetchKimiPricingDoc).mockRejectedValueOnce(
      new Error("docs unavailable"),
    )

    const capability = createKimiOpenPlatformProviderModelCatalog(
      SITE_TYPES.KIMI_GLOBAL,
    )
    const response =
      await capability.personalized!.fetchPricing(personalizedRequest)

    expect(response.data.map((row) => row.model_name)).toEqual(["kimi-k2.6"])
    expect(response.model_list_source.supportsPricing).toBe(false)
  })

  it("publishes the platform table as the provider-wide source", async () => {
    vi.mocked(kimiService.fetchKimiPricingDoc).mockResolvedValueOnce([
      usdEntry("kimi-k3", 3, 15, 0.3),
      usdEntry("kimi-k2.6", 0.95, 4, 0.16),
    ])

    const capability = createKimiOpenPlatformProviderModelCatalog(
      SITE_TYPES.KIMI_GLOBAL,
    )
    const response = await capability.fetchPricing({})

    expect(
      isValidProviderModelCatalogPricing(response, SITE_TYPES.KIMI_GLOBAL),
    ).toBe(true)
    expect(response.model_list_source.catalogScope).toBe(
      MODEL_CATALOG_SCOPES.PROVIDER,
    )
    expect(response.data.map((row) => row.model_name)).toEqual([
      "kimi-k3",
      "kimi-k2.6",
    ])
  })
})

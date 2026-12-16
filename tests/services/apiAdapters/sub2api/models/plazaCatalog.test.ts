import { beforeEach, describe, expect, it, vi } from "vitest"

import { sub2ApiCapabilities } from "~/services/apiAdapters/sub2api"
import { fetchSub2ApiData } from "~/services/apiService/sub2api/account/dashboardRequest"
import { fetchSub2ApiPricingCatalogs } from "~/services/apiService/sub2api/models/pricingCatalog"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import {
  isModelPriceUnavailable,
  MODEL_PRICING_BILLING_TYPES,
} from "~/services/modelList/pricingModel"
import { AuthTypeEnum } from "~/types"

vi.mock("~/services/apiService/sub2api/account/dashboardRequest", () => ({
  fetchSub2ApiData: vi.fn(),
}))

const request = {
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  baseUrl: "https://station.example",
  auth: { authType: AuthTypeEnum.AccessToken, accessToken: "account-token" },
}

const readCatalog = () =>
  sub2ApiCapabilities.account!.modelPricing!.fetchPricing(request)

describe("Sub2API account catalog", () => {
  beforeEach(() => {
    vi.mocked(fetchSub2ApiData).mockReset()
  })

  it("preserves the catalog when a new price field arrives", async () => {
    const packet = (extra: object) => ({
      groups: [
        {
          id: 1,
          name: "private",
          rate_multiplier: 1,
          models: [
            {
              name: "private",
              pricing: {
                billing_mode: "token",
                input_price: 1,
                cache_write_12h_price: 1,
                ...extra,
              },
            },
          ],
        },
      ],
    })
    vi.mocked(fetchSub2ApiData)
      .mockResolvedValueOnce(packet({}))
      .mockResolvedValueOnce(packet({ cache_write_24h_price: 0 }))
    const before = await readCatalog()
    expect(await readCatalog()).toEqual(before)
  })

  it("rejects duplicate group identities instead of merging their offers", async () => {
    vi.mocked(fetchSub2ApiData).mockResolvedValueOnce({
      groups: [
        { id: 4, name: "First", models: [] },
        { id: 4, name: "Second", models: [] },
      ],
    })
    await expect(readCatalog()).rejects.toMatchObject({
      code: "INVALID_FORMAT",
    })
  })

  it("keeps a per-request offer and uses the group id for an empty display name", async () => {
    vi.mocked(fetchSub2ApiData).mockResolvedValueOnce({
      groups: [
        {
          id: 4,
          name: "",
          rate_multiplier: 1,
          models: [
            {
              name: "image",
              pricing: { billing_mode: "per_request", per_request_price: 0.1 },
            },
          ],
        },
      ],
    })
    const catalog = await readCatalog()
    expect(catalog.data).toMatchObject([
      {
        groupDisplayNames: { "4": "4" },
        publishedOffers: [
          {
            scope: { label: "4" },
            billingType: MODEL_PRICING_BILLING_TYPES.PER_CALL,
          },
        ],
      },
    ])
  })

  it("does not turn a cancelled channel request into an unpriced catalog", async () => {
    const controller = new AbortController()
    const cancelled = new DOMException("cancelled", "AbortError")
    vi.mocked(fetchSub2ApiData).mockRejectedValueOnce(cancelled)
    const pending = fetchSub2ApiPricingCatalogs({
      ...request,
      abortSignal: controller.signal,
    })
    controller.abort()
    await expect(pending).rejects.toBe(cancelled)
  })

  it("browses plaza groups without a key and keeps distinct group quotes for shared models", async () => {
    const shared = {
      name: "shared",
      pricing: { billing_mode: "token", input_price: 0.000001 },
    }
    vi.mocked(fetchSub2ApiData).mockResolvedValueOnce({
      groups: [
        {
          id: 4,
          name: "Standard",
          rate_multiplier: 3,
          user_rate_multiplier: 2,
          models: [shared],
        },
        {
          id: 5,
          name: "Research",
          rate_multiplier: 1,
          models: [shared, { name: "other-group-only" }],
        },
      ],
    })
    const catalog = await readCatalog()
    expect(fetchSub2ApiData).toHaveBeenCalledExactlyOnceWith(
      request,
      "/api/v1/model-plaza",
      { method: "GET" },
    )
    expect(catalog.data).toMatchObject([
      {
        model_name: "shared",
        enable_groups: ["4", "5"],
        publishedOffers: [
          {
            scope: { id: "4", label: "Standard" },
            pricingPlan: { rates: { input: { amount: 0.000002 } } },
          },
          {
            scope: { id: "5", label: "Research" },
            pricingPlan: { rates: { input: { amount: 0.000001 } } },
          },
        ],
      },
      { model_name: "other-group-only", enable_groups: ["5"] },
    ])
    expect(catalog.groupAccess.kind).toBe("compatible-priced-fallback")
  })

  it("keeps an exact quote when an unpriced group lists the model first", async () => {
    const groups = [
      {
        id: 4,
        name: "Unpriced",
        rate_multiplier: null,
        models: [{ name: "shared" }],
      },
      {
        id: 5,
        name: "Priced",
        rate_multiplier: 1,
        models: [
          {
            name: "shared",
            pricing: { billing_mode: "token", input_price: 0.000001 },
          },
        ],
      },
    ]
    for (const orderedGroups of [groups, [...groups].reverse()]) {
      vi.mocked(fetchSub2ApiData).mockResolvedValueOnce({
        groups: orderedGroups,
      })

      const catalog = await readCatalog()
      const model = catalog.data[0]
      if (!model) throw new Error("Expected the shared model in the plaza")

      expect(model).toMatchObject({
        model_name: "shared",
        price_metadata: { precision: "exact" },
      })
      expect(isModelPriceUnavailable(model)).toBe(false)
      expect(model.publishedOffers).toHaveLength(2)
    }
  })

  it("distinguishes a valid empty plaza from malformed data and request failures", async () => {
    vi.mocked(fetchSub2ApiData)
      .mockResolvedValueOnce({ groups: [] })
      .mockResolvedValueOnce({ groups: [{ id: 4, name: "Invalid" }] })
      .mockRejectedValueOnce(new Error("HTTP 404"))
    await expect(readCatalog()).resolves.toMatchObject({
      success: true,
      data: [],
    })
    await expect(readCatalog()).rejects.toMatchObject({
      code: "INVALID_FORMAT",
    })
    await expect(readCatalog()).rejects.toThrow("HTTP 404")
  })
})

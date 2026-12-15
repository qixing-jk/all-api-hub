import { describe, expect, it, vi } from "vitest"

import { sub2ApiCapabilities } from "~/services/apiAdapters/sub2api"
import { fetchSub2ApiData } from "~/services/apiService/sub2api/account/dashboardRequest"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { isModelPriceUnavailable } from "~/services/modelList/pricingModel"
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

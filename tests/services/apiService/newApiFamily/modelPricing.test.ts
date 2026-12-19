import { beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { createNewApiModelPricing } from "~/services/apiAdapters/newApi/pricing/modelPricing"
import { defaultModelPricingImplementation } from "~/services/apiService/newApiFamily/default/modelPricing"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"

const { fetchApiDataMock, fetchApiMock, loggerErrorMock } = vi.hoisted(() => ({
  fetchApiDataMock: vi.fn(),
  fetchApiMock: vi.fn(),
  loggerErrorMock: vi.fn(),
}))

vi.mock("~/services/apiService/newApiFamily/request", () => ({
  newApiFamilyRequests: {
    data: fetchApiDataMock,
    payload: fetchApiMock,
  },
}))

vi.mock("~/utils/core/logger", () => ({
  createLogger: () => ({
    error: loggerErrorMock,
  }),
}))

const request = {
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  baseUrl: "https://pricing.example.invalid",
  accountId: "account-1",
  auth: {
    authType: AuthTypeEnum.AccessToken,
    userId: "user-1",
    accessToken: "access-token",
  },
}

const nativePricingResponse = {
  data: [
    {
      model_name: "example-model",
      vendor_id: 1,
      quota_type: 0,
      model_ratio: 1,
      model_price: 0,
      completion_ratio: 1,
      enable_groups: [],
      supported_endpoint_types: [],
    },
  ],
  group_ratio: {},
  success: true,
  usable_group: {},
  vendors: [{ id: 1, name: "Example Publisher" }],
}

describe("newApiFamily modelPricing", () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it("returns the native pricing payload without claiming adapter normalization", async () => {
    fetchApiMock.mockResolvedValueOnce(nativePricingResponse)

    const modelPricing = defaultModelPricingImplementation

    await expect(modelPricing.fetchModelPricing(request)).resolves.toBe(
      nativePricingResponse,
    )

    expect(fetchApiMock).toHaveBeenCalledWith(request, {
      credentialRecovery: "read",
      endpoint: "/api/pricing",
    })
  })

  it("uses the marketplace for a manually selected Qulink deployment on another host", async () => {
    fetchApiDataMock.mockResolvedValueOnce([
      { model_name: "test", points_input_price: 1 },
    ])
    const result = await createNewApiModelPricing(
      SITE_TYPES.QULINK,
    ).fetchPricing(request)
    expect(result.data[0]?.model_name).toBe("test")
    expect(fetchApiDataMock).toHaveBeenCalledWith(
      expect.objectContaining({ baseUrl: request.baseUrl }),
      expect.objectContaining({
        endpoint:
          "/api/dist/marketplace/models?mode=points&page=1&page_size=5000",
      }),
    )
    expect(fetchApiMock).not.toHaveBeenCalled()
  })
  it("loads Qulink's points catalog in the wallet's native unit", async () => {
    const qulinkRequest = {
      ...request,
      baseUrl: "https://qulink.cyou",
      auth: { ...request.auth, userId: "123" },
    }
    const quotes = [{ model_name: "example-model", price_currency: "CNY" }]
    fetchApiDataMock.mockResolvedValueOnce(quotes)

    await expect(
      defaultModelPricingImplementation.fetchModelPricing(qulinkRequest),
    ).resolves.toEqual({ quotes, mode: "points" })

    expect(fetchApiDataMock).toHaveBeenNthCalledWith(1, qulinkRequest, {
      credentialRecovery: "read",
      endpoint:
        "/api/dist/marketplace/models?mode=points&page=1&page_size=5000",
    })
  })

  it("fails the points catalog read without falling back to a paid directory", async () => {
    const qulinkRequest = {
      ...request,
      baseUrl: "https://qulink.cyou",
      auth: { ...request.auth, userId: "123" },
    }
    const error = new Error("points catalog unavailable")
    fetchApiDataMock.mockRejectedValueOnce(error)

    await expect(
      defaultModelPricingImplementation.fetchModelPricing(qulinkRequest),
    ).rejects.toBe(error)
    expect(fetchApiDataMock).toHaveBeenCalledOnce()
    expect(fetchApiDataMock).toHaveBeenCalledWith(qulinkRequest, {
      credentialRecovery: "read",
      endpoint:
        "/api/dist/marketplace/models?mode=points&page=1&page_size=5000",
    })
  })

  it("rethrows pricing endpoint failures", async () => {
    const error = new Error("pricing unavailable")
    fetchApiMock.mockRejectedValueOnce(error)

    await expect(
      defaultModelPricingImplementation.fetchModelPricing(request),
    ).rejects.toBe(error)
    expect(loggerErrorMock).toHaveBeenCalledWith("获取模型定价失败", error)
  })
})

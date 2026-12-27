import { afterEach, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { parseSquare } from "~/services/apiService/apione/catalog"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"

afterEach(() => vi.unstubAllGlobals())

it("rejects malformed catalogues and preserves unknown availability for named models", () => {
  for (const payload of [null, {}, { items: [null] }, { items: [{ id: " " }] }])
    expect(() => parseSquare(payload)).toThrow("Invalid APIONE")
  expect(parseSquare({ items: [{ id: "chat", name: "Chat" }] })).toMatchObject([
    { id: "chat", name: "Chat", available: undefined },
  ])
})
it("refuses a missing public envelope", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(null)))
  await expect(
    getSiteTypeCapabilities(
      SITE_TYPES.APIONE,
    ).account!.modelPricing!.fetchPricing({
      directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
      baseUrl: "https://apione.ai",
      auth: { authType: AuthTypeEnum.Cookie },
    }),
  ).rejects.toThrow("Invalid APIONE model catalogue")
})
it("shows the full public square including offline and variable-rate models without a console login", async () => {
  const items = [
    {
      id: "MiniMax-M3",
      ownedBy: "MiniMax",
      family: "openai_compatible",
      available: true,
      price: { inputPriceMicro: "300000", outputPriceMicro: "1200000" },
    },
    {
      id: "clip",
      ownedBy: "studio",
      available: false,
      price: {
        billingMode: "duration",
        inputPriceMicro: "0",
        outputPriceMicro: "0",
      },
    },
    { id: "unknown", price: { inputPriceMicro: "350000" } },
    { id: "zero", price: { inputPriceMicro: "0", outputPriceMicro: "0" } },
  ]
  const get = vi.fn().mockResolvedValue(Response.json({ data: { items } }))
  vi.stubGlobal("fetch", get)
  const result = await getSiteTypeCapabilities(
    SITE_TYPES.APIONE,
  ).account!.modelPricing!.fetchPricing({
    directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
    baseUrl: "https://apione.ai",
    auth: { authType: AuthTypeEnum.Cookie },
  })
  expect(get).toHaveBeenCalledWith(
    "https://apione.ai/maxx-api/square/models",
    expect.objectContaining({ credentials: "omit" }),
  )
  expect(result.data).toMatchObject([
    {
      model_name: "MiniMax-M3",
      token_price_usd_per_million: { input: 0.3, output: 1.2 },
    },
    {
      model_name: "clip",
      availability: { available: false },
      price_metadata: { precision: "unavailable" },
    },
    { model_name: "unknown", price_metadata: { precision: "unavailable" } },
    { model_name: "zero", price_metadata: { precision: "unavailable" } },
  ])
  expect(result.data[2]).not.toHaveProperty("availability")
  expect(result.data[1]).not.toHaveProperty("token_price_usd_per_million")
})

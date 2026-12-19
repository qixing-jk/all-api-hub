import { http, HttpResponse } from "msw"
import { beforeAll, describe, expect, it } from "vitest"

import { DEFAULT_USD_TO_CNY_RATE } from "~/constants/money"
import { resolveAccountExchangeRate } from "~/features/ModelList/pricing/accountExchangeRate"
import {
  createWeiwanCatalog,
  weiwanModelPricing,
} from "~/services/apiAdapters/weiwan/modelPricing"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"
import { installCookieTransport } from "~~/tests/test-utils/cookieTransport"
import { buildDisplaySiteData } from "~~/tests/test-utils/factories"

describe("Weiwan model pricing", () => {
  let cookieTransport: ReturnType<typeof installCookieTransport>

  beforeAll(() => {
    cookieTransport = installCookieTransport(
      "storefront_qiyu_customer",
      "weiwan.me",
    )
    cookieTransport.cookies.mockResolvedValue(
      [
        ["storefront_qiyu_customer", "weiwan.me"],
        ["storefront_mujian_customer", "mujian.online"],
        ["storefront_manliao_customer", "manliao.cyou"],
      ].map(([name, domain]) => ({
        name: name!,
        value: "browser-account",
        domain: domain!,
        path: "/",
        secure: true,
        httpOnly: true,
        hostOnly: true,
        session: true,
        sameSite: "lax",
        storeId: "0",
        firstPartyDomain: "",
      })),
    )
  })

  it.each([null, {}, { service: { models: "invalid" } }])(
    "rejects malformed catalog %j",
    (payload) => {
      expect(() => createWeiwanCatalog(payload, "https://weiwan.me")).toThrow(
        "Invalid Weiwan storefront model pricing",
      )
    },
  )

  it("keeps unpriced models visible while refusing ambiguous or invalid rates", () => {
    const models = ["a", "b", "c", "d", "a", "", null]
    const read = (model_pricing?: unknown[]) =>
      createWeiwanCatalog(
        { service: { models, unit: "点", model_pricing } },
        "https://weiwan.me",
      ).data
    expect(read().map((row) => row.model_name)).toEqual(["a", "b", "c", "d"])
    const rows = read([
      null,
      {},
      { id: "a", price_milli_cny: 15 },
      { id: "a", price_milli_cny: 30 },
      { id: "b", price_milli_cny: -1, price_per_call: -1 },
      { id: "c", price_milli_cny: 0.5, price_per_call: "1" },
    ])
    expect(rows.map((row) => row.price_metadata?.unavailable_reason)).toEqual([
      "pricing-rules-unavailable",
      "pricing-rules-unavailable",
      "pricing-rules-unavailable",
      "official-price-missing",
    ])
    for (const row of rows) {
      expect(row.pricingPlan).toBeUndefined()
      expect(row.presentation).toBeUndefined()
    }
  })

  it("withholds conflicting native charges in either order without losing an agreed CNY price", () => {
    const read = (charges: number[]) =>
      createWeiwanCatalog(
        {
          service: {
            models: ["model"],
            unit: "幕票",
            model_pricing: charges.map((price_per_call) => ({
              id: "model",
              price_milli_cny: 15,
              price_per_call,
            })),
          },
        },
        "https://mujian.online",
      ).data[0]!
    for (const charges of [
      [1, 2, 2],
      [2, 2, 1],
    ]) {
      const row = read(charges)
      expect(row.presentation).toBeUndefined()
      expect(row.pricingPlan?.rates.request?.amount).toBe(0.015)
    }
    expect(read([1, 1]).presentation?.summaryFacts).toMatchObject([
      { value: "1 幕票" },
    ])
  })

  it("keeps legacy USD prices without overriding the account's display exchange rate", async () => {
    server.use(
      http.get("https://weiwan.me/api/storefront", () =>
        HttpResponse.json({
          success: true,
          data: {
            service: {
              models: ["model-priced", "model-unpriced"],
              unit: "幕票",
              model_pricing: [
                {
                  id: "model-priced",
                  tier: "standard",
                  price_per_call: 1,
                  price_milli_cny: 35,
                },
              ],
            },
          },
        }),
      ),
    )

    const result = await weiwanModelPricing.fetchPricing({
      baseUrl: "https://weiwan.me",
      auth: { authType: AuthTypeEnum.Cookie },
      directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
    })

    const metadata = result.data[0]!.price_metadata
    expect(
      resolveAccountExchangeRate(
        buildDisplaySiteData({ exchangeRate: 6.5 }),
        metadata,
      ),
    ).toBe(6.5)
    expect(metadata).not.toHaveProperty("usd_to_cny_rate")
    expect(result).toMatchObject({
      success: true,
      model_list_source: {
        pricingKind: "currency",
        pricingCurrency: "CNY",
        provider: "weiwan",
        supportsPricing: true,
      },
      data: [
        {
          model_name: "model-priced",
          quota_type: 1,
          pricingPlan: {
            usageMode: "request",
            rates: {
              request: {
                amount: 0.035,
                currency: "CNY",
                per: 1,
                unit: "request",
              },
            },
          },
          model_price: expect.closeTo(0.035 / DEFAULT_USD_TO_CNY_RATE),
          price_metadata: {
            precision: "exact",
          },
          presentation: {
            summaryFacts: [
              expect.objectContaining({ value: "1 幕票", unit: "request" }),
            ],
          },
        },
        {
          model_name: "model-unpriced",
          price_metadata: {
            precision: "unavailable",
            unavailable_reason: "official-price-missing",
          },
        },
      ],
    })
  })

  it("does not treat zero currency prices as free when the site charges per-call points", async () => {
    server.use(
      http.get("https://weiwan.me/api/storefront", () =>
        HttpResponse.json({
          success: true,
          data: {
            service: {
              models: ["model-points"],
              unit: "点",
              price_per_call: 1,
              model_pricing: [
                {
                  id: "model-points",
                  tier: "premium",
                  price_per_call: 1,
                  price_milli_cny: 0,
                },
              ],
            },
          },
        }),
      ),
    )

    const result = await weiwanModelPricing.fetchPricing({
      baseUrl: "https://weiwan.me",
      auth: { authType: AuthTypeEnum.Cookie },
      directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
    })

    expect(result.data[0]?.pricingPlan).toBeUndefined()
    expect(result).toMatchObject({
      data: [
        {
          model_name: "model-points",
          price_metadata: {
            precision: "unavailable",
            unavailable_reason: "official-price-missing",
          },
          presentation: {
            summaryFacts: [
              expect.objectContaining({
                type: "text",
                value: "1 点",
                unit: "request",
              }),
              expect.objectContaining({
                label: expect.objectContaining({
                  translationKey: "displayFacts.timeCard",
                }),
                value: expect.objectContaining({
                  translationKey: "displayFacts.timeCardUnlimitedCalls",
                }),
              }),
            ],
          },
        },
      ],
    })
  })

  it("shows native tier labels for both storefront aliases", async () => {
    const cases = [
      ["mujian.online", "standard", "普通档"],
      ["mujian.online", "premium", "较强档"],
      ["manliao.cyou", "standard", "普通档"],
      ["manliao.cyou", "premium", "较强档"],
    ] as const

    for (const [host, tier, label] of cases) {
      server.use(
        http.get(`https://${host}/api/storefront`, () =>
          HttpResponse.json({
            success: true,
            data: {
              service: {
                models: ["tiered-model"],
                unit: host === "mujian.online" ? "幕票" : "聊豆",
                model_pricing: [
                  {
                    id: "tiered-model",
                    tier,
                    price_per_call: 1,
                    price_milli_cny: 15,
                  },
                ],
              },
            },
          }),
        ),
      )

      const result = await weiwanModelPricing.fetchPricing({
        baseUrl: `https://${host}`,
        auth: { authType: AuthTypeEnum.Cookie },
        directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
      })

      expect(result.data[0]?.presentation?.summaryFacts).toContainEqual(
        expect.objectContaining({ type: "text", value: label }),
      )
    }
  })
})

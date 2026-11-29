import { http, HttpResponse } from "msw"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { midcodeKeyResources } from "~/services/apiAdapters/midcode/keyResources"
import { midcodeProviderModelCatalog } from "~/services/apiAdapters/midcode/modelCatalog"
import {
  MIDCODE_BILLING_TYPES,
  MIDCODE_ENDPOINTS,
} from "~/services/apiService/midcode/constants"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { loadAccountCatalogSource } from "~/services/modelCatalog/loader"
import { isValidProviderModelCatalogPricing } from "~/services/modelList/providerCatalogAdmission"
import { quoteCanonicalModelPrice } from "~/services/modelPricing/quoteCanonicalModelPrice"
import { MODEL_DISPLAY_FACT_TYPES } from "~/services/models/modelDisplayFacts"
import { AuthTypeEnum, type DisplaySiteData } from "~/types"
import { server } from "~~/tests/msw/server"

// Only the verified MidCode origin is registered for this account catalog.
const origin = "https://midcode.cc"
// A live console-shaped credential bundle: API key first, console JWT retained.
const apiKey = "a".repeat(64)
const consoleToken = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOjQwNH0.c2lnbmF0dXJl"
const accountToken = `midcode-credentials:${JSON.stringify({ apiKey, consoleToken })}`

const request = {
  directRequestReason: API_DIRECT_REQUEST_REASONS.ProviderProtocol,
  accountId: "midcode-account",
  baseUrl: origin,
  auth: {
    authType: AuthTypeEnum.AccessToken,
    userId: "404",
    accessToken: accountToken,
  },
}

type CatalogRows = Awaited<
  ReturnType<ReturnType<typeof personalizedCatalog>["fetchPricing"]>
>["data"]

/** First row of an account catalog read, without an unchecked index. */
const firstRow = async (): Promise<CatalogRows[number]> => {
  const [row] = (await personalizedCatalog().fetchPricing(personalizedRequest))
    .data
  if (!row) throw new Error("midcode_catalog_row_missing")
  return row
}

/** The account-scoped catalog; its presence is part of the contract under test. */
const personalizedCatalog = () => {
  const capability = midcodeProviderModelCatalog.personalized
  if (!capability) throw new Error("midcode_personalized_catalog_missing")
  return capability
}

/** The personalized capability receives the profile's credential, not a request. */
const personalizedRequest = {
  accountId: "midcode-account",
  userId: "404",
  credential: accountToken,
}

const channel = {
  id: 94,
  name: "gpt-5.6-sol",
  routing_model: "gpt-5.6-sol",
  model_provider: "OpenAI",
  type: "llm",
  protocol: "responses",
  billing_type: MIDCODE_BILLING_TYPES.Token,
  price_display:
    "¥4.2500 / 1M 输入 + ¥19.1250 / 1M 输出\n缓存写入 ¥5.3125 + 缓存读取 ¥0.4250 / 1M",
  gpt_context_pricing: true,
  group_prices: [
    {
      group_id: 2,
      group_code: "gpt-pro",
      group_name: "gpt-pro",
      price_display: "¥4.2500 / 1M 输入 + ¥19.1250 / 1M 输出",
      vip_prices: [],
      gpt_context_pricing: true,
    },
  ],
  icon_url: "",
  description: "GPT 5.6 Sol",
}

/** The console publishes rendered price text, never numeric rate fields. */
const mockChannels = (channels: object[]) =>
  server.use(
    http.get(`${origin}${MIDCODE_ENDPOINTS.Channels}`, () =>
      HttpResponse.json({ channels }),
    ),
  )

describe("MidCode account model catalog", () => {
  beforeEach(() => {
    server.use(
      http.get(`${origin}${MIDCODE_ENDPOINTS.Profile}`, () =>
        HttpResponse.json({ id: 404, username: "fixture" }),
      ),
    )
  })
  afterEach(() => vi.restoreAllMocks())

  it("falls back to the public catalog instead of labeling another owner's models as the saved account", async () => {
    const channels = vi.fn(() => HttpResponse.json({ channels: [channel] }))
    server.use(
      http.get(`${origin}${MIDCODE_ENDPOINTS.Profile}`, () =>
        HttpResponse.json({ id: 405, username: "other-owner" }),
      ),
      http.get(`${origin}${MIDCODE_ENDPOINTS.Channels}`, channels),
      http.get(`${origin}/api/public/channels`, () =>
        HttpResponse.json({ channels: [] }),
      ),
    )
    const result = await loadAccountCatalogSource({
      account: {
        id: "saved-account-a",
        userId: "404",
        name: "Saved A",
        siteType: SITE_TYPES.MIDCODE,
        token: apiKey,
        baseUrl: origin,
      } as DisplaySiteData,
      loadScope: {},
    })
    expect(result.contexts[0]?.pricing.model_list_source).toMatchObject({
      catalogScope: "provider",
      catalogFallback: { from: "personalized", failureCategory: "auth" },
    })
    expect(channels).not.toHaveBeenCalled()
  })

  it("admits native CNY rates from the account catalog as published pricing", async () => {
    mockChannels([channel])
    const response =
      await personalizedCatalog().fetchPricing(personalizedRequest)
    expect(
      isValidProviderModelCatalogPricing(response, SITE_TYPES.MIDCODE),
    ).toBe(true)
    expect(response.model_list_source).toMatchObject({
      kind: "provider-catalog",
      provider: SITE_TYPES.MIDCODE,
      catalogScope: "personalized",
      supportsRuntimeModelList: false,
      supportsPricing: true,
    })
    expect(response.data[0]?.pricingPlan).toMatchObject({
      rates: {
        input: { amount: 4.25, currency: "CNY", unit: "token", per: 1_000_000 },
        output: {
          amount: 19.125,
          currency: "CNY",
          unit: "token",
          per: 1_000_000,
        },
      },
      groupMultiplier: "included",
      source: { rulesUnavailable: true },
    })
  })

  it("admits model and price facts when an unknown protocol matches an inherited property", async () => {
    mockChannels([{ ...channel, protocol: "toString" }])

    const response =
      await personalizedCatalog().fetchPricing(personalizedRequest)

    expect(
      isValidProviderModelCatalogPricing(response, SITE_TYPES.MIDCODE),
    ).toBe(true)
    expect(response.data).toMatchObject([
      {
        model_name: channel.routing_model,
        supported_endpoint_types: [],
        pricingPlan: { rates: { input: { amount: 4.25, currency: "CNY" } } },
      },
    ])
  })

  it("publishes input, output and cache prices in CNY without legacy USD ratios", async () => {
    mockChannels([{ ...channel, group_prices: [], gpt_context_pricing: false }])
    const row = await firstRow()
    expect(row).toMatchObject({
      model_name: "gpt-5.6-sol",
      display_name: "gpt-5.6-sol",
      vendorEvidence: { kind: "publisher", name: "OpenAI" },
      model_ratio: 0,
      model_price: 0,
      completion_ratio: 1,
      enable_groups: [],
      price_metadata: {
        source: "provider-catalog",
        precision: "exact",
      },
    })
    expect(row.token_price_usd_per_million).toBeUndefined()
    expect(row.pricingPlan?.rates.input?.amount).toBe(4.25)
    expect(row.pricingPlan?.rates.output?.amount).toBe(19.125)
    expect(row.pricingPlan?.rates.cacheWrite?.amount).toBe(5.3125)
    expect(row.pricingPlan?.rates.cacheRead?.amount).toBe(0.425)
    const quote = quoteCanonicalModelPrice(
      row,
      {
        purpose: "request",
        usage: {
          input: 500_000,
          output: 250_000,
          cacheWrite: 200_000,
          cacheRead: 100_000,
        },
      },
      { currency: "CNY" },
    )
    expect(quote.status).toBe("complete")
    expect(quote.amount).toBeCloseTo(8.01125)
  })

  it("keeps group and VIP rates separate and identifies the native summary group", async () => {
    mockChannels([
      {
        ...channel,
        gpt_context_pricing: false,
        group_prices: [
          {
            group_name: "Standard",
            price_display: "¥10.0000 / 1M 输入 + ¥40.0000 / 1M 输出",
            vip_prices: [],
          },
          {
            group_name: "Economy",
            price_display:
              "¥2.0000 / 1M 输入 + ¥8.0000 / 1M 输出\n缓存读取 ¥0.2000 / 1M",
            vip_prices: [
              {
                code: "vip1",
                name: "VIP 1",
                price_display:
                  "¥1.5000 / 1M 输入 + ¥6.0000 / 1M 输出\n缓存读取 ¥0.1500 / 1M",
              },
            ],
          },
        ],
      },
    ])
    const row = await firstRow()
    expect(row.pricingPlan?.rates.input?.amount).toBe(2)
    expect(row.presentation?.summaryFacts).toContainEqual(
      expect.objectContaining({ value: "Economy" }),
    )
    const table = row.presentation?.sections
      ?.flatMap((section) => section.facts)
      .find((fact) => fact.type === MODEL_DISPLAY_FACT_TYPES.PriceTable)
    expect(table).toMatchObject({
      entries: [
        {
          label: { fallback: "Standard" },
          rates: { input: { amount: 10, currency: "CNY" } },
        },
        {
          label: { fallback: "Economy" },
          rates: { input: { amount: 2, currency: "CNY" } },
        },
        {
          label: { fallback: "Economy · VIP 1" },
          rates: { input: { amount: 1.5, currency: "CNY" } },
        },
      ],
    })
    expect(
      isValidProviderModelCatalogPricing(
        await personalizedCatalog().fetchPricing(personalizedRequest),
        SITE_TYPES.MIDCODE,
      ),
    ).toBe(true)
  })

  it("retains unpublished and unrecognized VIP prices beside the published rates", async () => {
    mockChannels([
      {
        ...channel,
        group_prices: [
          {
            ...channel.group_prices[0],
            vip_prices: [
              { name: "VIP 1", price_display: "contact sales" },
              { name: "VIP 2", price_display: "" },
            ],
          },
        ],
      },
    ])
    const row = await firstRow()
    const facts = row.presentation?.sections?.flatMap(
      (section) => section.facts,
    )
    expect(facts).toEqual(
      expect.arrayContaining([
        {
          type: "text",
          label: { fallback: "gpt-pro · VIP 1" },
          value: "contact sales",
        },
        {
          type: "text",
          label: { fallback: "gpt-pro · VIP 2" },
          value: {
            translationKey: "displayFacts.midcodeNoPublishedPrice",
            fallback: "This channel publishes no price",
          },
        },
      ]),
    )
    expect(row.pricingPlan?.rates.input?.amount).toBe(4.25)
  })

  it("keeps an unparsed reference price visible beside other groups' rates", async () => {
    const unparsedPrice = "¥1 per 1M (custom billing)"
    mockChannels([
      {
        ...channel,
        group_prices: [
          { group_name: "Custom", price_display: unparsedPrice },
          {
            group_name: "Standard",
            price_display: "¥2 / 1M 输入 + ¥8 / 1M 输出",
          },
        ],
      },
    ])

    const row = await firstRow()
    expect(row.pricingPlan).toBeUndefined()
    expect(row.presentation?.summaryFacts).toEqual([
      { type: "text", label: { fallback: "Custom" }, value: unparsedPrice },
    ])
    expect(row.presentation?.sections?.[0]?.facts).toMatchObject([
      {
        type: MODEL_DISPLAY_FACT_TYPES.PriceTable,
        entries: [
          {
            label: { fallback: "Standard" },
            rates: { input: { amount: 2, currency: "CNY" } },
          },
        ],
      },
    ])
  })

  it.each([
    [MIDCODE_BILLING_TYPES.Count, "¥0.0663 / 次", "request", "request", 0.0663],
    [
      MIDCODE_BILLING_TYPES.Video,
      "¥1.7000 / 秒",
      "videoSeconds",
      "second",
      1.7,
    ],
    [MIDCODE_BILLING_TYPES.Audio, "¥0.1000 / 秒", "audio", "second", 0.1],
  ])(
    "quotes %s billing in its published unit",
    async (billing, price, meter, unit, amount) => {
      mockChannels([
        {
          ...channel,
          billing_type: billing,
          price_display: price,
          group_prices: [],
          gpt_context_pricing: false,
        },
      ])
      const row = await firstRow()
      expect(row.pricingPlan?.rates).toMatchObject({
        [meter]: { amount, currency: "CNY", unit, per: 1 },
      })
      expect(
        quoteCanonicalModelPrice(
          row,
          { purpose: "request", usage: { [meter]: 2 } },
          { currency: "CNY" },
        ),
      ).toMatchObject({
        status: "complete",
        amount: Number(amount) * 2,
        currency: "CNY",
      })
      expect(
        isValidProviderModelCatalogPricing(
          await personalizedCatalog().fetchPricing(personalizedRequest),
          SITE_TYPES.MIDCODE,
        ),
      ).toBe(true)
    },
  )

  it("preserves image size tiers instead of treating every resolution as the cheapest price", async () => {
    const imagePrice = "1k ¥0.1000 / 2k ¥0.2000 / 4k ¥0.4000 / 张"
    mockChannels([
      {
        ...channel,
        billing_type: MIDCODE_BILLING_TYPES.Image,
        price_display: imagePrice,
        group_prices: [{ group_name: "Image Pro", price_display: imagePrice }],
        gpt_context_pricing: false,
      },
    ])
    const row = await firstRow()
    expect(row.presentation?.sections?.[0]?.facts).toMatchObject([
      {
        type: MODEL_DISPLAY_FACT_TYPES.PriceTable,
        entries: [
          {
            label: { fallback: "Image Pro · 1k" },
            rates: { image: { amount: 0.1 } },
          },
          {
            label: { fallback: "Image Pro · 2k" },
            rates: { image: { amount: 0.2 } },
          },
          {
            label: { fallback: "Image Pro · 4k" },
            rates: { image: { amount: 0.4 } },
          },
        ],
      },
    ])
    expect(row.pricingPlan).toMatchObject({
      usageMode: "image",
      rates: {},
      requiresRuleMatch: true,
      rules: [
        {
          conditions: [{ kind: "selection", axis: "imageSize", value: "1k" }],
          rates: {
            image: { amount: 0.1, currency: "CNY", unit: "image", per: 1 },
          },
        },
        {
          conditions: [{ kind: "selection", axis: "imageSize", value: "2k" }],
          rates: { image: { amount: 0.2 } },
        },
        {
          conditions: [{ kind: "selection", axis: "imageSize", value: "4k" }],
          rates: { image: { amount: 0.4 } },
        },
      ],
    })
    expect(
      quoteCanonicalModelPrice(
        row,
        { purpose: "request", imageSize: "4k", usage: { image: 3 } },
        { currency: "CNY" },
      ),
    ).toMatchObject({ status: "complete", currency: "CNY" })
    expect(
      quoteCanonicalModelPrice(
        row,
        { purpose: "request", imageSize: "4k", usage: { image: 3 } },
        { currency: "CNY" },
      ).amount,
    ).toBeCloseTo(1.2)
    expect(
      quoteCanonicalModelPrice(
        row,
        { purpose: "request", usage: { image: 3 } },
        { currency: "CNY" },
      ).status,
    ).not.toBe("complete")
  })

  it.each([
    "¥1.0000 / 张起",
    "¥2.0000 / 1M 输入 + ¥8.0000 / 1M 输出 extra",
    "",
    "contact sales",
  ])("keeps an incomplete price unquotable: %s", async (price) => {
    mockChannels([{ ...channel, price_display: price, group_prices: [] }])
    const row = await firstRow()
    expect(row.pricingPlan).toBeUndefined()
    expect(row.price_metadata.precision).toBe("unavailable")
  })

  it("lists a free model without inventing a zero price", async () => {
    const free = {
      ...channel,
      name: "deepseek-v4.1-flash-free",
      routing_model: "deepseek-v4.1-flash-free",
      price_display: "",
      group_prices: [
        {
          group_id: 33,
          group_code: "opencode-free",
          group_name: "OpenCode 免费试用",
          price_display: "",
          vip_prices: [],
          gpt_context_pricing: false,
        },
      ],
    }
    mockChannels([free])
    const row = await firstRow()
    expect(row.model_name).toBe("deepseek-v4.1-flash-free")
    expect(row.price_metadata).toMatchObject({
      precision: "unavailable",
      unavailable_reason: "pricing-source-unavailable",
    })
    expect(row.presentation?.summaryFacts).toContainEqual({
      type: "text",
      label: { fallback: "OpenCode 免费试用" },
      value: {
        translationKey: "displayFacts.midcodeNoPublishedPrice",
        fallback: "This channel publishes no price",
      },
    })
  })

  it("rejects a malformed channel payload instead of showing partial rows", async () => {
    mockChannels([{ id: 1, name: "broken" }])
    await expect(
      personalizedCatalog().fetchPricing(personalizedRequest),
    ).rejects.toMatchObject({ code: "JSON_PARSE_ERROR" })
  })

  it("rejects a response with no channel array", async () => {
    server.use(
      http.get(`${origin}${MIDCODE_ENDPOINTS.Channels}`, () =>
        HttpResponse.json({ channels: {} }),
      ),
    )
    await expect(
      personalizedCatalog().fetchPricing(personalizedRequest),
    ).rejects.toMatchObject({ code: "JSON_PARSE_ERROR" })
  })

  it("uses native fallback codes for unnamed groups and VIP tiers", async () => {
    const basePrice = "¥2.0000 / 1M 输入 + ¥8.0000 / 1M 输出"
    const vipPrice = "¥1.0000 / 1M 输入 + ¥4.0000 / 1M 输出"
    mockChannels([
      {
        ...channel,
        group_prices: [
          null,
          { group_code: "legacy-z", price_display: basePrice },
          {
            group_code: "legacy-a",
            price_display: basePrice,
            vip_prices: [
              null,
              { price_display: vipPrice },
              { code: "vip-legacy", price_display: vipPrice },
            ],
          },
          { price_display: vipPrice },
        ],
      },
    ])
    const row = await firstRow()
    expect(row.presentation?.summaryFacts).toMatchObject([
      { value: "legacy-a" },
    ])
    expect(row.presentation?.sections?.[0]?.facts).toMatchObject([
      {
        type: MODEL_DISPLAY_FACT_TYPES.PriceTable,
        entries: [
          { label: { fallback: "legacy-z" } },
          { label: { fallback: "legacy-a" } },
          {
            label: { fallback: "legacy-a · vip-legacy" },
            rates: { input: { amount: 1 }, output: { amount: 4 } },
          },
        ],
      },
    ])
  })

  it("accepts an empty catalog", async () => {
    mockChannels([])
    expect(
      (await personalizedCatalog().fetchPricing(personalizedRequest)).data,
    ).toEqual([])
  })

  it.each([
    { status: 429, code: "HTTP_429" },
    { status: 503, code: "HTTP_OTHER" },
  ])(
    "surfaces a public catalog HTTP $status response",
    async ({ status, code }) => {
      server.use(
        http.get(`${origin}${MIDCODE_ENDPOINTS.PublicChannels}`, () =>
          HttpResponse.json({}, { status }),
        ),
      )
      await expect(
        midcodeProviderModelCatalog.fetchPricing({}),
      ).rejects.toMatchObject({ statusCode: status, code })
    },
  )

  it("does not load personalized prices without a decodable credential", async () => {
    const read = vi.fn(() => HttpResponse.json({ channels: [channel] }))
    server.use(http.get(`${origin}${MIDCODE_ENDPOINTS.Channels}`, read))
    await expect(
      personalizedCatalog().fetchPricing({
        ...personalizedRequest,
        credential: "midcode-credentials:{invalid",
      }),
    ).rejects.toMatchObject({ code: "FEATURE_UNSUPPORTED" })
    expect(read).not.toHaveBeenCalled()
  })

  it.each([
    {
      billing: "image",
      price: "¥0.1000 / 张",
      label: "image with no published size",
    },
    {
      billing: "image",
      price: "1k ¥0.1000 / 1k ¥0.2000 / 张",
      label: "duplicate image tiers",
    },
    {
      billing: "audio",
      price: "¥0.1000 / 次",
      label: "audio using the request unit",
    },
    {
      billing: "video",
      price: "unpublished",
      label: "video with nonnumeric pricing",
    },
    {
      billing: "unknown",
      price: "¥0.1000 / 次",
      label: "an unknown billing mode",
    },
    {
      billing: "count",
      price: `¥${"9".repeat(400)} / 次`,
      label: "an overflowing rate",
    },
  ])(
    "keeps $label visible with no usable quote",
    async ({ billing, price }) => {
      mockChannels([
        {
          ...channel,
          billing_type: billing,
          price_display: price,
          group_prices: [],
        },
      ])
      const row = await firstRow()
      expect(row.price_metadata.precision).toBe("unavailable")
      expect(row.presentation?.summaryFacts).toEqual([
        expect.objectContaining({ type: "text", value: price }),
      ])
    },
  )

  it("uses the durable API key rather than the console JWT", async () => {
    let authorization = ""
    server.use(
      http.get(`${origin}${MIDCODE_ENDPOINTS.Channels}`, ({ request: req }) => {
        authorization = req.headers.get("authorization") || ""
        return HttpResponse.json({ channels: [channel] })
      }),
    )
    await personalizedCatalog().fetchPricing(personalizedRequest)
    expect(authorization).toBe(`Bearer ${apiKey}`)
  })
})

describe("MidCode catalog and key inventory share one account request", () => {
  afterEach(() => vi.restoreAllMocks())

  it("reads the catalog with the same bundle the key inventory accepts", async () => {
    const unauthenticated: string[] = []
    const seen: string[] = []
    server.use(
      http.get(`${origin}${MIDCODE_ENDPOINTS.Profile}`, ({ request: req }) => {
        seen.push(req.headers.get("authorization") || "")
        return HttpResponse.json({
          id: 404,
          username: "limb",
          email: "",
          role: "user",
          group: "",
        })
      }),
      http.get(`${origin}${MIDCODE_ENDPOINTS.Keys}`, ({ request: req }) => {
        seen.push(req.headers.get("authorization") || "")
        return HttpResponse.json({ api_keys: [] })
      }),
      http.get(`${origin}${MIDCODE_ENDPOINTS.Channels}`, ({ request: req }) => {
        const header = req.headers.get("authorization") || ""
        seen.push(header)
        if (!header.startsWith("Bearer ")) unauthenticated.push(header)
        return HttpResponse.json({ channels: [channel] })
      }),
    )
    const session = await midcodeKeyResources.open({
      account: {
        id: "midcode-account",
        name: "MidCode",
        siteType: SITE_TYPES.MIDCODE,
      },
      request,
    })
    await session.openCollection("account")
    await personalizedCatalog().fetchPricing(personalizedRequest)
    expect(unauthenticated).toEqual([])
    expect(new Set(seen)).toEqual(new Set([`Bearer ${apiKey}`]))
  })
})

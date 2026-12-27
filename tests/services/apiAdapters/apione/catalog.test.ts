import { afterEach, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { getAccountSiteModelListProfile } from "~/services/accounts/accountSiteProfile/modelList"
import { buildApioneCatalog } from "~/services/apiAdapters/apione/modelCatalog"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { parseSquare } from "~/services/apiService/apione/catalog"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { scanPricingPacket } from "~/services/modelPricing/audit/scan"
import { quoteCanonicalModelPrice } from "~/services/modelPricing/quoteCanonicalModelPrice"
import { calculateModelPrice } from "~/services/models/utils/modelPricing"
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

const squareModel = (price: Record<string, unknown>, groups: unknown[] = []) =>
  buildApioneCatalog(parseSquare({ items: [{ id: "model", price, groups }] }))

const standard = {
  inputPriceMicro: "4000000",
  outputPriceMicro: "20000000",
  cacheReadPriceMicro: "200000",
  cache5mWritePriceMicro: "5000000",
  cache1hWritePriceMicro: "8000000",
}

it("quotes only supplied public groups, without claiming personal key access", () => {
  const snapshot = squareModel(standard, [
    { groupId: 6, multiplier: 880, eligibleProviderCount: 0 },
    {
      groupId: 4,
      groupName: "Preferred",
      multiplier: 4500,
      eligibleProviderCount: 2,
    },
    {
      groupId: 5,
      groupName: "Value",
      multiplier: 2000,
      eligibleProviderCount: 1,
    },
    { groupId: 7, multiplier: 0, eligibleProviderCount: 1 },
    null,
  ])
  expect(getAccountSiteModelListProfile(SITE_TYPES.APIONE).groupSemantics).toBe(
    "account-or-runtime-key",
  )
  expect(snapshot.model_list_source?.actionPolicy?.supportsGroupFiltering).toBe(
    true,
  )
  const model = snapshot.data[0]!
  expect(model.enable_groups).toEqual(["5", "4"])
  expect(model.groupDisplayNames).toEqual({ "4": "Preferred", "5": "Value" })
  expect(snapshot.groupAccess).toMatchObject({
    kind: "compatible-priced-fallback",
  })
  expect(snapshot.groupRatios).toEqual({ "5": 0.2, "4": 0.45 })
  expect(calculateModelPrice(model, snapshot.groupRatios["5"]!)).toMatchObject({
    usdPerMillionTokens: {
      input: 0.8,
      output: 4,
      cacheRead: expect.closeTo(0.04, 10),
      cacheWrite: 1,
      cacheWrite1h: 1.6,
    },
  })
  expect(model.pricingPlan?.rates.input?.amount).toBe(4)
})

it("starts at the first context tier and switches after its inclusive ceiling", () => {
  const model = squareModel({
    ...standard,
    inputPriceMicro: "1400000",
    outputPriceMicro: "4400000",
    cacheReadPriceMicro: "260000",
    contextTiers: [
      {
        threshold: "32000",
        inputPriceMicro: "825000",
        outputPriceMicro: "3301000",
        cacheReadPriceMicro: "0",
      },
      {
        threshold: "300000",
        inputPriceMicro: "1400000",
        outputPriceMicro: "4400000",
      },
    ],
  }).data[0]!
  const plan = model.pricingPlan!
  expect(calculateModelPrice(model, 0.45)).toMatchObject({
    usdPerMillionTokens: {
      input: expect.closeTo(0.37125, 8),
      output: expect.closeTo(1.48545, 8),
      cacheRead: expect.closeTo(0.117, 8),
    },
  })
  expect(model.token_price_usd_per_million).toMatchObject({
    input: 0.825,
    output: 3.301,
    cache_read: 0.26,
  })
  expect(plan.rules).toMatchObject([
    {
      conditions: [{ axis: "inputTokens", min: 0, maxExclusive: 32001 }],
    },
    {
      conditions: [{ axis: "inputTokens", min: 32001, maxExclusive: 300001 }],
      rates: { input: { amount: 1.4 }, output: { amount: 4.4 } },
    },
  ])
  for (const [inputTokens, expected] of [
    [0, 0.37125],
    [32000, 0.37125],
    [32001, 0.63],
    [300000, 0.63],
  ] as const) {
    const quote = quoteCanonicalModelPrice(
      model,
      { purpose: "token-index", inputTokens, usage: { input: 1 } },
      { groupMultiplier: 0.45 },
    )
    expect(quote.status).toBe("complete")
    expect(quote.amount).toBeCloseTo(expected, 8)
  }
  expect(plan.limits?.inputTokens).toBe(300000)
  expect(
    quoteCanonicalModelPrice(
      model,
      { purpose: "token-index", inputTokens: 300001, usage: { input: 1 } },
      { groupMultiplier: 0.45 },
    ),
  ).toMatchObject({
    status: "unavailable",
    issues: [{ code: "price-range-unavailable" }],
  })
  expect(model.groupAccess?.kind).toBe("not-applicable")
})

it("honors a single published context ceiling even for unit comparisons", () => {
  const model = squareModel({
    ...standard,
    contextTiers: [{ threshold: "1000000" }],
  }).data[0]!
  const quote = (inputTokens?: number) =>
    quoteCanonicalModelPrice(
      model,
      { purpose: "token-index", inputTokens, usage: { input: 1 } },
      { groupMultiplier: 1 },
    )
  expect(quote(1000000)).toMatchObject({ status: "complete", amount: 4 })
  expect(quote(1000001).status).toBe("unavailable")
  expect(quote().status).toBe("unavailable")
})

it("does not reuse the Qwen base price for a malformed second tier", () => {
  const model = squareModel({
    billingMode: "token",
    inputPriceMicro: "29000",
    outputPriceMicro: "287000",
    contextTiers: [
      { threshold: "128000", inputPriceMicro: "29000" },
      {
        threshold: "256000",
        inputPriceMicro: "?",
        outputPriceMicro: "1147000",
      },
    ],
  }).data[0]!
  const quote = quoteCanonicalModelPrice(
    model,
    { purpose: "token-index", inputTokens: 128001, usage: { input: 1 } },
    { groupMultiplier: 1 },
  )
  expect(quote.status).toBe("unavailable")
  expect(model.price_metadata?.precision).toBe("unavailable")
})

it("rejects malformed long-context overrides instead of applying a premium", () => {
  const model = squareModel({
    ...standard,
    has1mContext: true,
    context1mThreshold: "100000",
    inputPremiumNum: "2",
    inputPremiumDenom: "1",
    outputPremiumNum: "3",
    outputPremiumDenom: "2",
    context1mCacheReadPriceMicro: "?",
  }).data[0]!
  expect(model.price_metadata?.precision).toBe("unavailable")
})

it.each([
  "context1mThreshold",
  "inputPremiumNum",
  "inputPremiumDenom",
  "outputPremiumNum",
  "outputPremiumDenom",
])("withholds long-context prices when %s is missing", (field) => {
  const model = squareModel({
    ...standard,
    has1mContext: true,
    context1mThreshold: "100000",
    inputPremiumNum: "2",
    inputPremiumDenom: "1",
    outputPremiumNum: "3",
    outputPremiumDenom: "2",
    [field]: undefined,
  }).data[0]!
  expect(model.price_metadata?.precision).toBe("unavailable")
  expect(model.pricingPlan).toBeUndefined()
})

it("retains unpriced models without falling back to incomplete tier tables", () => {
  const snapshot = buildApioneCatalog(
    parseSquare({
      items: [
        { id: "missing" },
        {
          id: "broken",
          price: { ...standard, contextTiers: [{ threshold: "32000" }, null] },
        },
      ],
    }),
  )
  expect(snapshot.data.map((model) => model.model_name)).toEqual([
    "missing",
    "broken",
  ])
  for (const model of snapshot.data) {
    expect(model.price_metadata?.precision).toBe("unavailable")
    expect(model.token_price_usd_per_million).toBeUndefined()
  }
})

it("recognizes explicit token rates and long-context premiums with native overrides", () => {
  const plan = squareModel({
    ...standard,
    billingMode: "token",
    has1mContext: true,
    context1mThreshold: "100000",
    inputPremiumNum: "2",
    inputPremiumDenom: "1",
    outputPremiumNum: "3",
    outputPremiumDenom: "2",
    context1mCacheReadPriceMicro: "500000",
  }).data[0]!.pricingPlan!
  expect(plan.rules).toMatchObject([
    {
      conditions: [{ min: 100001 }],
      rates: {
        input: { amount: 8 },
        output: { amount: 30 },
        cacheRead: { amount: 0.5 },
        cacheWrite: { amount: 10 },
      },
    },
  ])
})

it.each([
  [{ ...standard, perImageNanoUsd: "47100000" }, "image", "image", 0.0471],
  [
    { billingMode: "request", perImageNanoUsd: "50000000" },
    "image",
    "image",
    0.05,
  ],
  [
    { billingMode: "duration", perSecondNanoUsd: "240000000" },
    "videoSeconds",
    "second",
    0.24,
  ],
] as const)(
  "keeps native media units ahead of token placeholders (%j)",
  (price, meter, unit, amount) => {
    const model = squareModel(price).data[0]!
    expect(model.pricingPlan?.rates).toEqual({
      [meter]: { unit, amount, currency: "USD", per: 1 },
    })
    expect(model.quota_type).toBe(1)
    expect(model.token_price_usd_per_million).toBeUndefined()
  },
)

it("prefers the published resolution table and collapses identical rows", () => {
  const entry = { resolution: "768p", perSecondNanoUsd: "80000000" }
  const plan = squareModel({
    billingMode: "duration",
    perSecondNanoUsd: "100000000",
    videoRates: [
      entry,
      entry,
      { resolution: "2k", perSecondNanoUsd: "130000000" },
    ],
  }).data[0]!.pricingPlan!
  expect(plan.rates).toEqual({})
  expect(plan.rules).toMatchObject([
    {
      conditions: [{ axis: "videoQuality", value: "768p" }],
      rates: { videoSeconds: { amount: 0.08 } },
    },
    {
      conditions: [{ axis: "videoQuality", value: "2k" }],
      rates: { videoSeconds: { amount: 0.13 } },
    },
  ])
})

it("distinguishes video output tokens from seconds and from free input", () => {
  const plan = squareModel({
    billingMode: "token",
    inputPriceMicro: "0",
    outputPriceMicro: "10700000",
    videoRates: [
      {
        resolution: "480p",
        inputVideo: "without",
        outputPriceMicro: "10700000",
      },
      {
        resolution: "1080p",
        inputVideo: "without",
        outputPriceMicro: "11700000",
      },
    ],
  }).data[0]!.pricingPlan!
  expect(plan.rules.map((r) => r.rates.videoOutput?.amount)).toEqual([
    10.7, 11.7,
  ])
  expect(plan.rates.input).toBeUndefined()
})

it("keeps audio-specific video rates and free reference image allowances separate", () => {
  const base = { resolution: "720p", perImageNanoUsd: "10000000" }
  const plan = squareModel({
    videoRates: [
      {
        ...base,
        audioOutput: "with",
        perSecondNanoUsd: "150000000",
        freeImages: 2,
      },
      { ...base, audioOutput: "without", perSecondNanoUsd: "80000000" },
    ],
  }).data[0]!.pricingPlan!
  expect(plan.rules).toMatchObject([
    {
      conditions: expect.arrayContaining([
        { kind: "selection", axis: "videoAudio", value: "without-audio" },
      ]),
      rates: {
        videoSeconds: { amount: 0.08 },
        referenceImage: { amount: 0.01, unit: "image", freeQuantity: 0 },
      },
    },
    {
      conditions: expect.arrayContaining([
        { kind: "selection", axis: "videoAudio", value: "with-audio" },
      ]),
      rates: {
        videoSeconds: { amount: 0.15 },
        referenceImage: { amount: 0.01, unit: "image", freeQuantity: 2 },
      },
    },
  ])
  expect(plan.issues).toContainEqual({ code: "unknown-fees" })
})

it.each([
  null,
  {},
  { resolution: " " },
  { resolution: "720p", perSecondNanoUsd: "?" },
])("does not quote a partial video table containing %j", (row) => {
  const model = squareModel({
    perSecondNanoUsd: "90000000",
    videoRates: [{ resolution: "480p", perSecondNanoUsd: "45000000" }, row],
  }).data[0]!
  expect(model.price_metadata?.precision).toBe("unavailable")
  expect(model.pricingPlan).toBeUndefined()
})

it("does not fall through to token placeholders on invalid or unknown billing", () => {
  for (const price of [
    { ...standard, billingMode: "unknown" },
    { ...standard, perImageNanoUsd: "?" },
    { ...standard, inputPriceMicro: "9".repeat(400) },
  ]) {
    expect(squareModel(price).data[0]!.price_metadata?.precision).toBe(
      "unavailable",
    )
  }
})

it("keeps the ordinary video token price separate from a cheaper reference-video rate", () => {
  const model = squareModel({
    billingMode: "token",
    inputPriceMicro: "0",
    outputPriceMicro: "10700000",
    videoRates: [
      {
        resolution: "480p",
        inputVideo: "without",
        outputPriceMicro: "10700000",
      },
      {
        resolution: "480p",
        inputVideo: "with",
        generationMode: "video_reference",
        outputPriceMicro: "6400000",
      },
    ],
  }).data[0]!
  expect(model.pricingPlan?.rates.videoOutput?.amount).toBe(10.7)
  expect(
    quoteCanonicalModelPrice(
      model,
      {
        purpose: "token-index",
        usage: {},
        videoQuality: "480p",
        videoInput: "with-video",
      },
      {},
    ),
  ).toMatchObject({ status: "complete", amount: 6.4 })
  expect(
    quoteCanonicalModelPrice(model, { purpose: "token-index", usage: {} }, {})
      .status,
  ).not.toBe("complete")
})

it("previews the cheapest output rate first even when extra video input charges are unresolved", () => {
  const plan = squareModel({
    videoRates: [
      { resolution: "1080p", perSecondNanoUsd: "65000000" },
      {
        resolution: "1080p",
        generationMode: "text_to_video",
        perSecondNanoUsd: "65000000",
      },
      {
        resolution: "540p",
        generationMode: "image_to_video",
        perSecondNanoUsd: "35000000",
      },
      { resolution: "540p", inputPriceMicro: "20000" },
    ],
  }).data[0]!.pricingPlan!
  expect(plan.rules.map((r) => r.rates.videoSeconds?.amount)).toEqual([
    0.035, 0.065,
  ])
  expect(plan.source.hasUnpricedCharges).toBe(true)
})

it("exposes explicit-token API group rates without replacing the square's headline", () => {
  const model = squareModel({ ...standard, billingMode: "token" }, [
    {
      groupId: 3,
      groupName: "Full",
      eligibleProviderCount: 1,
      multiplier: 7000,
    },
  ]).data[0]!
  expect(model.pricingPlan?.rates.input?.amount).toBe(4)
  expect(model.publishedOffers).toMatchObject([
    {
      scope: { id: "3", kind: "reference" },
      pricingPlan: {
        rates: { input: { amount: 2.8 }, output: { amount: 14 } },
      },
    },
  ])
})

it.each([undefined, "  "])(
  "scales reference tiers once and uses the group ID for label %j",
  (groupName) => {
    const model = squareModel(
      {
        ...standard,
        billingMode: "token",
        contextTiers: [
          { threshold: "100" },
          { threshold: "200", inputPriceMicro: "8000000" },
        ],
      },
      [
        {
          groupId: 9,
          groupName,
          eligibleProviderCount: 1,
          multiplier: 2500,
        },
      ],
    ).data[0]!
    expect(model.pricingPlan?.rules[1]?.rates.input?.amount).toBe(8)
    expect(model.publishedOffers).toMatchObject([
      {
        scope: { kind: "reference", id: "9", label: "9" },
        pricingPlan: {
          rates: { input: { amount: 1 } },
          rules: [
            { rates: {} },
            {
              conditions: [{ min: 101, maxExclusive: 201 }],
              rates: { input: { amount: 2 } },
            },
          ],
        },
      },
    ])
  },
)

it("does not mistake an unpriced video placeholder for a published unconditional rate", () => {
  const model = squareModel({
    inputPriceMicro: "0",
    outputPriceMicro: "0",
    videoRates: [
      { resolution: "720p", inputVideo: "with", outputPriceMicro: "6400000" },
    ],
  }).data[0]!
  expect(model.price_metadata?.precision).toBe("unavailable")
  expect(model.pricingPlan?.rates.videoOutput).toBeUndefined()
})

it("distinguishes unset alternate prices from a new personalized tariff in the audit", () => {
  const audit = (memberPrice: unknown) =>
    scanPricingPacket(SITE_TYPES.APIONE, "catalog", {
      items: [{ price: standard, memberPrice, webPrice: null }],
    }).filter((row) => row.code === "unknown-key")
  expect(audit(null)).toEqual([])
  expect(audit({ inputPriceMicro: "100000" })).toHaveLength(1)
})

it("keeps invalid, empty and unsupported catalogues distinct", () => {
  expect(buildApioneCatalog(parseSquare({ items: [] })).data).toEqual([])
  expect(
    squareModel({ ...standard, contextTiers: [{ threshold: "bad" }] }).data[0]
      ?.price_metadata?.precision,
  ).toBe("unavailable")
  const model = squareModel({
    billingMode: "duration",
    videoRates: [
      { resolution: "720p", perSecondNanoUsd: "120000000" },
      { resolution: "720p", perSecondNanoUsd: "180000000" },
    ],
  }).data[0]!
  expect(model.price_metadata?.unavailable_reason).toBe("unsupported-rule")
})

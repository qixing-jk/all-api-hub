import { beforeEach, describe, expect, it, vi } from "vitest"

import { bananaRouterModelPricing } from "~/services/apiAdapters/bananarouter/modelPricing"
import {
  fetchBananaRouterGroups,
  fetchBananaRouterModels,
  type BananaRouterGroup,
  type BananaRouterModel,
} from "~/services/apiService/bananarouter/models"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { MODEL_OFFER_DETAIL_KINDS } from "~/services/modelList/pricingModel"
import {
  PRICING_CONDITION_KINDS,
  PRICING_METERS,
  PRICING_SELECTION_AXES,
} from "~/services/modelPricing/pricingConstants"
import { pricingPlanSchema } from "~/services/modelPricing/pricingPlan"
import { quoteCanonicalModelPrice } from "~/services/modelPricing/quoteCanonicalModelPrice"
import { AuthTypeEnum } from "~/types"

vi.mock(
  "~/services/apiService/bananarouter/models",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/services/apiService/bananarouter/models")
    >()),
    fetchBananaRouterModels: vi.fn(),
    fetchBananaRouterGroups: vi.fn(),
  }),
)

const request = {
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  baseUrl: "https://bananarouter.com",
  auth: { authType: AuthTypeEnum.AccessToken, accessToken: "console-token" },
}

const model = (overrides: Partial<BananaRouterModel>): BananaRouterModel => ({
  id: 1,
  name: overrides.modelCode ?? "model",
  modelCode: "model",
  aliases: [],
  type: "image",
  vendor: "Vendor",
  adapterType: "openai",
  allowedPricingShapes: ["fixed_call"],
  officialTokenPrices: {},
  ...overrides,
})

const group = (overrides: Partial<BananaRouterGroup>): BananaRouterGroup => ({
  id: 1,
  code: "group",
  name: "default",
  description: "",
  groupType: "public",
  providerName: "Provider",
  modelId: 1,
  modelCode: "model",
  modelDisplayName: "model",
  pricingShape: "fixed_call",
  billingType: "per_call",
  prices: {},
  ...overrides,
})

const load = async (
  models: BananaRouterModel[],
  groups: BananaRouterGroup[],
) => {
  vi.mocked(fetchBananaRouterModels).mockResolvedValue(models)
  vi.mocked(fetchBananaRouterGroups).mockResolvedValue(groups)
  const catalog = await bananaRouterModelPricing.fetchPricing(request)
  const row = (code: string) => {
    const found = catalog.data.find((item) => item.model_name === code)
    if (!found) throw new Error(`missing catalog row ${code}`)
    return found
  }
  return { catalog, row }
}

describe("BananaRouter model pricing", () => {
  beforeEach(() => vi.clearAllMocks())

  it("keeps a long-context tier strictly above the published threshold", async () => {
    const { row } = await load(
      [
        model({
          modelCode: "long",
          type: "llm",
          allowedPricingShapes: ["token"],
        }),
      ],
      [
        group({
          modelCode: "long",
          pricingShape: "token",
          prices: {
            priceInputTokens: 2,
            priceOutputTokens: 3,
            priceInput200kTokens: 4,
            priceOutput200kTokens: 6,
          },
        }),
      ],
    )
    expect(row("long").pricingPlan?.rules[0]?.conditions[0]).toMatchObject({
      min: 272_001,
    })
  })

  it("orders token routes by ordinary input price rather than cache price", async () => {
    const { row } = await load(
      [
        model({
          modelCode: "cached",
          type: "llm",
          allowedPricingShapes: ["token"],
        }),
      ],
      [
        group({
          code: "ordinary",
          modelCode: "cached",
          description: "Standard capacity",
          pricingShape: "token",
          prices: {
            priceInputTokens: 0.88,
            priceOutputTokens: 5.25,
            priceCacheReadTokens: 0.4,
          },
        }),
        group({
          code: "cache",
          modelCode: "cached",
          pricingShape: "token",
          prices: {
            priceInputTokens: 2.8,
            priceOutputTokens: 16.8,
            priceCacheReadTokens: 0.35,
          },
        }),
      ],
    )
    expect(row("cached").publishedOffers?.[0]?.scope.id).toBe("ordinary")
    expect(row("cached").publishedOffers?.[0]?.scope.description).toBe(
      "Standard capacity",
    )
  })

  it("keeps models without a usable group separate from incomplete tariffs", async () => {
    const { row } = await load([model({})], [])
    expect(row("model")).toMatchObject({
      enable_groups: [],
      publishedOffers: [],
      price_metadata: { unavailable_reason: "no-usable-group" },
    })
  })

  it("preserves ordinary token prices during a cache-only peak window", async () => {
    const { row } = await load(
      [model({ type: "llm", allowedPricingShapes: ["token"] })],
      [
        group({
          pricingShape: "token",
          billingType: "per_token",
          prices: {
            priceInputTokens: 2,
            priceOutputTokens: 3,
            pricePeakCacheReadTokens: 0.2,
          },
        }),
      ],
    )
    expect(row("model").pricingPlan?.rules[0]?.rates).toMatchObject({
      [PRICING_METERS.INPUT]: { amount: 2 },
      [PRICING_METERS.OUTPUT]: { amount: 3 },
      [PRICING_METERS.CACHE_READ]: { amount: 0.2 },
    })
  })

  it.each([
    "resolution_bucket",
    "volcengine_seedream_pro",
    "video_duration",
    "video_usage",
    "video_token",
  ])("links unsupported %s pricing rules to the model plaza", async (shape) => {
    const { row } = await load(
      [
        model({
          modelCode: "unmapped",
          allowedPricingShapes: [shape],
        }),
      ],
      [
        group({
          modelCode: "unmapped",
          pricingShape: shape,
          prices: {},
        }),
      ],
    )
    expect(row("unmapped").price_metadata).toMatchObject({
      source_url: "https://bananarouter.com/model-plaza",
      unavailable_reason: "pricing-rules-unavailable",
    })
  })

  it("maps the console's 0.5K resolution bucket", async () => {
    // Live gemini-3.1-flash-image group: 0.5K ¥0.10 is the cheapest bucket the
    // plaza quotes, so dropping it would overstate the "From" price.
    const { row } = await load(
      [
        model({
          modelCode: "gemini-image",
          allowedPricingShapes: ["resolution_bucket"],
        }),
      ],
      [
        group({
          modelCode: "gemini-image",
          pricingShape: "resolution_bucket",
          prices: { price05k: 0.1, price1k: 0.12, price2k: 0.15, price4k: 0.2 },
        }),
      ],
    )
    const plan = row("gemini-image").pricingPlan!
    expect(pricingPlanSchema.safeParse(plan).success).toBe(true)
    expect(plan.rules.map((rule) => rule.id)).toContain("0.5k")
    expect(
      plan.rules.find((rule) => rule.id === "0.5k")?.rates.image,
    ).toMatchObject({ amount: 0.1, currency: "CNY", unit: "image", per: 1 })
  })

  it("prices the console's 5m and 1h cache-write tiers separately", async () => {
    // Live claude-opus-4-7 group: the base cache-write column is empty and only
    // the tiered columns carry the plaza's "Cache write (5m)/(1h)" figures.
    const { row } = await load(
      [
        model({
          modelCode: "claude-x",
          type: "llm",
          allowedPricingShapes: ["token"],
        }),
      ],
      [
        group({
          modelCode: "claude-x",
          pricingShape: "token",
          billingType: "per_token",
          prices: {
            priceInputTokens: 33.12,
            priceOutputTokens: 165.12,
            priceCacheReadTokens: 3.5,
            priceCacheWrite5mTokens: 43.75,
            priceCacheWrite1hTokens: 70,
          },
        }),
      ],
    )
    const plan = row("claude-x").pricingPlan!
    expect(pricingPlanSchema.safeParse(plan).success).toBe(true)
    expect(plan.rates[PRICING_METERS.CACHE_WRITE]).toMatchObject({
      amount: 43.75,
      currency: "CNY",
    })
    expect(plan.rates[PRICING_METERS.CACHE_WRITE1H]).toMatchObject({
      amount: 70,
      currency: "CNY",
    })
  })

  it("switches the long-context tier at 272K for OpenAI-protocol models", async () => {
    // Live plaza: openai-adapter models render "Input (>272K)" while others
    // render "Input (>200k)".
    const { row } = await load(
      [
        model({
          modelCode: "gpt-x",
          type: "llm",
          adapterType: "openai",
          allowedPricingShapes: ["token"],
        }),
      ],
      [
        group({
          modelCode: "gpt-x",
          pricingShape: "token",
          billingType: "per_token",
          prices: {
            priceInputTokens: 2.8,
            priceOutputTokens: 14,
            priceInput200kTokens: 5.6,
            priceOutput200kTokens: 21,
          },
        }),
      ],
    )
    const tier = row("gpt-x").pricingPlan!.rules.find(
      (rule) => rule.id === "long-context",
    )
    expect(tier?.conditions[0]).toMatchObject({ min: 272_001 })
  })

  it("keeps the 200K threshold for non-OpenAI protocols", async () => {
    const { row } = await load(
      [
        model({
          modelCode: "gemini-x",
          type: "llm",
          adapterType: "gemini",
          allowedPricingShapes: ["token"],
        }),
      ],
      [
        group({
          modelCode: "gemini-x",
          pricingShape: "token",
          billingType: "per_token",
          prices: {
            priceInputTokens: 3.5,
            priceOutputTokens: 21,
            priceInput200kTokens: 5,
            priceOutput200kTokens: 36,
          },
        }),
      ],
    )
    const tier = row("gemini-x").pricingPlan!.rules.find(
      (rule) => rule.id === "long-context",
    )
    expect(tier?.conditions[0]).toMatchObject({ min: 200_001 })
  })

  it("prices per-video-second models by resolution", async () => {
    // Live kling-3.0-omni group: plaza quotes "From ¥0.70/second" and the
    // native group carries one price per resolution.
    const { row } = await load(
      [
        model({
          modelCode: "kling",
          type: "video",
          allowedPricingShapes: ["video_duration"],
        }),
      ],
      [
        group({
          modelCode: "kling",
          pricingShape: "video_duration",
          billingType: "per_call",
          prices: {
            price720pPerSec: 0.7,
            price1080pPerSec: 0.9,
            price4kPerSec: 2.5,
          },
        }),
      ],
    )
    const plan = row("kling").pricingPlan!
    expect(pricingPlanSchema.safeParse(plan).success).toBe(true)
    expect(plan.source.conversion).toBeUndefined()
    expect(plan.comparison).toEqual({ meter: PRICING_METERS.VIDEO_SECONDS })
    const rule = plan.rules.find((entry) =>
      entry.conditions.some(
        (condition) =>
          condition.kind === PRICING_CONDITION_KINDS.SELECTION &&
          condition.axis === PRICING_SELECTION_AXES.VIDEO_QUALITY &&
          condition.value === "720p",
      ),
    )
    expect(rule?.rates.videoSeconds).toMatchObject({
      amount: 0.7,
      currency: "CNY",
      unit: "second",
      per: 1,
    })
    // The default (non-comparison) view publishes every resolution; a chosen
    // 720p scenario resolves the single matching rate.
    const quote = quoteCanonicalModelPrice(
      row("kling"),
      { purpose: "token-index", usage: {}, videoQuality: "720p" },
      { groupMultiplier: 1, currency: "CNY", cnyPerUsd: 7.2 },
    )
    expect(quote.status).toBe("complete")
    expect(quote.amount).toBeCloseTo(0.7)
  })

  it("prices per-video-token models by quality and video input", async () => {
    // Live doubao-seedance-2.0 group: quality (SD/HD) × video input columns per
    // million video tokens.
    const { row } = await load(
      [
        model({
          modelCode: "seedance",
          type: "video",
          allowedPricingShapes: ["video_token"],
        }),
      ],
      [
        group({
          modelCode: "seedance",
          pricingShape: "video_token",
          prices: {
            priceVideoTokenSdNoVideo1m: 43.7,
            priceVideoTokenSdVideo1m: 26.6,
            priceVideoTokenHdNoVideo1m: 48.45,
            priceVideoTokenHdVideo1m: 29.45,
          },
        }),
      ],
    )
    const plan = row("seedance").pricingPlan!
    expect(pricingPlanSchema.safeParse(plan).success).toBe(true)
    expect(plan.rules).toHaveLength(4)
    expect(
      plan.rules.every((rule) => rule.rates.videoOutput?.unit === "token"),
    ).toBe(true)
    expect(
      plan.rules.some((rule) =>
        rule.conditions.some(
          (condition) =>
            condition.kind === PRICING_CONDITION_KINDS.SELECTION &&
            condition.axis === PRICING_SELECTION_AXES.VIDEO_INPUT,
        ),
      ),
    ).toBe(true)
  })

  it("includes DeepSeek peak token rates and their published schedule", async () => {
    const { row } = await load(
      [
        model({
          modelCode: "deepseek-v4-flash",
          type: "llm",
          allowedPricingShapes: ["token"],
        }),
      ],
      [
        group({
          modelCode: "deepseek-v4-flash",
          pricingShape: "token",
          billingType: "per_token",
          prices: {
            priceInputTokens: 0.6,
            priceOutputTokens: 2.4,
            priceCacheReadTokens: 0.012,
            pricePeakInputTokens: 1.2,
            pricePeakOutputTokens: 4.8,
            pricePeakCacheReadTokens: 0.024,
          },
        }),
      ],
    )

    const plan = row("deepseek-v4-flash").pricingPlan!
    expect(pricingPlanSchema.safeParse(plan).success).toBe(true)
    expect(plan.rules).toEqual([
      expect.objectContaining({
        id: "peak-morning",
        conditions: [
          expect.objectContaining({
            kind: PRICING_CONDITION_KINDS.TIME_WINDOW,
            timeZone: "Asia/Shanghai",
            startMinute: 540,
            endMinute: 720,
            days: [1, 2, 3, 4, 5],
          }),
        ],
        rates: {
          [PRICING_METERS.INPUT]: expect.objectContaining({ amount: 1.2 }),
          [PRICING_METERS.OUTPUT]: expect.objectContaining({ amount: 4.8 }),
          [PRICING_METERS.CACHE_READ]: expect.objectContaining({
            amount: 0.024,
          }),
        },
      }),
      expect.objectContaining({ id: "peak-afternoon" }),
    ])
    expect(
      row("deepseek-v4-flash").publishedOffers?.[0]?.scope.details,
    ).toContainEqual({
      kind: MODEL_OFFER_DETAIL_KINDS.PEAK_WINDOW,
      timeZone: "Asia/Shanghai",
      windows: [
        { startMinute: 9 * 60, endMinute: 12 * 60 },
        { startMinute: 14 * 60, endMinute: 18 * 60 },
      ],
      days: [1, 2, 3, 4, 5],
    })
  })

  it("retains BananaRouter's route discounts and free input image count", async () => {
    const { row } = await load(
      [model({ modelCode: "gemini-image", type: "llm" })],
      [
        group({
          modelCode: "gemini-image",
          pricingShape: "token",
          billingType: "per_token",
          priceBadgeType: "discount",
          priceBadgeDiscount: 75,
          inputImageFreeCount: 5,
          prices: { priceInputTokens: 0.5, priceOutputTokens: 60 },
        }),
      ],
    )

    const details = row("gemini-image").publishedOffers?.[0]?.scope.details
    expect(details).toContainEqual({
      kind: MODEL_OFFER_DETAIL_KINDS.DISCOUNT,
      percent: 75,
    })
    expect(details).toContainEqual({
      kind: MODEL_OFFER_DETAIL_KINDS.FREE_INPUT_IMAGES,
      count: 5,
    })
  })

  it("maps image-only token meters published by BananaRouter", async () => {
    const { row } = await load(
      [
        model({
          modelCode: "gpt-image-2",
          type: "llm",
          allowedPricingShapes: ["token"],
        }),
      ],
      [
        group({
          code: "oai-5x",
          name: "OAI-5x",
          modelCode: "gpt-image-2",
          pricingShape: "token",
          billingType: "per_token",
          prices: {
            priceInputTextTokens: 25,
            priceInputImageTokens: 40,
            priceOutputImageTokens: 150,
          },
        }),
      ],
    )

    const plan = row("gpt-image-2").publishedOffers?.[0]?.pricingPlan
    expect(plan?.rates).toMatchObject({
      [PRICING_METERS.INPUT]: { amount: 25 },
      [PRICING_METERS.IMAGE_INPUT]: { amount: 40 },
      [PRICING_METERS.IMAGE_OUTPUT]: { amount: 150 },
    })
    expect(pricingPlanSchema.safeParse(plan).success).toBe(true)
    expect(
      quoteCanonicalModelPrice(
        row("gpt-image-2"),
        { purpose: "token-index", usage: { imageOutput: 1 } },
        { currency: "CNY", cnyPerUsd: 7.2, groupMultiplier: 1 },
      ),
    ).toMatchObject({ status: "complete", amount: 150 })
    expect(
      row("gpt-image-2").publishedOffers?.[0]?.scope.details,
    ).toContainEqual({ kind: MODEL_OFFER_DETAIL_KINDS.SEPARATE_IMAGE_METERS })
  })

  it("ignores zero-valued peak and image-token fields", async () => {
    const { row } = await load(
      [
        model({
          modelCode: "plain",
          type: "llm",
          allowedPricingShapes: ["token"],
        }),
      ],
      [
        group({
          modelCode: "plain",
          pricingShape: "token",
          billingType: "per_token",
          prices: {
            priceInputTokens: 1,
            priceOutputTokens: 2,
            pricePeakInputTokens: 0,
            pricePeakOutputTokens: 0,
            pricePeakCacheReadTokens: 0,
            priceInputTextTokens: 0,
            priceInputImageTokens: 0,
            priceOutputImageTokens: 0,
          },
        }),
      ],
    )

    expect(row("plain").publishedOffers?.[0]?.scope.description).toBeUndefined()
    expect(row("plain").publishedOffers?.[0]?.scope.details).toBeUndefined()
  })

  it("maps 12-hour cache writes in base and long-context tiers", async () => {
    const { row } = await load(
      [
        model({
          modelCode: "gpt-6.2-sol",
          type: "llm",
          allowedPricingShapes: ["token"],
        }),
      ],
      [
        group({
          modelCode: "gpt-6.2-sol",
          pricingShape: "token",
          billingType: "per_token",
          prices: {
            priceInputTokens: 2,
            priceOutputTokens: 10,
            priceCacheWriteTokens: 2.5,
            priceCacheWrite12hTokens: 5,
            priceInput200kTokens: 4,
            priceOutput200kTokens: 15,
            priceCacheRead200kTokens: 0.3,
            priceCacheWrite200kTokens: 5,
            priceCacheWrite12h200kTokens: 10,
          },
        }),
      ],
    )

    const plan = row("gpt-6.2-sol").publishedOffers?.[0]?.pricingPlan
    expect(plan?.rates[PRICING_METERS.CACHE_WRITE]).toMatchObject({
      amount: 2.5,
    })
    expect(plan?.rates[PRICING_METERS.CACHE_WRITE12H]).toMatchObject({
      amount: 5,
    })
    const longContext = plan?.rules.find((rule) => rule.id === "long-context")
    expect(longContext?.rates[PRICING_METERS.CACHE_READ]).toMatchObject({
      amount: 0.3,
    })
    expect(longContext?.rates[PRICING_METERS.CACHE_WRITE12H]).toMatchObject({
      amount: 10,
    })
  })

  it("maps SVG authoring token meters", async () => {
    const { row } = await load(
      [
        model({
          modelCode: "gpt-image-2.6-flare",
          type: "image",
          allowedPricingShapes: ["token"],
        }),
      ],
      [
        group({
          code: "oai-4x",
          name: "OAI-4x",
          modelCode: "gpt-image-2.6-flare",
          pricingShape: "token",
          billingType: "per_token",
          prices: {
            priceInputTextTokens: 20,
            priceInputImageTokens: 32,
            priceOutputImageTokens: 120,
            priceSvgInputTokens: 8,
            priceSvgOutputTokens: 40,
          },
        }),
      ],
    )

    const plan = row("gpt-image-2.6-flare").publishedOffers?.[0]?.pricingPlan
    expect(plan?.rates[PRICING_METERS.SVG_INPUT]).toMatchObject({ amount: 8 })
    expect(plan?.rates[PRICING_METERS.SVG_OUTPUT]).toMatchObject({ amount: 40 })
  })

  it("keeps a token group that only publishes SVG rates priced", async () => {
    const { row } = await load(
      [
        model({
          modelCode: "svg-only",
          type: "image",
          allowedPricingShapes: ["token"],
        }),
      ],
      [
        group({
          code: "svg",
          name: "SVG",
          modelCode: "svg-only",
          pricingShape: "token",
          billingType: "per_token",
          prices: {
            priceSvgInputTokens: 8,
            priceSvgOutputTokens: 40,
          },
        }),
      ],
    )

    const offers = row("svg-only").publishedOffers ?? []
    expect(offers).toHaveLength(1)
    expect(
      offers[0]?.pricingPlan?.rates[PRICING_METERS.SVG_INPUT],
    ).toMatchObject({
      amount: 8,
    })
  })

  it("surfaces video input surcharges as route reference text", async () => {
    const { row } = await load(
      [
        model({
          modelCode: "MiniMax-H3",
          type: "video",
          allowedPricingShapes: ["video_usage"],
        }),
      ],
      [
        group({
          modelCode: "MiniMax-H3",
          pricingShape: "video_usage",
          billingType: "per_call",
          prices: {
            price768pPerSec: 0.28,
            price2kPerSec: 0.44,
            priceInputVideo768pPerSec: 0.28,
            priceInputVideo2kPerSec: 0.44,
            priceInputImage: 0.12,
          },
        }),
      ],
    )

    const details = row("MiniMax-H3").publishedOffers?.[0]?.scope.details
    expect(details).toContainEqual({
      kind: MODEL_OFFER_DETAIL_KINDS.REFERENCE_VIDEO,
      currency: "CNY",
      rates: [
        { label: "768p", amount: 0.28 },
        { label: "2K", amount: 0.44 },
      ],
    })
    expect(details).toContainEqual({
      kind: MODEL_OFFER_DETAIL_KINDS.EXCESS_INPUT_IMAGE,
      amount: 0.12,
      currency: "CNY",
    })
  })

  it("prices Seedream Pro composition and pixel buckets", async () => {
    const { row } = await load(
      [
        model({
          modelCode: "doubao-seedream-5-0-pro",
          type: "image",
          allowedPricingShapes: ["volcengine_seedream_pro"],
        }),
      ],
      [
        group({
          modelCode: "doubao-seedream-5-0-pro",
          pricingShape: "volcengine_seedream_pro",
          billingType: "per_call",
          prices: {
            priceInputImage: 0.018,
            priceSeedreamProSingleLow: 0.27,
            priceSeedreamProSingleHigh: 0.54,
            priceSeedreamProSingleUltra: 0.81,
            priceSeedreamProLayerLow: 0.135,
            priceSeedreamProLayerHigh: 0.27,
            priceSeedreamProLayerUltra: 0.405,
          },
        }),
      ],
    )

    const offer = row("doubao-seedream-5-0-pro").publishedOffers?.[0]
    const plan = offer?.pricingPlan
    expect(plan?.usageMode).toBe("image")
    expect(plan?.rules).toHaveLength(6)
    expect(plan?.rules[0]).toMatchObject({
      conditions: [
        {
          kind: PRICING_CONDITION_KINDS.SELECTION,
          axis: PRICING_SELECTION_AXES.IMAGE_MODE,
          value: "single",
        },
        {
          kind: PRICING_CONDITION_KINDS.SELECTION,
          axis: PRICING_SELECTION_AXES.IMAGE_PIXEL_BUCKET,
          value: "up-to-2.61mp",
        },
      ],
      rates: {
        [PRICING_METERS.IMAGE]: expect.objectContaining({ amount: 0.27 }),
      },
    })
    expect(offer?.scope.details).toContainEqual({
      kind: MODEL_OFFER_DETAIL_KINDS.EXCESS_INPUT_IMAGE,
      amount: 0.018,
      currency: "CNY",
    })
  })

  it("follows the console's shape rule: first allowed shape with groups", async () => {
    // probe-plaza-rule: the plaza shows the first allowed shape that has groups,
    // not whichever shape happens to be cheapest.
    const { row } = await load(
      [
        model({
          modelCode: "gpt-image-1.5",
          allowedPricingShapes: ["fixed_call", "token"],
        }),
      ],
      [
        group({
          id: 1,
          code: "gpt-image-1-5",
          modelCode: "gpt-image-1.5",
          pricingShape: "fixed_call",
          prices: { pricePerCall: 0.04 },
        }),
        group({
          id: 2,
          code: "gpt-image-1-5-3",
          modelCode: "gpt-image-1.5",
          pricingShape: "token",
          billingType: "per_token",
          prices: { priceInputTokens: 53.2, priceOutputTokens: 212.8 },
        }),
      ],
    )
    expect(row("gpt-image-1.5").pricingPlan?.usageMode).toBe("request")
  })
})

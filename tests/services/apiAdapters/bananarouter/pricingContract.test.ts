import { beforeEach, describe, expect, it, vi } from "vitest"

import { CURRENCIES } from "~/constants/money"
import { calculateModelListPrices } from "~/features/ModelList/pricing/priceEvaluation"
import { bananaRouterModelPricing } from "~/services/apiAdapters/bananarouter/modelPricing"
import { fetchBananaRouterData } from "~/services/apiService/bananarouter/transport"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { quoteCanonicalModelPrice } from "~/services/modelPricing/quoteCanonicalModelPrice"
import { AuthTypeEnum } from "~/types"
import { atIndex } from "~~/tests/test-utils/indexedAccess"
import { buildModelListItemFixture } from "~~/tests/test-utils/modelListSource"

vi.mock("~/services/apiService/bananarouter/transport", () => ({
  fetchBananaRouterData: vi.fn(),
  invalidBananaRouterResponse: () => {
    throw new Error("Invalid response")
  },
}))
vi.mock("~/services/apiService/bananarouter/identity", () => ({
  fetchBananaRouterIdentity: vi.fn().mockResolvedValue({ id: 1 }),
}))

const request = {
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  baseUrl: "https://bananarouter.com",
  auth: { authType: AuthTypeEnum.AccessToken, accessToken: "fixture" },
}
const cost = { currency: "CNY" as const, cnyPerUsd: 7.2, groupMultiplier: 1 }

async function load(
  adapterType: string,
  shape: string,
  prices: Record<string, number>,
  otherPrices?: Record<string, number>,
) {
  vi.mocked(fetchBananaRouterData).mockImplementation(
    async (_request, endpoint) => {
      if (endpoint === "/api/models")
        return [
          {
            id: 1,
            name: "model",
            modelCode: "model",
            aliases: [],
            type: "llm",
            vendor: "Vendor",
            adapterType,
            allowedPricingShapes: [shape],
          },
        ]
      if (endpoint === "/api/tokens/group-options")
        return {
          groups: [prices, ...(otherPrices ? [otherPrices] : [])].map(
            (rates, i) => ({
              id: i + 1,
              code: i ? "b" : "a",
              name: "default",
              modelCode: "model",
              pricingShape: shape,
              billingType: "per_token",
              ...rates,
            }),
          ),
        }
      throw new Error(`Unexpected endpoint ${endpoint}`)
    },
  )
  return atIndex((await bananaRouterModelPricing.fetchPricing(request)).data, 0)
}

describe("BananaRouter native pricing contracts", () => {
  beforeEach(() => vi.clearAllMocks())

  it("compares nonproportional group schedules using the requested token mix", async () => {
    const model = await load(
      "openai",
      "token",
      {
        priceInputTokens: 2,
        priceOutputTokens: 10,
      },
      { priceInputTokens: 4, priceOutputTokens: 1 },
    )
    const item = {
      ...buildModelListItemFixture("banana", { a: 1, b: 1 }),
      model,
    }
    for (const [input, output, group, amount] of [
      [1000, 0, "a", 0.002],
      [0, 1000, "b", 0.001],
    ] as const) {
      const result = atIndex(
        calculateModelListPrices({
          rawItems: [item],
          comparisonCurrency: CURRENCIES.CNY,
          priceComparisonWeights: {
            input: 1,
            output: 0,
            cacheRead: 0,
            cacheWrite: 0,
          },
          getGroupCandidates: () => undefined,
          pricingScenario: {
            purpose: "request",
            inputTokens: input,
            usage: { input, output, request: 1 },
          },
        }),
        0,
      )
      expect(result.effectiveGroup).toBe(group)
      expect(result.calculatedPrice.quote).toMatchObject({
        status: "complete",
        amount,
      })
      expect(
        result.calculatedPrice.quote?.publishedSchedule?.[0]?.rates.request,
      ).toBeUndefined()
    }
  })

  it("does not borrow a priced group's schedule for an unpriced selected group", async () => {
    const model = await load("openai", "fixed_call", { pricePerCall: 0.04 }, {})
    const result = atIndex(
      calculateModelListPrices({
        rawItems: [
          { ...buildModelListItemFixture("banana", { a: 1, b: 1 }), model },
        ],
        comparisonCurrency: CURRENCIES.CNY,
        priceComparisonWeights: {
          input: 1,
          output: 0,
          cacheRead: 0,
          cacheWrite: 0,
        },
        getGroupCandidates: () => ["b"],
        pricingScenario: { purpose: "request", usage: { request: 1 } },
      }),
      0,
    )
    expect(result.calculatedPrice.kind).toBe("unavailable")
    expect(result.calculatedPrice.quote).toBeUndefined()
    expect(result.model.pricingPlan).toBeUndefined()
  })

  it("quotes the selected native group instead of the catalog minimum", async () => {
    const model = await load(
      "openai",
      "fixed_call",
      { pricePerCall: 0.04 },
      { pricePerCall: 0.12 },
    )
    const item = {
      ...buildModelListItemFixture("banana", { a: 1, b: 1 }),
      model,
    }
    const [result] = calculateModelListPrices({
      rawItems: [item],
      comparisonCurrency: CURRENCIES.CNY,
      priceComparisonWeights: {
        input: 1,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
      },
      getGroupCandidates: () => ["b"],
      pricingScenario: { purpose: "request", usage: { request: 1 } },
    })
    if (!result) throw new Error("Missing model quote")
    expect(result.effectiveGroup).toBe("b")
    expect(result.calculatedPrice.quote).toMatchObject({
      status: "complete",
      amount: 0.12,
    })
    expect(result.model.pricingPlan?.rates.request?.amount).toBe(0.12)
  })

  it("keeps the native cheapest schedule when browsing CNY groups", async () => {
    const model = await load(
      "openai",
      "fixed_call",
      { pricePerCall: 0.15 },
      { pricePerCall: 0.04 },
    )
    expect(
      model.publishedOffers?.map(({ scope, browsePriority }) => [
        scope.id,
        browsePriority,
      ]),
    ).toEqual([
      ["b", 0],
      ["a", 1],
    ])
    const result = atIndex(
      calculateModelListPrices({
        rawItems: [
          { ...buildModelListItemFixture("banana", { a: 1, b: 1 }), model },
        ],
        comparisonCurrency: CURRENCIES.CNY,
        priceComparisonWeights: {
          input: 1,
          output: 0,
          cacheRead: 0,
          cacheWrite: 0,
        },
        getGroupCandidates: () => undefined,
      }),
      0,
    )
    expect(result.effectiveGroup).toBe("b")
    expect(result.model.pricingPlan?.rates.request?.amount).toBe(0.04)
  })

  it("keeps the native preferred billing shape unless the group filter selects another", async () => {
    await load("openai", "fixed_call", { pricePerCall: 0.04 })
    const original = vi.mocked(fetchBananaRouterData).getMockImplementation()!
    vi.mocked(fetchBananaRouterData).mockImplementation(async (...args) => {
      const body: any = await original(...args)
      if (args[1] === "/api/models")
        body[0].allowedPricingShapes = ["fixed_call", "token"]
      else
        body.groups.push({
          ...body.groups[0],
          id: 2,
          code: "b",
          pricingShape: "token",
          priceInputTokens: 53.2,
          priceOutputTokens: 212.8,
        })
      return body
    })
    const model = atIndex(
      (await bananaRouterModelPricing.fetchPricing(request)).data,
      0,
    )
    for (const groups of [undefined, ["b"]]) {
      const result = atIndex(
        calculateModelListPrices({
          rawItems: [
            { ...buildModelListItemFixture("banana", { a: 1, b: 1 }), model },
          ],
          comparisonCurrency: CURRENCIES.CNY,
          priceComparisonWeights: {
            input: 1,
            output: 0,
            cacheRead: 0,
            cacheWrite: 0,
          },
          getGroupCandidates: () => groups,
          pricingScenario: { purpose: "token-index", usage: { input: 1 } },
        }),
        0,
      )
      expect(result.effectiveGroup).toBe(groups ? "b" : "a")
      expect(result.model.pricingPlan?.usageMode).toBe(
        groups ? "tokens" : "request",
      )
    }
  })

  it("preserves native token billing when the selected group's rates are unsupported", async () => {
    await load("openai", "fixed_call", { pricePerCall: 0.04 })
    const original = vi.mocked(fetchBananaRouterData).getMockImplementation()!
    vi.mocked(fetchBananaRouterData).mockImplementation(async (...args) => {
      const body: any = await original(...args)
      if (args[1] === "/api/models")
        body[0].allowedPricingShapes = ["fixed_call", "token"]
      else
        body.groups.push({
          ...body.groups[0],
          id: 2,
          code: "b",
          billingType: "per_token",
          pricingShape: "token",
          pricePeakInputTokens: 53.2,
        })
      return body
    })
    const model = atIndex(
      (await bananaRouterModelPricing.fetchPricing(request)).data,
      0,
    )
    const result = atIndex(
      calculateModelListPrices({
        rawItems: [
          { ...buildModelListItemFixture("banana", { a: 1, b: 1 }), model },
        ],
        comparisonCurrency: CURRENCIES.CNY,
        priceComparisonWeights: {
          input: 1,
          output: 0,
          cacheRead: 0,
          cacheWrite: 0,
        },
        getGroupCandidates: () => ["b"],
      }),
      0,
    )
    expect(result.model.quota_type).toBe(0)
    expect(result.model.pricingPlan).toBeUndefined()
    expect(result.calculatedPrice).toMatchObject({
      kind: "unavailable",
      billingMode: "token",
    })
    vi.mocked(fetchBananaRouterData).mockImplementation(async (...args) => {
      const body: any = await original(...args)
      if (args[1] === "/api/models") body[0].type = "image"
      else
        body.groups = [
          {
            ...body.groups[0],
            billingType: "per_token",
            pricingShape: "token",
            priceInputTextTokens: 53.2,
          },
        ]
      return body
    })
    const unpriced = atIndex(
      (await bananaRouterModelPricing.fetchPricing(request)).data,
      0,
    )
    const unpricedResult = atIndex(
      calculateModelListPrices({
        rawItems: [
          { ...buildModelListItemFixture("banana", { a: 1 }), model: unpriced },
        ],
        comparisonCurrency: CURRENCIES.CNY,
        priceComparisonWeights: {
          input: 1,
          output: 0,
          cacheRead: 0,
          cacheWrite: 0,
        },
        getGroupCandidates: () => ["a"],
      }),
      0,
    )
    expect(unpricedResult.model.quota_type).toBe(0)
    expect(unpricedResult.calculatedPrice).toMatchObject({
      kind: "unavailable",
      billingMode: "token",
    })
  })

  it("quotes a five-second video request with its media usage", async () => {
    const model = await load("openai", "video_duration", {
      price720pPerSec: 0.39,
    })
    const quote = quoteCanonicalModelPrice(
      model,
      {
        purpose: "request",
        videoQuality: "720p",
        usage: { videoSeconds: 5 },
      },
      cost,
    )
    expect(quote.status).toBe("complete")
    expect(quote.amount).toBeCloseTo(1.95)
  })

  it("preserves the native 480p video price through parsing and quoting", async () => {
    const model = await load("openai", "video_duration", {
      price480pPerSec: 0.2,
      price720pPerSec: 0.39,
    })
    const quote = quoteCanonicalModelPrice(
      model,
      {
        purpose: "token-index",
        videoQuality: "480p",
        usage: {},
      },
      cost,
    )
    expect(quote.status).toBe("complete")
    expect(quote.amount).toBe(0.2)
  })

  it.each([
    ["openai", 272_000],
    ["gemini", 200_000],
  ] as const)(
    "quotes base and long-context rates for %s",
    async (adapter, threshold) => {
      const model = await load(adapter, "token", {
        priceInputTokens: 2,
        priceOutputTokens: 10,
        priceInput200kTokens: 4,
        priceOutput200kTokens: 15,
      })
      for (const [input, expected] of [
        [1000, 0.003],
        [threshold - 1, (threshold - 1) * 0.000002 + 0.001],
        [threshold, threshold * 0.000002 + 0.001],
        [threshold + 1, (threshold + 1) * 0.000004 + 0.0015],
        [300_000, 1.2015],
      ] as const) {
        const quote = quoteCanonicalModelPrice(
          model,
          {
            purpose: "request",
            inputTokens: input,
            usage: { input, output: 100, request: 1 },
          },
          cost,
        )
        expect(quote.status).toBe("complete")
        expect(quote.amount).toBeCloseTo(expected, 8)
      }
    },
  )
})

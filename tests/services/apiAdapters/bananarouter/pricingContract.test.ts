import { beforeEach, describe, expect, it, vi } from "vitest"

import { CURRENCIES } from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import { projectModelCard } from "~/features/ModelList/presentation/modelCardProjection"
import { calculateModelListPrices } from "~/features/ModelList/pricing/priceEvaluation"
import { buildServiceCredentialRuntimeKey } from "~/services/accounts/keys/accountRuntimeKeys"
import { bananaRouterModelPricing } from "~/services/apiAdapters/bananarouter/modelPricing"
import { fetchBananaRouterData } from "~/services/apiService/bananarouter/transport"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { loadAccountRuntimeKeyFallbackPricingResponse } from "~/services/modelList/accountSources/runtimeKeyFallback"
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
  fetchBananaRouterUserInfo: vi.fn(),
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

it("limits selected-key pricing and published routes to its bindings, including an empty binding", async () => {
  const account = {
    id: "banana",
    name: "banana",
    tagIds: [],
    baseUrl: request.baseUrl,
    siteType: SITE_TYPES.BANANAROUTER,
    authType: AuthTypeEnum.AccessToken,
    userId: "1",
    token: "fixture",
  }
  const key = buildServiceCredentialRuntimeKey(account, {
    kind: "singleton_service_key",
    service: "codex",
    label: "test",
    key: "fixture",
    isAuthenticated: true,
    baseUrl: account.baseUrl,
  })
  const full = await load(
    "openai",
    "fixed_call",
    { pricePerCall: 0.12 },
    { pricePerCall: 0.04 },
  )
  expect(full.enable_groups).toEqual(["a", "b"])
  for (const groups of [["a"], [], null]) {
    const catalog = await loadAccountRuntimeKeyFallbackPricingResponse({
      account,
      runtimeKey: { ...key, modelAccess: { ...key.modelAccess, groups } },
    })
    const row = atIndex(catalog.data, 0)
    expect(catalog.groupAccess).toMatchObject({
      usableGroups: groups ?? ["a", "b"],
    })
    expect(row.enable_groups).toEqual(groups ?? ["a", "b"])
    expect(row.publishedOffers?.map((offer) => offer.scope.id)).toEqual(
      groups ?? ["b", "a"],
    )
    expect(row.pricingPlan?.rates.request?.amount).toBe(
      groups === null ? 0.04 : groups.length ? 0.12 : undefined,
    )
  }
})

it("retains usable group identities and independent rates when one tariff is malformed", async () => {
  const row = await load(
    "openai",
    "fixed_call",
    { pricePerCall: 0.12, pricePeakInputTokens: -1 },
    { pricePerCall: -1 },
  )
  expect(row.enable_groups).toEqual(["a", "b"])
  expect(
    row.publishedOffers?.map((o) => o.pricingPlan?.rates.request?.amount),
  ).toEqual([0.12, undefined])
})

it("uses a published one-sided long-context tariff without inventing the missing price", async () => {
  const row = await load("openai", "token", {
    priceInputTokens: 2,
    priceOutputTokens: 10,
    priceInput200kTokens: 4,
    priceCacheRead200kTokens: 1,
  })
  const quote = (inputTokens: number, usage: Record<string, number>) =>
    quoteCanonicalModelPrice(
      row,
      { purpose: "token-index", inputTokens, usage },
      cost,
    )
  expect(quote(272000, { input: 1, output: 1 })).toMatchObject({
    status: "complete",
    amount: 6,
  })
  expect(quote(272001, { input: 1 })).toMatchObject({
    status: "complete",
    amount: 4,
  })
  expect(quote(272001, { cacheRead: 1 })).toMatchObject({
    status: "complete",
    amount: 1,
  })
  expect(quote(272001, { output: 1 }).status).toBe("unavailable")
})

it("charges excess image inputs separately while preserving the output-only unit quote", async () => {
  const row = await load("openai", "volcengine_seedream_pro", {
    priceSeedreamProSingleLow: 0.27,
    priceInputImage: 0.018,
    inputImageFreeCount: 1,
  })
  const selection = { imageMode: "single", imagePixelBucket: "up-to-2.61mp" }
  expect(
    quoteCanonicalModelPrice(
      row,
      { purpose: "token-index", usage: {}, ...selection },
      cost,
    ),
  ).toMatchObject({ status: "complete", amount: 0.27 })
  expect(
    quoteCanonicalModelPrice(
      row,
      { purpose: "request", usage: { image: 1 }, ...selection },
      cost,
    ).status,
  ).toBe("partial")
  const quote = quoteCanonicalModelPrice(
    row,
    {
      purpose: "request",
      usage: { image: 1, referenceImage: 3 },
      ...selection,
    },
    cost,
  )
  expect(quote.status).toBe("complete")
  expect(quote.amount).toBeCloseTo(0.306)
})
it.each([
  [0, "complete"],
  [0.1, "partial"],
] as const)(
  "quotes a video request with an input-video surcharge of %s as %s",
  async (surcharge, status) => {
    const row = await load("openai", "video_usage", {
      price720pPerSec: 1,
      priceInputVideo768pPerSec: surcharge,
    })
    expect(
      quoteCanonicalModelPrice(
        row,
        {
          purpose: "request",
          videoQuality: "720p",
          usage: { videoSeconds: 2 },
        },
        cost,
      ),
    ).toMatchObject({ status, amount: 2 })
    expect(
      quoteCanonicalModelPrice(
        row,
        { purpose: "token-index", videoQuality: "720p", usage: {} },
        cost,
      ),
    ).toMatchObject({ status: "complete", amount: 1 })
  },
)

it("keeps base image surcharges out of the output price matrix and route order", async () => {
  const row = await load(
    "openai",
    "volcengine_seedream_pro",
    { priceSeedreamProSingleLow: 0.27, priceInputImage: 0.018 },
    { priceSeedreamProSingleLow: 0.2, priceInputImage: 0.05 },
  )
  const [item] = calculateModelListPrices({
    rawItems: [
      { ...buildModelListItemFixture("banana", { a: 1, b: 1 }), model: row },
    ],
    comparisonCurrency: CURRENCIES.CNY,
    priceComparisonWeights: {
      input: 1,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
    },
    getGroupCandidates: () => undefined,
    isPriceComparisonActive: false,
  })
  const card = projectModelCard(item!, {})
  expect(
    card.summary.schedule.map((entry) => Object.keys(entry.rates)),
  ).toEqual([["image"]])
  expect(row.pricingPlan?.rules[0]?.rates.image?.amount).toBe(0.2)
  expect(
    card.quotes
      ?.readRows()
      .map((entry) => Object.keys(entry.schedule[0]!.rates)),
  ).toEqual([["image"], ["image"]])
})

it.each([
  {
    long: "priceInput200kTokens",
    priced: "input",
    missing: "output",
    amount: 4,
  },
  {
    long: "priceOutput200kTokens",
    priced: "output",
    missing: "input",
    amount: 15,
  },
] as const)(
  "keeps peak rates below the long-context boundary when only $priced is published",
  async ({ long, priced, missing, amount }) => {
    const row = await load("openai", "token", {
      priceInputTokens: 2,
      priceOutputTokens: 10,
      pricePeakInputTokens: 3,
      [long]: amount,
    })
    const quote = (
      inputTokens: number,
      meter: string,
      at = "2026-12-15T02:00:00Z",
    ) =>
      quoteCanonicalModelPrice(
        row,
        { purpose: "token-index", inputTokens, at, usage: { [meter]: 1 } },
        cost,
      )
    expect(quote(272000, "input")).toMatchObject({
      status: "complete",
      amount: 3,
    })
    expect(quote(272000, "output")).toMatchObject({
      status: "complete",
      amount: 10,
    })
    for (const at of ["2026-12-15T02:00:00Z", "2026-12-15T15:00:00Z"]) {
      expect(quote(272001, missing, at).status).toBe("unavailable")
      expect(quote(272001, priced, at)).toMatchObject({
        status: "complete",
        amount,
      })
    }
  },
)

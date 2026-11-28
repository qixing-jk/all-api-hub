import { http, HttpResponse } from "msw"
import { afterEach, describe, expect, it } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { buildAccountKeyResourceRuntimeKey } from "~/services/accounts/keys/accountRuntimeKeys"
import {
  teamRouterModelCatalog,
  teamRouterModelPricing,
  teamRouterProviderModelCatalog,
} from "~/services/apiAdapters/teamorouter/modelCatalog"
import {
  TEAMO_ROUTER_BILLING_MODES,
  TEAMO_ROUTER_ENDPOINTS,
} from "~/services/apiService/teamorouter/constants"
import { API_ERROR_CODES } from "~/services/apiTransport/errors"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { MODEL_GROUP_ACCESS_EVIDENCE_KINDS } from "~/services/modelCatalog/snapshot"
import { isValidProviderModelCatalogPricing } from "~/services/modelList/providerCatalogAdmission"
import { PRICE_RATE_UNITS } from "~/services/modelPricing/pricingConstants"
import { pricingPlanSchema } from "~/services/modelPricing/pricingPlan"
import { quoteModelPrice } from "~/services/modelPricing/quoteModelPrice"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"
import { buildDisplaySiteData } from "~~/tests/test-utils/factories"

const origin = "https://teamo.example"
const request = {
  baseUrl: origin,
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  auth: { authType: AuthTypeEnum.AccessToken, accessToken: "sk-teamo-test" },
}

/**
 * Live shape (2026-11-02): `cost` is the discounted rate the account is
 * actually charged, `list_cost` is the official rate and `discount_rate` the
 * ratio between them. All amounts are USD per 1M tokens.
 */
const tokenModel = {
  id: "gpt-6.1-terra",
  launch_at: null,
  sort_order: 1,
  billing_mode: TEAMO_ROUTER_BILLING_MODES.Token,
  display_name: "GPT 6.1 Terra",
  owned_by: "openai",
  suppliers: ["openai", "azure"],
  tags: [],
  context_tier_pricing: {
    threshold_tokens: 272_000,
    input_multiplier: 2,
    output_multiplier: 1.5,
  },
  context_window: 1_000_000,
  max_output_tokens: null,
  cost: {
    input: 0.171,
    output: 0.855,
    cached_input: 0.00855,
    cache_creation: 0.21375,
    cache_creation_1h: 0.342,
    cache_read: 0.00855,
  },
  list_cost: {
    currency: "USD",
    input: 1,
    output: 5,
    cached_input: 0.05,
    cache_creation: 1.25,
    cache_creation_1h: 2,
    cache_read: 0.05,
  },
  discount_rate: 0.171,
}

/** Per-image rows bill the tier table; the token table is the prompt cost. */
const imageModel = {
  id: "gpt-image-2.5-sunburst",
  launch_at: null,
  sort_order: 2,
  billing_mode: TEAMO_ROUTER_BILLING_MODES.PerImage,
  display_name: "GPT Image 2.5 Sunburst",
  owned_by: "openai",
  suppliers: ["openai"],
  tags: [],
  context_tier_pricing: null,
  context_window: null,
  max_output_tokens: null,
  per_call_tiers: [
    { id: "1k", cost: 0.021, list_cost: 0.2 },
    { id: "2k", cost: 0.0316, list_cost: 0.2 },
    { id: "4k", cost: 0.081, list_cost: 0.2 },
  ],
  cost: { input: 0.5, output: 3, cached_input: 0.125, cache_read: 0.125 },
  list_cost: {
    currency: "USD",
    input: 5,
    output: 30,
    cached_input: 1.25,
    cache_read: 1.25,
  },
  discount_rate: 0.1,
}

const runtimeModels = {
  object: "list",
  data: [
    { id: "gpt-6.1-terra", object: "model", owned_by: "openai" },
    { id: "not-priced-model", object: "model", owned_by: "x" },
  ],
}

function respondPricing(models: unknown[]) {
  // The provider-wide catalog reads the public origin; the account source uses
  // the saved account's origin. Both serve the same table.
  for (const base of [origin, "https://teamorouter.com"]) {
    server.use(
      http.get(`${base}${TEAMO_ROUTER_ENDPOINTS.ModelPricing}`, () =>
        HttpResponse.json({ models }),
      ),
    )
  }
}

afterEach(() => server.resetHandlers())

describe("TeamoRouter model pricing", () => {
  it.each([tokenModel, imageModel])(
    "preserves both optional limits for $billing_mode pricing",
    async (model) => {
      respondPricing([
        { ...model, context_window: 32000, max_output_tokens: 4000 },
      ])
      const snapshot = await teamRouterModelPricing.fetchPricing(request)
      expect(snapshot.data[0]?.pricingPlan?.limits).toEqual({
        totalTokens: 32000,
        outputTokens: 4000,
      })

      respondPricing([
        { ...model, context_window: null, max_output_tokens: null },
      ])
      const withoutLimits = await teamRouterModelPricing.fetchPricing(request)
      expect(withoutLimits.data[0]?.pricingPlan).not.toHaveProperty("limits")
    },
  )

  it("maps the charged rate and keeps the official list rate as reference", async () => {
    respondPricing([tokenModel])
    const snapshot = await teamRouterModelPricing.fetchPricing(request)
    expect(snapshot.success).toBe(true)
    expect(snapshot.groupAccess).toEqual({
      kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE,
    })
    const row = snapshot.data[0]!
    expect(row.model_name).toBe("gpt-6.1-terra")
    expect(row.display_name).toBe("GPT 6.1 Terra")
    expect(row.price_metadata).toMatchObject({
      source: "provider-catalog",
      precision: "exact",
    })
    const plan = pricingPlanSchema.parse(row.pricingPlan)
    // `cost` is what the account pays; `list_cost` must never replace it.
    expect(plan.rates.input).toMatchObject({
      amount: 0.171,
      per: 1_000_000,
      currency: "USD",
      unit: PRICE_RATE_UNITS.TOKEN,
    })
    expect(plan.rates.output?.amount).toBeCloseTo(0.855, 8)
    expect(plan.rates.cacheRead?.amount).toBeCloseTo(0.00855, 8)
    expect(plan.rates.cacheWrite?.amount).toBeCloseTo(0.21375, 8)
    expect(plan.rates.cacheWrite1h?.amount).toBeCloseTo(0.342, 8)
    expect(plan.groupMultiplier).toBe("included")
    expect(plan.limits).toEqual({ totalTokens: 1_000_000 })
    expect(row.presentation?.summaryFacts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: "currency-price",
          amount: 1,
          currency: "USD",
          unit: "million-input-tokens",
        }),
        expect.objectContaining({
          type: "currency-price",
          amount: 5,
          currency: "USD",
          unit: "million-output-tokens",
        }),
      ]),
    )
  })

  it("labels the official list rate as reference, never as the charged price", async () => {
    // The console shows the charged rate as the working number and the official
    // rate only as a crossed-out reference. A summary fact called "Input price"
    // carrying `list_cost` would read as the account's price and is off by the
    // discount factor (here 0.171), so every official fact names its own class.
    respondPricing([tokenModel])
    const snapshot = await teamRouterModelPricing.fetchPricing(request)
    const facts = snapshot.data[0]!.presentation?.summaryFacts ?? []
    const priceFacts = facts.filter((fact) => fact.type === "currency-price")
    expect(priceFacts.length).toBeGreaterThan(0)
    const chargedKeys = new Set([
      "displayFacts.prices.input",
      "displayFacts.prices.output",
      "displayFacts.prices.cacheRead",
      "displayFacts.prices.cacheWrite",
      "displayFacts.prices.cacheWrite1h",
    ])
    for (const fact of priceFacts) {
      expect(chargedKeys.has(fact.label.translationKey ?? "")).toBe(false)
      expect(fact.label.translationKey).toMatch(
        /^displayFacts\.officialPrices\./,
      )
    }
    expect(facts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          label: expect.objectContaining({
            translationKey: "displayFacts.officialPrices.input",
          }),
          amount: 1,
        }),
      ]),
    )
  })

  it("prices long-context requests with the published whole-request multipliers", async () => {
    respondPricing([tokenModel])
    const snapshot = await teamRouterModelPricing.fetchPricing(request)
    const plan = pricingPlanSchema.parse(snapshot.data[0]!.pricingPlan)
    // The console states that exceeding the threshold reprices the entire
    // request and that the highest exceeded threshold wins.
    const below = quoteModelPrice(plan, {
      purpose: "request",
      inputTokens: 272_000,
      outputTokens: 0,
      usage: { input: 272_000, output: 0 },
    })
    const above = quoteModelPrice(plan, {
      purpose: "request",
      inputTokens: 272_001,
      outputTokens: 0,
      usage: { input: 272_001, output: 0 },
    })
    expect(below.amount).toBeCloseTo((272_000 * 0.171) / 1_000_000, 8)
    expect(above.amount).toBeCloseTo((272_001 * 0.171 * 2) / 1_000_000, 8)
    expect(above.matchedRules).toHaveLength(1)
  })

  it("publishes both charged and official per-image tiers for per-image rows", async () => {
    respondPricing([imageModel])
    const snapshot = await teamRouterModelPricing.fetchPricing(request)
    const row = snapshot.data[0]!
    expect(row.quota_type).toBe(1)
    const plan = pricingPlanSchema.parse(row.pricingPlan)
    expect(plan.usageMode).toBe("image")
    expect(plan.comparison).toEqual({ meter: "image" })
    expect(plan.rates.image?.amount).toBeCloseTo(0.021, 8)
    // The token table still prices the prompt of an image request.
    expect(plan.rates.input?.amount).toBeCloseTo(0.5, 8)
    expect(plan.requiresRuleMatch).toBe(true)
    expect(plan.rules.map((rule) => rule.id)).toEqual(["1k", "2k", "4k"])
    expect(plan.rules[2]!.rates.image?.amount).toBeCloseTo(0.081, 8)
    expect(plan.rules[0]!.conditions).toEqual([
      { kind: "selection", axis: "imageSize", value: "1k" },
    ])
    expect(row.presentation?.sections).toEqual(
      expect.arrayContaining(
        imageModel.per_call_tiers.map((tier) => ({
          id: `official-image-${tier.id}`,
          label: { fallback: tier.id },
          facts: [
            expect.objectContaining({
              type: "currency-price",
              amount: 0.2,
              unit: "output-image",
              label: expect.objectContaining({
                translationKey: "displayFacts.officialPrices.image",
              }),
            }),
          ],
        })),
      ),
    )
  })

  it("takes the headline image rate from the cheapest tier, not the first row", async () => {
    // The table's row order is a presentation choice, so a "from" rate that
    // trusted it would quote a more expensive size than the account can get.
    respondPricing([
      {
        ...imageModel,
        per_call_tiers: [
          { id: "4k", cost: 0.081, list_cost: 0.2 },
          { id: "2k", cost: 0.0316, list_cost: 0.2 },
          { id: "1k", cost: 0.021, list_cost: 0.2 },
        ],
      },
    ])
    const snapshot = await teamRouterModelPricing.fetchPricing(request)
    const plan = pricingPlanSchema.parse(snapshot.data[0]!.pricingPlan)
    expect(plan.rates.image?.amount).toBeCloseTo(0.021, 8)
    expect(plan.rules.map((rule) => rule.id)).toEqual(["4k", "2k", "1k"])
  })

  it("prefers the explicit cache_read meter over the cached_input mirror", async () => {
    // Both fields name the same charge; the billing meter must win even when a
    // deployment publishes them out of order or with different values.
    respondPricing([
      {
        ...tokenModel,
        cost: {
          input: 0.171,
          output: 0.855,
          cached_input: 9,
          cache_read: 0.00855,
        },
      },
    ])
    const snapshot = await teamRouterModelPricing.fetchPricing(request)
    const plan = pricingPlanSchema.parse(snapshot.data[0]!.pricingPlan)
    expect(plan.rates.cacheRead?.amount).toBeCloseTo(0.00855, 8)
  })

  it("never reports a missing rate as zero", async () => {
    respondPricing([
      { ...tokenModel, cost: { input: 0.171 }, list_cost: undefined },
    ])
    const snapshot = await teamRouterModelPricing.fetchPricing(request)
    const row = snapshot.data[0]!
    expect(row.price_metadata).toMatchObject({
      precision: "unavailable",
      unavailable_reason: "official-price-invalid",
    })
    expect(row.pricingPlan).toBeUndefined()
  })

  it.each([
    { per_call_tiers: undefined },
    { per_call_tiers: [] },
    { per_call_tiers: [{ id: "1k", cost: -1, list_cost: 0.2 }] },
  ])(
    "keeps an image model unavailable when its size prices are invalid: %j",
    async ({ per_call_tiers }) => {
      respondPricing([{ ...imageModel, per_call_tiers }])
      const snapshot = await teamRouterModelPricing.fetchPricing(request)
      expect(snapshot.data[0]).toMatchObject({
        model_name: imageModel.id,
        price_metadata: { precision: "unavailable" },
      })
      expect(snapshot.data[0]!.pricingPlan).toBeUndefined()
    },
  )

  it("does not quote an unreadable context tier as an exact flat price", async () => {
    respondPricing([
      {
        ...tokenModel,
        context_tier_pricing: {
          ...tokenModel.context_tier_pricing,
          input_multiplier: 0,
        },
      },
    ])
    const snapshot = await teamRouterModelPricing.fetchPricing(request)
    expect(snapshot.data[0]).toMatchObject({
      model_name: tokenModel.id,
      price_metadata: { precision: "unavailable" },
    })
    expect(snapshot.data[0]!.pricingPlan).toBeUndefined()
  })

  it("retains the official image-input token rate as a separate reference", async () => {
    respondPricing([
      { ...imageModel, list_cost: { ...imageModel.list_cost, image_input: 8 } },
    ])
    const snapshot = await teamRouterModelPricing.fetchPricing(request)
    expect(snapshot.data[0]!.presentation?.summaryFacts).toContainEqual(
      expect.objectContaining({
        amount: 8,
        unit: "million-image-tokens",
        label: expect.objectContaining({
          translationKey: "displayFacts.officialPrices.imageInput",
        }),
      }),
    )
  })

  it("admits the provider catalog response through the shared contract", async () => {
    respondPricing([tokenModel, imageModel])
    const response = await teamRouterProviderModelCatalog.fetchPricing({
      abortSignal: new AbortController().signal,
    })
    expect(isValidProviderModelCatalogPricing(response, "teamorouter")).toBe(
      true,
    )
    expect(response.model_list_source).toMatchObject({
      kind: "provider-catalog",
      provider: "teamorouter",
      supportsPricing: true,
    })
    const accountSnapshot = await teamRouterModelPricing.fetchPricing({
      ...request,
      baseUrl: "https://teamorouter.com",
    })
    expect(response.data).toEqual(accountSnapshot.data)
    expect(response.groupAccess).toEqual(accountSnapshot.groupAccess)
  })

  it.each([null, {}])(
    "rejects an unreadable pricing table %j",
    async (body) => {
      server.use(
        http.get(`${origin}${TEAMO_ROUTER_ENDPOINTS.ModelPricing}`, () =>
          HttpResponse.json(body),
        ),
      )
      await expect(
        teamRouterModelPricing.fetchPricing(request),
      ).rejects.toMatchObject({
        code: API_ERROR_CODES.JSON_PARSE_ERROR,
      })
    },
  )

  it("retains priced rows with only the required model metadata", async () => {
    respondPricing([
      null,
      { ...tokenModel, id: 5 },
      { ...tokenModel, billing_mode: "unsupported" },
      {
        ...tokenModel,
        display_name: null,
        owned_by: null,
        suppliers: null,
        context_window: null,
      },
    ])
    const { data } = await teamRouterModelPricing.fetchPricing(request)
    expect(data).toHaveLength(1)
    expect(data[0]?.model_name).toBe(tokenModel.id)
    expect(data[0]?.display_name).toBeUndefined()
    expect(data[0]?.vendorEvidence).toBeUndefined()
    expect(data[0]?.pricingPlan?.rates.input?.amount).toBe(0.171)
    expect(data[0]?.pricingPlan?.limits?.totalTokens).toBeUndefined()
  })

  it("keeps runtime-visible models that the public catalog does not price", async () => {
    respondPricing([tokenModel])
    server.use(
      http.get(`${origin}/v1/models`, () => HttpResponse.json(runtimeModels)),
    )
    const models = await teamRouterModelCatalog.fetchModels({
      ...request,
      abortSignal: new AbortController().signal,
      auth: {
        authType: AuthTypeEnum.AccessToken,
        accessToken: "sk-teamo-test",
        apiKey: "sk-teamo-test",
      },
    })
    expect(models).toEqual([
      { id: "gpt-6.1-terra", vendorEvidence: undefined },
      { id: "not-priced-model", vendorEvidence: undefined },
    ])
    const account = buildDisplaySiteData({
      siteType: SITE_TYPES.TEAMO_ROUTER,
      baseUrl: origin,
    })
    const snapshot = await teamRouterModelCatalog.enrichPricing!({
      accountRequest: request,
      runtimeKey: buildAccountKeyResourceRuntimeKey(account, {
        ref: {
          accountId: account.id,
          siteType: account.siteType,
          scopeKey: "account",
          resourceId: "test-key",
        },
        label: "Test key",
        secret: "sk-teamo-test",
      }),
      models: [
        { id: "gpt-6.1-terra" },
        {
          id: "not-priced-model",
          vendorEvidence: { kind: "publisher", name: "Runtime publisher" },
        },
      ],
    })
    expect(snapshot.data.map((model) => model.model_name)).toEqual([
      "gpt-6.1-terra",
      "not-priced-model",
    ])
    expect(snapshot.data[0]?.pricingPlan?.rates.input?.amount).toBe(0.171)
    expect(snapshot.data[1]?.pricingPlan).toBeUndefined()
    expect(snapshot.data[1]?.vendorEvidence).toEqual({
      kind: "publisher",
      name: "Runtime publisher",
    })
    expect(snapshot.data[1]?.price_metadata).toMatchObject({
      precision: "unavailable",
      unavailable_reason: "official-price-missing",
    })
  })
})

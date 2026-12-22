import { describe, expect, it } from "vitest"

import { normalizeQulinkModelPricingResponse } from "~/services/apiAdapters/newApi/pricing/qulinkModelPricing"
import {
  MODEL_LIST_SOURCE_KINDS,
  MODEL_PRICE_PRECISION_KINDS,
  MODEL_UNAVAILABLE_PRICE_REASONS,
} from "~/services/modelList/pricingModel"
import {
  resolveModelOffer,
  resolveReferenceModelOffers,
} from "~/services/modelPricing/modelOffers"

import tieredPointsQuote from "./fixtures/qulink-tiered-points.json"

describe("Qulink model pricing", () => {
  it.each([{ route_choice: "merchant" }, { provider_id: "reference" }])(
    "rejects a points schedule with an unrepresentable second tier for %o",
    (identity) => {
      const quote = structuredClone(tieredPointsQuote)
      quote.public_pricing.groups[1]!.items[0]!.amount = 1e-101
      const [model] = normalizeQulinkModelPricingResponse({
        mode: "points",
        quotes: [{ ...quote, ...identity }],
      }).data
      expect(model?.price_metadata?.precision).toBe(
        MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
      )
      expect(
        model?.publishedOffers?.flatMap(
          (offer) => offer.publishedUnitPrices ?? [],
        ) ?? [],
      ).toEqual([])
    },
  )
  it("retains each paid meter's source currency and unit", () => {
    const [model] = normalizeQulinkModelPricingResponse({
      siteStatus: { usd_exchange_rate: 7 },
      quotes: [
        {
          model_name: "mixed",
          input_price: 1,
          price_currency: "USD",
          price_unit: "per_million_tokens",
          public_pricing: {
            version: 1,
            status: "complete",
            currency: "CNY",
            kind: "tokens",
            groups: [
              {
                items: [
                  { key: "input", amount: 0.007, unit: "1K" },
                  { key: "output", amount: 0.014, unit: "1K" },
                  { key: "cache_read", amount: 0.0035, unit: "1K" },
                ],
              },
            ],
          },
        },
      ],
    }).data
    expect(model?.token_price_usd_per_million).toEqual({
      input: 1,
      output: 2,
      cache_read: 0.5,
    })
  })
  it("does not lend an unscoped image price to an unpriced merchant", () => {
    const [model] = normalizeQulinkModelPricingResponse({
      mode: "points",
      quotes: [
        { model_name: "image", route_choice: "route" },
        {
          model_name: "image",
          billing_type: "per_call",
          billing_mode: "fixed",
          price_unit: "per_image",
          price_currency: "POINTS",
          points_fixed_price: 7,
        },
      ],
    }).data
    expect(model?.publishedUnitPrices?.[0]?.amount).toBe(7)
    expect(resolveReferenceModelOffers(model!)).toMatchObject([
      {
        scope: { kind: "reference", label: "image" },
        model: { publishedUnitPrices: [{ unit: "image", amount: 7 }] },
      },
    ])
    const route = resolveModelOffer({ model: model!, groupRatios: {} }, "route")
    expect(route.model.publishedUnitPrices ?? []).toEqual([])
    expect(route.model.price_metadata?.precision).toBe(
      MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
    )
  })

  it("keeps the source reference distinct when an upstream quote uses the same ID", () => {
    const fixed = {
      model_name: "image",
      billing_type: "per_call",
      billing_mode: "fixed",
      price_unit: "per_image",
      price_currency: "POINTS",
      points_fixed_price: 7,
    }
    const [model] = normalizeQulinkModelPricingResponse({
      mode: "points",
      quotes: [
        { ...fixed, quote_id: "qulink:source", points_fixed_price: 3 },
        fixed,
      ],
    }).data
    const refs = resolveReferenceModelOffers(model!)
    expect(
      new Set(
        refs.flatMap(({ scope }) =>
          scope.kind === "reference" ? [scope.id] : [],
        ),
      ).size,
    ).toBe(2)
    expect(
      refs.map((ref) => ref.model.publishedUnitPrices?.[0]?.amount),
    ).toEqual([3, 7])
  })
  it.each([true, false])(
    "derives source availability independently of input order (reverse=%s)",
    (reverse) => {
      const invalid = { model_name: "image", billing_mode: "tiered_expr" }
      const fixed = {
        model_name: "image",
        billing_type: "per_call",
        billing_mode: "fixed",
        price_unit: "per_image",
        price_currency: "POINTS",
        points_fixed_price: 7,
      }
      const read = (other: Record<string, unknown>) =>
        normalizeQulinkModelPricingResponse({
          mode: "points",
          quotes: reverse ? [other, invalid] : [invalid, other],
        }).data[0]!
      expect(read(fixed).price_metadata?.precision).toBe(
        MODEL_PRICE_PRECISION_KINDS.EXACT,
      )
      expect(read(fixed).price_metadata?.unavailable_reason).toBeUndefined()
      expect(
        read({ model_name: "image" }).price_metadata?.unavailable_reason,
      ).toBe(MODEL_UNAVAILABLE_PRICE_REASONS.PRICING_RULES_UNAVAILABLE)
    },
  )
  it("keeps a model without any published merchant rates unavailable", () => {
    const [model] = normalizeQulinkModelPricingResponse({
      mode: "points",
      quotes: ["r1", "r2"].map((route_choice) => ({
        model_name: "image",
        route_choice,
      })),
    }).data
    expect(model?.price_metadata?.unavailable_reason).toBe(
      MODEL_UNAVAILABLE_PRICE_REASONS.PRICING_SOURCE_UNAVAILABLE,
    )
    expect(resolveReferenceModelOffers(model!)).toEqual([])
  })
  it("retains publication order and picks the lowest complete quote in a full page of routes", () => {
    const quotes = Array.from({ length: 5000 }, (_, i) => ({
      model_name: "model",
      route_choice: "r" + i,
      points_input_price: 5000 - i,
      points_output_price: 2,
    }))
    const [model] = normalizeQulinkModelPricingResponse({
      mode: "points",
      quotes,
    }).data
    expect(model?.enable_groups).toEqual(quotes.map((q) => q.route_choice))
    expect(model?.publishedOffers?.map((offer) => offer.scope.id)).toEqual(
      model?.enable_groups,
    )
    expect(model?.publishedOffers?.at(-1)?.browsePriority).toBe(0)
    expect(model?.quotaPricing?.rates.input?.amount).toBe(1)
  })
  it.each([null, { quotes: {} }, { quotes: [null] }])(
    "rejects malformed marketplace packets %j",
    (value) => {
      expect(() => normalizeQulinkModelPricingResponse(value)).toThrow(
        "Invalid Qulink",
      )
    },
  )
  it("retains valid rows in a nested marketplace packet with missing model names", () => {
    const result = normalizeQulinkModelPricingResponse({
      quotes: {
        data: [
          {},
          {
            model_name: "valid",
            input_price: 1,
            price_unit: "1K",
            price_currency: "USD",
          },
        ],
      },
    })
    expect(result.data).toMatchObject([
      { model_name: "valid", token_price_usd_per_million: { input: 1000 } },
    ])
  })
  it("preserves complete conditional tiers on one named merchant without a flat price", () => {
    const [model] = normalizeQulinkModelPricingResponse({
      mode: "points",
      quotes: [{ ...tieredPointsQuote, route_choice: "shop" }],
    }).data
    const route = resolveModelOffer({ model: model!, groupRatios: {} }, "shop")
    expect(route.model.quotaPricing).toBeUndefined()
    expect(
      route.model.publishedUnitPrices?.map((rate) => rate.condition),
    ).toEqual(
      tieredPointsQuote.public_pricing.groups.flatMap((group) =>
        group.items.map(() => group.condition),
      ),
    )
  })
  it.each([
    [null],
    [
      { key: "input", amount: 10, unit: "1K" },
      { key: "output", amount: 1, unit: "per_token" },
    ],
    [{ key: "input", amount: 1 }],
  ])("does not publish an invalid group (%j)", (...items) => {
    const [model] = normalizeQulinkModelPricingResponse({
      mode: "points",
      quotes: [
        {
          ...tieredPointsQuote,
          route_choice: "shop",
          public_pricing: {
            ...tieredPointsQuote.public_pricing,
            groups: [{ items }],
          },
        },
      ],
    }).data
    expect(model?.price_metadata?.precision).toBe(
      MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
    )
  })
  it("keeps an output-only quote with no invented input price", () => {
    const [model] = normalizeQulinkModelPricingResponse({
      mode: "points",
      quotes: [
        {
          model_name: "out",
          quote_id: "quote",
          public_pricing: {
            ...tieredPointsQuote.public_pricing,
            groups: [{ items: [{ key: "output", amount: 0.5, unit: "1K" }] }],
          },
        },
      ],
    }).data
    expect(model?.quotaPricing?.rates).toEqual({
      output: { amount: 500, per: 1_000_000 },
    })
    expect(model?.publishedOffers?.[0]?.scope.label).toBe("quote")
  })

  it.each([{ provider_id: "merchant" }, { route_choice: "shop" }])(
    "drops an incomplete tier schedule for %o",
    (identity) => {
      const quote = structuredClone(tieredPointsQuote)
      quote.public_pricing.groups[1]!.condition = ""
      const [model] = normalizeQulinkModelPricingResponse({
        mode: "points",
        quotes: [{ ...quote, ...identity }],
      }).data
      expect(model?.price_metadata?.precision).toBe(
        MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
      )
      expect(
        model?.publishedOffers?.flatMap(
          (offer) => offer.publishedUnitPrices ?? [],
        ) ?? [],
      ).toEqual([])
    },
  )

  it("compares partial paid quotes only on available meters and ignores unsupported units", () => {
    const base = {
      model_name: "catalog",
      price_currency: "USD",
      price_unit: "1K",
    }
    const models = normalizeQulinkModelPricingResponse({
      quotes: [
        { ...base, price_unit: "unsupported", input_price: 0 },
        { ...base, input_price: 0.02 },
        { ...base, output_price: 0.01 },
      ],
    }).data
    expect(models[0]?.token_price_usd_per_million).toEqual({ output: 10 })
  })

  it("attaches valid history to each points route and keeps it out of the model summary", () => {
    const quotes = [
      { median_ttft: 3211, cache_hit_rate: 26.660117111717202 },
      {
        median_ttft: null,
        cache_hit_rate: 0,
        cache_hit_rate_available: true,
        cache_hit_rate_window_seconds: 86400,
        cache_hit_rate_computed_at: 1797879551,
      },
      {
        median_ttft: 85,
        cache_hit_rate: 70,
        cache_hit_rate_available: false,
        cache_hit_rate_window_seconds: 86400,
        cache_hit_rate_computed_at: 1797879551,
      },
      { median_ttft: 0, cache_hit_rate: -1 },
      { median_ttft: -2, cache_hit_rate: 101 },
      { median_ttft: "unknown", cache_hit_rate: null },
    ].map((metrics, index) => ({
      model_name: "gpt-5.6",
      route_choice: "route-" + index,
      points_input_price: 10,
      ...metrics,
    }))
    const [model] = normalizeQulinkModelPricingResponse({
      mode: "points",
      quotes,
    }).data
    const facts = (id: string) => {
      const offer = resolveModelOffer({ model: model!, groupRatios: {} }, id)
      expect(offer.model.presentation?.summaryFacts).toBeUndefined()
      return offer.scope.kind === "route" ? offer.scope.details : undefined
    }

    expect(facts("route-0")).toMatchObject([
      { kind: "median-ttft", milliseconds: 3211 },
      { kind: "cache-hit-rate", percent: 26.660117111717202 },
    ])
    expect(facts("route-1")).toEqual([
      {
        kind: "cache-hit-rate",
        percent: 0,
        windowSeconds: 86400,
        computedAtSeconds: 1797879551,
      },
    ])
    expect(facts("route-2")).toEqual([
      { kind: "median-ttft", milliseconds: 85 },
    ])
    expect(facts("route-3")).toBeUndefined()
    expect(facts("route-4")).toBeUndefined()
    expect(facts("route-5")).toBeUndefined()
  })

  it("keeps each points provider and its cache rates alongside the unchanged flat summary", () => {
    const quotes = [4, 2].map((input) => ({
      model_name: "text",
      provider_id: "P1",
      quote_id: "q" + input,
      public_pricing: {
        ...tieredPointsQuote.public_pricing,
        groups: [
          {
            condition: "",
            items: [
              { key: "input", amount: input, unit: "million_tokens" },
              { key: "output", amount: 8, unit: "million_tokens" },
              { key: "cache_read", amount: 0, unit: "million_tokens" },
              { key: "cache_write", amount: 3, unit: "million_tokens" },
              { key: "cache_write_1h", amount: 5, unit: "million_tokens" },
            ],
          },
        ],
      },
    }))
    const [model] = normalizeQulinkModelPricingResponse({
      mode: "points",
      quotes,
    }).data
    expect(model?.quotaPricing?.rates).toEqual({
      input: { amount: 2, per: 1_000_000 },
      output: { amount: 8, per: 1_000_000 },
      cacheRead: { amount: 0, per: 1_000_000 },
      cacheWrite: { amount: 3, per: 1_000_000 },
      cacheWrite1h: { amount: 5, per: 1_000_000 },
    })
    expect(model?.publishedOffers).toMatchObject([
      {
        scope: { kind: "reference", id: "q4", label: "P1" },
        billingType: 0,
        publishedUnitPrices: [
          {
            meter: "input",
            amount: 4,
            per: 1_000_000,
            unit: "token",
            asset: { kind: "quota" },
          },
          { meter: "output", amount: 8 },
          { meter: "cacheRead", amount: 0 },
          { meter: "cacheWrite", amount: 3 },
          { meter: "cacheWrite1h", amount: 5 },
        ],
      },
      {
        scope: { id: "q2" },
        publishedUnitPrices: expect.arrayContaining([
          expect.objectContaining({ meter: "input", amount: 2 }),
        ]),
      },
    ])
  })

  it("keeps conditional native points quotes unavailable despite first-tier flat fields", () => {
    const result = normalizeQulinkModelPricingResponse({
      mode: "points",
      quotes: [tieredPointsQuote],
    })

    expect(result.data[0]?.quotaPricing).toBeUndefined()
    expect(result.data[0]?.token_price_usd_per_million).toBeUndefined()
    expect(result.data[0]?.price_metadata).toMatchObject({
      precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
      unavailable_reason:
        MODEL_UNAVAILABLE_PRICE_REASONS.PRICING_RULES_UNAVAILABLE,
    })
  })

  it.each([undefined, null])(
    "keeps tiered points unavailable when public pricing is %s",
    (publicPricing) => {
      const result = normalizeQulinkModelPricingResponse({
        mode: "points",
        quotes: [{ ...tieredPointsQuote, public_pricing: publicPricing }],
      })

      expect(result.data[0]?.quotaPricing).toBeUndefined()
      expect(result.data[0]?.price_metadata).toMatchObject({
        precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
        unavailable_reason:
          MODEL_UNAVAILABLE_PRICE_REASONS.PRICING_RULES_UNAVAILABLE,
      })
    },
  )

  it("keeps missing structured point meters absent despite populated flat fields", () => {
    const result = normalizeQulinkModelPricingResponse({
      mode: "points",
      quotes: [
        {
          ...tieredPointsQuote,
          public_pricing: {
            ...tieredPointsQuote.public_pricing,
            groups: [
              {
                condition: "",
                items: [{ key: "input", amount: 2, unit: "million_tokens" }],
              },
            ],
          },
        },
      ],
    })

    expect(result.data[0]?.quotaPricing?.rates).toEqual({
      input: { amount: 2, per: 1_000_000 },
    })
  })

  it("preserves each fixed points-per-image quote as a provider offer", () => {
    const result = normalizeQulinkModelPricingResponse({
      mode: "points",
      quotes: [
        {
          model_name: "gpt-image-2",
          billing_type: "per_call",
          billing_mode: "fixed",
          price_unit: "per_image",
          points_fixed_price: 12,
          price_currency: "POINTS",
          provider_id: "P10555",
          provider_name: "Image Provider A",
          quote_id: "quote-a",
        },
        {
          model_name: "gpt-image-2",
          billing_type: "per_call",
          billing_mode: "fixed",
          price_unit: "per_image",
          points_fixed_price: 6,
          price_currency: "POINTS",
          provider_id: "P99249",
          provider_name: "Image Provider B",
          quote_id: "quote-b",
        },
        {
          model_name: "gpt-image-2",
          billing_type: "per_call",
          billing_mode: "fixed",
          price_unit: "per_image",
          points_fixed_price: 6,
          price_currency: "POINTS",
          provider_id: "P20238",
          provider_name: "Image Provider C",
          quote_id: "quote-c",
        },
      ],
    })

    expect(result.data[0]?.publishedOffers).toEqual([
      {
        scope: { kind: "reference", id: "quote-a", label: "Image Provider A" },
        billingType: 1,
        publishedUnitPrices: [
          {
            asset: {
              kind: "quota",
              id: "qulink:daily-points",
              label: "Qulink daily points",
              displayScale: 1,
              displayLabel: "points",
            },
            meter: "image",
            unit: "image",
            amount: 12,
            per: 1,
          },
        ],
      },
      {
        scope: { kind: "reference", id: "quote-b", label: "Image Provider B" },
        billingType: 1,
        publishedUnitPrices: [
          {
            asset: {
              kind: "quota",
              id: "qulink:daily-points",
              label: "Qulink daily points",
              displayScale: 1,
              displayLabel: "points",
            },
            meter: "image",
            unit: "image",
            amount: 6,
            per: 1,
          },
        ],
      },
      {
        scope: { kind: "reference", id: "quote-c", label: "Image Provider C" },
        billingType: 1,
        publishedUnitPrices: [
          {
            asset: {
              kind: "quota",
              id: "qulink:daily-points",
              label: "Qulink daily points",
              displayScale: 1,
              displayLabel: "points",
            },
            meter: "image",
            unit: "image",
            amount: 6,
            per: 1,
          },
        ],
      },
    ])
    expect(result.data[0]?.publishedUnitPrices).toBeUndefined()
    expect(result.data[0]?.quotaPricing).toBeUndefined()
    expect(result.data[0]?.price_metadata?.precision).toBe(
      MODEL_PRICE_PRECISION_KINDS.EXACT,
    )
  })

  it("normalizes fixed points-per-request prices using the request meter", () => {
    const result = normalizeQulinkModelPricingResponse({
      mode: "points",
      quotes: [
        {
          model_name: "request-model",
          billing_type: "per_call",
          billing_mode: "fixed",
          price_unit: "per_request",
          points_fixed_price: 0.5,
          price_currency: "POINTS",
        },
      ],
    })

    expect(result.data[0]?.publishedUnitPrices).toEqual([
      {
        asset: {
          kind: "quota",
          id: "qulink:daily-points",
          label: "Qulink daily points",
          displayScale: 1,
          displayLabel: "points",
        },
        meter: "request",
        unit: "request",
        amount: 0.5,
        per: 1,
      },
    ])
  })

  it("preserves points-mode billing in the same unit as the points wallet", () => {
    const result = normalizeQulinkModelPricingResponse({
      mode: "points",
      quotes: [
        {
          model_name: "gpt-5.6",
          points_enabled: true,
          billing_type: "per_token",
          price_currency: "POINTS",
          price_unit: "per_million_tokens",
          points_input_price: 50.292,
          points_output_price: 251.46,
        },
      ],
      siteStatus: {},
    })

    expect(result.data[0]).toMatchObject({
      model_name: "gpt-5.6",
      quotaPricing: {
        unit: {
          id: "qulink:daily-points",
          label: "Qulink daily points",
          displayScale: 1,
          displayLabel: "points",
        },
        rates: {
          input: { amount: 50.292, per: 1_000_000 },
          output: { amount: 251.46, per: 1_000_000 },
        },
        sourceUrl: "https://qulink.cyou/points/models",
      },
    })
    expect(result.data[0]?.token_price_usd_per_million).toBeUndefined()
  })

  it("normalizes per-token points without binary floating-point artifacts", () => {
    const result = normalizeQulinkModelPricingResponse({
      mode: "points",
      quotes: [
        {
          model_name: "exact-points",
          points_enabled: true,
          price_unit: "per_token",
          points_output_price: 0.0156672,
        },
      ],
    })

    expect(result.data[0]?.quotaPricing?.rates.output).toEqual({
      amount: 15667.2,
      per: 1_000_000,
    })
  })

  it("keeps partial, tiered, and points-disabled quotes out of paid pricing", () => {
    const result = normalizeQulinkModelPricingResponse({
      mode: "points",
      quotes: [
        {
          model_name: "partial-points",
          points_enabled: true,
          points_input_price: 0.2,
        },
        {
          model_name: "tiered-points",
          points_enabled: true,
          billing_mode: "tiered_expr",
          price_unit: "per_million_tokens",
          public_pricing: {
            version: 1,
            status: "complete",
            currency: "POINTS",
            kind: "tokens",
            groups: [
              {
                condition: "context under limit",
                items: [{ key: "input", amount: 1, unit: "million_tokens" }],
              },
            ],
          },
        },
        {
          model_name: "paid-only",
          points_enabled: false,
          price_currency: "USD",
          price_unit: "per_million_tokens",
          final_input_price: 0.01,
        },
      ],
      siteStatus: {},
    })

    expect(result.data.map(({ model_name }) => model_name)).toEqual([
      "partial-points",
      "tiered-points",
      "paid-only",
    ])
    expect(result.data[0]?.quotaPricing?.rates).toEqual({
      input: { amount: 0.2, per: 1_000_000 },
    })
    expect(result.data[1]?.quotaPricing).toBeUndefined()
    expect(result.data[2]?.quotaPricing).toBeUndefined()
    expect(result.data[2]?.token_price_usd_per_million).toBeUndefined()
    expect(result.model_list_source?.pricingKind).toBe("quota")
  })

  it("converts site CNY quotes with the published USD exchange rate", () => {
    const result = normalizeQulinkModelPricingResponse({
      quotes: [
        {
          model_name: "qwen-model",
          display_name: "Qwen Model",
          price_currency: "CNY",
          price_unit: "per_million_tokens",
          final_input_price: 7.3,
          final_output_price: 14.6,
        },
      ],
      siteStatus: { usd_exchange_rate: 7.3, price: 6.8 },
    })

    expect(result.data).toMatchObject([
      {
        model_name: "qwen-model",
        display_name: "Qwen Model",
        token_price_usd_per_million: { input: 1, output: 2 },
        price_metadata: {
          precision: MODEL_PRICE_PRECISION_KINDS.EXACT,
          usd_to_cny_rate: 7.3,
        },
      },
    ])
    expect(result.model_list_source).toMatchObject({
      kind: MODEL_LIST_SOURCE_KINDS.PROVIDER_CATALOG,
      supportsRuntimeModelList: false,
      supportsPricing: true,
    })
  })

  it("keeps USD pricing when the site exchange rate is missing", () => {
    const result = normalizeQulinkModelPricingResponse({
      quotes: [
        {
          model_name: "usd-model",
          price_currency: "USD",
          price_unit: "per_million_tokens",
          final_input_price: 0.5,
          final_output_price: 1,
        },
      ],
      siteStatus: {},
    })

    expect(result.data[0]).toMatchObject({
      token_price_usd_per_million: { input: 0.5, output: 1 },
      price_metadata: { precision: MODEL_PRICE_PRECISION_KINDS.EXACT },
    })
  })

  it("leaves token-unit conversion overflow unavailable", () => {
    const result = normalizeQulinkModelPricingResponse({
      quotes: [
        {
          model_name: "overflowing-token-price",
          price_currency: "USD",
          price_unit: "per_token",
          final_input_price: Number.MAX_VALUE,
        },
      ],
      siteStatus: {},
    })

    expect(result.data[0]?.token_price_usd_per_million).toBeUndefined()
    expect(result.data[0]?.price_metadata?.precision).toBe(
      MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
    )
  })

  it("leaves CNY prices unavailable when a tiny exchange rate overflows", () => {
    const result = normalizeQulinkModelPricingResponse({
      quotes: [
        {
          model_name: "overflowing-cny-price",
          price_currency: "CNY",
          price_unit: "per_million_tokens",
          final_input_price: 1,
        },
      ],
      siteStatus: { usd_exchange_rate: Number.MIN_VALUE },
    })

    expect(result.data[0]?.token_price_usd_per_million).toBeUndefined()
    expect(result.data[0]?.price_metadata?.precision).toBe(
      MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
    )
  })

  it("reads an unconditional token quote from structured public pricing", () => {
    const result = normalizeQulinkModelPricingResponse({
      quotes: [
        {
          model_name: "hy4-flash",
          billing_type: "tiered_expr",
          final_price_currency: "USD",
          public_pricing: {
            version: 1,
            status: "complete",
            currency: "USD",
            kind: "tokens",
            groups: [
              {
                condition: "",
                items: [
                  { key: "input", amount: 0.025137, unit: "million_tokens" },
                  { key: "output", amount: 0.1009071, unit: "million_tokens" },
                  {
                    key: "cache_read",
                    amount: 0.0010773,
                    unit: "million_tokens",
                  },
                  { key: "cache_write", amount: 0, unit: "million_tokens" },
                  {
                    key: "cache_write_1h",
                    amount: 1.2,
                    unit: "million_tokens",
                  },
                ],
              },
            ],
          },
        },
      ],
      siteStatus: {},
    })

    expect(result.data[0]).toMatchObject({
      model_name: "hy4-flash",
      token_price_usd_per_million: {
        input: 0.025137,
        output: 0.1009071,
        cache_read: 0.0010773,
        cache_write: 0,
        cache_write_1h: 1.2,
      },
      price_metadata: { precision: MODEL_PRICE_PRECISION_KINDS.EXACT },
    })
  })

  it("converts structured CNY prices with the site rate", () => {
    const result = normalizeQulinkModelPricingResponse({
      quotes: [
        {
          model_name: "structured-cny-model",
          public_pricing: {
            version: 1,
            status: "complete",
            currency: "CNY",
            kind: "tokens",
            groups: [
              {
                condition: "",
                items: [
                  { key: "input", amount: 7.3, unit: "million_tokens" },
                  { key: "output", amount: 14.6, unit: "million_tokens" },
                ],
              },
            ],
          },
        },
      ],
      siteStatus: { usd_exchange_rate: 7.3 },
    })

    expect(result.data[0]).toMatchObject({
      token_price_usd_per_million: { input: 1, output: 2 },
      price_metadata: {
        precision: MODEL_PRICE_PRECISION_KINDS.EXACT,
        usd_to_cny_rate: 7.3,
      },
    })
  })

  it("leaves conditional structured token tiers unpriced", () => {
    const result = normalizeQulinkModelPricingResponse({
      quotes: [
        {
          model_name: "context-tiered-model",
          public_pricing: {
            version: 1,
            status: "complete",
            currency: "USD",
            kind: "tokens",
            groups: [
              {
                condition: "context below threshold",
                items: [
                  { key: "input", amount: 1, unit: "million_tokens" },
                  { key: "output", amount: 2, unit: "million_tokens" },
                ],
              },
              {
                condition: "context above threshold",
                items: [
                  { key: "input", amount: 3, unit: "million_tokens" },
                  { key: "output", amount: 4, unit: "million_tokens" },
                ],
              },
            ],
          },
        },
      ],
      siteStatus: {},
    })

    expect(result.data[0]?.token_price_usd_per_million).toBeUndefined()
    expect(result.data[0]?.price_metadata?.precision).toBe(
      MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
    )
  })

  it("leaves structured token prices with explanatory notes unpriced", () => {
    const result = normalizeQulinkModelPricingResponse({
      quotes: [
        {
          model_name: "qualified-token-model",
          public_pricing: {
            version: 1,
            status: "complete",
            currency: "USD",
            kind: "tokens",
            groups: [
              {
                condition: "",
                items: [
                  { key: "input", amount: 1, unit: "million_tokens" },
                  { key: "output", amount: 2, unit: "million_tokens" },
                ],
                notes: ["special billing terms apply"],
              },
            ],
          },
        },
      ],
      siteStatus: {},
    })

    expect(result.data[0]?.token_price_usd_per_million).toBeUndefined()
  })

  it("selects the lowest priced quote for each model", () => {
    const result = normalizeQulinkModelPricingResponse({
      quotes: [
        {
          model_name: "shared-model",
          price_currency: "USD",
          price_unit: "per_million_tokens",
          final_input_price: 2,
          final_output_price: 2,
        },
        {
          model_name: "shared-model",
          price_currency: "USD",
          price_unit: "per_million_tokens",
          final_input_price: 1,
          final_output_price: 2,
        },
        {
          model_name: "shared-model",
          price_currency: "USD",
          price_unit: "per_million_tokens",
          final_input_price: 0.1,
          final_output_price: null,
        },
        {
          model_name: "shared-model",
          price_currency: "USD",
          price_unit: "per_million_tokens",
          final_input_price: null,
          final_output_price: null,
        },
      ],
      siteStatus: {},
    })

    expect(result.data).toHaveLength(1)
    expect(result.data[0]?.token_price_usd_per_million).toEqual({
      input: 1,
      output: 2,
    })
  })

  it("does not invent a conversion rate for CNY quotes", () => {
    const result = normalizeQulinkModelPricingResponse({
      quotes: [
        {
          model_name: "cny-model",
          price_currency: "CNY",
          price_unit: "per_million_tokens",
          final_input_price: 7.3,
          final_output_price: 14.6,
        },
      ],
      siteStatus: {},
    })

    expect(result.data[0]).toMatchObject({
      model_name: "cny-model",
      price_metadata: {
        precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
      },
    })
    expect(result.data[0]?.token_price_usd_per_million).toBeUndefined()
  })
})

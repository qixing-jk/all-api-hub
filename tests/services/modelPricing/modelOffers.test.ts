import { describe, expect, it } from "vitest"

import {
  MODEL_PRICING_BILLING_TYPES as BILLING,
  type PublishedModelOffer,
} from "~/services/modelList/pricingModel"
import {
  resolveModelOffer,
  resolveReferenceModelOffers,
  selectModelOfferGroups,
} from "~/services/modelPricing/modelOffers"
import { MODEL_OFFER_SCOPE_KINDS as OFFER_SCOPE } from "~/services/modelPricing/pricingConstants"
import { pricingPlanSchema } from "~/services/modelPricing/pricingPlan"
import { quoteCanonicalModelPrice } from "~/services/modelPricing/quoteCanonicalModelPrice"

const route = (id: string, priority?: number) => ({
  scope: { kind: OFFER_SCOPE.ROUTE, id, label: id },
  billingType: BILLING.PER_CALL,
  ...(priority === undefined ? {} : { browsePriority: priority }),
})

describe("model offer selection", () => {
  it("uses display names and ratio multipliers for legacy group offers", () => {
    const offer = resolveModelOffer(
      {
        model: {
          model_name: "model",
          quota_type: 0,
          model_ratio: 1,
          model_price: 0,
          completion_ratio: 1,
          enable_groups: ["vip"],
          groupDisplayNames: { vip: "Premium route" },
          supported_endpoint_types: [],
        },
        groupRatios: { vip: 3 },
      },
      "vip",
    )

    expect(offer).toMatchObject({
      scope: { kind: OFFER_SCOPE.GROUP, id: "vip", label: "Premium route" },
      multiplier: 3,
      pricingFactor: 3,
    })
  })

  it("falls back to the native group id when no display name is available", () => {
    const offer = resolveModelOffer(
      {
        model: {
          model_name: "model",
          quota_type: 0,
          model_ratio: 1,
          model_price: 0,
          completion_ratio: 1,
          enable_groups: ["vip"],
          supported_endpoint_types: [],
        },
        groupRatios: {},
      },
      "vip",
    )

    expect(offer.scope).toEqual({
      kind: OFFER_SCOPE.GROUP,
      id: "vip",
      label: "vip",
    })
  })

  it("projects native unit prices from the selected published offer", () => {
    const prices = [
      {
        asset: {
          kind: "quota" as const,
          id: "points",
          label: "Points",
          displayScale: 1,
          displayLabel: "points",
        },
        meter: "image" as const,
        unit: "image" as const,
        amount: 12,
        per: 1,
      },
    ]
    const offer = resolveModelOffer(
      {
        model: {
          model_name: "model",
          quota_type: 1,
          model_ratio: 0,
          model_price: 0,
          completion_ratio: 1,
          enable_groups: ["vip"],
          supported_endpoint_types: [],
          publishedOffers: [{ ...route("vip"), publishedUnitPrices: prices }],
        },
        groupRatios: {},
      },
      "vip",
    )

    expect(offer.model.publishedUnitPrices).toEqual(prices)
  })

  it("keeps scoped native rates eligible as exact prices after projection", () => {
    const publishedOffer: PublishedModelOffer = {
      scope: { kind: "reference", id: "quote-a", label: "Image provider" },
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
    }
    const [offer] = resolveReferenceModelOffers({
      model_name: "gpt-image-2",
      quota_type: 0,
      model_ratio: 0,
      model_price: 0,
      completion_ratio: 1,
      enable_groups: [],
      supported_endpoint_types: [],
      publishedOffers: [publishedOffer],
      price_metadata: {
        source: "provider-catalog",
        precision: "exact",
      },
    })

    expect(offer?.model).toMatchObject({
      publishedUnitPrices: publishedOffer.publishedUnitPrices,
      price_metadata: {
        source: "provider-catalog",
        precision: "exact",
      },
    })
    expect(offer?.model.price_metadata?.unavailable_reason).toBeUndefined()
  })

  it("uses native browse priority and breaks ties in publication order", () => {
    const groups = ["fallback", "later", "second", "first", "excluded"]
    const publishedOffers: PublishedModelOffer[] = [
      route("later", 5),
      route("first", 2),
      route("second", 2),
      route("fallback"),
      route("excluded", 0),
    ]
    const input = {
      model: {
        model_name: "model",
        quota_type: 1,
        model_ratio: 0,
        model_price: 0,
        completion_ratio: 1,
        enable_groups: groups,
        supported_endpoint_types: [],
        publishedOffers,
      },
      groupRatios: {},
    }
    const eligible = groups.slice(0, -1)

    expect(selectModelOfferGroups(input, eligible, false)).toEqual(["first"])
    expect(selectModelOfferGroups(input, eligible, true)).toEqual([
      "first",
      "second",
      "later",
      "fallback",
    ])
  })
})

it("quotes token-only routes without inventing a request charge", () => {
  const pricingPlan = pricingPlanSchema.parse({
    rates: {
      input: { amount: 2, per: 1_000_000, currency: "CNY", unit: "token" },
    },
    groupMultiplier: "included",
    usageMode: "tokens",
    rules: [],
    issues: [],
    source: { kind: "account" },
    noRequestFee: true,
  })
  const { model, pricingFactor } = resolveModelOffer(
    {
      model: {
        model_name: "example",
        quota_type: 1,
        model_ratio: 0,
        model_price: 0,
        completion_ratio: 1,
        enable_groups: ["public"],
        supported_endpoint_types: [],
        publishedOffers: [
          { ...route("public"), billingType: BILLING.TOKEN, pricingPlan },
        ],
      },
      groupRatios: {},
    },
    "public",
  )
  const scenario = {
    purpose: "request",
    usage: { input: 1000, request: 1 },
  } as const
  const quote = quoteCanonicalModelPrice(model, scenario, {
    currency: "CNY",
    cnyPerUsd: 7.2,
    groupMultiplier: pricingFactor,
  })
  expect(quote).toMatchObject({ status: "complete", amount: 0.002 })
  expect(quote.publishedSchedule?.[0]?.rates.request).toBeUndefined()
})

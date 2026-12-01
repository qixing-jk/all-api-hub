import { describe, expect, it } from "vitest"

import { CURRENCIES } from "~/constants/money"
import { hasConfirmedFreePricing } from "~/features/ModelList/pricing/freeModelPricing"
import {
  MODEL_PRICE_PRECISION_KINDS,
  MODEL_PRICE_SOURCE_KINDS,
  type ModelPricing,
} from "~/services/modelList/pricingModel"
import {
  PRICE_RATE_UNITS,
  PRICING_GROUP_MULTIPLIERS,
  PRICING_SOURCE_KINDS,
} from "~/services/modelPricing/pricingConstants"
import type { PricingPlan } from "~/services/modelPricing/pricingPlan"
import {
  QUOTA_COMPARISON_SCOPES,
  QUOTA_ROUNDING_MODES,
  type QuotaPricingPlan,
} from "~/services/modelPricing/quotaPricing"

function createModel(overrides: Partial<ModelPricing> = {}): ModelPricing {
  return {
    model_name: "zero-price-model",
    quota_type: 0,
    model_ratio: 0,
    model_price: 0,
    completion_ratio: 1,
    enable_groups: ["default"],
    supported_endpoint_types: [],
    ...overrides,
  }
}

describe("hasConfirmedFreePricing", () => {
  it.each<Partial<ModelPricing>>([
    {
      price_metadata: {
        source: MODEL_PRICE_SOURCE_KINDS.NONE,
        precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
      },
    },
    { availability: { available: false } },
    {
      price_metadata: {
        source: MODEL_PRICE_SOURCE_KINDS.OFFICIAL_RATE_ESTIMATE,
        precision: MODEL_PRICE_PRECISION_KINDS.ESTIMATED,
      },
    },
    {
      price_metadata: {
        source: MODEL_PRICE_SOURCE_KINDS.PROVIDER_CATALOG,
        precision: MODEL_PRICE_PRECISION_KINDS.EXACT,
        billing_mode_known: false,
      },
    },
  ])(
    "rejects a zero price without confirmed usable billing: %j",
    (overrides) => {
      expect(hasConfirmedFreePricing(createModel(overrides), 1)).toBe(false)
    },
  )

  it.each([
    { rates: { input: 0, output: 0 }, free: true },
    { rates: { input: 0, output: 0, cache_read: 0 }, free: true },
    { rates: { output: 0 }, free: false },
    { rates: { input: 0 }, free: false },
    { rates: { input: 0, output: 0, cache_read: -1 }, free: false },
    { rates: { input: 0, output: 0, cache_read: Number.NaN }, free: false },
    { rates: { input: 0, output: 0, cache_write: Infinity }, free: false },
    { rates: { input: 0, output: 0, cache_write: 0.01 }, free: false },
  ])(
    "requires complete nonnegative direct rates: $rates",
    ({ rates, free }) => {
      expect(
        hasConfirmedFreePricing(
          createModel({ token_price_usd_per_million: rates }),
          1,
        ),
      ).toBe(free)
    },
  )

  it.each([
    { multiplier: 0, free: true },
    { multiplier: 2, free: true },
    { multiplier: undefined, free: false },
    { multiplier: Number.NaN, free: false },
    { multiplier: Infinity, free: false },
    { multiplier: -1, free: false },
  ])(
    "requires a known quota adjustment: $multiplier",
    ({ multiplier, free }) => {
      const zeroRate = { amount: 0, per: 1 }
      const quotaPricing: QuotaPricingPlan = {
        unit: {
          id: "points",
          label: "Points",
          displayScale: 1,
          displayLabel: "Points",
        },
        rates: { input: zeroRate, output: zeroRate },
        adjustments: [{ id: "tier", label: { en: "Tier" }, multiplier }],
        comparisonScope: QUOTA_COMPARISON_SCOPES.Unit,
        rounding: QUOTA_ROUNDING_MODES.Floor,
        sourceUrl: "https://example.com/pricing",
      }

      expect(hasConfirmedFreePricing(createModel({ quotaPricing }), 1)).toBe(
        free,
      )
    },
  )

  const imagePlan: PricingPlan = {
    rates: {
      image: {
        amount: 0,
        currency: CURRENCIES.USD,
        unit: PRICE_RATE_UNITS.IMAGE,
        per: 1,
      },
    },
    comparison: { meter: "image" },
    rules: [],
    groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
    source: { kind: PRICING_SOURCE_KINDS.CATALOG },
    issues: [],
  }

  it.each([
    { name: "published image rate", plan: imagePlan, free: true },
    {
      name: "missing comparison basis",
      plan: { ...imagePlan, comparison: undefined },
      free: false,
    },
    {
      name: "missing comparison rate",
      plan: { ...imagePlan, rates: {} },
      free: false,
    },
    {
      name: "known required meter",
      plan: { ...imagePlan, requiredUsage: ["image"] },
      free: true,
    },
    {
      name: "unpriced required meter",
      plan: { ...imagePlan, requiredUsage: ["search"] },
      free: false,
    },
  ] satisfies Array<{ name: string; plan: PricingPlan; free: boolean }>)(
    "checks task pricing against its published meters: $name",
    ({ plan, free }) => {
      expect(
        hasConfirmedFreePricing(
          createModel({ quota_type: 1, pricingPlan: plan }),
          1,
        ),
      ).toBe(free)
    },
  )
})

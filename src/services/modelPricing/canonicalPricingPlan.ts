import { CURRENCIES } from "~/constants/money"
import {
  isModelPriceUnavailable,
  MODEL_PRICE_PRECISION_KINDS,
  MODEL_PRICE_SOURCE_KINDS,
  type ModelPricing,
} from "~/services/modelList/pricingModel"
import {
  CALCULATED_PRICE_KINDS,
  PRICE_RATE_UNITS,
  PRICING_GROUP_MULTIPLIERS,
  PRICING_ISSUE_CODES,
  PRICING_METERS,
  PRICING_SOURCE_KINDS,
  TOKENS_PER_MILLION,
} from "~/services/modelPricing/pricingConstants"
import { calculateModelPrice } from "~/services/models/utils/modelPricing"

import { CACHE_TOKEN_METERS, type PricingPlan } from "./pricingPlan"

// Flat adapters carry duration rates directly alongside the calculated prices.
const FLAT_TOKEN_METERS = [
  PRICING_METERS.INPUT,
  PRICING_METERS.OUTPUT,
  ...CACHE_TOKEN_METERS,
] as const

/** Normalizes published pricing independently of any usage scenario or quote. */
export function resolveCanonicalPricingPlan(
  model: ModelPricing,
  groupMultiplier: number,
): PricingPlan {
  if (model.pricingPlan) return model.pricingPlan
  if (model.quotaPricing || isModelPriceUnavailable(model))
    return {
      rates: {},
      rules: [],
      groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
      source: { kind: PRICING_SOURCE_KINDS.ACCOUNT },
      issues: [{ code: PRICING_ISSUE_CODES.UNSUPPORTED_RULE }],
    }
  const calculated = calculateModelPrice(model, groupMultiplier)
  const plan: PricingPlan = {
    rates: {},
    rules: [],
    groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
    source: {
      ...(model.price_metadata?.source_url
        ? { url: model.price_metadata.source_url }
        : {}),
      ...(model.price_metadata?.source_date
        ? { capturedAt: model.price_metadata.source_date }
        : {}),
      kind:
        model.price_metadata?.precision ===
        MODEL_PRICE_PRECISION_KINDS.ESTIMATED
          ? PRICING_SOURCE_KINDS.ESTIMATE
          : model.price_metadata?.source ===
              MODEL_PRICE_SOURCE_KINDS.PROVIDER_CATALOG
            ? PRICING_SOURCE_KINDS.CATALOG
            : PRICING_SOURCE_KINDS.ACCOUNT,
    },
    issues: [],
  }
  if (
    calculated.kind === CALCULATED_PRICE_KINDS.TOKEN ||
    calculated.perMillionTokens
  ) {
    const prices = model.token_price_usd_per_million
    for (const meter of FLAT_TOKEN_METERS) {
      let amount: number | undefined
      if (meter === PRICING_METERS.CACHE_WRITE12H)
        amount = prices?.cache_write_12h
      else if (meter === PRICING_METERS.CACHE_WRITE1H)
        amount = prices?.cache_write_1h
      else
        amount =
          calculated.kind === CALCULATED_PRICE_KINDS.TOKEN
            ? calculated.usdPerMillionTokens[meter]
            : calculated.perMillionTokens?.[meter]?.amount
      if (amount !== undefined && Number.isFinite(amount) && amount >= 0)
        plan.rates[meter] = {
          amount,
          currency: CURRENCIES.USD,
          unit: PRICE_RATE_UNITS.TOKEN,
          per: TOKENS_PER_MILLION,
        }
    }
  } else if (
    calculated.kind === CALCULATED_PRICE_KINDS.PER_CALL &&
    typeof calculated.usdPerCall === "number"
  ) {
    plan.rates.request = {
      amount: calculated.usdPerCall,
      currency: CURRENCIES.USD,
      unit: PRICE_RATE_UNITS.REQUEST,
      per: 1,
    }
  } else {
    if (
      calculated.kind === CALCULATED_PRICE_KINDS.PER_CALL &&
      typeof calculated.usdPerCall === "object"
    ) {
      for (const meter of [
        PRICING_METERS.INPUT,
        PRICING_METERS.OUTPUT,
      ] as const) {
        plan.rates[meter] = {
          amount: calculated.usdPerCall[meter],
          currency: CURRENCIES.USD,
          unit: PRICE_RATE_UNITS.REQUEST,
          per: 1,
        }
      }
    }
    // Separate per-call components are published facts, but have no verified usage basis for quotation.
    plan.issues.push({ code: PRICING_ISSUE_CODES.UNSUPPORTED_RULE })
  }
  if (
    groupMultiplier === undefined ||
    !Number.isFinite(groupMultiplier) ||
    groupMultiplier < 0
  )
    plan.issues.push({ code: PRICING_ISSUE_CODES.UNSUPPORTED_RULE })
  return plan
}

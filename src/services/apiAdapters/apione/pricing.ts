import {
  PRICING_CONDITION_KINDS as condition,
  PRICING_METERS as meter,
  PRICING_USAGE_MODES as mode,
  PRICING_GROUP_MULTIPLIERS as multiplier,
  PRICING_RANGE_AXES,
  PRICING_SOURCE_KINDS,
  TOKENS_PER_MILLION,
  PRICE_RATE_UNITS as unit,
} from "~/services/modelPricing/pricingConstants"
import type { PricingPlan } from "~/services/modelPricing/pricingPlan"
import { isRecord } from "~/utils/core/object"

import { amount, NANOS_PER_USD, usd } from "./rates"
import { videoPlan } from "./videoPricing"

const billing = {
  Token: "token",
  Request: "request",
  Duration: "duration",
} as const

const tokenFields = [
  [meter.INPUT, "inputPriceMicro"],
  [meter.OUTPUT, "outputPriceMicro"],
  [meter.CACHE_READ, "cacheReadPriceMicro"],
  [meter.CACHE_WRITE, "cache5mWritePriceMicro"],
  [meter.CACHE_WRITE1H, "cache1hWritePriceMicro"],
  [meter.IMAGE_INPUT, "imageInputPriceMicro"],
  [meter.IMAGE_OUTPUT, "imageOutputPriceMicro"],
] as const

type Wire = Record<string, unknown>

/** Zero in an override selects the ordinary rate (e.g. GLM cache reads). */
function tokenRates(
  price: Wire,
  tier?: Wire,
  premium?: { input: number; output: number },
) {
  const rates: PricingPlan["rates"] = {}
  for (const [key, field] of tokenFields) {
    const ordinary = amount(price[field], TOKENS_PER_MILLION)
    const rawOverride = tier?.[field]
    const override = amount(rawOverride, TOKENS_PER_MILLION)
    if (rawOverride !== undefined && override === undefined) return
    const factor =
      key === meter.OUTPUT || key === meter.IMAGE_OUTPUT
        ? premium?.output
        : premium?.input
    const value =
      override ||
      (ordinary === undefined ? undefined : ordinary * (factor ?? 1))
    if (
      value === undefined ||
      (!value && (key === meter.IMAGE_INPUT || key === meter.IMAGE_OUTPUT))
    )
      continue
    rates[key] = {
      ...usd(value, unit.TOKEN),
      ...(key === meter.CACHE_WRITE ? { cacheTtlMinutes: 5 } : {}),
    }
  }
  if (
    !rates.input ||
    !rates.output ||
    (!rates.input.amount && !rates.output.amount)
  )
    return
  return rates
}

/** Translate inclusive ceilings to the pricing engine’s half-open ranges. */
function inputTier(
  min: number,
  rates: PricingPlan["rates"],
  max?: number,
): PricingPlan["rules"][number] {
  return {
    id: String(min),
    conditions: [
      {
        kind: condition.RANGE,
        axis: PRICING_RANGE_AXES.INPUT_TOKENS,
        min,
        ...(max === undefined ? {} : { maxExclusive: max + 1 }),
      },
    ],
    rates,
  }
}

/** The square uses inclusive ceilings and prices all tokens in the matching band. */
function tokenPlan(price: Wire, plan: PricingPlan): PricingPlan | undefined {
  const tiers = price.contextTiers
  if (Array.isArray(tiers) && tiers.length) {
    // Token comparisons ignore request limits, so even the first tier needs
    // a bounded rule. An unmatched length has no published price.
    plan.requiresRuleMatch = true
    let previous = 0
    for (const tier of tiers) {
      if (!isRecord(tier)) return
      const limit = amount(tier.threshold)
      const rates = tokenRates(price, tier)
      if (
        !limit ||
        limit <= previous ||
        !Number.isSafeInteger(limit + 1) ||
        !rates
      )
        return
      if (previous === 0) {
        // Keep the first band visible for group comparisons. Its matching
        // rule inherits these rates without publishing a duplicate row.
        plan.rates = rates
        plan.rules.push(inputTier(0, {}, limit))
      } else {
        plan.rules.push(inputTier(previous + 1, rates, limit))
      }
      previous = limit
    }
    plan.limits = { inputTokens: previous }
    return plan
  }
  const rates = tokenRates(price)
  if (!rates) return
  plan.rates = rates
  if (price.has1mContext === true) {
    const limit = amount(price.context1mThreshold)
    const input =
      (amount(price.inputPremiumNum) ?? 0) /
      (amount(price.inputPremiumDenom) ?? 0)
    const output =
      (amount(price.outputPremiumNum) ?? 0) /
      (amount(price.outputPremiumDenom) ?? 0)
    if (!limit || !input || !output || !Number.isFinite(input + output)) return
    const overrides = Object.fromEntries(
      tokenFields.map(([, field]) => [
        field,
        price["context1m" + field[0]!.toUpperCase() + field.slice(1)],
      ]),
    )
    const long = tokenRates(price, overrides, { input, output })
    if (!long) return
    plan.rules.push(inputTier(limit + 1, long))
  }
  return plan
}

/** Media tariffs on the square override generic text placeholders. */
export function squarePlan(
  price: Wire | undefined,
  url: string,
): PricingPlan | undefined {
  if (!price) return
  const plan: PricingPlan = {
    rates: {},
    rules: [],
    issues: [],
    groupMultiplier: multiplier.INCLUDED,
    source: { kind: PRICING_SOURCE_KINDS.CATALOG, url },
  }
  const kind = price.billingMode
  if (
    kind &&
    kind !== billing.Request &&
    kind !== billing.Duration &&
    kind !== billing.Token
  )
    return
  if (kind === billing.Request || price.perImageNanoUsd != null) {
    const value = amount(price.perImageNanoUsd, NANOS_PER_USD)
    if (!value) return
    return {
      ...plan,
      usageMode: mode.IMAGE,
      comparison: { meter: meter.IMAGE },
      rates: { image: usd(value, unit.IMAGE) },
    }
  }
  if (
    kind === billing.Duration ||
    price.perSecondNanoUsd != null ||
    (Array.isArray(price.videoRates) && price.videoRates.length)
  )
    return videoPlan(price, plan)
  return tokenPlan(price, {
    ...plan,
    usageMode: mode.TOKENS,
    groupMultiplier: multiplier.PENDING,
  })
}

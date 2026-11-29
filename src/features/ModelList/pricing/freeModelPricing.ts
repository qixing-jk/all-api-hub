import {
  getModelBillingMode,
  MODEL_LIST_BILLING_MODES,
} from "~/features/ModelList/pricing/billingModes"
import {
  isModelPriceUnavailable,
  MODEL_PRICE_PRECISION_KINDS,
  type ModelPricing,
} from "~/services/modelList/pricingModel"
import { resolveCanonicalPricingPlan } from "~/services/modelPricing/canonicalPricingPlan"
import {
  PRICING_GROUP_MULTIPLIERS,
  PRICING_SOURCE_KINDS,
} from "~/services/modelPricing/pricingConstants"
import type { PriceRate } from "~/services/modelPricing/pricingPlan"

/** Checks published rates without relying on a sample usage or rounded display price. */
export function hasConfirmedFreePricing(
  model: ModelPricing,
  groupRatio: number,
) {
  if (
    isModelPriceUnavailable(model) ||
    model.availability?.available === false ||
    model.price_metadata?.precision === MODEL_PRICE_PRECISION_KINDS.ESTIMATED ||
    model.price_metadata?.billing_mode_known === false
  )
    return false

  if (model.quotaPricing) {
    const { rates, adjustments } = model.quotaPricing
    return (
      rates.input !== undefined &&
      rates.output !== undefined &&
      adjustments.every(
        ({ multiplier }) =>
          multiplier !== undefined &&
          Number.isFinite(multiplier) &&
          multiplier >= 0,
      ) &&
      Object.values(rates).every(({ amount }) => amount === 0)
    )
  }

  const directRates = model.token_price_usd_per_million
  if (
    !model.pricingPlan &&
    directRates &&
    (directRates.input === undefined ||
      directRates.output === undefined ||
      Object.values(directRates).some(
        (rate) => !Number.isFinite(rate) || rate < 0,
      ))
  )
    return false

  const plan = resolveCanonicalPricingPlan(model, groupRatio)
  if (
    plan.requiresRuleMatch ||
    plan.issues.length > 0 ||
    plan.source.kind === PRICING_SOURCE_KINDS.ESTIMATE ||
    plan.source.rulesUnavailable ||
    plan.source.hasUnpricedCharges
  )
    return false

  const hasBaseRates =
    getModelBillingMode(model.quota_type) ===
    MODEL_LIST_BILLING_MODES.TOKEN_BASED
      ? plan.rates.input !== undefined && plan.rates.output !== undefined
      : plan.rates.request !== undefined ||
        (plan.comparison !== undefined &&
          plan.rates[plan.comparison.meter] !== undefined)
  if (!hasBaseRates || plan.requiredUsage?.some((meter) => !plan.rates[meter]))
    return false

  const zeroMultiplier =
    groupRatio === 0 &&
    plan.groupMultiplier === PRICING_GROUP_MULTIPLIERS.PENDING
  const isFreeRate = (rate: PriceRate) =>
    !rate.unverifiedReason &&
    Number.isFinite(rate.amount) &&
    rate.amount >= 0 &&
    (rate.amount === 0 || zeroMultiplier)

  return [plan.rates, ...plan.rules.map((rule) => rule.rates)].every((rates) =>
    Object.values(rates).every(isFreeRate),
  )
}

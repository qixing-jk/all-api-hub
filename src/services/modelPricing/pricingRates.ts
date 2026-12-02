import type { PricingPlan } from "./pricingPlan"

/** Checks whether a plan publishes any base or conditional rates. */
export function hasPricingPlanRates(plan: PricingPlan): boolean {
  return (
    Object.keys(plan.rates).length > 0 ||
    plan.rules.some((rule) => Object.keys(rule.rates).length > 0)
  )
}

/** Applies a uniform multiplier without changing meter units or allowances. */
export function scalePricingRates(
  rates: PricingPlan["rates"],
  multiplier: number,
): PricingPlan["rates"] {
  return Object.fromEntries(
    Object.entries(rates).map(([meter, rate]) => [
      meter,
      { ...rate, amount: rate.amount * multiplier },
    ]),
  )
}

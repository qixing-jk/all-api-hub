import { PRICING_CONDITION_KINDS } from "~/services/modelPricing/pricingConstants"
import type { PricingPlan } from "~/services/modelPricing/pricingPlan"

const SINGLE_AXIS_TIER_COUNT = { MIN: 2, MAX: 4 } as const

/**
 * Anchor a short schedule to the first rule's selection axis and sole charge.
 * A preview can label a matching first charge on a later multi-rate rule.
 * Automatic selection requires a single matching charge on every rule.
 */
export function singleAxisTiers(rules: PricingPlan["rules"]) {
  if (
    rules.length < SINGLE_AXIS_TIER_COUNT.MIN ||
    rules.length > SINGLE_AXIS_TIER_COUNT.MAX
  )
    return []
  const first = rules[0]!
  const anchor = first.conditions[0]
  const rates = Object.entries(first.rates)
  if (anchor?.kind !== PRICING_CONDITION_KINDS.SELECTION || rates.length !== 1)
    return []
  const [meter, rate] = rates[0]!
  return rules.flatMap((rule) => {
    const [condition] = rule.conditions
    const entries = rule === first ? rates : Object.entries(rule.rates)
    const [key, candidate] = entries[0] ?? []
    if (
      rule.conditions.length !== 1 ||
      condition?.kind !== PRICING_CONDITION_KINDS.SELECTION ||
      condition.axis !== anchor.axis ||
      key !== meter ||
      !candidate ||
      candidate.currency !== rate.currency ||
      candidate.unit !== rate.unit ||
      candidate.per !== rate.per
    )
      return []
    return [
      {
        id: rule.id,
        condition,
        rate: candidate,
        singleCharge: !!meter && entries.length === 1,
      },
    ]
  })
}

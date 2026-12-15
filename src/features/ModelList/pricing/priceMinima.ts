import {
  PRICING_CONDITION_KINDS,
  PRICING_SELECTION_AXES,
  QUOTE_STATUSES,
  QUOTE_UNITS,
} from "~/services/modelPricing/pricingConstants"
import type { QuoteResult } from "~/services/modelPricing/pricingPlan"
import { normalizeVideoQuality } from "~/services/modelPricing/videoQuality"

/** Normalized comparison values for a monetary quote or native quota asset. */
export interface ComparablePrice {
  asset: string
  unit: QuoteResult["unit"]
  primary: number | null
  secondary: number | null
}

/** Identifies quotes with the same price asset and billed unit. */
export function priceComparisonDomain(
  asset: string,
  unit: QuoteResult["unit"],
) {
  return JSON.stringify([asset, unit])
}

/** Names the monetary asset independently of native quota assets. */
export function currencyPriceAsset(currency: QuoteResult["currency"]) {
  return `currency:${currency}`
}

/** Explicit selections share one scenario. Starting prices must also match the chosen tier. */
export function quotePriceAsset(quote: QuoteResult, isStartingTier?: boolean) {
  const asset = currencyPriceAsset(quote.currency)
  const tier = isStartingTier && quote.matchedRules[0]?.conditions[0]
  if (!tier || tier.kind !== PRICING_CONDITION_KINDS.SELECTION) return asset
  const value =
    tier.axis === PRICING_SELECTION_AXES.VIDEO_QUALITY
      ? normalizeVideoQuality(tier.value)
      : tier.value
  return JSON.stringify([asset, tier.axis, value])
}

/** Returns the amount eligible for comparison, including complete zero quotes. */
export function completeQuoteAmount(quote: QuoteResult) {
  return quote.status === QUOTE_STATUSES.COMPLETE &&
    quote.unit !== QUOTE_UNITS.UNRESOLVED &&
    quote.amount !== null &&
    Number.isFinite(quote.amount)
    ? quote.amount
    : null
}

/** Finds all tied minima and counts comparable entries within each domain. */
export function findPriceMinima<T>(
  items: Iterable<T>,
  getDomain: (item: T) => string | undefined,
  compare: (a: T, b: T) => number,
) {
  const minima = new Map<string, { count: number; winners: [T, ...T[]] }>()
  for (const item of items) {
    const domain = getDomain(item)
    if (domain === undefined) continue
    const current = minima.get(domain)
    if (!current) {
      minima.set(domain, { count: 1, winners: [item] })
      continue
    }
    current.count++
    const order = compare(item, current.winners[0])
    if (order < 0) current.winners = [item]
    else if (order === 0) current.winners.push(item)
  }
  return minima
}

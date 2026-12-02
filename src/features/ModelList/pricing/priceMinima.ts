import {
  QUOTE_STATUSES,
  QUOTE_UNITS,
} from "~/services/modelPricing/pricingConstants"
import type { QuoteResult } from "~/services/modelPricing/pricingPlan"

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

import {
  MODEL_MANAGEMENT_SOURCE_KINDS,
  type ModelManagementItemSource,
} from "~/features/ModelList/catalog/modelManagementSources"
import {
  PRICING_CONDITION_KINDS,
  PRICING_SELECTION_AXES,
  QUOTE_STATUSES,
  QUOTE_UNITS,
} from "~/services/modelPricing/pricingConstants"
import type { QuoteResult } from "~/services/modelPricing/pricingPlan"
import {
  QUOTA_COMPARISON_SCOPES,
  QUOTA_QUOTE_STATUSES,
  type QuotaPricingPlan,
  type QuotaQuote,
} from "~/services/modelPricing/quotaPricing"
import { normalizeVideoQuality } from "~/services/modelPricing/videoQuality"

/** Normalized comparison values for a monetary quote or native quota asset. */
export interface ComparablePrice {
  asset: string
  unit: QuoteResult["unit"] | "second"
  primary: number | null
  secondary: number | null
}

/** Identifies quotes with the same price asset and billed unit. */
export function priceComparisonDomain(
  asset: string,
  unit: ComparablePrice["unit"],
) {
  return JSON.stringify([asset, unit])
}

/** Names the monetary asset independently of native quota assets. */
export function currencyPriceAsset(currency: QuoteResult["currency"]) {
  return `currency:${currency}`
}

/** Ranking and route deltas must agree on asset, source and quote status. */
export function quotaQuotePrice(
  plan: QuotaPricingPlan,
  quote: QuotaQuote | undefined,
  source: ModelManagementItemSource,
): ComparablePrice {
  const sourceId =
    source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT
      ? source.account.id
      : source.profile.id
  const scope =
    plan.comparisonScope === QUOTA_COMPARISON_SCOPES.Unit &&
    quote?.status === QUOTA_QUOTE_STATUSES.Complete
      ? QUOTA_COMPARISON_SCOPES.Unit
      : `${source.kind}:${sourceId}`
  return {
    asset: JSON.stringify(["quota", plan.unit.id, scope, quote?.status]),
    unit: QUOTE_UNITS.MILLION_SELECTED_TOKENS,
    primary:
      quote?.status === QUOTA_QUOTE_STATUSES.Complete
        ? quote.amount
        : quote?.status === QUOTA_QUOTE_STATUSES.Reference
          ? quote.baseAmount
          : null,
    secondary: null,
  }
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

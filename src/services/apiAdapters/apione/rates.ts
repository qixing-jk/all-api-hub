import { CURRENCIES } from "~/constants/money"
import {
  TOKENS_PER_MILLION,
  PRICE_RATE_UNITS as unit,
} from "~/services/modelPricing/pricingConstants"
import type { PriceRate } from "~/services/modelPricing/pricingPlan"

export const NANOS_PER_USD = 1_000_000_000

/** APIONE returns integer micro-USD per million tokens, nano-USD per media unit. */
export function amount(value: unknown, scale = 1) {
  if (typeof value !== "string" || !/^\d+$/.test(value)) return
  const integer = Number(value)
  return Number.isSafeInteger(integer) ? integer / scale : undefined
}

/** Preserve the provider denominator independently of currency conversion. */
export function usd(value: number, basis: PriceRate["unit"]): PriceRate {
  return {
    amount: value,
    currency: CURRENCIES.USD,
    unit: basis,
    per: basis === unit.TOKEN ? TOKENS_PER_MILLION : 1,
  }
}

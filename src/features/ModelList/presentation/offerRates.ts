import { assetIdentity } from "~/services/amounts/assets"
import { divideDecimal, multiplyDecimal } from "~/services/amounts/decimal"
import { ASSET_KINDS } from "~/services/amounts/financialConstants"
import {
  isPublishedQuotaRate,
  type ModelPricing,
  type PublishedUnitPrice,
} from "~/services/modelList/pricingModel"
import {
  PRICE_RATE_UNITS,
  TOKENS_PER_MILLION,
} from "~/services/modelPricing/pricingConstants"
import {
  getPriceMeterUnit,
  type PriceMeter,
  type PriceRate,
} from "~/services/modelPricing/pricingPlan"
import type { PublishedPricing } from "~/services/modelPricing/publishedPricing"

export type OfferRateSource = Pick<
  ModelPricing,
  "quotaPricing" | "publishedUnitPrices"
>

/** Unknown future units retain a visible warning and cannot participate in comparisons. */
export function hasKnownRateUnit({ meter, unit }: PublishedUnitPrice) {
  return (
    Object.values(PRICE_RATE_UNITS).includes(unit) &&
    getPriceMeterUnit(meter) === unit
  )
}

/** Zero is a published price. Missing or invalid numbers are never free. */
export function hasValidRateAmount({ amount, per }: PublishedUnitPrice) {
  return (
    amount >= 0 && Number.isFinite(amount) && per > 0 && Number.isFinite(per)
  )
}

/** A published price can have a wider meter set than the calculable plan. */
export function projectUnitRates(
  { quotaPricing, publishedUnitPrices = [] }: OfferRateSource,
  schedule: PublishedPricing["schedule"] = [],
) {
  const prices = publishedUnitPrices.filter((price) => {
    // A charge represented by the base schedule is already visible. A tier
    // with the same amount has a different meaning and remains independent.
    if (price.condition || price.asset.kind !== ASSET_KINDS.Currency)
      return true
    const currency = price.asset.code
    return !schedule.some(({ conditions, rates }) => {
      const rate = rates[price.meter]
      return (
        !conditions.length &&
        rate?.amount === price.amount &&
        rate.currency === currency &&
        rate.unit === price.unit &&
        (rate.per ?? 1) === price.per
      )
    })
  })
  const quotaTokens = prices.filter(
    (price) =>
      isPublishedQuotaRate(price) &&
      price.asset.id === quotaPricing?.unit.id &&
      price.unit === PRICE_RATE_UNITS.TOKEN &&
      !price.condition &&
      hasKnownRateUnit(price),
  )
  const additional = prices.filter((price) => !quotaTokens.includes(price))
  if (quotaPricing?.rates) {
    for (const [key, rate] of Object.entries(quotaPricing.rates)) {
      const meter = key as PriceMeter
      if (quotaTokens.some((price) => price.meter === meter)) continue
      const price: PublishedUnitPrice = {
        ...rate,
        meter,
        unit: PRICE_RATE_UNITS.TOKEN,
        asset: { kind: ASSET_KINDS.Quota, ...quotaPricing.unit },
      }
      prices.push(price)
      quotaTokens.push(price)
    }
  }
  return {
    prices,
    quotaTokens,
    additional,
    hasQuota: prices.some(isPublishedQuotaRate),
    hasConditions: prices.some((price) => price.condition),
  }
}

export type UnitRates = ReturnType<typeof projectUnitRates>

/** Compare and display token prices per million and other rates per single unit. */
export function scaledRateAmount({ amount, per, unit }: PublishedUnitPrice) {
  const scale = unit === PRICE_RATE_UNITS.TOKEN ? TOKENS_PER_MILLION : 1
  if (per === scale || amount === 0) return amount
  try {
    // Keep significant digits even when a small positive rate needs more than 24 places.
    const places = Math.max(
      24,
      16 + Math.ceil(Math.log10(per) - Math.log10(amount) - Math.log10(scale)),
    )
    return divideDecimal(
      multiplyDecimal(String(amount), String(scale)),
      String(per),
      places,
    )
  } catch {
    const approximate = amount / (per / scale)
    return approximate === 0 ? Number.NaN : approximate
  }
}

/** Group comparable meters by asset and unit, preserving the original price for display. */
export function flatOfferRates(
  rates: [PriceMeter, PriceRate][],
  units: UnitRates,
) {
  const flat: PublishedUnitPrice[] = rates.map(
    ([meter, { currency, amount, unit, per }]) => ({
      meter,
      asset: { kind: ASSET_KINDS.Currency, code: currency },
      amount,
      unit,
      per,
    }),
  )
  for (const price of units.prices) {
    if (
      !price.condition &&
      hasKnownRateUnit(price) &&
      hasValidRateAmount(price)
    )
      flat.push(price)
  }
  return flat.map((price) => ({
    price,
    domain: JSON.stringify([
      price.meter,
      assetIdentity(price.asset),
      price.unit,
    ]),
  }))
}

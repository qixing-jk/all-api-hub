import type { TFunction } from "i18next"

import { CURRENCIES } from "~/constants/money"
import type { QuoteResult } from "~/services/modelPricing/pricingPlan"
import { getDisplayCurrency } from "~/services/preferences/currencyDisplay"
import type { CurrencyDisplay, CurrencyType } from "~/types"

/** Omit the target to retain each published rate's currency. */
export type PriceDisplay = {
  target?: CurrencyType
  showReference?: boolean
}

/** A common USD basis is needed when rows display their own currencies. */
export function resolvePriceCurrencies(display: CurrencyDisplay) {
  const target = getDisplayCurrency(display, CURRENCIES.USD)
  return { target, comparisonCurrency: target ?? CURRENCIES.USD }
}

type Money = { amount: number; currency: CurrencyType }

/** Keep the currency attached to the value, including when conversion fails. */
export function projectPrice(
  price: Money,
  { target, showReference }: PriceDisplay,
  exchangeRate?: number,
) {
  if (!exchangeRate || !Number.isFinite(exchangeRate) || exchangeRate <= 0) {
    return { main: price, converted: false }
  }
  const converted = target !== undefined && target !== price.currency
  if (!converted && !showReference) return { main: price, converted }
  const other: Money =
    price.currency === CURRENCIES.USD
      ? { amount: price.amount * exchangeRate, currency: CURRENCIES.CNY }
      : { amount: price.amount / exchangeRate, currency: CURRENCIES.USD }
  if (!Number.isFinite(other.amount)) return { main: price, converted: false }
  return {
    main: converted ? other : price,
    converted,
    reference: showReference ? (converted ? price : other) : undefined,
  }
}

/** A blended quote has an original equivalent only for a single underlying currency. */
export function projectQuote(
  quote: QuoteResult,
  amount: number,
  display: PriceDisplay,
  exchangeRate?: number,
) {
  const rate = quote.calculation?.cnyPerUsd ?? exchangeRate
  const currencies = new Set(
    quote.lines.length
      ? quote.lines.map((line) => line.rate.currency)
      : (quote.publishedSchedule ?? quote.schedule).flatMap((rule) =>
          Object.values(rule.rates).map((price) => price.currency),
        ),
  )
  const [original] = currencies
  const total = { amount, currency: quote.currency }
  if (currencies.size !== 1) return projectPrice(total, display, rate)
  const native = projectPrice(total, { target: original }, rate).main
  // Preserve the evaluator's exact total instead of round-tripping it.
  if (native.currency !== quote.currency) {
    const converted = display.target === quote.currency
    return {
      main: converted ? total : native,
      converted,
      reference: display.showReference
        ? converted
          ? native
          : total
        : undefined,
    }
  }
  return projectPrice(total, display, rate)
}

/** Label the published price separately from an approximate conversion. */
export function formatProjectedPrice(
  t: TFunction<"modelList">,
  { main, reference, converted }: ReturnType<typeof projectPrice>,
  format: (amount: number, currency: CurrencyType) => string,
) {
  return {
    value: format(main.amount, main.currency),
    secondary: reference
      ? (converted ? t("originalPrice") : "≈") +
        " " +
        format(reference.amount, reference.currency)
      : undefined,
  }
}

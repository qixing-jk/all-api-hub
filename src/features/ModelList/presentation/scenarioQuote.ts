import type { TFunction } from "i18next"

import {
  PRICING_ISSUE_CODES,
  QUOTE_UNITS,
} from "~/services/modelPricing/pricingConstants"
import type { QuoteResult } from "~/services/modelPricing/pricingPlan"
import { projectMonetaryQuoteAmount } from "~/services/modelPricing/quoteAmount"
import {
  formatPrice,
  formatPriceCompact,
  formatPriceTrimmed,
} from "~/services/models/utils/modelPricing"

import {
  formatProjectedPrice,
  projectQuote,
  type PriceDisplay,
} from "./priceDisplay"

/** Keep precision and display currency consistent between cards and the scenario preview. */
export function formatScenarioQuote(
  t: TFunction<"modelList">,
  quote: QuoteResult,
  priceDisplay: PriceDisplay,
  exchangeRate?: number,
) {
  const quoteAmount = projectMonetaryQuoteAmount(quote).amount
  return (
    quoteAmount &&
    formatProjectedPrice(
      t,
      projectQuote(
        quote,
        Number(quoteAmount.value),
        priceDisplay,
        exchangeRate,
      ),
      (amount, currency) => {
        if (quote.unit !== QUOTE_UNITS.MILLION_SELECTED_TOKENS)
          return formatPriceTrimmed(amount, currency)
        return amount > 0 && Number(amount.toFixed(6)) === 0
          ? formatPrice(amount, currency, 6)
          : formatPriceCompact(amount, currency)
      },
    )
  )
}

/** Only missing rates have this explanation. Other issues keep their own diagnostics. */
export function missingPriceMeters(quote: QuoteResult) {
  return [
    ...new Set(
      quote.issues.flatMap((issue) =>
        issue.code === PRICING_ISSUE_CODES.PRICE_MISSING && issue.meter
          ? [issue.meter]
          : [],
      ),
    ),
  ]
}

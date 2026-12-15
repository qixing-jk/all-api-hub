import { useTranslation } from "react-i18next"

import {
  formatProjectedPrice,
  projectQuote,
  type PriceDisplay,
} from "~/features/ModelList/presentation/priceDisplay"
import {
  getPriceRateTextClass,
  pricingQuoteUnitLabel,
  pricingRateItemLabels,
} from "~/features/ModelList/pricing/pricingScenarioOptions"
import { cn } from "~/lib/utils"
import type { QuoteResult } from "~/services/modelPricing/pricingPlan"
import {
  formatPriceCompact,
  formatPriceTrimmed,
} from "~/services/models/utils/modelPricing"

import { ModelDetailBand } from "./ModelDetailBand"

/** Show the evaluator's contributions and weights without re-quoting the route. */
export function ModelRouteBreakdown({
  quote,
  routeLabel,
  priceDisplay = {},
  exchangeRate,
}: {
  quote: QuoteResult
  routeLabel?: string
  priceDisplay?: PriceDisplay
  exchangeRate?: number
}) {
  const { t, i18n } = useTranslation("modelList")
  const totalWeight = quote.calculation?.totalWeight
  if (!totalWeight || quote.amount === null || !quote.lines.length) return null
  const labels = pricingRateItemLabels(t)
  const percent = new Intl.NumberFormat(i18n.language, {
    style: "percent",
    maximumFractionDigits: 2,
  })
  // Independently rounding both contributions to cents can obscure the total.
  const price = (amount: number) => formatPriceTrimmed(amount, quote.currency)
  const { secondary } = formatProjectedPrice(
    t,
    projectQuote(
      quote,
      quote.amount,
      { ...priceDisplay, target: quote.currency },
      exchangeRate,
    ),
    formatPriceCompact,
  )
  return (
    <ModelDetailBand
      title={
        <>
          {t("groupQuotes.breakdown")} · {routeLabel}
        </>
      }
      className="tabular-nums"
      divided
    >
      <div className="space-y-density-1-5 rounded-lg bg-surface-subtle px-2.5 py-density-2">
        <span className="block font-semibold">
          {price(quote.amount)} / {pricingQuoteUnitLabel(t, quote.unit)}
          {secondary && (
            <span className="ms-2 font-normal text-muted-foreground">
              {secondary}
            </span>
          )}
        </span>
        <div
          aria-hidden="true"
          className="flex h-1.5 gap-0.5 overflow-hidden rounded-full"
        >
          {quote.lines.map((line) => (
            <span
              key={line.meter}
              className={cn(
                "rounded-full bg-current",
                getPriceRateTextClass(line.meter),
              )}
              style={{ width: `${(100 * line.quantity) / totalWeight}%` }}
            />
          ))}
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-density-1">
          {quote.lines.map((line) => (
            <span
              key={line.meter}
              className="inline-flex flex-wrap items-baseline gap-x-1.5"
            >
              <span className={getPriceRateTextClass(line.meter)}>
                {labels[line.meter]}
              </span>
              {line.effectiveUnitRate !== undefined && (
                <span className="text-muted-foreground">
                  {price(line.effectiveUnitRate)} ×
                </span>
              )}
              {percent.format(line.quantity / totalWeight)}{" "}
              <span aria-hidden="true">→</span>
              <strong className="font-medium">{price(line.amount)}</strong>
            </span>
          ))}
        </div>
      </div>
    </ModelDetailBand>
  )
}

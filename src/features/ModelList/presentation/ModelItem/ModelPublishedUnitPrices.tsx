import { useTranslation } from "react-i18next"

import type { PublishedUnitPrice } from "~/services/modelList/pricingModel"

import type { PriceDisplay } from "../priceDisplay"
import { publishedRateItems } from "../publishedRateDisplay"
import { PriceRateView } from "./ModelItemPicingView"
import { formatQuotaRouteQuote } from "./modelQuoteFormatting"
import { ModelRateGrid, ModelRouteRate } from "./ModelQuoteLayout"
import { ROUTE_QUOTE_KEY, type RouteComparison } from "./modelRouteComparison"

/** Displays provider-published rates with optional display conversion. */
export function ModelPublishedUnitPrices({
  prices,
  quotaComparison,
  isAvailableForUser,
  priceDisplay = {},
  exchangeRate,
}: {
  prices: readonly PublishedUnitPrice[]
  quotaComparison?: RouteComparison
  isAvailableForUser: boolean
  priceDisplay?: PriceDisplay
  exchangeRate?: number
}) {
  if (!prices.some((price) => price.condition))
    return (
      <PublishedRateGroup
        {...{
          prices,
          quotaComparison,
          isAvailableForUser,
          priceDisplay,
          exchangeRate,
        }}
      />
    )
  const groups = new Map<string, PublishedUnitPrice[]>()
  for (const price of prices) {
    const condition = price.condition ?? ""
    const group = groups.get(condition) ?? []
    group.push(price)
    groups.set(condition, group)
  }
  return (
    <>
      {[...groups].map(([condition, rates]) => (
        <div key={condition} className="mt-density-2">
          {condition && (
            <p className="text-xs text-muted-foreground">{condition}</p>
          )}
          <PublishedRateGroup
            prices={rates}
            quotaComparison={quotaComparison}
            isAvailableForUser={isAvailableForUser}
            priceDisplay={priceDisplay}
            exchangeRate={exchangeRate}
          />
        </div>
      ))}
    </>
  )
}

/** Render only rates that share one applicability condition. */
function PublishedRateGroup({
  prices,
  quotaComparison,
  isAvailableForUser,
  priceDisplay = {},
  exchangeRate,
}: Parameters<typeof ModelPublishedUnitPrices>[0]) {
  const { t, i18n } = useTranslation("modelList")
  const { items, hasUnrecognizedUnit, hasConvertedPrice } = publishedRateItems(
    prices,
    t,
    i18n.language,
    { priceDisplay, exchangeRate },
  )
  if (!items.length && !hasUnrecognizedUnit) return null
  // Only unconditional meters participate. A weighted change belongs to the
  // total, never to the individual rates used to compute it.
  const flat = prices[0]?.condition ? undefined : quotaComparison
  const deltas = flat && !flat.selected ? flat.deltas : undefined
  const quote = flat?.row.routeQuote
  const cells =
    quotaComparison &&
    items.map(({ key, meter, label, value, suffix, className, secondary }) => (
      <ModelRouteRate
        key={key}
        label={label}
        tone={className}
        value={<span data-slot="model-rate-value">{value + suffix}</span>}
        delta={deltas?.get(meter)}
        secondary={secondary && secondary + suffix}
      />
    ))
  if (cells && quote?.quotaUnit) {
    cells.unshift(
      <ModelRouteRate
        key={ROUTE_QUOTE_KEY}
        label={t("scenario.calculationAmount")}
        value={
          formatQuotaRouteQuote(quote, i18n.language) ??
          t("groupQuotes.noQuote")
        }
        delta={deltas?.get(ROUTE_QUOTE_KEY)}
      />,
    )
  }
  return (
    <div className="mt-density-2 space-y-density-2">
      {cells ? (
        <ModelRateGrid>{cells}</ModelRateGrid>
      ) : (
        items.length > 0 && (
          <PriceRateView
            items={items}
            isAvailableForUser={isAvailableForUser}
          />
        )
      )}
      {hasConvertedPrice && (
        <p className="text-xs text-muted-foreground">
          {t("scenario.displayConversion", { rate: exchangeRate })}
        </p>
      )}
      {hasUnrecognizedUnit && (
        <p className="text-sm text-secondary-foreground">
          {t("scenario.unrecognizedRateUnit")}
        </p>
      )}
    </div>
  )
}

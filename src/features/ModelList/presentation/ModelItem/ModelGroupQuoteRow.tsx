import { useTranslation } from "react-i18next"

import {
  getPriceRateTextClass,
  pricingQuoteUnitLabel,
  type compactPricingRateUnitLabels,
  type pricingRateItemLabels,
} from "~/features/ModelList/pricing/pricingScenarioOptions"
import { cn } from "~/lib/utils"
import { MODEL_OFFER_SCOPE_KINDS as OFFER_SCOPE } from "~/services/modelPricing/pricingConstants"
import {
  formatPriceCompact,
  formatPriceTrimmed,
} from "~/services/models/utils/modelPricing"

import type { ProjectedQuoteRow } from "../modelCardProjection"
import {
  formatProjectedPrice,
  projectPrice,
  projectQuote,
  type PriceDisplay,
} from "../priceDisplay"
import { ModelPricingSchedule } from "./ModelPricingSchedule"
import { ModelPublishedUnitPrices } from "./ModelPublishedUnitPrices"
import { formatScopeDescription, rateSuffix } from "./modelQuoteFormatting"
import {
  modelQuoteRow,
  ModelRateGrid,
  ModelRouteRate,
  QuoteSelectionIndicator,
  RouteRateDelta,
} from "./ModelQuoteLayout"
import {
  NO_PRICE_DELTA,
  ROUTE_QUOTE_KEY,
  type RouteComparison,
} from "./modelRouteComparison"

/** Shows the reference schedule, comparable quote, or published rates for one group. */
export function ModelGroupQuoteRow({
  row: {
    offer,
    price,
    schedule,
    rates,
    hasConditions,
    scheduleInCalculation,
    usesBaseRates,
    publishedPriceText,
    unitRates: { prices: publishedUnitPrices, hasQuota },
    amount,
  },
  remaining,
  currentGroup,
  onSelect,
  comparison,
  delta,
  currentSourceUrl,
  selectedRouteDetails,
  isBestOffer,
  priceDisplay = {},
  exchangeRate,
  rateLabels,
  unitLabels,
}: {
  remaining?: ProjectedQuoteRow["schedule"]
  row: ProjectedQuoteRow
  currentGroup?: string
  onSelect?: (group: string) => void
  comparison: boolean
  delta?: RouteComparison
  currentSourceUrl?: string
  selectedRouteDetails: boolean
  isBestOffer: boolean
  priceDisplay?: PriceDisplay
  exchangeRate?: number
  rateLabels: ReturnType<typeof pricingRateItemLabels>
  unitLabels: ReturnType<typeof compactPricingRateUnitLabels>
}) {
  const { t, i18n } = useTranslation("modelList")
  if (offer.scope.kind === OFFER_SCOPE.SOURCE) return null
  const quote = price?.quote
  const publishedPricing = price?.publishedPricing
  const { id: group, label: name } = offer.scope
  const selected = group === currentGroup
  const interactive = comparison && !!onSelect
  const projectedQuote =
    quote && amount !== null
      ? formatProjectedPrice(
          t,
          projectQuote(quote, amount, priceDisplay, exchangeRate),
          selectedRouteDetails ? formatPriceCompact : formatPriceTrimmed,
        )
      : undefined
  const description =
    offer.scope.kind === OFFER_SCOPE.ROUTE &&
    !(selectedRouteDetails && selected) &&
    formatScopeDescription(
      offer.scope,
      t,
      i18n.resolvedLanguage ?? i18n.language,
    )
  const alternative = delta && !delta.selected
  const quotaComparison =
    offer.scope.kind === OFFER_SCOPE.ROUTE && hasQuota && !quote
      ? delta
      : undefined
  const routeDeltas =
    alternative &&
    offer.scope.kind === OFFER_SCOPE.ROUTE &&
    (quote || quotaComparison || !publishedUnitPrices.length)
      ? delta.deltas
      : undefined
  const showsPublishedRates =
    offer.scope.kind === OFFER_SCOPE.REFERENCE ||
    (publishedUnitPrices.length > 0 && !quote)
  const publishedRates = publishedUnitPrices.length > 0 && (
    <ModelPublishedUnitPrices
      prices={publishedUnitPrices}
      quotaComparison={quotaComparison}
      isAvailableForUser
      priceDisplay={priceDisplay}
      exchangeRate={exchangeRate}
    />
  )
  const conditionalRates = !showsPublishedRates &&
    !selectedRouteDetails &&
    publishedPricing &&
    hasConditions &&
    !scheduleInCalculation && (
      <ModelPricingSchedule
        schedule={remaining ?? schedule}
        source={
          alternative &&
          currentSourceUrl &&
          publishedPricing.source.url === currentSourceUrl
            ? { ...publishedPricing.source, url: undefined }
            : publishedPricing.source
        }
        groupRateBasis={publishedPricing.groupRateBasis}
        priceDisplay={priceDisplay}
        exchangeRate={exchangeRate}
      />
    )
  const showInline = !!conditionalRates && !alternative
  return (
    <li
      aria-current={selected || undefined}
      className={cn(
        modelQuoteRow,
        "text-sm",
        comparison &&
          quote &&
          !showInline &&
          "[@container(min-width:34rem)]:grid-cols-[minmax(0,1fr)_fit-content(45%)]",
        comparison &&
          "relative isolate items-center rounded-md text-xs before:absolute before:-inset-x-2 before:inset-y-0 before:-z-10 before:rounded-lg aria-current:before:bg-primary-soft",
        interactive && "hover:not-aria-current:before:bg-surface-subtle",
      )}
    >
      <div className={cn("min-w-0 wrap-anywhere", interactive && "ps-5.5")}>
        <span
          className={cn(
            interactive &&
              "inline-flex max-w-full flex-wrap items-center gap-x-1",
          )}
        >
          {onSelect ? (
            <button
              type="button"
              className={cn(
                "cursor-pointer text-start text-link underline-offset-2 hover:underline aria-pressed:font-medium aria-pressed:text-foreground",
                comparison &&
                  "-ms-5.5 inline-flex min-w-0 items-center gap-2 font-semibold text-foreground after:absolute after:-inset-x-2 after:inset-y-0 hover:text-link hover:no-underline aria-pressed:font-semibold",
              )}
              aria-pressed={selected}
              aria-label={t("groupQuotes.select", {
                group: name,
              })}
              onClick={() => {
                if (selectedRouteDetails || !selected) onSelect(group)
              }}
            >
              {comparison && <QuoteSelectionIndicator selected={selected} />}
              {name}
            </button>
          ) : (
            <span className="font-medium">{name}</span>
          )}
          {usesBaseRates && (
            <span className="text-xs text-muted-foreground">
              {t("scenario.baseRates")}
            </span>
          )}
          {offer.multiplier !== undefined && (
            <span
              className={cn(
                "text-xs text-muted-foreground",
                !interactive && "ms-1",
              )}
            >
              {offer.multiplier}×
            </span>
          )}
          {alternative &&
            !routeDeltas?.size &&
            delta.text !== NO_PRICE_DELTA &&
            !delta.status && (
              <span
                title={delta.title}
                className="inline-block rounded-md bg-muted px-1.5 text-xs text-muted-foreground tabular-nums"
              >
                {delta.text}
              </span>
            )}
        </span>
        {description && (
          <p className="mt-density-1 text-xs text-muted-foreground">
            {description}
          </p>
        )}
      </div>
      <div className={cn("min-w-0", showInline && "[&_a]:relative")}>
        {showsPublishedRates ? (
          <div className="min-w-0 space-y-density-1 text-xs">
            {publishedPricing && schedule.length > 0 ? (
              <ModelPricingSchedule
                schedule={schedule}
                source={publishedPricing.source}
                priceDisplay={priceDisplay}
                exchangeRate={exchangeRate}
              />
            ) : publishedPriceText || !publishedUnitPrices.length ? (
              <p className="whitespace-pre-line text-muted-foreground">
                {publishedPriceText || t("groupQuotes.unpublished")}
              </p>
            ) : null}
            {publishedRates}
            {publishedPricing?.source.rulesUnavailable &&
              (schedule.length > 0 || !!publishedUnitPrices.length) && (
                <p className="text-muted-foreground">
                  {t("unavailablePriceReasons.pricingRulesUnavailable")}
                </p>
              )}
          </div>
        ) : quote ? (
          <div className="min-w-0 space-y-density-2">
            <span
              className={cn(
                "flex flex-col",
                comparison && "items-end text-right",
              )}
            >
              <span
                className={cn("tabular-nums", comparison && "font-semibold")}
              >
                <span>
                  {projectedQuote?.value ?? t("scenario.noComparisonPrice")}
                </span>
                {projectedQuote && ` / ${pricingQuoteUnitLabel(t, quote.unit)}`}
                {routeDeltas?.has(ROUTE_QUOTE_KEY) && (
                  <span className="ms-2 inline-block">
                    <RouteRateDelta delta={routeDeltas.get(ROUTE_QUOTE_KEY)} />
                  </span>
                )}
                {isBestOffer && (
                  <span
                    className={cn(
                      "ms-2 text-xs text-muted-foreground",
                      comparison &&
                        "inline-block rounded-full bg-success-soft px-1.5 font-medium text-success-text",
                    )}
                  >
                    {t("scenario.lowest")}
                  </span>
                )}
              </span>
              {projectedQuote?.secondary && (
                <span className="text-xs text-muted-foreground">
                  {projectedQuote.secondary}
                </span>
              )}
            </span>
            {publishedRates}
            {showInline && conditionalRates}
          </div>
        ) : showInline ? (
          <div className="min-w-0 space-y-density-2 text-xs">
            {conditionalRates}
          </div>
        ) : (
          <div className="space-y-density-1 text-xs">
            <ModelRateGrid>
              {rates.map(([meter, rate]) => {
                const suffix = rateSuffix(rate, unitLabels)
                const { value: text, secondary } = formatProjectedPrice(
                  t,
                  projectPrice(rate, priceDisplay, exchangeRate),
                  formatPriceCompact,
                )
                return (
                  <ModelRouteRate
                    key={meter}
                    label={rateLabels[meter]}
                    tone={getPriceRateTextClass(meter)}
                    value={text + suffix}
                    delta={routeDeltas?.get(meter)}
                    secondary={secondary && secondary + suffix}
                  />
                )
              })}
            </ModelRateGrid>
            {!conditionalRates &&
              ((!selectedRouteDetails && hasConditions) ||
                rates.length === 0) && (
                <div className="text-xs text-muted-foreground">
                  {hasConditions || !publishedPriceText
                    ? t(
                        hasConditions
                          ? "scenario.conditional"
                          : "groupQuotes.unpublished",
                      )
                    : publishedPriceText}
                </div>
              )}
          </div>
        )}
      </div>
      {alternative && conditionalRates && (
        <details className="relative col-span-full min-w-0 space-y-density-2">
          <summary className="w-fit cursor-pointer text-link">
            {t("scenario.conditional")}
          </summary>
          {conditionalRates}
        </details>
      )}
    </li>
  )
}

import type { TFunction } from "i18next"
import type { ReactNode } from "react"

import { Badge } from "~/components/ui"
import type { AccountRouteMode } from "~/features/ModelList/groups/groupSelectionScopes"
import {
  formatProjectedPrice,
  projectPrice,
  projectQuote,
  type PriceDisplay,
} from "~/features/ModelList/presentation/priceDisplay"
import {
  getPriceRateTextClass,
  pricingQuoteUnitLabel,
  type compactPricingRateUnitLabels,
  type pricingRateItemLabels,
} from "~/features/ModelList/pricing/pricingScenarioOptions"
import { cn } from "~/lib/utils"
import { MODEL_PRICE_PRECISION_KINDS } from "~/services/modelList/pricingModel"
import {
  PRICING_ISSUE_CODES,
  QUOTE_STATUSES,
} from "~/services/modelPricing/pricingConstants"
import { formatPriceCompact } from "~/services/models/utils/modelPricing"

import type { projectOfferPrice } from "../modelCardProjection"
import { flatOfferRates } from "../offerRates"
import { publishedRateItems } from "../publishedRateDisplay"
import { directoryPriceRows } from "./modelDirectory"
import { PriceRateView } from "./ModelItemPicingView"
import { ModelPriceEvidenceBadge } from "./ModelPriceEvidenceBadge"
import { ModelPriceQuote } from "./ModelPriceQuote"
import { ModelPublishedPricing } from "./ModelPublishedPricing"
import { ModelPublishedUnitPrices } from "./ModelPublishedUnitPrices"
import { ModelQuotaPricing } from "./ModelQuotaPricing"
import {
  ModelQuoteDirectory,
  type DirectoryOptions,
} from "./ModelQuoteDirectory"
import {
  formatQuotaRouteQuote,
  getScopePresentation,
  rateSuffix,
  visibleRateEntries,
} from "./modelQuoteFormatting"
import { ModelRouteFacts } from "./ModelQuoteLayout"
import { RoutePin } from "./ModelQuoteSelection"
import {
  compareRoutes,
  ROUTE_QUOTE_KEY,
  type RouteSwitchRow,
} from "./modelRouteComparison"
import { ModelRouteLedger } from "./ModelRouteLedger"

/** Rank and display the same published rates in both route lists. */
function browseRow(route: RouteSwitchRow) {
  const { row } = route
  const rates = visibleRateEntries(row.rates, row.schedule)
  if (rates.length === row.rates.length) return route
  return {
    ...route,
    row: { ...row, rates, flatRates: flatOfferRates(rates, row.unitRates) },
  }
}

/**
 * Pair the selected price with all switchable routes. On narrow cards with
 * variable rate lists, keep the switches above the changing price column.
 */
export function ModelRouteQuoteSummary({
  offer,
  summary,
  fallbackPricing,
  separateRates,
  rows,
  onSelect,
  actions,
  directory,
  totalRoutes = rows.length,
  routeMode,
  t,
  language,
  rateLabels,
  unitLabels,

  exchangeRate,
  priceDisplay = {},
  isStartingTier,
  isLowestPrice,
}: {
  offer?: RouteSwitchRow["scope"]
  summary?: ReturnType<typeof projectOfferPrice>
  fallbackPricing?: ReactNode
  separateRates?: boolean
  rows: RouteSwitchRow[]
  onSelect?: (group: string) => void
  actions?: ReactNode
  directory?: DirectoryOptions
  totalRoutes?: number
  routeMode?: AccountRouteMode
  t: TFunction<"modelList">
  language: string
  rateLabels: ReturnType<typeof pricingRateItemLabels>
  unitLabels: ReturnType<typeof compactPricingRateUnitLabels>

  exchangeRate?: number
  priceDisplay?: PriceDisplay
  isStartingTier?: boolean
  isLowestPrice?: boolean
}) {
  /** One price projection supplies the full rate column and comparison popovers. */
  function priceEntries(
    price?: ReturnType<typeof projectOfferPrice>,
    alreadyFiltered = false,
  ) {
    const quote = price?.price?.quote
    const amount = price?.amount ?? null
    if (quote && amount !== null) {
      const { value: text, secondary } = formatProjectedPrice(
        t,
        projectQuote(quote, amount, priceDisplay, exchangeRate),
        formatPriceCompact,
      )
      const unit = pricingQuoteUnitLabel(t, quote.unit)
      const suffix = unit ? " / " + unit : ""

      return [
        {
          key: ROUTE_QUOTE_KEY,
          value: text + suffix,
          label: undefined,
          secondary,
          suffix,
          className: "text-foreground",
        } as const,
      ]
    }
    const rates = price?.rates ?? []
    // The current offer can survive a filter that removes its ranked row.
    const visible =
      !alreadyFiltered && (directory || routeMode?.browsing)
        ? visibleRateEntries(rates, price?.schedule)
        : rates
    return visible.map(([meter, rate]) => {
      const label = rateLabels[meter]
      const suffix = rateSuffix(rate, unitLabels)
      const { value: text, secondary } = formatProjectedPrice(
        t,
        projectPrice(rate, priceDisplay, exchangeRate),
        formatPriceCompact,
      )
      return {
        key: meter,
        label,
        value: text + suffix,
        secondary,
        suffix,
        className: getPriceRateTextClass(meter),
      }
    })
  }

  /** Show a weighted amount in the preview while keeping native meters in the price column. */
  function nativePreviewEntries(row: RouteSwitchRow["row"]) {
    const value = formatQuotaRouteQuote(row.routeQuote, language)
    if (value) {
      return [
        {
          key: ROUTE_QUOTE_KEY,
          value,
          className: "text-foreground",
        } as const,
      ]
    }
    const { items } = publishedRateItems(
      row.flatRates.map(({ price }) => price),
      t,
      language,
      { priceDisplay, exchangeRate },
    )
    return items.map(({ meter, label, value, suffix, className }) => ({
      key: meter,
      label,
      value: value + suffix,
      className,
    }))
  }

  // Visible routes can establish missing rates even while the rest are collapsed.
  const allVisible =
    totalRoutes === rows.length &&
    (!directory || !!directory.mode.inline || directory.mode.panel)
  const routes = compareRoutes(
    routeMode?.browsing ? rows.map(browseRow) : rows,
    offer?.id,
    t,
    rateLabels,
    routeMode?.browsing,
  ).map((route) => {
    const prices = priceEntries(route.row, routeMode?.browsing)
    const lowest = route.lowest && allVisible
    return {
      ...route,
      columns: allVisible ? route.columns : [],
      lowest,
      lowestMeter:
        lowest && routeMode?.browsing ? route.lowestMeter : undefined,
      prices,
      entries: prices.length ? prices : nativePreviewEntries(route.row),
      rateCount: Math.max(
        1,
        prices.length || route.row.unitRates.prices.length,
      ),
    }
  })
  const directoryProps =
    directory && onSelect
      ? { ...directory, routes, onSelect, routeMode }
      : undefined
  if (directoryProps && !offer) {
    return <ModelQuoteDirectory {...directoryProps} pricing={fallbackPricing} />
  }
  const ledger =
    onSelect && routes.length > 1 ? (
      <ModelRouteLedger
        routes={routes}
        totalRoutes={totalRoutes}
        currentLabel={offer?.label}
        routeMode={routeMode}
        onSelect={onSelect}
        actions={actions}
        t={t}
        language={language}
      />
    ) : null
  // A route preview can exist before the card has a current offer.
  if (!offer) return ledger
  const active = routes.find((route) => route.selected)
  const entries = active?.prices ?? priceEntries(summary)
  const quote = (active?.row ?? summary)?.price?.quote
  const missingConversionOnly =
    quote?.amount === null &&
    quote.issues.length > 0 &&
    quote.issues.every(
      (issue) => issue.code === PRICING_ISSUE_CODES.EXCHANGE_RATE_MISSING,
    )
  const incompleteQuote =
    quote && !missingConversionOnly && quote.status !== QUOTE_STATUSES.COMPLETE
      ? quote
      : undefined
  const showLedger = !!ledger
  const hasPriceColumn =
    !separateRates && (entries.length > 0 || !!fallbackPricing)
  const priceRows =
    showLedger && active
      ? directory
        ? directoryPriceRows(routes, active)
        : routes
      : [{ scope: offer, selected: true, prices: entries, row: summary }]
  // A single quote and a missing-price message can share a compact slot.
  // Put variable-length lists below the switches on stacked cards instead.
  const variableRates =
    !directory &&
    showLedger &&
    routes.some(
      ({ prices: rates, row, rateCount }) =>
        rateCount !== (active?.rateCount ?? Math.max(1, entries.length)) ||
        (!rates.length && (row.hasConditions || row.unitRates.hasConditions)),
    )
  const { description, facts } = showLedger
    ? { description: undefined, facts: [] }
    : getScopePresentation(offer, t, language)
  const hasDescription = Boolean(description) || facts.length > 0
  const labelClass = "text-faint-foreground"
  const rowClass =
    "grid grid-cols-1 gap-y-density-1 text-xs @min-[720px]:grid-cols-[56px_minmax(0,1fr)] @min-[720px]:items-baseline @min-[720px]:gap-x-2"

  const priceColumn = hasPriceColumn && (
    <div
      className={cn(
        "grid min-w-0",
        !directory &&
          "border-border-subtle @min-[720px]:border-e @min-[720px]:pe-6",
        variableRates &&
          "@max-[720px]:order-last @max-[720px]:border-t @max-[720px]:pt-density-1-5",
      )}
    >
      {priceRows.map(({ scope, selected, prices: entries, row }) => (
        <div
          key={scope.id}
          aria-hidden={!selected}
          inert={!!directory && !selected}
          className={cn(
            "col-start-1 row-start-1 flex min-w-0 flex-col gap-y-density-1",
            !selected && "invisible",
            !selected && variableRates && "@max-[720px]:hidden",
            showLedger &&
              !variableRates &&
              !entries.length &&
              "@max-[720px]:justify-center",
            selected && entries.length > 0 && "model-route-price-summary",
          )}
        >
          {selected &&
            showLedger &&
            routeMode &&
            !routeMode.browsing &&
            (routeMode.locked ? (
              <RoutePin />
            ) : (
              <Badge variant="success" size="sm" className="self-start">
                {t("modelList:groupQuotes.routeAuto")}
              </Badge>
            ))}
          {entries.length > 0 &&
            (selected ? isStartingTier : row?.price?.isStartingTier) && (
              <Badge
                variant="secondary"
                size="sm"
                className="model-route-starting-tier shrink-0 self-start"
              >
                {t("modelList:scenario.startingRate")}
              </Badge>
            )}
          {selected &&
            entries.length > 0 &&
            !incompleteQuote &&
            summary?.precision === MODEL_PRICE_PRECISION_KINDS.ESTIMATED && (
              <div className="flex">
                <ModelPriceEvidenceBadge kind={summary.precision} />
              </div>
            )}
          {selected && entries.length > 0 && isLowestPrice && (
            <Badge
              variant="success"
              size="sm"
              className="self-start"
              title={t("modelList:lowestPriceWithinBillingMode")}
            >
              {t("modelList:lowestPrice")}
            </Badge>
          )}
          {selected && entries.length > 0 && missingConversionOnly && (
            <span className="text-xs text-muted-foreground">
              {t("modelList:scenario.missingConversion")}
            </span>
          )}
          {entries.length > 0 && !!row?.unitRates.additional.length && (
            <ModelPublishedUnitPrices
              prices={row.unitRates.additional}
              isAvailableForUser
              priceDisplay={priceDisplay}
              exchangeRate={exchangeRate}
            />
          )}
          {entries.length ? (
            <PriceRateView
              isAvailableForUser
              items={entries.map(({ secondary, suffix, ...entry }) => ({
                ...entry,
                secondary: secondary && secondary + suffix,
              }))}
            />
          ) : selected ? (
            fallbackPricing
          ) : directory && row && "quotaPricing" in row && row.quotaPricing ? (
            <ModelQuotaPricing
              plan={row.quotaPricing}
              rates={row.unitRates.quotaTokens}
            />
          ) : (
            row?.hasConditions &&
            row.price?.publishedPricing && (
              <ModelPublishedPricing
                pricing={row.price.publishedPricing}
                schedule={row.schedule}
                priceDisplay={priceDisplay}
                exchangeRate={exchangeRate}
                isRouteOffer
                tiersDisplayedInDrawer
              />
            )
          )}
        </div>
      ))}
    </div>
  )
  const warning = entries.length > 0 && incompleteQuote && (
    <div className="order-last col-span-full min-w-0">
      <ModelPriceQuote
        quote={incompleteQuote}
        pricePrecision={summary?.precision}
        priceDisplay={priceDisplay}
        exchangeRate={exchangeRate}
        summarySchedule={[]}
        showCalculationTrigger={false}
      />
    </div>
  )
  if (directoryProps) {
    return (
      <ModelQuoteDirectory
        {...directoryProps}
        pricing={
          <>
            {separateRates ? fallbackPricing : priceColumn}
            {warning}
          </>
        }
      />
    )
  }

  return (
    <div
      className={cn(
        "grid gap-y-density-3 border-b border-border-subtle pb-density-3 @min-[720px]:gap-x-0 @min-[720px]:gap-y-0 @min-[720px]:border-b-0 @min-[720px]:pb-0",
        variableRates && "@max-[720px]:gap-y-density-1-5",
        hasPriceColumn && "@min-[720px]:grid-cols-[236px_minmax(0,1fr)]",
      )}
    >
      {priceColumn}
      {ledger ?? (
        <div
          className={cn(
            "flex min-w-0 flex-col gap-y-density-2",
            entries.length > 0 && "@min-[720px]:ps-6",
          )}
        >
          {(!separateRates || actions) && (
            <div className={rowClass}>
              <span className={labelClass}>
                {t("modelList:groupQuotes.routeLabel")}
              </span>
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-density-1">
                <span className="text-sm font-medium text-foreground">
                  {offer.label}
                </span>
                <span className="rounded-full bg-muted px-density-1-5 text-xs text-secondary-foreground">
                  {t("modelList:groupQuotes.currentRouteBadge")}
                </span>
                {actions && (
                  <div className="ms-auto flex items-center gap-x-2">
                    {actions}
                  </div>
                )}
              </div>
            </div>
          )}

          {hasDescription && (
            <div className={rowClass}>
              <span className={labelClass}>
                {t("modelList:groupQuotes.routeNoteLabel")}
              </span>
              <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-density-1 text-muted-foreground">
                {description && (
                  <span className="min-w-0 wrap-anywhere">{description}</span>
                )}
                {facts.length > 0 && (
                  <span className="flex flex-wrap items-center gap-1">
                    <ModelRouteFacts facts={facts} className="text-xs" />
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      )}
      {separateRates && (
        <div className="col-span-full min-w-0 pt-density-2">
          {fallbackPricing}
        </div>
      )}
      {warning}
    </div>
  )
}

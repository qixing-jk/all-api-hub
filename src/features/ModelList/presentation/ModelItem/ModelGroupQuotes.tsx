import type { TFunction } from "i18next"
import { ChevronDown, ChevronUp } from "lucide-react"
import { useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { Button } from "~/components/ui"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "~/components/ui/collapsible"
import { ModelPricingSchedule } from "~/features/ModelList/presentation/ModelItem/ModelPricingSchedule"
import { ModelPublishedUnitPrices } from "~/features/ModelList/presentation/ModelItem/ModelPublishedUnitPrices"
import type { ModelOfferPrice } from "~/features/ModelList/presentation/modelListItems"
import {
  formatProjectedPrice,
  projectPrice,
  projectQuote,
  type PriceDisplay,
} from "~/features/ModelList/presentation/priceDisplay"
import {
  compactPricingRateUnitLabels,
  getPriceRateTextClass,
  pricingQuoteUnitLabel,
  pricingRateItemLabels,
} from "~/features/ModelList/pricing/pricingScenarioOptions"
import { cn } from "~/lib/utils"
import { PRICE_RATE_UNITS } from "~/services/modelPricing/pricingConstants"
import {
  formatPriceCompact,
  formatPriceTrimmed,
} from "~/services/models/utils/modelPricing"

import {
  projectQuoteSections,
  type ProjectedQuoteRow,
  type projectModelCard,
  type projectOfferPrice,
} from "../modelCardProjection"
import { ModelDetailBand, ModelPricingSource } from "./ModelDetailBand"
import { formatScopeDescription, rateSuffix } from "./modelQuoteFormatting"
import { modelQuoteRow, ModelRate, ModelRateGrid } from "./ModelQuoteLayout"
import { ModelRouteBreakdown } from "./ModelRouteBreakdown"
import { ModelRouteQuoteSummary } from "./ModelRouteQuoteSummary"

export const QUOTE_PARTS = { SUMMARY: "summary", ROWS: "rows" } as const

/** Shows the quote behind a model card and lets users compare its available groups. */
export function ModelGroupQuotes({
  groups,
  kind,
  currentGroup,
  currentOffer,
  currentPrice,
  fallbackPricing,
  readRows,
  pricingSourceUrl,
  onSelect,
  onReset,
  priceDisplay = {},
  exchangeRate,
  expanded,
  onExpand,
  showQuickSwitch = false,
  isStartingTier = false,
  isLowestPrice,
  selectedRouteDetails = false,
  showRouteList = true,
  route,
  part,
}: {
  groups: string[]
  kind?: "reference"
  currentGroup?: string
  currentOffer?: ModelOfferPrice["offer"]
  currentPrice?: ReturnType<typeof projectOfferPrice>
  fallbackPricing?: ReactNode
  readRows: () => ProjectedQuoteRow[]
  pricingSourceUrl?: string
  onSelect?: (group: string) => void
  onReset?: () => void
  priceDisplay?: PriceDisplay
  exchangeRate?: number
  expanded?: boolean
  onExpand?: () => void
  showQuickSwitch?: boolean
  isStartingTier?: boolean
  isLowestPrice?: boolean
  selectedRouteDetails?: boolean
  showRouteList?: boolean
  route?: ReturnType<typeof projectModelCard>["sections"]["route"]
  part?: (typeof QUOTE_PARTS)[keyof typeof QUOTE_PARTS]
}) {
  const { t, i18n } = useTranslation("modelList")
  const language = i18n.resolvedLanguage ?? i18n.language
  const showsSummary = part !== QUOTE_PARTS.ROWS
  const showsRows = part !== QUOTE_PARTS.SUMMARY
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false)
  const open = expanded ?? uncontrolledOpen
  const setOpen = (nextOpen: boolean) => {
    if (expanded !== undefined) {
      onExpand?.()
      return
    }
    setUncontrolledOpen(nextOpen)
  }
  const rateLabels = pricingRateItemLabels(t)
  const unitLabels = compactPricingRateUnitLabels(t)
  const routeScope =
    currentOffer?.scope.kind === "route" ? currentOffer.scope : undefined
  const isRouteScoped = !!routeScope
  const viewLabel = isRouteScoped
    ? t("groupQuotes.viewRoute", { count: groups.length })
    : t("groupQuotes.view", { count: groups.length })
  const automaticLabel = isRouteScoped
    ? t("groupQuotes.automaticRoute")
    : t("groupQuotes.automatic")
  const routeQuickSwitchRows =
    showsSummary &&
    showQuickSwitch &&
    isRouteScoped &&
    onSelect &&
    groups.length > 1
      ? readRows().flatMap((row) => {
          const { scope } = row.offer
          if (scope.kind !== "route") return []
          return [{ scope, row }]
        })
      : []
  const sections =
    open && showsRows && showRouteList ? projectQuoteSections(readRows()) : []

  const viewRoutesTrigger =
    part === undefined && (groups.length > 1 || currentGroup === undefined) ? (
      <CollapsibleTrigger asChild>
        <Button type="button" size="xs" variant="link" className="px-0">
          {viewLabel}
          {open ? (
            <ChevronUp aria-hidden="true" className="size-3.5" />
          ) : (
            <ChevronDown aria-hidden="true" className="size-3.5" />
          )}
        </Button>
      </CollapsibleTrigger>
    ) : null
  const resetRouteAction =
    groups.length === 1 && currentGroup !== undefined && onReset && !open ? (
      <Button
        type="button"
        size="xs"
        variant="link"
        className="px-0"
        onClick={onReset}
      >
        {automaticLabel}
      </Button>
    ) : null
  const routeSummaryActions =
    viewRoutesTrigger || resetRouteAction ? (
      <>
        {viewRoutesTrigger}
        {resetRouteAction}
      </>
    ) : undefined

  const scopeDescription =
    showsSummary &&
    !routeScope &&
    currentOffer &&
    currentOffer.scope.kind !== "source" &&
    formatScopeDescription(currentOffer.scope, t, language)
  const summary = showsSummary && (
    <>
      {routeScope ? (
        <ModelRouteQuoteSummary
          offer={routeScope}
          summary={currentPrice}
          fallbackPricing={fallbackPricing}
          rows={routeQuickSwitchRows}
          onSelect={onSelect}
          actions={routeSummaryActions}
          t={t}
          language={language}
          rateLabels={rateLabels}
          unitLabels={unitLabels}
          exchangeRate={exchangeRate}
          priceDisplay={priceDisplay}
          isStartingTier={isStartingTier}
          isLowestPrice={isLowestPrice}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            {currentGroup !== undefined && (
              <span className="text-muted-foreground">
                {t(
                  currentOffer?.scope.kind === "key-bound"
                    ? "groupQuotes.currentKeyGroup"
                    : "groupQuotes.current",
                  {
                    group:
                      currentOffer && currentOffer.scope.kind !== "source"
                        ? currentOffer.scope.label
                        : currentGroup,
                  },
                )}
              </span>
            )}
            {viewRoutesTrigger}
            {resetRouteAction}
          </div>
          {scopeDescription && (
            <p className="text-xs text-muted-foreground">{scopeDescription}</p>
          )}
        </>
      )}
    </>
  )
  const routeLabel = routeScope?.label ?? currentGroup
  const offerLists = sections.map(
    ({ key, quoteUnit, rateUnit, rows, bestOffer }) => {
      const heading = quoteUnit
        ? pricingQuoteUnitLabel(t, quoteUnit)
        : rateUnit === PRICE_RATE_UNITS.TOKEN
          ? t("scenario.perMillionTokens")
          : rateUnit
            ? unitLabels[rateUnit]
            : ""
      return (
        <div key={key}>
          <ul
            aria-label={heading || viewLabel}
            className={selectedRouteDetails ? undefined : "divide-y"}
          >
            {rows.map((row) =>
              row.offer.scope.kind === "source" ? null : (
                <ModelGroupQuoteRow
                  key={row.offer.scope.id}
                  row={row}
                  currentGroup={currentGroup}
                  onSelect={onSelect}
                  selectedRouteDetails={selectedRouteDetails}
                  isBestOffer={row.offer === bestOffer}
                  priceDisplay={priceDisplay}
                  exchangeRate={exchangeRate}
                  t={t}
                  language={language}
                  rateLabels={rateLabels}
                  unitLabels={unitLabels}
                />
              ),
            )}
          </ul>
        </div>
      )
    },
  )
  const rows = showsRows && (
    <>
      {showRouteList &&
        (selectedRouteDetails ? (
          <ModelDetailBand
            title={t("groupQuotes.compareRoutes")}
            actions={
              routeLabel &&
              (onSelect || onReset) && (
                <div
                  className={cn(
                    "inline-flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-density-1",
                    onReset &&
                      "rounded-xl border border-warning-border bg-warning-soft py-0.5 ps-2 pe-1 text-warning-text",
                  )}
                >
                  <span
                    className={cn(
                      "wrap-anywhere",
                      !onReset &&
                        "rounded-full bg-success-soft px-2 py-0.5 text-success-text",
                    )}
                  >
                    {t(
                      onReset
                        ? "groupQuotes.lockedRoute"
                        : "groupQuotes.autoRoute",
                      { group: routeLabel },
                    )}
                  </span>
                  {onReset && (
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      className="min-h-0 rounded-full bg-card text-link shadow-xs hover:bg-primary-soft"
                      onClick={onReset}
                    >
                      {t("groupQuotes.restoreAuto")}
                    </Button>
                  )}
                </div>
              )
            }
          >
            {offerLists}
          </ModelDetailBand>
        ) : (
          <>
            {onReset && (
              <Button
                type="button"
                size="xs"
                variant="link"
                className="px-0"
                onClick={onReset}
              >
                {automaticLabel}
              </Button>
            )}
            {offerLists}
          </>
        ))}
      {!!route?.schedule.length && route.source && (
        <ModelDetailBand
          title={
            <>
              {t("scenario.conditional")} · {routeLabel}
            </>
          }
          divided
        >
          <ModelPricingSchedule
            routeMatrix
            schedule={route.schedule}
            source={{
              ...route.source,
              url: undefined,
            }}
            priceDisplay={priceDisplay}
            exchangeRate={exchangeRate}
          />
        </ModelDetailBand>
      )}
      {route?.breakdown && (
        <ModelRouteBreakdown
          quote={route.breakdown}
          routeLabel={routeLabel}
          priceDisplay={priceDisplay}
          exchangeRate={exchangeRate}
        />
      )}
      {pricingSourceUrl && (
        <div className="not-first:border-t not-first:border-border-subtle not-first:pt-density-2">
          <ModelPricingSource url={pricingSourceUrl} />
        </div>
      )}
    </>
  )

  if (part === QUOTE_PARTS.ROWS) {
    return open ? <div className="space-y-density-3">{rows}</div> : null
  }
  if (part === QUOTE_PARTS.SUMMARY) {
    return <div className="@container space-y-density-2">{summary}</div>
  }

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="@container space-y-density-2"
    >
      {summary}
      <CollapsibleContent
        className={cn(
          "space-y-density-3 pt-density-2",
          (kind === "reference" || expanded === undefined) && "border-t",
        )}
      >
        {rows}
      </CollapsibleContent>
    </Collapsible>
  )
}

/** Shows the reference schedule, comparable quote, or published rates for one group. */
function ModelGroupQuoteRow({
  row: {
    offer,
    price,
    schedule,
    rates,
    hasConditions,
    scheduleInCalculation,
    publishedPriceText,
    publishedUnitPrices,
    amount,
  },
  currentGroup,
  onSelect,
  selectedRouteDetails,
  isBestOffer,
  priceDisplay = {},
  exchangeRate,
  t,
  language,
  rateLabels,
  unitLabels,
}: {
  row: ProjectedQuoteRow
  currentGroup?: string
  onSelect?: (group: string) => void
  selectedRouteDetails: boolean
  isBestOffer: boolean
  priceDisplay?: PriceDisplay
  exchangeRate?: number
  t: TFunction<"modelList">
  language: string
  rateLabels: ReturnType<typeof pricingRateItemLabels>
  unitLabels: ReturnType<typeof compactPricingRateUnitLabels>
}) {
  if (offer.scope.kind === "source") return null
  const quote = price?.quote
  const publishedPricing = price?.publishedPricing
  const { id: group, label: name } = offer.scope
  const projectedQuote =
    quote && amount !== null
      ? formatProjectedPrice(
          t,
          projectQuote(quote, amount, priceDisplay, exchangeRate),
          selectedRouteDetails ? formatPriceCompact : formatPriceTrimmed,
        )
      : undefined
  const description =
    offer.scope.kind === "route" &&
    !(selectedRouteDetails && group === currentGroup) &&
    formatScopeDescription(offer.scope, t, language)
  return (
    <li
      aria-current={group === currentGroup || undefined}
      className={cn(
        modelQuoteRow,
        "text-sm",
        selectedRouteDetails &&
          quote &&
          "[@container(min-width:34rem)]:grid-cols-[minmax(0,1fr)_fit-content(45%)]",
        selectedRouteDetails &&
          "relative isolate items-center rounded-md text-xs before:absolute before:-inset-x-2 before:inset-y-0 before:-z-10 before:rounded-lg aria-current:before:bg-primary-soft",
        selectedRouteDetails &&
          onSelect &&
          "hover:not-aria-current:before:bg-surface-subtle",
      )}
    >
      <div className="min-w-0 wrap-anywhere">
        <span>
          {onSelect ? (
            <button
              type="button"
              className={cn(
                "cursor-pointer text-start text-link underline-offset-2 hover:underline aria-pressed:font-medium aria-pressed:text-foreground",
                selectedRouteDetails &&
                  "inline-flex max-w-full items-center gap-2 font-semibold text-foreground after:absolute after:-inset-x-2 after:inset-y-0 hover:text-link hover:no-underline aria-pressed:font-semibold",
              )}
              aria-pressed={group === currentGroup}
              aria-label={t("groupQuotes.select", {
                group: name,
              })}
              onClick={() => {
                if (selectedRouteDetails || group !== currentGroup)
                  onSelect(group)
              }}
            >
              {selectedRouteDetails && (
                <span
                  aria-hidden="true"
                  className={cn(
                    "grid size-3.5 shrink-0 place-items-center rounded-full border border-border-strong bg-card",
                    group === currentGroup &&
                      "border-primary after:size-1.5 after:rounded-full after:bg-primary",
                  )}
                />
              )}
              {name}
            </button>
          ) : (
            <span className="font-medium">{name}</span>
          )}
          {offer.multiplier !== undefined && (
            <span className="ms-1 text-xs text-muted-foreground">
              {offer.multiplier}×
            </span>
          )}
        </span>
        {description && (
          <p className="mt-density-1 text-xs text-muted-foreground">
            {description}
          </p>
        )}
      </div>
      <div className="min-w-0">
        {offer.scope.kind === "reference" ? (
          <div className="min-w-0 space-y-density-1 text-xs">
            {publishedPricing && schedule.length > 0 ? (
              <ModelPricingSchedule
                schedule={schedule}
                source={publishedPricing.source}
                priceDisplay={priceDisplay}
                exchangeRate={exchangeRate}
              />
            ) : publishedPriceText || !publishedUnitPrices?.length ? (
              <p className="whitespace-pre-line text-muted-foreground">
                {publishedPriceText || t("groupQuotes.unpublished")}
              </p>
            ) : null}
            {!!publishedUnitPrices?.length && (
              <ModelPublishedUnitPrices
                prices={publishedUnitPrices}
                isAvailableForUser
                priceDisplay={priceDisplay}
                exchangeRate={exchangeRate}
              />
            )}
            {publishedPricing?.source.rulesUnavailable &&
              (schedule.length > 0 || !!publishedUnitPrices?.length) && (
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
                selectedRouteDetails && "items-end text-right",
              )}
            >
              <span
                className={cn(
                  "tabular-nums",
                  selectedRouteDetails && "font-semibold",
                )}
              >
                {projectedQuote?.value ?? t("scenario.noComparisonPrice")}
                {selectedRouteDetails &&
                  projectedQuote &&
                  ` / ${pricingQuoteUnitLabel(t, quote.unit)}`}
                {isBestOffer && (
                  <span
                    className={cn(
                      "ms-2 text-xs text-muted-foreground",
                      selectedRouteDetails &&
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
            {!selectedRouteDetails &&
              publishedPricing &&
              hasConditions &&
              !scheduleInCalculation && (
                <ModelPricingSchedule
                  schedule={schedule}
                  source={publishedPricing.source}
                  groupRateBasis={publishedPricing.groupRateBasis}
                  priceDisplay={priceDisplay}
                  exchangeRate={exchangeRate}
                />
              )}
          </div>
        ) : !selectedRouteDetails && publishedPricing && hasConditions ? (
          <div className="min-w-0 space-y-density-2 text-xs">
            <ModelPricingSchedule
              schedule={schedule}
              source={publishedPricing.source}
              groupRateBasis={publishedPricing.groupRateBasis}
              priceDisplay={priceDisplay}
              exchangeRate={exchangeRate}
            />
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
                  <ModelRate
                    key={meter}
                    label={rateLabels[meter]}
                    tone={getPriceRateTextClass(meter)}
                  >
                    <span className="block">
                      {text}
                      {suffix}
                    </span>
                    {secondary && (
                      <span className="block font-normal text-muted-foreground">
                        {secondary}
                        {suffix}
                      </span>
                    )}
                  </ModelRate>
                )
              })}
            </ModelRateGrid>
            {((!selectedRouteDetails && hasConditions) ||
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
    </li>
  )
}

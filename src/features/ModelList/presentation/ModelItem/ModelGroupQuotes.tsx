import { ChevronDown, ChevronUp } from "lucide-react"
import { useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { Button } from "~/components/ui"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "~/components/ui/collapsible"
import {
  distinctModelOptions,
  resolveGroupDisplayName,
} from "~/features/ModelList/groups/groupLabels"
import type { AccountRouteMode } from "~/features/ModelList/groups/groupSelectionScopes"
import { ModelPricingSchedule } from "~/features/ModelList/presentation/ModelItem/ModelPricingSchedule"
import type { ModelOfferPrice } from "~/features/ModelList/presentation/modelListItems"
import {
  compactPricingRateUnitLabels,
  pricingQuoteUnitLabel,
  pricingRateItemLabels,
} from "~/features/ModelList/pricing/pricingScenarioOptions"
import { cn } from "~/lib/utils"
import type { PublishedModelOffer } from "~/services/modelList/pricingModel"
import {
  MODEL_OFFER_SCOPE_KINDS as OFFER_SCOPE,
  PRICE_RATE_UNITS,
} from "~/services/modelPricing/pricingConstants"

import {
  projectQuoteSections,
  type ProjectedQuoteRow,
  type projectModelCard,
  type projectOfferPrice,
} from "../modelCardProjection"
import type { PriceDisplay } from "../priceDisplay"
import { usePricePreview } from "../PricePreview"
import { ModelDetailBand, ModelPricingSource } from "./ModelDetailBand"
import { QUICK_SWITCH_LIMIT, type DirectoryMode } from "./modelDirectory"
import { ModelGroupQuoteRow } from "./ModelGroupQuoteRow"
import { formatScopeDescription } from "./modelQuoteFormatting"
import {
  ModelGroupChips,
  ModelQuoteSelection,
  type OptimalGroup,
} from "./ModelQuoteSelection"
import { ModelRouteBreakdown } from "./ModelRouteBreakdown"
import {
  compareRoutes,
  previewRouteRows,
  switchableScope,
  switchRows,
} from "./modelRouteComparison"
import { ModelRouteQuoteSummary } from "./ModelRouteQuoteSummary"

export const QUOTE_PARTS = { SUMMARY: "summary", ROWS: "rows" } as const

/** Use the original group ID for repeated names in both shortcuts and details. */
function distinguishGroupRows(
  rows: ProjectedQuoteRow[],
  groups: string[],
  displayNames?: Readonly<Record<string, string>>,
) {
  const visible = new Map<string, string>()
  for (const {
    offer: { scope },
  } of rows) {
    if (scope.kind === OFFER_SCOPE.GROUP) visible.set(scope.id, scope.label)
  }
  if (!visible.size) return rows
  // Reserve the entire catalogue of eligible names without evaluating hidden prices.
  const options = groups.map((value) => {
    const label =
      visible.get(value) ?? resolveGroupDisplayName(value, displayNames)
    return { value, label, alias: label }
  })
  const labels = new Map(
    distinctModelOptions(options).map(({ value, label }) => [value, label]),
  )
  return rows.map((row) => {
    const { scope } = row.offer
    if (scope.kind !== OFFER_SCOPE.GROUP) return row
    const label = labels.get(scope.id)
    if (label === undefined || scope.label === label) return row
    return { ...row, offer: { ...row.offer, scope: { ...scope, label } } }
  })
}

/** Shows the quote behind a model card and lets users compare its available groups. */
export function ModelGroupQuotes({
  groups,
  groupDisplayNames,
  publishedOffers,
  kind,
  currentGroup,
  currentOffer,
  currentPrice,
  preview: pricePreview,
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
  previewReference = false,
  hasRouteOffer = false,
  routeMode,
  optimalGroup,
  candidateOnly = false,
  isStartingTier = false,
  isLowestPrice,
  selectedRouteDetails = false,
  showRouteList = true,
  route,
  part,
}: {
  groups: string[]
  groupDisplayNames?: Readonly<Record<string, string>>
  publishedOffers?: readonly PublishedModelOffer[]
  kind?: typeof OFFER_SCOPE.REFERENCE
  currentGroup?: string
  currentOffer?: ModelOfferPrice["offer"]
  preview?: ReturnType<typeof projectModelCard>["sections"]["preview"]
  currentPrice?: ReturnType<typeof projectOfferPrice>
  fallbackPricing?: ReactNode
  readRows: (limit?: number) => ProjectedQuoteRow[]
  pricingSourceUrl?: string
  onSelect?: (group: string) => void
  onReset?: () => void
  priceDisplay?: PriceDisplay
  exchangeRate?: number
  expanded?: boolean
  onExpand?: () => void
  showQuickSwitch?: boolean
  previewReference?: boolean
  hasRouteOffer?: boolean
  routeMode?: AccountRouteMode
  optimalGroup?: OptimalGroup
  candidateOnly?: boolean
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
    currentOffer?.scope.kind === OFFER_SCOPE.ROUTE
      ? currentOffer.scope
      : undefined
  const isRouteScoped = hasRouteOffer || !!routeScope
  const bound = currentOffer?.scope.kind === OFFER_SCOPE.KEY_BOUND
  const currentLabel =
    currentOffer && currentOffer.scope.kind !== OFFER_SCOPE.SOURCE
      ? currentOffer.scope.label
      : currentGroup
  const viewLabel = isRouteScoped
    ? t("groupQuotes.viewRoute", { count: groups.length })
    : t("groupQuotes.view", { count: groups.length })
  const automaticLabel = isRouteScoped
    ? t("groupQuotes.automaticRoute")
    : t("groupQuotes.automatic")
  const [mode, setMode] = useState<DirectoryMode>({
    inline: null,
    panel: false,
  })
  const [groupsOpen, setGroupsOpen] = useState(false)
  const showAll = isRouteScoped ? !!mode.inline || mode.panel : groupsOpen
  const clock = usePricePreview()
  const browse = (rows: ProjectedQuoteRow[]) =>
    isRouteScoped
      ? previewRouteRows(rows, clock)
      : distinguishGroupRows(rows, groups, groupDisplayNames)
  const quickSwitchRows =
    showsSummary &&
    showQuickSwitch &&
    !bound &&
    kind !== OFFER_SCOPE.REFERENCE &&
    onSelect &&
    groups.length > 1
      ? switchRows(
          browse(readRows(showAll ? undefined : QUICK_SWITCH_LIMIT + 1)),
          clock?.preview,
        )
      : []
  const directory =
    isRouteScoped &&
    groups.length > QUICK_SWITCH_LIMIT &&
    quickSwitchRows.length > 1 &&
    onSelect
      ? { mode, setMode, groups, publishedOffers }
      : undefined
  const groupChips =
    !isRouteScoped && quickSwitchRows.length > 1
      ? compareRoutes(quickSwitchRows, currentGroup, t, rateLabels)
      : []
  const previewOnly =
    previewReference && kind === OFFER_SCOPE.REFERENCE && !open
  const detailRows =
    showsRows && showRouteList && (open || previewOnly)
      ? browse(readRows(previewOnly ? 1 : undefined))
      : []
  const sections = detailRows.length ? projectQuoteSections(detailRows) : []
  const deltas =
    part === QUOTE_PARTS.ROWS &&
    onSelect &&
    currentGroup !== undefined &&
    detailRows.length > 1
      ? new Map(
          compareRoutes(
            switchRows(detailRows, clock?.preview),
            currentGroup,
            t,
            rateLabels,
          ).map((result) => [result.row, result] as const),
        )
      : undefined
  const currentPriceSource = detailRows.find(
    ({ offer: { scope } }) =>
      scope.kind !== OFFER_SCOPE.SOURCE && scope.id === currentGroup,
  )?.price
  const currentSourceUrl =
    currentPriceSource?.quote?.source.url ??
    currentPriceSource?.publishedPricing?.source.url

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
  const resetAction = onReset && (
    <Button
      type="button"
      size="xs"
      variant="link"
      className="px-0"
      onClick={onReset}
    >
      {automaticLabel}
    </Button>
  )
  const collapsedReset =
    groups.length === 1 && currentGroup !== undefined && !open
      ? resetAction
      : null
  const routeSummaryActions =
    viewRoutesTrigger || collapsedReset ? (
      <>
        {viewRoutesTrigger}
        {collapsedReset}
      </>
    ) : undefined

  const scopeDescription =
    showsSummary &&
    !routeScope &&
    currentOffer &&
    currentOffer.scope.kind !== OFFER_SCOPE.SOURCE &&
    formatScopeDescription(currentOffer.scope, t, language)
  const summary = showsSummary && (
    <>
      {routeScope || (isRouteScoped && quickSwitchRows.length > 1) ? (
        <ModelRouteQuoteSummary
          offer={
            routeScope ??
            quickSwitchRows.find(({ scope }) => scope.id === currentGroup)
              ?.scope
          }
          summary={currentPrice}
          separateRates={!!pricePreview}
          fallbackPricing={fallbackPricing}
          rows={quickSwitchRows}
          routeMode={routeMode}
          onSelect={onSelect}
          totalRoutes={groups.length}
          directory={directory}
          actions={routeScope && routeSummaryActions}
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
            {groupChips.length > 0 && onSelect && (
              <ModelGroupChips
                chips={groupChips}
                total={groups.length}
                expanded={groupsOpen}
                onExpandedChange={setGroupsOpen}
                optimalGroup={optimalGroup}
                candidateOnly={candidateOnly}
                onSelect={onSelect}
              />
            )}
            {!groupChips.length && currentGroup !== undefined && (
              <span className="text-muted-foreground">
                {t(
                  bound ? "groupQuotes.currentKeyGroup" : "groupQuotes.current",
                  { group: currentLabel },
                )}
                {bound &&
                  currentOffer.multiplier !== undefined &&
                  ` (${currentOffer.multiplier}×)`}
              </span>
            )}
            {kind === OFFER_SCOPE.REFERENCE && (
              <span className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">
                {t("groupQuotes.referenceReadOnly")}
              </span>
            )}
            {viewRoutesTrigger}
            {collapsedReset}
          </div>
          {scopeDescription && (
            <p className="text-xs text-muted-foreground">{scopeDescription}</p>
          )}
        </>
      )}
    </>
  )
  const comparison =
    selectedRouteDetails || (part === QUOTE_PARTS.ROWS && groups.length > 1)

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
        <ul key={key} aria-label={heading || viewLabel}>
          {rows.map((row) =>
            row.offer.scope.kind === OFFER_SCOPE.SOURCE ? null : (
              <ModelGroupQuoteRow
                key={row.offer.scope.id}
                row={row}
                remaining={
                  row.offer.scope.id === currentGroup
                    ? pricePreview?.remaining
                    : undefined
                }
                delta={deltas?.get(row)}
                currentSourceUrl={currentSourceUrl}
                currentGroup={currentGroup}
                onSelect={switchableScope(row.offer) ? onSelect : undefined}
                comparison={comparison}
                selectedRouteDetails={selectedRouteDetails}
                isBestOffer={row.offer === bestOffer}
                priceDisplay={priceDisplay}
                exchangeRate={exchangeRate}
                rateLabels={rateLabels}
                unitLabels={unitLabels}
              />
            ),
          )}
        </ul>
      )
    },
  )
  const rows = showsRows && (
    <>
      {showRouteList &&
        (bound ? (
          <ModelDetailBand
            title={t("groupQuotes.boundRates")}
            actions={
              <span className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">
                {t("groupQuotes.boundReadOnly")}
              </span>
            }
          >
            {offerLists}
          </ModelDetailBand>
        ) : comparison ? (
          <ModelDetailBand
            title={
              isRouteScoped || selectedRouteDetails
                ? t("groupQuotes.compareRoutes")
                : t("groupQuotes.compareGroups")
            }
            actions={
              currentLabel &&
              (onSelect || onReset) && (
                <ModelQuoteSelection
                  pinnedRoute={routeMode?.locked && !!onReset}
                  label={currentLabel}
                  candidateOnly={candidateOnly}
                  onReset={onReset}
                />
              )
            }
          >
            {offerLists}
          </ModelDetailBand>
        ) : (
          <>
            {resetAction}
            {offerLists}
          </>
        ))}
      {!!route?.schedule.length && route.source && (
        <ModelDetailBand
          title={
            <>
              {t("scenario.conditional")} · {currentLabel}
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
          routeLabel={currentLabel}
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
      {previewOnly && offerLists}
      <CollapsibleContent
        className={cn(
          "space-y-density-3 pt-density-2",
          (kind === OFFER_SCOPE.REFERENCE || expanded === undefined) &&
            "border-t",
        )}
      >
        {rows}
      </CollapsibleContent>
    </Collapsible>
  )
}

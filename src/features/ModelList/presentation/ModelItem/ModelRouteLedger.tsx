import type { TFunction } from "i18next"
import { ArrowDownUp, Info } from "lucide-react"
import { startTransition, useId, type ReactNode } from "react"

import { HoverPopover } from "~/components/ui/HoverPopover"
import { cn } from "~/lib/utils"
import type { PriceMeter } from "~/services/modelPricing/pricingPlan"

import { getScopePresentation } from "./modelQuoteFormatting"
import {
  ModelRouteFacts,
  QuoteSelectionIndicator,
  RouteRateDelta,
} from "./ModelQuoteLayout"
import {
  ROUTE_PRICE_TONES,
  type ROUTE_QUOTE_KEY,
  type RouteComparison,
} from "./modelRouteComparison"

const PREVIEW_DELAY_MS = 150

export type LedgerRow = RouteComparison & {
  entries: {
    key: PriceMeter | typeof ROUTE_QUOTE_KEY
    label?: string
    value: string
    className: string
  }[]
}

/** Keep each route in its original row, including the current selection. */
export function ModelRouteLedger({
  routes,
  totalRoutes,
  currentLabel,
  onSelect,
  actions,
  t,
  language,
}: {
  routes: LedgerRow[]
  totalRoutes: number
  currentLabel?: string
  onSelect: (id: string) => void
  actions?: ReactNode
  t: TFunction<"modelList">
  language: string
}) {
  const ledgerId = useId()
  return (
    <div className="@container min-w-0 text-xs @min-[720px]:ps-6">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-density-1 text-muted-foreground">
        <span>
          {t("modelList:groupQuotes.allRoutes")} ({totalRoutes})
        </span>
        {currentLabel !== undefined && (
          <span className="truncate">
            {t("modelList:groupQuotes.relativeToRoute", {
              group: currentLabel,
            })}
          </span>
        )}
        {actions}
      </div>
      <div className="divide-y divide-border-subtle border-t border-border-subtle">
        {routes.map((route, index) => {
          const { scope, selected } = route
          const { description, facts } = getScopePresentation(
            scope,
            t,
            language,
          )
          const factsId =
            description || facts.length || route.row.usesBaseRates
              ? ledgerId + index
              : undefined
          return (
            <div
              key={scope.id}
              role="group"
              aria-label={scope.label}
              className={cn(
                "relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 rounded-md px-2 py-density-1 @min-[620px]:grid-cols-[minmax(8rem,28%)_minmax(0,1fr)_auto]",
                selected
                  ? "bg-primary-soft"
                  : "has-[button[aria-pressed]:hover]:bg-surface-subtle",
              )}
            >
              <button
                type="button"
                aria-pressed={selected}
                aria-describedby={factsId}
                onClick={() => {
                  if (!selected) onSelect(scope.id)
                }}
                className="flex min-w-0 cursor-pointer items-center gap-2 text-start font-semibold after:absolute after:inset-0 after:rounded-md focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring"
              >
                <QuoteSelectionIndicator selected={selected} />
                <span className="wrap-anywhere" title={scope.label}>
                  {scope.label}
                </span>
              </button>
              {factsId && (
                <span
                  id={factsId}
                  className="col-span-full row-start-2 flex min-w-0 flex-wrap items-center gap-1 ps-5.5 pb-density-1 wrap-anywhere text-muted-foreground @min-[620px]:col-span-1 @min-[620px]:col-start-2 @min-[620px]:row-start-1 @min-[620px]:p-0"
                >
                  {route.row.usesBaseRates && (
                    <span>{t("modelList:scenario.baseRates")}</span>
                  )}
                  {description && <span>{description}</span>}
                  <ModelRouteFacts facts={facts} />
                </span>
              )}
              <span className="col-start-2 row-start-1 flex min-h-8 w-40 max-w-[55cqw] flex-wrap items-center justify-end gap-x-1 text-end wrap-anywhere tabular-nums @max-[410px]:min-h-12 @max-[410px]:w-36 @max-[410px]:flex-col @max-[410px]:items-end @max-[410px]:justify-center @min-[620px]:col-start-3">
                {route.lowest && (
                  <span className="text-success-text">
                    {route.completeRatesOnly
                      ? t("modelList:groupQuotes.lowestComplete")
                      : t("modelList:groupQuotes.lowest")}
                  </span>
                )}
                {selected ? (
                  <>
                    {route.status && <span>{route.status}</span>}
                    <span className="px-1.5 font-medium text-link">
                      {route.text}
                    </span>
                  </>
                ) : (
                  <RouteComparisonBadge
                    route={route}
                    currentLabel={currentLabel}
                    t={t}
                  />
                )}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** Keep preview and pin actions independent of the row's selection button. */
export function RouteComparisonBadge({
  route,
  currentLabel,
  t,
}: {
  route: LedgerRow
  currentLabel?: string
  t: TFunction<"modelList">
}) {
  const { scope, entries, text, tone } = route
  const rangeBreak = text.indexOf("~") + 1
  const Icon = route.mixed ? ArrowDownUp : Info
  const label = [
    t("modelList:groupQuotes.compareRoutes"),
    scope.label,
    text,
  ].join(" · ")
  return (
    <HoverPopover
      openDelayMs={PREVIEW_DELAY_MS}
      align="end"
      contentAriaLabel={label}
      contentClassName="w-80 max-w-[calc(100vw-2rem)] max-h-(--radix-popover-content-available-height) space-y-2 overflow-y-auto p-3 text-xs wrap-anywhere"
      renderTrigger={(props) => (
        <button
          {...props}
          // Mount after focusin bubbles so Radix does not dismiss the new
          // popover as an outside focus on its own anchor.
          onFocus={() => startTransition(props.onFocus)}
          type="button"
          aria-label={label}
          className="relative flex min-h-8 min-w-8 cursor-pointer items-center justify-end rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 font-medium",
              tone === ROUTE_PRICE_TONES.UP &&
                "bg-warning-soft text-warning-text",
              tone === ROUTE_PRICE_TONES.DOWN &&
                "bg-success-soft text-success-text",
            )}
          >
            {rangeBreak ? (
              <span className="wrap-normal">
                {text.slice(0, rangeBreak)}
                <wbr />
                {text.slice(rangeBreak)}
              </span>
            ) : (
              text
            )}
            <Icon aria-hidden="true" className="size-3 shrink-0" />
          </span>
        </button>
      )}
    >
      <p className="font-semibold">
        {scope.label}{" "}
        {currentLabel &&
          t("modelList:groupQuotes.relativeToRoute", { group: currentLabel })}
      </p>
      {route.mixed && (
        <p className="text-warning-text">
          {t("modelList:groupQuotes.mixedRates")}
        </p>
      )}
      {entries.length > 0 && (
        <dl className="grid grid-cols-[minmax(0,1fr)_fit-content(45%)_fit-content(30%)] gap-x-2 gap-y-1 border-t border-border-subtle pt-2 tabular-nums">
          {entries.map(({ key, label, value, className }) => (
            <div key={key} className="contents">
              <dt className="text-muted-foreground">
                {label ?? t("modelList:scenario.calculationAmount")}
              </dt>
              <dd className={cn("text-end", className)}>{value}</dd>
              <dd className="text-end">
                <RouteRateDelta delta={route.deltas.get(key)} />
              </dd>
            </div>
          ))}
        </dl>
      )}
      <div className="space-y-1 text-muted-foreground empty:hidden">
        {route.status && (
          <p>
            {route.conditional
              ? t("modelList:groupQuotes.routeConditional")
              : t("modelList:groupQuotes.routeNoQuote")}
          </p>
        )}
        {route.zeroBaseline && <p>{t("modelList:groupQuotes.zeroBaseline")}</p>}
        {route.unmatchedReason && <p>{route.unmatchedReason}</p>}
        {route.omittedRates.length > 0 && (
          <p>
            {t("modelList:groupQuotes.omittedRates", {
              meters: route.omittedRates.join(" · "),
            })}
          </p>
        )}
        {route.lowest && entries.length > 1 && (
          <p>
            {t("modelList:groupQuotes.lowestMeter", {
              meter: entries[0]?.label,
            })}
          </p>
        )}
      </div>
    </HoverPopover>
  )
}

import { useTranslation } from "react-i18next"

import type { AccountRouteMode } from "~/features/ModelList/groups/groupSelectionScopes"
import { cn } from "~/lib/utils"
import { PRICING_METERS } from "~/services/modelPricing/pricingConstants"

import type { DirectoryRow } from "./modelDirectory"
import { getScopePresentation } from "./modelQuoteFormatting"
import { ModelRouteFacts, QuoteSelectionIndicator } from "./ModelQuoteLayout"
import { RoutePin } from "./ModelQuoteSelection"
import { RouteComparisonBadge, RouteRanking } from "./ModelRouteLedger"
import { RouteMeterMatrix, type getMeterMatrix } from "./RouteMeterMatrix"

export type DirectoryRowsProps = {
  routes: DirectoryRow[]
  onSelect: (id: string) => void
  current?: DirectoryRow
  routeMode?: AccountRouteMode
  matrix?: ReturnType<typeof getMeterMatrix>
}

const COMPACT_ID = { threshold: 24, prefix: 12, suffix: 6 } as const
const meters = [
  PRICING_METERS.INPUT,
  PRICING_METERS.OUTPUT,
  PRICING_METERS.CACHE_READ,
]

/** Keep prices, metrics and deltas aligned without assuming every offer is priced by token. */
export function DirectoryRows({
  routes,
  onSelect,
  peek,
  results = routes,
  current,
  routeMode,
  matrix,
}: DirectoryRowsProps & { peek?: boolean; results?: DirectoryRow[] }) {
  const { t, i18n } = useTranslation("modelList")
  const entries = routes.flatMap((row) => row.entries)
  const columns = meters.filter((key) =>
    entries.some((entry) => entry.key === key),
  )
  const layout = cn(
    "grid items-center gap-x-1 px-1 @min-[500px]/directory:gap-x-2 @min-[500px]/directory:px-1.5",
    "grid-cols-[minmax(0,1fr)_auto]",
    matrix
      ? "@min-[800px]/directory:grid-cols-[minmax(0,1fr)_15rem_4.5rem_4.5rem_6.5rem_10rem]"
      : "@min-[800px]/directory:grid-cols-[minmax(0,1fr)_19rem_4.5rem_4.5rem_10rem]",
  )
  const prices = cn(
    "gap-x-1 text-end",
    columns.length === 3
      ? "grid-cols-3"
      : columns.length === 2
        ? "grid-cols-2"
        : "grid-cols-1",
  )
  return (
    <div className="divide-y divide-border-subtle">
      {!peek && routes.length > 0 && (
        <div
          aria-hidden
          className={cn(
            layout,
            "sticky top-0 z-10 hidden min-h-7 bg-card text-end text-muted-foreground @min-[800px]/directory:grid",
          )}
        >
          <span className="text-start">{t("groupQuotes.routeLabel")}</span>
          <div className={cn("grid", prices)}>
            {columns.map((key) => (
              <span key={key}>
                {entries.find((entry) => entry.key === key)?.label}
              </span>
            ))}
          </div>
          <span title={t("displayFacts.medianTtft")}>
            {t("directory.latency")}
          </span>
          <span title={t("displayFacts.cacheHitRate")}>
            {t("directory.hit")}
          </span>
          {matrix && <span />}
          <span>{t("directory.delta")}</span>
        </div>
      )}
      {results.map((route) => {
        const { scope, selected, row, entries, latency, hit, otherDetails } =
          route
        const { description, facts } = getScopePresentation(
          { description: scope.description, details: otherDetails },
          t,
          i18n.resolvedLanguage ?? i18n.language,
        )
        const name =
          scope.id === scope.label && scope.id.length > COMPACT_ID.threshold
            ? scope.id.slice(0, COMPACT_ID.prefix) +
              "…" +
              scope.id.slice(-COMPACT_ID.suffix)
            : scope.label
        const cells = columns.map((key) =>
          entries.find((entry) => entry.key === key),
        )
        const hasTokens = cells.some(Boolean)
        return (
          <div
            key={scope.id}
            role="group"
            aria-label={scope.label}
            className={cn(
              layout,
              "relative min-h-10 rounded-md py-1",
              selected ? "bg-primary-soft" : "hover:bg-surface-subtle",
            )}
          >
            <div className="flex min-w-0 flex-wrap items-center gap-x-1 @min-[800px]/directory:contents">
              <button
                type="button"
                aria-pressed={peek ? undefined : selected}
                title={scope.label + " · " + scope.id}
                onClick={() => {
                  if (!selected) onSelect(scope.id)
                }}
                className="flex max-w-full min-w-0 cursor-pointer items-center gap-1.5 text-start font-semibold after:absolute after:inset-0 after:rounded-md focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring"
              >
                <QuoteSelectionIndicator selected={selected} />
                <span className="truncate">{name}</span>
              </button>
              <div className="ms-auto flex items-center gap-1 text-muted-foreground tabular-nums @min-[800px]/directory:contents">
                <span
                  className="text-end @min-[800px]/directory:col-start-3"
                  title={t("displayFacts.medianTtft")}
                >
                  <span className="sr-only">
                    {t("displayFacts.medianTtft")}{" "}
                  </span>
                  {latency ?? "—"}
                </span>
                <span aria-hidden className="@min-[800px]/directory:hidden">
                  /
                </span>
                <span
                  className="text-end @min-[800px]/directory:col-start-4"
                  title={t("displayFacts.cacheHitRate")}
                >
                  <span className="sr-only">
                    {t("displayFacts.cacheHitRate")}{" "}
                  </span>
                  {hit ?? "—"}
                </span>
              </div>
            </div>
            <div className="col-span-full row-start-2 flex min-w-0 flex-wrap items-center gap-x-2 text-muted-foreground tabular-nums @min-[800px]/directory:contents">
              <div
                className={cn(
                  "contents @min-[800px]/directory:col-start-2 @min-[800px]/directory:row-start-1 @min-[800px]/directory:block",
                  hasTokens && "@min-[800px]/directory:grid",
                  hasTokens && prices,
                )}
              >
                {(hasTokens ? cells : entries.slice(0, meters.length)).map(
                  (entry, i) =>
                    entry ? (
                      <span key={entry.key} className="wrap-anywhere">
                        <span
                          className={cn(
                            hasTokens && "@min-[800px]/directory:sr-only",
                          )}
                        >
                          {entry.label}{" "}
                        </span>
                        <span className={entry.className}>{entry.value}</span>
                      </span>
                    ) : (
                      <span
                        key={columns[i]}
                        className="hidden @min-[800px]/directory:inline"
                      >
                        —
                      </span>
                    ),
                )}
              </div>
              {matrix && (
                <RouteMeterMatrix
                  matrix={matrix}
                  id={scope.id}
                  entries={route.comparable ? entries : []}
                  t={t}
                  className="ms-auto flex items-center gap-0.5 @min-[800px]/directory:col-start-5 @min-[800px]/directory:row-start-1"
                />
              )}
            </div>
            <div className="col-start-[-2] row-start-1 flex max-w-[51cqw] flex-wrap items-center justify-end gap-x-1 text-end wrap-anywhere tabular-nums">
              <RouteRanking
                matrix={matrix}
                route={route}
                routeMode={routeMode}
                t={t}
              />
              {selected && routeMode?.browsing && routeMode.locked && (
                <RoutePin />
              )}
              {selected || peek ? (
                <span title={route.title} className="font-medium text-link">
                  {selected && route.status} {route.text}
                </span>
              ) : (
                <RouteComparisonBadge
                  route={route}
                  currentLabel={current?.scope.label}
                  t={t}
                />
              )}
            </div>
            {(description || facts.length > 0 || row.usesBaseRates) && (
              <div className="col-span-full flex flex-wrap items-center gap-1 wrap-anywhere text-muted-foreground">
                {row.usesBaseRates && t("scenario.baseRates")}
                {description}
                <ModelRouteFacts facts={facts} />
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

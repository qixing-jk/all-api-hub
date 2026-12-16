import type { TFunction } from "i18next"
import type { ReactNode } from "react"

import { Button } from "~/components/ui"
import { cn } from "~/lib/utils"

import { getScopePresentation } from "./modelQuoteFormatting"
import { ROUTE_PRICE_TONES, type compareRoutes } from "./modelRouteComparison"

type LedgerRow = ReturnType<typeof compareRoutes>[number] & {
  headline?: string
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
        {routes.map(
          ({
            scope,
            headline,
            selected,
            status,
            lowest,
            title,
            text,
            tone,
          }) => {
            // Without a price the status gets the full column. With a base
            // rate, keep the missing quote beside the current selection.
            const statusOnly = status && !headline
            const selectedStatus = selected && headline ? status : undefined
            const { description, facts } = getScopePresentation(
              scope,
              t,
              language,
            )
            return (
              <Button
                key={scope.id}
                type="button"
                variant="ghost"
                size="xs"
                aria-pressed={selected}
                onClick={() => {
                  if (!selected) onSelect(scope.id)
                }}
                className="grid w-full grid-cols-[14px_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 rounded-md px-2 py-density-1-5 text-start font-normal aria-pressed:bg-primary-soft @min-[620px]:grid-cols-[14px_8rem_minmax(0,1fr)_auto]"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "grid size-3.5 place-items-center rounded-full border border-border-strong bg-card",
                    selected && "border-primary",
                  )}
                >
                  {selected && (
                    <span className="size-1.5 rounded-full bg-primary" />
                  )}
                </span>
                <span className="truncate font-semibold" title={scope.label}>
                  {scope.label}
                </span>
                {(description || facts.length > 0) && (
                  <span className="col-span-2 col-start-2 row-start-2 flex min-w-0 flex-wrap items-center gap-1 wrap-anywhere text-muted-foreground @min-[620px]:col-auto @min-[620px]:row-auto">
                    {description && <span>{description}</span>}
                    {facts.map((fact, index) => (
                      <span
                        key={`${fact}-${index}`}
                        className="rounded-md bg-muted/70 px-density-1-5 py-0.5 text-secondary-foreground"
                      >
                        {fact}
                      </span>
                    ))}
                  </span>
                )}
                <span
                  className={cn(
                    "col-start-3 row-start-1 flex max-w-[68cqw] items-center justify-end gap-1 tabular-nums @max-[410px]:text-end @min-[410px]:gap-2 @min-[620px]:col-start-4",
                    statusOnly &&
                      "@max-[410px]:w-36 @max-[410px]:flex-col @max-[410px]:items-end @max-[410px]:gap-0",
                    statusOnly && !selected && "@max-[410px]:py-2",
                  )}
                >
                  <span className="text-end wrap-anywhere">
                    {headline ?? (selected && status)}
                  </span>
                  <span
                    className={cn(
                      "flex min-h-9 w-24 shrink-0 items-center justify-end gap-1 @min-[410px]:min-h-0 @min-[410px]:w-36",
                      statusOnly && "@max-[410px]:min-h-0 @max-[410px]:w-full",
                      (lowest || selectedStatus) &&
                        "@max-[410px]:flex-col @max-[410px]:items-end @max-[410px]:justify-center @max-[410px]:gap-0",
                    )}
                  >
                    {lowest && (
                      <span className="text-success-text">
                        {t("modelList:groupQuotes.lowest")}
                      </span>
                    )}
                    {selectedStatus && <span>{selectedStatus}</span>}
                    <span
                      title={title}
                      className={cn(
                        "rounded-md bg-muted px-1.5 py-0.5 font-medium @max-[410px]:wrap-anywhere",
                        selected
                          ? "bg-primary-soft text-link"
                          : tone &&
                              (tone === ROUTE_PRICE_TONES.UP
                                ? "bg-warning-soft text-warning-text"
                                : "bg-success-soft text-success-text"),
                      )}
                    >
                      {text}
                    </span>
                  </span>
                </span>
              </Button>
            )
          },
        )}
      </div>
    </div>
  )
}

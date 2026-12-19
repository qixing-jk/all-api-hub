import { Children, type ReactNode } from "react"

import { cn } from "~/lib/utils"

import { NO_PRICE_DELTA, type RouteDelta } from "./modelRouteComparison"

export const BALANCED_RATE_COUNT = 6

// In Chrome 114/116 Tailwind's @property variables make font-variant-numeric fall back to normal.
export const modelRateAmount = "font-medium [font-variant-numeric:tabular-nums]"

/** Both list items and named schedule groups reserve the same label gutter. */
export const modelQuoteRow =
  "grid min-w-0 gap-x-4 gap-y-density-2 py-density-2 [@container(min-width:34rem)]:grid-cols-[11rem_minmax(0,1fr)]"

/** Flow by available width, independently of the amount, currency or provider. */
export function ModelRateGrid({
  children,
  facts = false,
}: {
  children: ReactNode
  facts?: boolean
}) {
  // Measure the space left after the optional label gutter. Six rates
  // always form complete rows, even at the card's layout breakpoints.
  const balanced = !facts && Children.count(children) === BALANCED_RATE_COUNT
  const grid = (
    <dl
      className={cn(
        "grid min-w-0 gap-x-3 gap-y-density-2 text-xs",
        facts
          ? "grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))]"
          : balanced
            ? "grid-cols-1 @min-[13.75rem]/rates:grid-cols-2 @min-[21rem]/rates:grid-cols-3 @min-[42.75rem]/rates:grid-cols-6"
            : "grid-cols-[repeat(auto-fit,minmax(min(100%,6.5rem),1fr))]",
      )}
    >
      {children}
    </dl>
  )
  return balanced ? (
    <div className="@container/rates min-w-0">{grid}</div>
  ) : (
    grid
  )
}

/** A lone rate fits beside its label. Multiple rates stack under their own headings. */
export function ModelRate({
  label,
  children,
  tone,
  note,
}: {
  label: string
  children: ReactNode
  tone?: string
  note?: ReactNode
}) {
  return (
    <div className="min-w-0 wrap-anywhere only:col-span-full only:flex only:flex-wrap only:items-baseline only:gap-x-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={cn(modelRateAmount, tone)}>{children}</dd>
      {note && <dd className="text-muted-foreground">{note}</dd>}
    </div>
  )
}

/** Keep the change beside the price it compares, including native quota rates. */
export function ModelRouteRate({
  label,
  tone,
  value,
  delta,
  secondary,
}: {
  label: string
  tone?: string
  value: ReactNode
  delta?: RouteDelta
  secondary?: string
}) {
  return (
    <ModelRate label={label} tone={tone}>
      <span className="block">{value}</span>
      {delta && <RouteRateDelta delta={delta} />}
      {secondary && (
        <span className="block font-normal text-muted-foreground">
          {secondary}
        </span>
      )}
    </ModelRate>
  )
}

/** The parent button owns the pressed state and the selection action. */
export function QuoteSelectionIndicator({ selected }: { selected: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid size-3.5 shrink-0 place-items-center rounded-full border border-border-strong bg-card",
        selected &&
          "border-primary after:size-1.5 after:rounded-full after:bg-primary",
      )}
    />
  )
}

/** Keep the same benefits and conditions in the route summary and switcher. */
export function ModelRouteFacts({
  facts,
  className,
}: {
  facts: readonly string[]
  className?: string
}) {
  return facts.map((fact, index) => (
    <span
      key={`${fact}-${index}`}
      className={cn(
        "rounded-md bg-muted/70 px-density-1-5 py-0.5 text-secondary-foreground",
        className,
      )}
    >
      {fact}
    </span>
  ))
}

/** The sign and color refer to this amount only, even for mixed routes. */
export function RouteRateDelta({ delta }: { delta?: RouteDelta }) {
  return (
    <span
      className={cn(
        "text-xs font-medium text-muted-foreground tabular-nums",
        delta && delta.value < 0 && "text-success-text",
        delta && delta.value > 0 && "text-warning-text",
      )}
    >
      {delta?.text ?? NO_PRICE_DELTA}
    </span>
  )
}

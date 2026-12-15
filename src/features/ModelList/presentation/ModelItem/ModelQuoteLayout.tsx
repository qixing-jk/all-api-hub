import type { ReactNode } from "react"

import { cn } from "~/lib/utils"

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
  return (
    <dl
      className={cn(
        "grid min-w-0 gap-x-3 gap-y-density-2 text-xs",
        facts
          ? "grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))]"
          : "grid-cols-[repeat(auto-fill,minmax(min(100%,6.5rem),1fr))] @min-[720px]/disclosure:grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))]",
      )}
    >
      {children}
    </dl>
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
      <dd className={cn("font-medium tabular-nums", tone)}>{children}</dd>
      {note && <dd className="text-muted-foreground">{note}</dd>}
    </div>
  )
}

import { ChevronDown } from "lucide-react"
import { useEffect, useId, useState, type ReactNode } from "react"

import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "~/components/ui/collapsible"

/** Keeps drafts mounted and makes validation errors visible even in a closed section. */
export function ResourceEditorSection({
  label,
  summary,
  defaultOpen = false,
  columns,
  hasErrors,
  children,
}: {
  label: string
  summary?: string
  defaultOpen?: boolean
  columns?: 2
  hasErrors: boolean
  children: ReactNode
}) {
  const [expanded, setExpanded] = useState(defaultOpen)
  const headingId = useId()
  const summaryId = useId()
  const open = expanded || hasErrors
  useEffect(() => {
    if (hasErrors) setExpanded(true)
  }, [hasErrors])
  return (
    <Collapsible
      open={open}
      onOpenChange={(nextOpen) => {
        if (nextOpen || !hasErrors) setExpanded(nextOpen)
      }}
      className="min-w-0 rounded-lg border border-border [--corner-inset:1px] corners-concentric"
    >
      <CollapsibleTrigger
        aria-label={label}
        aria-describedby={summary ? summaryId : undefined}
        className="flex w-full min-w-0 items-center gap-x-2 gap-y-density-2 rounded-[var(--corner-inner-radius)] px-3 py-density-3 text-left hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none data-[state=open]:rounded-b-none"
      >
        <ChevronDown
          aria-hidden
          className={`h-4 w-4 shrink-0 transition-transform ${open ? "" : "-rotate-90"}`}
        />
        <span id={headingId} className="min-w-0 flex-1 text-sm font-semibold">
          {label}
        </span>
        {summary && (
          <span
            id={summaryId}
            className="ml-auto max-w-[40%] truncate text-xs text-muted-foreground"
          >
            {summary}
          </span>
        )}
      </CollapsibleTrigger>
      <CollapsibleContent forceMount hidden={!open}>
        <fieldset
          aria-labelledby={headingId}
          className={
            columns === 2
              ? "grid min-w-0 grid-cols-1 gap-x-4 gap-y-density-4 border-t border-border px-3 py-density-4 sm:grid-cols-2"
              : "min-w-0 space-y-density-4 border-t border-border px-3 py-density-4"
          }
        >
          {children}
        </fieldset>
      </CollapsibleContent>
    </Collapsible>
  )
}

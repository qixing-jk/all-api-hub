import type { ReactNode } from "react"

import { cn } from "~/lib/utils"
import type { RequestOutcome } from "~/types/requestHistory"

import { Badge } from "./badge"
import { RequestStatusHistory } from "./request-status-history"

/** Shared decision context for an option; compact mode fits the selected value. */
export function SelectOptionContent({
  label,
  secondaryLabel,
  badgeLabel,
  description,
  requestHistory,
  compact = false,
}: {
  label: ReactNode
  secondaryLabel?: string
  badgeLabel?: string
  description?: string
  requestHistory?: readonly RequestOutcome[]
  compact?: boolean
}) {
  return (
    <span className="flex w-full min-w-0 flex-col gap-1">
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <span className={cn("min-w-0 break-words", !compact && "font-medium")}>
          {label}
        </span>
        {badgeLabel && (
          <Badge variant="secondary" size="sm">
            {badgeLabel}
          </Badge>
        )}
        {secondaryLabel && (
          <span className="text-xs text-muted-foreground tabular-nums">
            {secondaryLabel}
          </span>
        )}
        {!compact && requestHistory && (
          <RequestStatusHistory
            outcomes={requestHistory}
            className="ml-auto max-w-full"
          />
        )}
      </span>
      {!compact && description && (
        <span className="text-xs leading-relaxed break-words text-muted-foreground">
          {description}
        </span>
      )}
    </span>
  )
}

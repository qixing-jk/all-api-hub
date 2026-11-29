import { useTranslation } from "react-i18next"

import { cn } from "~/lib/utils"
import {
  REQUEST_HISTORY_SAMPLE_LIMIT,
  REQUEST_OUTCOMES,
  type RequestOutcome,
} from "~/types/requestHistory"

const outcomeClasses: Record<RequestOutcome, string> = {
  [REQUEST_OUTCOMES.Success]: "bg-success-indicator",
  [REQUEST_OUTCOMES.CallerError]: "bg-warning-indicator",
  [REQUEST_OUTCOMES.UpstreamError]: "bg-destructive-indicator",
  [REQUEST_OUTCOMES.Unknown]: "bg-muted-foreground/40",
}

/** A compact record of actual requests, with text equivalents for every color. */
export function RequestStatusHistory({
  outcomes,
  className,
}: {
  outcomes: readonly RequestOutcome[]
  className?: string
}) {
  const { t } = useTranslation("ui")
  const samples = outcomes.slice(-REQUEST_HISTORY_SAMPLE_LIMIT)
  const labels: Record<RequestOutcome, string> = {
    [REQUEST_OUTCOMES.Success]: t("requestHistory.success"),
    [REQUEST_OUTCOMES.CallerError]: t("requestHistory.callerError"),
    [REQUEST_OUTCOMES.UpstreamError]: t("requestHistory.upstreamError"),
    [REQUEST_OUTCOMES.Unknown]: t("requestHistory.unknown"),
  }
  if (!samples.length)
    return (
      <span className="text-xs text-muted-foreground">
        {t("requestHistory.empty")}
      </span>
    )
  const summary = t("requestHistory.summary", {
    total: samples.length,
    [REQUEST_OUTCOMES.Success]: samples.filter(
      (value) => value === REQUEST_OUTCOMES.Success,
    ).length,
    caller: samples.filter((value) => value === REQUEST_OUTCOMES.CallerError)
      .length,
    failed: samples.filter((value) => value === REQUEST_OUTCOMES.UpstreamError)
      .length,
    [REQUEST_OUTCOMES.Unknown]: samples.filter(
      (value) => value === REQUEST_OUTCOMES.Unknown,
    ).length,
  })
  return (
    <span
      role="img"
      aria-label={summary}
      title={summary}
      className={cn("inline-flex min-w-0 items-center gap-0.5", className)}
    >
      {samples.map((outcome, index) => (
        <span
          key={index}
          aria-hidden="true"
          title={`${index + 1}. ${labels[outcome]}`}
          className={cn(
            "h-3 w-1 min-w-px shrink rounded-sm",
            outcomeClasses[outcome],
          )}
        />
      ))}
    </span>
  )
}

import {
  CircleCheck,
  CircleMinus,
  CircleX,
  Clock,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react"
import { useTranslation } from "react-i18next"

import { cn } from "~/lib/utils"
import {
  CHECKIN_RESULT_STATUS,
  type CheckinResultStatus,
} from "~/types/autoCheckin"

/** Keeps known result labels and icons on the same density-aware badge layout. */
function renderResultBadge(Icon: LucideIcon, label: string, className: string) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-x-1 gap-y-density-1 rounded-full px-2 py-density-1 text-xs font-medium",
        className,
      )}
    >
      <Icon className="h-3 w-3" />
      {label}
    </span>
  )
}

export const CHECKIN_LIMIT_STATES = {
  Waiting: "waiting",
  Expired: "expired",
} as const

/** Shared result badge for execution history and adaptation reports. */
export default function ResultStatusBadge({
  status,
  label,
  limit,
}: {
  status: CheckinResultStatus
  /** Allows historical feedback to avoid presenting a success as the current command. */
  label?: string
  limit?: (typeof CHECKIN_LIMIT_STATES)[keyof typeof CHECKIN_LIMIT_STATES]
}) {
  const { t } = useTranslation("autoCheckin")
  if (limit)
    return renderResultBadge(
      Clock,
      limit === CHECKIN_LIMIT_STATES.Waiting
        ? t("common:siteWait.limited")
        : t("common:siteWait.wasLimited"),
      limit === CHECKIN_LIMIT_STATES.Waiting
        ? "bg-warning-soft text-warning-soft-foreground"
        : "bg-muted text-secondary-foreground",
    )
  switch (status) {
    case CHECKIN_RESULT_STATUS.SUCCESS:
      return renderResultBadge(
        CircleCheck,
        label ?? t("execution.status.success"),
        "bg-success-soft text-success-soft-foreground",
      )
    case CHECKIN_RESULT_STATUS.ALREADY_CHECKED:
      return renderResultBadge(
        CircleCheck,
        label ?? t("execution.status.alreadyChecked"),
        "bg-success-soft text-success-soft-foreground",
      )
    case CHECKIN_RESULT_STATUS.FAILED:
      return renderResultBadge(
        CircleX,
        label ?? t("execution.status.failed"),
        "bg-destructive-soft text-destructive-soft-foreground",
      )
    case CHECKIN_RESULT_STATUS.SKIPPED:
      return renderResultBadge(
        CircleMinus,
        label ?? t("execution.status.skipped"),
        "bg-muted text-secondary-foreground",
      )
    case CHECKIN_RESULT_STATUS.UNCERTAIN:
      return renderResultBadge(
        TriangleAlert,
        label ?? t("execution.status.uncertain"),
        "bg-warning-soft text-warning-soft-foreground",
      )
    default:
      return (
        <span className="inline-flex items-center rounded-full bg-muted px-2 py-density-1 text-xs font-medium text-secondary-foreground dark:bg-secondary">
          {label ?? status}
        </span>
      )
  }
}

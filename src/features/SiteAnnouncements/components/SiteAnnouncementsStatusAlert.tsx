import { Info, ShieldAlert } from "lucide-react"
import { useTranslation } from "react-i18next"

import { DateTime } from "~/components/DateTime"
import { cn } from "~/lib/utils"
import {
  SITE_ANNOUNCEMENT_STATUS,
  type SiteAnnouncementSiteState,
} from "~/types/siteAnnouncements"
import { TIME_DISPLAY_MODES } from "~/utils/core/timeDisplay"

interface SiteAnnouncementsStatusAlertProps {
  status: SiteAnnouncementSiteState
}

/**
 * Shows the selected site's latest announcement polling status when it is not healthy.
 */
export function SiteAnnouncementsStatusAlert({
  status,
}: SiteAnnouncementsStatusAlertProps) {
  const { t } = useTranslation("siteAnnouncements")

  if (
    status.status === SITE_ANNOUNCEMENT_STATUS.Success ||
    status.status === SITE_ANNOUNCEMENT_STATUS.Never
  ) {
    return null
  }

  const unsupported = status.status === SITE_ANNOUNCEMENT_STATUS.Unsupported
  const Icon = unsupported ? Info : ShieldAlert

  return (
    <div
      role={unsupported ? "status" : "alert"}
      className={cn(
        "mb-density-4 flex gap-x-3 gap-y-density-3 rounded-md border px-4 py-density-3 text-sm",
        unsupported
          ? "border-info-border bg-info-soft text-info-soft-foreground"
          : "border-destructive-border bg-destructive-soft text-destructive-soft-foreground",
      )}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0">
        <p className="font-medium">
          {unsupported ? t("status.unsupportedTitle") : t("status.failedTitle")}
        </p>
        <p className="mt-density-1 break-words">
          {unsupported
            ? t("status.unsupported")
            : t("status.failed", {
                error: status.lastError ?? "-",
              })}
        </p>
        <p className="mt-density-1 text-xs">
          <DateTime
            value={
              status.lastCheckedAt ? new Date(status.lastCheckedAt) : undefined
            }
            mode={TIME_DISPLAY_MODES.Relative}
            fallback="-"
          >
            {(time) => t("status.lastChecked", { time })}
          </DateTime>
        </p>
      </div>
    </div>
  )
}

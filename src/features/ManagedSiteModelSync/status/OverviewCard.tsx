import type { TFunction } from "i18next"
import { useTranslation } from "react-i18next"

import { DateTime } from "~/components/DateTime"
import { Button, Card, CardContent } from "~/components/ui"
import type { ProductAnalyticsScopedActionConfig } from "~/services/productAnalytics/actionConfig"
import { formatFullTime } from "~/utils/core/formatters"
import { TIME_DISPLAY_MODES } from "~/utils/core/timeDisplay"

interface OverviewCardProps {
  enabled: boolean
  intervalMs?: number
  nextScheduledAt?: string | number | null
  lastRunAt?: number | string | null
  onConfigureAutoSync?: () => void
  configureAutoSyncAnalyticsAction?: ProductAnalyticsScopedActionConfig
}

/**
 * Convert an interval (ms) into a short, localized cadence label (e.g. Every 2h).
 */
const formatInterval = (t: TFunction, ms?: number) => {
  if (!ms || ms <= 0) return "-"
  const minutes = Math.round(ms / 1000 / 60)
  if (minutes % 60 === 0) {
    const hours = minutes / 60
    return t("managedSiteModelSync:execution.overview.everyHours", {
      count: hours,
    })
  }
  return t("managedSiteModelSync:execution.overview.everyMinutes", {
    count: minutes,
  })
}

/**
 * Format an ISO timestamp string to a consistent UI time, returning fallback when missing/invalid.
 */
const formatIsoOrFallback = (
  iso: number | string | null | undefined,
  fallback: string,
): string => {
  if (!iso) return fallback
  try {
    const date = new Date(iso)
    if (Number.isNaN(date.getTime())) return fallback
    return formatFullTime(date)
  } catch {
    return fallback
  }
}

/**
 * Shows current scheduler state (enabled, next scheduled run) even when no execution history exists.
 */
export default function OverviewCard(props: OverviewCardProps) {
  const {
    enabled,
    intervalMs,
    nextScheduledAt,
    lastRunAt,
    onConfigureAutoSync,
    configureAutoSyncAnalyticsAction,
  } = props
  const { t } = useTranslation("managedSiteModelSync")

  return (
    <Card>
      <CardContent padding="md">
        <div className="grid grid-cols-1 gap-x-4 gap-y-density-4 md:grid-cols-3">
          <div>
            <div className="text-sm font-medium text-muted-foreground">
              {t("execution.overview.autoSync")}
            </div>
            <div className="mt-density-1 text-lg font-semibold">
              {enabled ? (
                <span className="inline-flex items-center rounded-full bg-success-soft px-2 py-0.5 text-xs font-semibold text-success-soft-foreground">
                  {t("execution.overview.enabled")}
                </span>
              ) : (
                <span className="inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-secondary-foreground dark:bg-secondary">
                  {t("execution.overview.disabled")}
                </span>
              )}
              <span className="ml-2 text-sm font-medium text-muted-foreground dark:text-secondary-foreground">
                {formatInterval(t, intervalMs)}
              </span>
            </div>
          </div>

          <div>
            <div className="text-sm font-medium text-muted-foreground">
              {t("execution.statistics.nextRun")}
            </div>
            <div className="mt-density-1 text-lg font-semibold">
              {enabled
                ? formatIsoOrFallback(
                    nextScheduledAt,
                    t("execution.statistics.notScheduled"),
                  )
                : t("execution.statistics.notScheduled")}
            </div>
          </div>

          <div>
            <div className="text-sm font-medium text-muted-foreground">
              {t("execution.overview.lastRun")}
            </div>
            <div className="mt-density-1 text-lg font-semibold">
              <DateTime
                value={lastRunAt}
                mode={TIME_DISPLAY_MODES.Relative}
                fallback={t("execution.overview.never")}
              />
            </div>
          </div>
        </div>

        {!enabled && onConfigureAutoSync ? (
          <div className="flex flex-col gap-x-3 gap-y-density-3 rounded-md border border-border bg-surface-subtle px-3 py-density-3 sm:flex-row sm:items-center sm:justify-between dark:bg-card/60">
            <p className="text-sm text-muted-foreground dark:text-secondary-foreground">
              {t("execution.overview.disabledHint")}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              analyticsAction={configureAutoSyncAnalyticsAction}
              onClick={onConfigureAutoSync}
            >
              {t("execution.overview.enableAutoSync")}
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}

import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { DateTime } from "~/components/DateTime"
import { useSiteLimitSummary } from "~/components/SiteRequestFeedback"
import { Card, CardContent, CardFooter } from "~/components/ui"
import {
  AUTO_CHECKIN_RUN_RESULT,
  CHECKIN_RESULT_STATUS,
  getAutoCheckinRunResultLabel,
  type AutoCheckinPreferences,
  type AutoCheckinRunResult,
  type AutoCheckinStatus,
} from "~/types/autoCheckin"
import { formatLocaleDateTime } from "~/utils/core/formatters"
import { TIME_DISPLAY_MODES } from "~/utils/core/timeDisplay"

interface StatusCardProps {
  status: AutoCheckinStatus
  preferences: AutoCheckinPreferences
  actions?: ReactNode
}

/**
 * Shows aggregated auto-checkin status info (last run, next schedule, results summary).
 * @param props Component props container.
 * @param props.status Status payload from auto-checkin service.
 * @param props.preferences User preferences used to interpret missing schedules (disabled vs not scheduled).
 * @param props.actions Optional controls rendered in the card footer.
 */
export default function StatusCard({
  status,
  preferences,
  actions,
}: StatusCardProps) {
  const { t } = useTranslation("autoCheckin")

  // Backward compatibility: older status payloads only store `nextScheduledAt` (single-alarm model).
  const nextDailyScheduledAt =
    status.nextDailyScheduledAt ?? status.nextScheduledAt
  const nextRetryScheduledAt = status.nextRetryScheduledAt
  // Pending retry is derived from retry state; `pendingRetry` is kept for legacy stored payloads.
  const hasPendingRetry =
    status.pendingRetry ||
    (status.retryState?.pendingAccountIds?.length ?? 0) > 0
  const isRetryEnabled = Boolean(preferences.retryStrategy?.enabled)

  /**
   * Interprets "no alarm" situations:
   * - Daily schedule: show "disabled" when global auto check-in is turned off.
   * - Retry schedule: show "retry disabled" when retry is off; show "no pending retry" when retry is on but queue is empty.
   */
  const getNextDailyText = (): string => {
    if (!preferences.globalEnabled) return t("status.disabled")
    return formatLocaleDateTime(nextDailyScheduledAt, t("status.notScheduled"))
  }

  const getNextRetryText = (): string => {
    if (!isRetryEnabled) return t("status.retryDisabled")
    if (!hasPendingRetry) return t("status.noPendingRetry")
    return formatLocaleDateTime(nextRetryScheduledAt, t("status.notScheduled"))
  }

  const getResultBadgeColor = (result?: AutoCheckinRunResult): string => {
    switch (result) {
      case AUTO_CHECKIN_RUN_RESULT.SUCCESS:
        return "bg-success-soft text-success-soft-foreground"
      case AUTO_CHECKIN_RUN_RESULT.PARTIAL:
        return "bg-warning-soft text-warning-soft-foreground"
      case AUTO_CHECKIN_RUN_RESULT.FAILED:
        return "bg-destructive-soft text-destructive-soft-foreground"
      case AUTO_CHECKIN_RUN_RESULT.SKIPPED:
        return "bg-muted text-secondary-foreground dark:bg-card"
      default:
        return "bg-muted text-secondary-foreground dark:bg-secondary"
    }
  }

  const accountResults = status.perAccount
    ? Object.values(status.perAccount)
    : []
  const deadlines = accountResults.flatMap((result) => {
    const retryAt = result.messageParams?.siteRetryAt
    return result.status === CHECKIN_RESULT_STATUS.FAILED &&
      typeof retryAt === "number" &&
      Number.isFinite(retryAt)
      ? [retryAt]
      : []
  })
  const limited = deadlines.length
  const { cooling, expired } = useSiteLimitSummary(deadlines)
  const derivedSuccess = accountResults.filter(
    (r) => r.status === CHECKIN_RESULT_STATUS.SUCCESS,
  ).length
  const derivedAlreadyChecked = accountResults.filter(
    (r) => r.status === CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
  ).length
  const derivedFailed = accountResults.filter(
    (r) => r.status === CHECKIN_RESULT_STATUS.FAILED,
  ).length
  const derivedUncertain = accountResults.filter(
    (r) => r.status === CHECKIN_RESULT_STATUS.UNCERTAIN,
  ).length
  const derivedSkipped =
    accountResults.length -
    derivedSuccess -
    derivedAlreadyChecked -
    derivedFailed -
    derivedUncertain

  const summary = status.summary ?? {
    totalEligible: accountResults.length,
    executed: accountResults.length,
    successCount: derivedSuccess,
    alreadyCheckedCount: derivedAlreadyChecked,
    failedCount: derivedFailed,
    uncertainCount: derivedUncertain,
    skippedCount: Math.max(derivedSkipped, 0),
    needsRetry: false,
  }

  const onlyLimited =
    status.lastRunResult === AUTO_CHECKIN_RUN_RESULT.FAILED &&
    limited > 0 &&
    limited === summary.failedCount &&
    !summary.uncertainCount
  const summaryItems = [
    {
      label: t("status.summary.eligible"),
      value: summary.totalEligible ?? accountResults.length,
    },
    {
      label: t("status.summary.executed"),
      value: summary.executed ?? accountResults.length,
    },
    {
      label: t("status.summary.success"),
      value:
        status.summary?.successCount == null
          ? derivedSuccess
          : Math.max(
              summary.successCount -
                (summary.alreadyCheckedCount ?? derivedAlreadyChecked),
              0,
            ),
    },
    {
      label: t("status.summary.alreadyChecked"),
      value: summary.alreadyCheckedCount ?? derivedAlreadyChecked,
    },
    {
      label: t("status.summary.failed"),
      value: Math.max(0, (summary.failedCount ?? derivedFailed) - limited),
    },
    ...(cooling
      ? [{ label: t("common:siteWait.limited"), value: cooling }]
      : []),
    ...(expired
      ? [{ label: t("common:siteWait.wasLimited"), value: expired }]
      : []),
    {
      label: t("status.summary.uncertain"),
      value: summary.uncertainCount ?? derivedUncertain,
    },
    {
      label: t("status.summary.skipped"),
      value: summary.skippedCount ?? derivedSkipped,
    },
  ]

  return (
    <Card>
      <CardContent className="space-y-density-4" padding="md">
        <div className="grid grid-cols-1 gap-x-6 gap-y-density-4 sm:grid-cols-2 xl:grid-cols-4">
          <div>
            <div className="text-sm font-medium text-muted-foreground">
              {t("status.lastRun")}
            </div>
            <div className="mt-density-1 text-base font-semibold">
              <DateTime
                value={status.lastRunAt}
                mode={TIME_DISPLAY_MODES.Relative}
                fallback={t("status.notScheduled")}
              />
            </div>
          </div>

          <div>
            <div className="text-sm font-medium text-muted-foreground">
              {t("status.nextDaily")}
            </div>
            <div className="mt-density-1 text-base font-semibold">
              {getNextDailyText()}
            </div>
          </div>

          <div>
            <div className="text-sm font-medium text-muted-foreground">
              {t("status.nextRetry")}
            </div>
            <div className="mt-density-1 text-base font-semibold">
              {getNextRetryText()}
              {hasPendingRetry && isRetryEnabled && (
                <span className="ml-2 inline-flex items-center rounded-full bg-warning-soft px-2 py-0.5 text-xs font-semibold text-warning-soft-foreground">
                  {t("status.pendingRetry")}
                </span>
              )}
            </div>
          </div>

          <div>
            <div className="text-sm font-medium text-muted-foreground">
              {t("execution.statistics.result")}
            </div>
            <div className="mt-density-1">
              {status.lastRunResult && (
                <span
                  className={`inline-block rounded px-2 py-density-1 text-sm font-medium ${onlyLimited ? "bg-warning-soft text-warning-soft-foreground" : getResultBadgeColor(status.lastRunResult)}`}
                >
                  {onlyLimited
                    ? cooling
                      ? t("common:siteWait.limited")
                      : t("common:siteWait.wasLimited")
                    : getAutoCheckinRunResultLabel(t, status.lastRunResult)}
                </span>
              )}
              {!status.lastRunResult && (
                <span className="text-lg font-semibold text-faint-foreground">
                  -
                </span>
              )}
            </div>
          </div>
        </div>
        <div className="border-t border-border pt-density-4">
          <div className="text-sm font-medium text-muted-foreground">
            {t("status.summary.title")}
          </div>
          <div
            className={`mt-density-2 grid grid-cols-2 gap-x-6 gap-y-density-3 text-sm text-muted-foreground sm:grid-cols-3 ${cooling && expired ? "lg:grid-cols-9" : limited ? "lg:grid-cols-8" : "lg:grid-cols-7"} dark:text-secondary-foreground`}
          >
            {summaryItems.map((item) => (
              <div key={item.label} className="flex flex-col justify-between">
                <span className="text-xs text-muted-foreground">
                  {item.label}
                </span>
                <span className="text-base font-semibold text-foreground">
                  {item.value ?? "-"}
                </span>
              </div>
            ))}
          </div>
        </div>
      </CardContent>
      {actions ? (
        <CardFooter className="block px-4 py-density-3 sm:px-6" padding="none">
          {actions}
        </CardFooter>
      ) : null}
    </Card>
  )
}

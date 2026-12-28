import { useTranslation } from "react-i18next"

import { DateTime } from "~/components/DateTime"
import {
  SiteRequestFeedback,
  useSiteLimitSummary,
} from "~/components/SiteRequestFeedback"
import { Card, CardContent } from "~/components/ui"
import type { ExecutionStatistics } from "~/types/managedSiteModelSync"

interface StatisticsCardProps {
  statistics: ExecutionStatistics
  deadlines?: number[]
  hideRetry?: boolean
}

/**
 * Displays aggregate statistics for the most recent model sync execution.
 * @param props Component props containing execution statistics.
 * @returns Card with counts and timestamps.
 */
export default function StatisticsCard(props: StatisticsCardProps) {
  const { statistics, deadlines = [], hideRetry } = props
  const { latest, cooling, expired } = useSiteLimitSummary(deadlines)
  const { t } = useTranslation("managedSiteModelSync")

  return (
    <Card>
      <CardContent padding="md">
        <h4 className="mb-density-4 text-lg font-semibold text-foreground">
          {t("execution.lastExecution")}
        </h4>
        <div
          className={`grid grid-cols-2 gap-x-4 gap-y-density-4 ${cooling && expired ? "md:grid-cols-3 xl:grid-cols-7" : statistics.limitedCount ? "md:grid-cols-3 xl:grid-cols-6" : "md:grid-cols-5"}`}
        >
          <div>
            <p className="text-sm text-muted-foreground">
              {t("execution.statistics.total")}
            </p>
            <p className="text-2xl font-bold text-foreground">
              {statistics.total}
            </p>
          </div>
          <div>
            <p className="text-sm text-muted-foreground">
              {t("execution.statistics.success")}
            </p>
            <p className="text-2xl font-bold text-success-text">
              {statistics.successCount}
            </p>
          </div>
          <div>
            <p className="text-sm text-muted-foreground">
              {t("execution.statistics.failed")}
            </p>
            <p className="text-2xl font-bold text-destructive-text">
              {statistics.failureCount - (statistics.limitedCount ?? 0)}
            </p>
          </div>
          {[
            { label: t("common:siteWait.limited"), count: cooling },
            { label: t("common:siteWait.wasLimited"), count: expired },
          ].map(
            ({ label, count }) =>
              count > 0 && (
                <div key={label}>
                  <p className="text-sm text-muted-foreground">{label}</p>
                  <p className="text-2xl font-bold text-warning-text">
                    {count}
                  </p>
                </div>
              ),
          )}
          <div>
            <p className="text-sm text-muted-foreground">
              {t("execution.statistics.skipped")}
            </p>
            <p className="text-2xl font-bold text-muted-foreground">
              {statistics.skippedCount ?? 0}
            </p>
          </div>
          <div>
            <p className="text-sm text-muted-foreground">
              {t("execution.statistics.duration")}
            </p>
            <p className="text-2xl font-bold text-foreground">
              {(statistics.durationMs / 1000).toFixed(1)}s
            </p>
          </div>
        </div>
        {!hideRetry && !!latest && (
          <div className="mt-density-3">
            <SiteRequestFeedback
              retryAt={latest}
              retryMessage={t("common:siteWait.rejected")}
            />
          </div>
        )}
        <div className="mt-density-4 border-t border-border pt-density-4">
          <div className="grid grid-cols-1 gap-x-2 gap-y-density-2 text-sm md:grid-cols-2">
            <div>
              <span className="text-muted-foreground">
                {t("execution.statistics.startTime")}:{" "}
              </span>
              <span className="text-foreground">
                <DateTime value={new Date(statistics.startedAt)} />
              </span>
            </div>
            <div>
              <span className="text-muted-foreground">
                {t("execution.statistics.endTime")}:{" "}
              </span>
              <span className="text-foreground">
                <DateTime value={new Date(statistics.endedAt)} />
              </span>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

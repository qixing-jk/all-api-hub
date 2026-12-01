import { useTranslation } from "react-i18next"

import { DateTime } from "~/components/DateTime"
import { Card, CardContent } from "~/components/ui"
import type { ExecutionStatistics } from "~/types/managedSiteModelSync"

interface StatisticsCardProps {
  statistics: ExecutionStatistics
}

/**
 * Displays aggregate statistics for the most recent model sync execution.
 * @param props Component props containing execution statistics.
 * @returns Card with counts and timestamps.
 */
export default function StatisticsCard(props: StatisticsCardProps) {
  const { statistics } = props
  const { t } = useTranslation("managedSiteModelSync")

  return (
    <Card>
      <CardContent padding="md">
        <h4 className="mb-density-4 text-lg font-semibold text-foreground">
          {t("execution.lastExecution")}
        </h4>
        <div className="grid grid-cols-2 gap-x-4 gap-y-density-4 md:grid-cols-5">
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
              {statistics.failureCount}
            </p>
          </div>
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

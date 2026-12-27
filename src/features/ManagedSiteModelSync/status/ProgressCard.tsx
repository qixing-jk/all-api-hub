import { Clock, RefreshCw } from "lucide-react"
import { useTranslation } from "react-i18next"

import { SiteRequestFeedback } from "~/components/SiteRequestFeedback"
import { Card, CardContent } from "~/components/ui"
import { sendModelSyncMessage } from "~/services/models/modelSync/messaging"
import { ModelSyncMessageTypes } from "~/services/runtimeMessaging/messageTypes"
import type { ExecutionProgress } from "~/types/managedSiteModelSync"

interface ProgressCardProps {
  progress: ExecutionProgress
}

/**
 * Shows an inline card while a model sync execution is running.
 * @param props Component props containing execution progress data.
 * @returns Progress indicator card or null when idle.
 */
export default function ProgressCard(props: ProgressCardProps) {
  const { progress } = props
  const { t } = useTranslation("managedSiteModelSync")

  if (!progress?.isRunning) {
    return null
  }

  const detailClass = progress.siteWait
    ? "text-sm text-warning-soft-foreground"
    : "text-sm text-theme-700 dark:text-theme-300"
  return (
    <Card
      className={
        progress.siteWait
          ? "border-warning-border bg-warning-soft"
          : "border-theme-200 bg-theme-50 dark:border-theme-900 dark:bg-theme-950"
      }
    >
      <CardContent
        padding="default"
        spacing="none"
        className="flex flex-col items-center gap-x-3 gap-y-density-3 text-center sm:flex-row sm:items-center sm:gap-x-4 sm:gap-y-density-4 sm:text-left"
      >
        {progress.siteWait ? (
          <Clock className="size-5 shrink-0 text-warning-text" />
        ) : (
          <RefreshCw className="h-5 w-5 shrink-0 text-theme-600 motion-safe:animate-spin dark:text-theme-400" />
        )}
        <div className="flex flex-col items-center sm:items-start">
          <p
            className={
              progress.siteWait
                ? "font-medium text-warning-soft-foreground"
                : "font-medium text-theme-900 dark:text-theme-100"
            }
          >
            {progress.total === 0
              ? t("common:siteWait.inventory")
              : t("execution.status.running")}
          </p>
          {progress.total > 0 && (
            <p className={detailClass}>
              {t("execution.progress.running", {
                completed: progress.completed,
                total: progress.total,
              })}
              {progress.currentChannel && ` - ${progress.currentChannel}`}
            </p>
          )}
          {progress.siteWait && (
            <SiteRequestFeedback
              wait={progress.siteWait}
              cancelLabel={t("common:siteWait.cancelBatch")}
              onCancel={() =>
                void sendModelSyncMessage(ModelSyncMessageTypes.CancelWait, {
                  id: progress.siteWait!.id,
                })
              }
            />
          )}
          {(progress.skippedCount ?? 0) > 0 && (
            <p className={detailClass}>
              {t("execution.progress.skipped", {
                skipped: progress.skippedCount,
              })}
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

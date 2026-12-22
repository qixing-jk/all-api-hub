import type { TFunction } from "i18next"
import { useEffect, useState } from "react"

import { Button, Card, CardContent, Progress } from "~/components/ui"
import {
  getRepairProgressBarColor,
  getRepairProgressTotals,
  hasRepairAttentionOutcomes,
} from "~/features/KeyManagement/repair/repairMissingKeysDialogHelpers"
import type { AccountKeyRepairProgress } from "~/types/accountKeyAutoProvisioning"
import { ACCOUNT_KEY_REPAIR_JOB_STATES } from "~/types/accountKeyAutoProvisioning"

const MILLISECONDS_PER_SECOND = 1000
const SECONDS_PER_MINUTE = 60

interface RepairMissingKeysProgressCardProps {
  progress: AccountKeyRepairProgress
  isCancelling: boolean
  isStarting: boolean
  isStartDisabled?: boolean
  onCancelAudit: () => void
  onStartAudit: () => void
  selectedCount?: number
  resumeCount?: number
  onResume?: () => void
  retryCount?: number
  onRetryFailed?: () => void
  resumeOnly?: boolean
  t: TFunction
}

/** Tick locally so elapsed time never triggers a refresh of the result list. */
function RepairActivity({
  progress,
  t,
}: Pick<RepairMissingKeysProgressCardProps, "progress" | "t">) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), MILLISECONDS_PER_SECOND)
    return () => clearInterval(timer)
  }, [])
  const elapsed = Math.max(
    0,
    Math.floor((now - (progress.startedAt ?? now)) / MILLISECONDS_PER_SECOND),
  )
  return (
    <p className="text-xs text-muted-foreground tabular-nums">
      {progress.activeOrigins !== undefined ? (
        <span>
          {t("keyManagement:repairMissingKeys.activeSites", {
            total: progress.activeOrigins,
          })}{" "}
          ·{" "}
        </span>
      ) : null}
      {t("keyManagement:repairMissingKeys.activity", {
        elapsed: `${Math.floor(elapsed / SECONDS_PER_MINUTE)}:${String(elapsed % SECONDS_PER_MINUTE).padStart(2, "0")}`,
        skipped: progress.summary.skipped,
      })}
    </p>
  )
}

/** Returns one plain-language conclusion without duplicating the result filters. */
function getRepairCompletionMessage(
  progress: AccountKeyRepairProgress,
  t: TFunction,
) {
  const needsAttention = hasRepairAttentionOutcomes(progress.summary)

  if (needsAttention) {
    return t("keyManagement:repairMissingKeys.summary.completedNeedsAttention")
  }

  if (progress.summary.skipped > 0) {
    return t("keyManagement:repairMissingKeys.summary.completedWithSkipped")
  }

  return t("keyManagement:repairMissingKeys.summary.healthy")
}

/** Shows active progress or one compact conclusion after completion. */
export function RepairMissingKeysProgressCard({
  progress,
  isCancelling,
  isStarting,
  isStartDisabled,
  onCancelAudit,
  onStartAudit,
  selectedCount = progress.totals.enabledAccounts,
  resumeCount = 0,
  onResume,
  retryCount = 0,
  onRetryFailed,
  resumeOnly,
  t,
}: RepairMissingKeysProgressCardProps) {
  const timeoutCount = progress.results.filter(
    (result) => result.timedOut,
  ).length
  const timeouts =
    timeoutCount > 0 ? (
      <span className="text-xs font-medium text-destructive-text">
        {t("keyManagement:repairMissingKeys.timeoutTotal", {
          total: timeoutCount,
        })}
      </span>
    ) : null
  const action =
    resumeOnly && !resumeCount ? null : progress.state ===
      ACCOUNT_KEY_REPAIR_JOB_STATES.Running ? (
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={onCancelAudit}
        loading={isCancelling}
      >
        {isCancelling
          ? t("common:status.cancelling")
          : t("keyManagement:repairMissingKeys.actions.cancel")}
      </Button>
    ) : (
      <div className="flex flex-wrap items-center justify-end gap-2">
        {resumeCount > 0 && onResume ? (
          <Button
            type="button"
            size="sm"
            onClick={onResume}
            disabled={isStarting || isStartDisabled}
          >
            {t("keyManagement:repairMissingKeys.actions.resume", {
              total: resumeCount,
            })}
          </Button>
        ) : null}
        {retryCount > 0 && onRetryFailed ? (
          <Button
            type="button"
            size="sm"
            variant={resumeCount ? "outline" : "default"}
            onClick={onRetryFailed}
            disabled={isStarting || isStartDisabled}
          >
            {t("keyManagement:repairMissingKeys.actions.retryFailed", {
              total: retryCount,
            })}
          </Button>
        ) : null}
        {!resumeOnly && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onStartAudit}
            loading={isStarting}
            disabled={isStartDisabled}
          >
            {isStarting
              ? t("common:status.starting")
              : t("keyManagement:repairMissingKeys.actions.rerun", {
                  total: selectedCount,
                })}
          </Button>
        )}
      </div>
    )

  const actionArea = action ? (
    <div className="ml-auto max-w-full min-w-0">{action}</div>
  ) : null

  if (progress.state === ACCOUNT_KEY_REPAIR_JOB_STATES.Completed) {
    return (
      <Card variant="outlined">
        <CardContent
          padding="sm"
          spacing="none"
          className="flex flex-wrap items-center justify-between gap-x-3 gap-y-density-3"
        >
          <p className="min-w-0 flex-1 basis-64 text-sm text-muted-foreground dark:text-secondary-foreground">
            {getRepairCompletionMessage(progress, t)}
          </p>
          {timeouts}
          {actionArea}
        </CardContent>
      </Card>
    )
  }

  const { eligibleTotal, processedTotal, progressMax, progressPercent } =
    getRepairProgressTotals(progress)
  const progressBarColor = getRepairProgressBarColor(progress)

  return (
    <Card variant="outlined">
      <CardContent padding="sm" spacing="none" className="space-y-density-2">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-density-3">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-density-2">
            <span className="text-sm font-medium text-secondary-foreground">
              {progress.summary.skipped > 0
                ? t("keyManagement:repairMissingKeys.processed")
                : t("keyManagement:repairMissingKeys.progressChecked")}
            </span>
            <span className="text-sm text-muted-foreground tabular-nums">
              {processedTotal} / {eligibleTotal}
            </span>
            {timeouts}
          </div>
          {actionArea}
        </div>
        <Progress
          className="h-1.5 bg-muted dark:bg-secondary"
          indicatorClassName={progressBarColor}
          value={processedTotal}
          max={progressMax}
          aria-label={t("keyManagement:repairMissingKeys.progressLabel")}
          aria-valuetext={`${processedTotal}/${eligibleTotal} (${progressPercent}%)`}
        />
        {progress.state === ACCOUNT_KEY_REPAIR_JOB_STATES.Running ? (
          <RepairActivity progress={progress} t={t} />
        ) : progress.state === ACCOUNT_KEY_REPAIR_JOB_STATES.Cancelled ? (
          <p className="text-xs text-muted-foreground">
            {t("keyManagement:repairMissingKeys.stopped")}
          </p>
        ) : null}
      </CardContent>
    </Card>
  )
}

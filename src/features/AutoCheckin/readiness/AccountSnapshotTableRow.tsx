import { CircleCheck, CircleMinus, CircleX, Clock } from "lucide-react"
import { useTranslation } from "react-i18next"

import AccountLinkButton from "~/components/AccountLinkButton"
import { DateTime } from "~/components/DateTime"
import { TableCell, TableRow } from "~/components/ui"
import {
  getAutoCheckinSnapshotReadinessCategory,
  getAutoCheckinSnapshotStatus,
  getAutoCheckinSnapshotStatusReason,
  SNAPSHOT_READINESS_FILTER,
  SNAPSHOT_STATUS_FILTER,
  type SnapshotReadinessFilter,
} from "~/features/AutoCheckin/readiness/snapshotFilters"
import ResultStatusBadge from "~/features/AutoCheckin/results/ResultStatusBadge"
import { CheckInRedetectionButton } from "~/features/CheckIn/CheckInRedetectionButton"
import { CheckInFeedbackButton } from "~/features/CheckInFeedback/CheckInFeedbackButton"
import { cn } from "~/lib/utils"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
  translateAutoCheckinSkipReason,
  type AutoCheckinAccountSnapshot,
} from "~/types/autoCheckin"

interface AccountSnapshotTableRowProps {
  snapshot: AutoCheckinAccountSnapshot
  onCheckInUpdated?: () => void | Promise<unknown>
}

/** Renders one account's readiness and latest execution state. */
export default function AccountSnapshotTableRow({
  snapshot,
  onCheckInUpdated,
}: AccountSnapshotTableRowProps) {
  const { t } = useTranslation("autoCheckin")
  const reason = getAutoCheckinSnapshotStatusReason(snapshot)
  const readinessCategory = getAutoCheckinSnapshotReadinessCategory(snapshot)
  const readinessLabels: Record<SnapshotReadinessFilter, string> = {
    [SNAPSHOT_READINESS_FILTER.ALL]: t("snapshot.filters.readinessAll"),
    [SNAPSHOT_READINESS_FILTER.READY]: t("snapshot.filters.readinessReady"),
    [SNAPSHOT_READINESS_FILTER.SETUP_REQUIRED]: t(
      "snapshot.filters.readinessSetupRequired",
    ),
    [SNAPSHOT_READINESS_FILTER.DISABLED]: t(
      "snapshot.filters.readinessDisabled",
    ),
    [SNAPSHOT_READINESS_FILTER.UNSUPPORTED]: t(
      "snapshot.filters.readinessUnsupported",
    ),
    [SNAPSHOT_READINESS_FILTER.TEMPORARILY_UNAVAILABLE]: t(
      "snapshot.filters.readinessTemporarilyUnavailable",
    ),
  }
  const readinessIsEmphasized =
    readinessCategory === SNAPSHOT_READINESS_FILTER.SETUP_REQUIRED
  const readinessIsReady = readinessCategory === SNAPSHOT_READINESS_FILTER.READY

  const statusBadge = (() => {
    switch (getAutoCheckinSnapshotStatus(snapshot)) {
      case SNAPSHOT_STATUS_FILTER.UNCERTAIN:
        return <ResultStatusBadge status={CHECKIN_RESULT_STATUS.UNCERTAIN} />
      case SNAPSHOT_STATUS_FILTER.SUCCESS:
        return (
          <span className="inline-flex items-center gap-density-1 rounded-full bg-success-soft px-2 py-0.5 text-xs font-medium text-success-soft-foreground">
            <CircleCheck className="h-3.5 w-3.5" />
            {t("execution.status.success")}
          </span>
        )
      case SNAPSHOT_STATUS_FILTER.FAILED:
        return (
          <span className="inline-flex items-center gap-density-1 rounded-full bg-destructive-soft px-2 py-0.5 text-xs font-medium text-destructive-soft-foreground">
            <CircleX className="h-3.5 w-3.5" />
            {t("execution.status.failed")}
          </span>
        )
      case SNAPSHOT_STATUS_FILTER.SKIPPED:
        return (
          <span className="inline-flex items-center gap-density-1 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-secondary-foreground">
            <CircleMinus className="h-3.5 w-3.5" />
            {t("execution.status.skipped")}
          </span>
        )
      default:
        return (
          <span className="inline-flex items-center gap-density-1 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-secondary-foreground dark:bg-card">
            <Clock className="h-3.5 w-3.5" />
            {t("snapshot.badges.pending")}
          </span>
        )
    }
  })()

  return (
    <TableRow className="border-border hover:bg-surface-subtle dark:hover:bg-card">
      <TableCell className="w-56 max-w-56 min-w-56 px-6 py-density-4 text-sm font-medium text-foreground">
        <AccountLinkButton
          accountId={snapshot.accountId}
          accountName={snapshot.accountName}
          className="w-full max-w-full min-w-0 justify-start overflow-hidden px-0 text-left"
        />
      </TableCell>
      <TableCell className="px-4 py-density-4 text-sm">
        <span
          className={cn(
            "inline-flex rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap",
            snapshot.autoCheckinEnabled
              ? "bg-success-soft text-success-soft-foreground"
              : "bg-muted text-muted-foreground dark:bg-card dark:text-secondary-foreground",
          )}
        >
          {snapshot.autoCheckinEnabled
            ? t("snapshot.badges.enabled")
            : t("snapshot.badges.disabled")}
        </span>
      </TableCell>
      <TableCell className="px-4 py-density-4 text-sm">
        <div className="space-y-density-1-5">
          <div className="flex flex-wrap items-center gap-x-density-2 gap-y-density-1">
            <span
              className={cn(
                "inline-flex rounded-full px-2 py-0.5 text-xs font-medium",
                readinessIsReady &&
                  "bg-success-soft text-success-soft-foreground",
                readinessIsEmphasized &&
                  "bg-warning-soft text-warning-soft-foreground",
                !readinessIsReady &&
                  !readinessIsEmphasized &&
                  "bg-muted text-secondary-foreground dark:bg-card",
              )}
            >
              {readinessLabels[readinessCategory]}
            </span>
            <CheckInRedetectionButton
              accountId={snapshot.accountId}
              onUpdated={onCheckInUpdated}
            />
            <CheckInFeedbackButton
              accountId={snapshot.accountId}
              requestSupport={
                readinessCategory === SNAPSHOT_READINESS_FILTER.UNSUPPORTED
              }
            />
          </div>
          <div className="text-xs text-muted-foreground">
            <span>
              {snapshot.detectionEnabled
                ? t("snapshot.badges.methodSelected")
                : t("snapshot.badges.methodNotSelected")}
            </span>
            <span aria-hidden="true"> · </span>
            <span>
              {snapshot.providerAvailable
                ? t("snapshot.badges.providerAvailable")
                : t("snapshot.badges.providerUnavailable")}
            </span>
          </div>
        </div>
      </TableCell>
      <TableCell className="max-w-sm px-4 py-density-4 text-sm">
        <div className="space-y-density-1-5">
          {statusBadge}
          {reason && (
            <div className="text-xs text-muted-foreground">
              {snapshot.skipReason ===
              AUTO_CHECKIN_SKIP_REASON.DAILY_BALANCE_FULL
                ? t("providerFallback.openMindsFullHint")
                : translateAutoCheckinSkipReason(t, reason)}
            </div>
          )}
        </div>
      </TableCell>
      <TableCell className="px-4 py-density-4 text-sm whitespace-nowrap text-muted-foreground">
        <DateTime value={snapshot.lastResult?.timestamp} fallback="-" />
      </TableCell>
    </TableRow>
  )
}

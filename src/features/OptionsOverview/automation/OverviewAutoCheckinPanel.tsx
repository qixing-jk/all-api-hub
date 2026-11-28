import type { TFunction } from "i18next"
import { RefreshCw } from "lucide-react"

import { DateTime } from "~/components/DateTime"
import { Badge, Button, Card, WorkflowTransitionButton } from "~/components/ui"
import {
  getAutoCheckinActionLabel,
  getAutoCheckinEmptyDescription,
  getAutoCheckinStatusLabel,
} from "~/features/OptionsOverview/automation/autoCheckinPanelText"
import { OPTIONS_OVERVIEW_AUTO_CHECKIN_PANEL_STATUSES as AUTO_CHECKIN_PANEL_STATUSES } from "~/features/OptionsOverview/ids"
import type { OptionsOverviewAutoCheckinPanel } from "~/features/OptionsOverview/types"
import { OverviewMetricTile } from "~/features/OptionsOverview/workspace/OverviewMetricTile"
import {
  AUTO_CHECKIN_STATUS_BADGE_VARIANTS,
  OVERVIEW_NEUTRAL_PANEL_CLASSES,
} from "~/features/OptionsOverview/workspace/overviewPresentation"
import { cn } from "~/lib/utils"
import { TIME_DISPLAY_MODES } from "~/utils/core/timeDisplay"

interface OverviewAutoCheckinPanelProps {
  panel: OptionsOverviewAutoCheckinPanel
  t: TFunction
  onNavigate: (
    target: OptionsOverviewAutoCheckinPanel["actions"][number]["target"],
  ) => void
  embedded?: boolean
}

/**
 * Renders the high-priority auto check-in operational summary.
 */
export function OverviewAutoCheckinPanel({
  panel,
  t,
  onNavigate,
  embedded = false,
}: OverviewAutoCheckinPanelProps) {
  const primaryAction = panel.actions[0]
  const secondaryActions = panel.actions.slice(1)
  const isDisabled = panel.status === AUTO_CHECKIN_PANEL_STATUSES.disabled
  const isNotRun = panel.status === AUTO_CHECKIN_PANEL_STATUSES.notRun
  const isEmptyState = isDisabled || isNotRun
  const emptyDescription = isEmptyState
    ? getAutoCheckinEmptyDescription(panel.status, t)
    : ""
  const actionsRow = (
    <div
      className={cn(
        "flex flex-col gap-x-2 gap-y-density-2",
        embedded
          ? ""
          : "border-t border-border/70 bg-surface-subtle/70 px-4 py-density-4 sm:flex-row dark:border-foreground/10 dark:bg-foreground/[0.03]",
      )}
    >
      {primaryAction ? (
        <WorkflowTransitionButton
          type="button"
          size="sm"
          className="sm:flex-1"
          onClick={() => onNavigate(primaryAction.target)}
        >
          {getAutoCheckinActionLabel(primaryAction.id, t)}
        </WorkflowTransitionButton>
      ) : null}
      {secondaryActions.map((action) => (
        <Button
          key={action.id}
          type="button"
          size="sm"
          variant="outline"
          className="sm:flex-1"
          onClick={() => onNavigate(action.target)}
          leftIcon={<RefreshCw className="h-4 w-4" />}
        >
          {getAutoCheckinActionLabel(action.id, t)}
        </Button>
      ))}
    </div>
  )

  const content = isEmptyState ? (
    <>
      <div
        className={cn(
          "space-y-density-2",
          embedded ? "py-density-2" : "px-5 py-density-5",
        )}
      >
        <p className="text-sm leading-6 text-muted-foreground">
          {emptyDescription}
        </p>
        {panel.nextRunAt ? (
          <TimeLine
            label={t("optionsOverview:autoCheckin.nextRun")}
            value={panel.nextRunAt}
            fallback={t("optionsOverview:autoCheckin.notScheduled")}
          />
        ) : null}
      </div>
      {actionsRow}
    </>
  ) : (
    <>
      <div
        className={cn(
          "flex flex-1 flex-col gap-y-density-4",
          embedded ? "py-density-2" : "px-5 py-density-5",
        )}
      >
        <div className="min-w-0 space-y-density-2">
          {embedded ? null : (
            <Badge
              variant={AUTO_CHECKIN_STATUS_BADGE_VARIANTS[panel.status]}
              size="sm"
            >
              {getAutoCheckinStatusLabel(panel.status, t)}
            </Badge>
          )}
          <div className="text-xl font-semibold text-foreground">
            {panel.successCount}/{panel.totalEligible}
          </div>
          <div className="text-sm leading-6 text-muted-foreground dark:text-secondary-foreground">
            {t("optionsOverview:autoCheckin.summary")}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-x-2 gap-y-density-2 sm:grid-cols-3">
          <OverviewMetricTile
            label={t("optionsOverview:autoCheckin.metrics.success")}
            value={panel.successCount}
          />
          <OverviewMetricTile
            label={t("optionsOverview:autoCheckin.metrics.failed")}
            value={panel.failedCount}
          />
          <OverviewMetricTile
            label={t("optionsOverview:autoCheckin.metrics.skipped")}
            value={panel.skippedCount}
          />
        </div>

        <div className="space-y-density-1 text-xs text-muted-foreground">
          <TimeLine
            label={t("optionsOverview:autoCheckin.lastRun")}
            value={panel.lastRunAt}
            relative
            fallback={t("optionsOverview:autoCheckin.notRunYet")}
          />
          <TimeLine
            label={t("optionsOverview:autoCheckin.nextRun")}
            value={panel.nextRunAt}
            fallback={t("optionsOverview:autoCheckin.notScheduled")}
          />
          {panel.nextRetryAt ? (
            <TimeLine
              label={t("optionsOverview:autoCheckin.nextRetry")}
              value={panel.nextRetryAt}
              fallback={t("optionsOverview:autoCheckin.notScheduled")}
            />
          ) : null}
        </div>
      </div>

      {actionsRow}
    </>
  )

  if (embedded) {
    return <div className="flex flex-col">{content}</div>
  }

  return (
    <Card
      className={cn(
        "flex h-full flex-col overflow-hidden shadow-sm",
        OVERVIEW_NEUTRAL_PANEL_CLASSES,
      )}
    >
      {content}
    </Card>
  )
}

/**
 * Renders a single scheduled or historical run time row.
 */
function TimeLine({
  label,
  value,
  fallback,
  relative = false,
}: {
  label: string
  value?: string
  fallback: string
  relative?: boolean
}) {
  return (
    <div className="flex min-w-0 justify-between gap-x-3 gap-y-density-3">
      <span className="shrink-0">{label}</span>
      <span className="truncate font-medium text-secondary-foreground">
        <DateTime
          value={value}
          mode={
            relative ? TIME_DISPLAY_MODES.Relative : TIME_DISPLAY_MODES.Absolute
          }
          fallback={fallback}
        />
      </span>
    </div>
  )
}

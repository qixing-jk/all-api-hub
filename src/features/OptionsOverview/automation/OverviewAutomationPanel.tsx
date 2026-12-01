import type { TFunction } from "i18next"
import { ChevronDown, Settings2, type LucideIcon } from "lucide-react"
import { useId, useState } from "react"

import { DateTime } from "~/components/DateTime"
import { OPTIONS_CAPABILITY_ICONS } from "~/components/icons/optionsPageIcons"
import { WorkflowTransitionIcon } from "~/components/icons/WorkflowTransitionIcon"
import { Badge, Button, Card, WorkflowTransitionButton } from "~/components/ui"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "~/components/ui/collapsible"
import {
  formatSummaryValue,
  getAutomationActionLabel,
  getAutomationDisabledDescription,
  getAutomationItemLabel,
  getAutomationItemSummaryLine,
  getAutomationStatusLabel,
  getAutomationSummaryFallback,
  getAutomationSummaryRowLabel,
  getAutomationTimeDisplayMode,
} from "~/features/OptionsOverview/automation/automationPanelText"
import { OverviewAutoCheckinPanel } from "~/features/OptionsOverview/automation/OverviewAutoCheckinPanel"
import {
  OPTIONS_OVERVIEW_AUTOMATION_STATUS_LABELS as AUTOMATION_STATUS_LABELS,
  OPTIONS_OVERVIEW_AUTOMATION_ITEM_IDS,
  OPTIONS_OVERVIEW_SEVERITIES,
  OPTIONS_OVERVIEW_AUTOMATION_SUMMARY_VALUE_TYPES as SUMMARY_VALUE_TYPES,
} from "~/features/OptionsOverview/ids"
import type {
  OptionsOverviewAutomationItem,
  OptionsOverviewAutomationOverview,
} from "~/features/OptionsOverview/types"
import { OVERVIEW_SEVERITY_BADGE_VARIANTS } from "~/features/OptionsOverview/workspace/overviewPresentation"
import { useCurrentTime } from "~/hooks/useCurrentTime"
import { cn } from "~/lib/utils"

interface OverviewAutomationPanelProps {
  overview: OptionsOverviewAutomationOverview
  t: TFunction
  onNavigate: (target: OptionsOverviewAutomationItem["primaryTarget"]) => void
}

const itemIcons = {
  [OPTIONS_OVERVIEW_AUTOMATION_ITEM_IDS.autoCheckin]:
    OPTIONS_CAPABILITY_ICONS.autoCheckin,
  [OPTIONS_OVERVIEW_AUTOMATION_ITEM_IDS.siteAnnouncements]:
    OPTIONS_CAPABILITY_ICONS.siteAnnouncements,
  [OPTIONS_OVERVIEW_AUTOMATION_ITEM_IDS.managedSiteModelSync]:
    OPTIONS_CAPABILITY_ICONS.managedSiteModelSync,
  [OPTIONS_OVERVIEW_AUTOMATION_ITEM_IDS.webdavAutoSync]:
    OPTIONS_CAPABILITY_ICONS.webdavSync,
} satisfies Record<OptionsOverviewAutomationItem["id"], LucideIcon>

/**
 * Renders the automation execution overview as one flat disclosure list.
 */
export function OverviewAutomationPanel({
  overview,
  t,
  onNavigate,
}: OverviewAutomationPanelProps) {
  useCurrentTime()
  return (
    <Card className="flex h-full max-h-none flex-col overflow-hidden border-border/80 bg-card/95 shadow-sm shadow-border/60 xl:max-h-[28rem] dark:border-foreground/10 dark:shadow-shadow/20">
      <ul className="m-0 flex min-h-0 flex-1 list-none flex-col overflow-y-auto p-0">
        {overview.items.map((item) => (
          <AutomationItemRow
            key={item.id}
            item={item}
            t={t}
            onNavigate={onNavigate}
          />
        ))}
      </ul>
    </Card>
  )
}

/**
 * Renders one automation row with independent disclosure and navigation actions.
 */
function AutomationItemRow({
  item,
  t,
  onNavigate,
}: {
  item: OptionsOverviewAutomationItem
  t: TFunction
  onNavigate: OverviewAutomationPanelProps["onNavigate"]
}) {
  const [open, setOpen] = useState(item.defaultExpanded)
  const contentId = useId()
  const Icon = itemIcons[item.id]
  const label = getAutomationItemLabel(item.id, t)
  const disabled = item.statusLabel === AUTOMATION_STATUS_LABELS.disabled
  const unknown = item.statusLabel === AUTOMATION_STATUS_LABELS.unknown
  const summaryLine = disabled
    ? ""
    : unknown
      ? t("optionsOverview:automation.statusUnavailable")
      : getAutomationItemSummaryLine(item, t)
  const statusLabel = getAutomationStatusLabel(item, t)
  const accessibleLabel = [label, statusLabel, summaryLine]
    .filter(Boolean)
    .join(", ")

  return (
    <li className="border-b border-border-subtle last:border-b-0 dark:border-foreground/10">
      <Collapsible open={open} onOpenChange={setOpen}>
        <div
          className={cn(
            "group/item flex min-w-0 items-center pe-density-1 transition-colors hover:bg-muted/40 dark:hover:bg-foreground/[0.04]",
            open && "bg-surface-subtle/60 dark:bg-foreground/[0.035]",
          )}
        >
          <CollapsibleTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              className="flex h-auto min-h-0 min-w-0 flex-1 shrink items-center justify-start gap-x-density-2 rounded-none py-density-2-5 ps-3 pe-2 text-left whitespace-normal hover:bg-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset dark:hover:bg-transparent"
              aria-label={accessibleLabel}
              aria-expanded={open}
              aria-controls={contentId}
            >
              <span
                className={cn(
                  "flex h-7 w-7 shrink-0 items-center justify-center rounded-md",
                  disabled
                    ? "bg-muted/50 text-faint-foreground dark:bg-foreground/[0.05]"
                    : "bg-muted/70 text-secondary-foreground dark:bg-foreground/10",
                )}
              >
                <Icon className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex min-w-0 items-center gap-x-density-2">
                  <span
                    className={cn(
                      "truncate text-sm font-medium text-foreground",
                      disabled && "text-muted-foreground",
                    )}
                  >
                    {label}
                  </span>
                  <Badge
                    variant={
                      item.status === OPTIONS_OVERVIEW_SEVERITIES.Info &&
                      item.statusLabel !== AUTOMATION_STATUS_LABELS.running
                        ? "secondary"
                        : OVERVIEW_SEVERITY_BADGE_VARIANTS[item.status]
                    }
                    size="sm"
                    className="shrink-0"
                  >
                    {statusLabel}
                  </Badge>
                </span>
                {summaryLine ? (
                  <span className="mt-density-1 block truncate text-xs text-muted-foreground">
                    {summaryLine}
                  </span>
                ) : null}
              </span>
              <ChevronDown
                className={cn(
                  "h-4 w-4 shrink-0 text-faint-foreground transition-transform group-hover/item:text-secondary-foreground dark:group-hover/item:text-secondary-foreground",
                  open ? "rotate-180" : "",
                )}
              />
            </Button>
          </CollapsibleTrigger>

          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            className="shrink-0 text-faint-foreground opacity-0 transition-opacity group-hover/item:opacity-100 hover:text-foreground focus-visible:opacity-100 max-sm:hidden pointer-coarse:opacity-100"
            aria-label={t("optionsOverview:automation.openItem", {
              name: label,
            })}
            onClick={() => onNavigate(item.primaryTarget)}
          >
            <WorkflowTransitionIcon className="h-4 w-4" aria-hidden />
          </Button>
        </div>

        <CollapsibleContent id={contentId}>
          <div className="ps-3 pe-3 pb-density-4">
            {item.enabled === true ? (
              <p className="mb-density-2 text-xs text-muted-foreground">
                {t("optionsOverview:automation.automaticEnabled")}
              </p>
            ) : null}
            {item.autoCheckinPanel && !unknown ? (
              <OverviewAutoCheckinPanel
                panel={item.autoCheckinPanel}
                t={t}
                onNavigate={onNavigate}
                embedded
              />
            ) : (
              <AutomationSummary
                item={item}
                t={t}
                onNavigate={onNavigate}
                disabled={disabled}
              />
            )}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </li>
  )
}

/**
 * Renders summary facts and explicit actions for an expanded automation domain.
 */
function AutomationSummary({
  item,
  t,
  onNavigate,
  disabled,
}: {
  item: OptionsOverviewAutomationItem
  t: TFunction
  onNavigate: OverviewAutomationPanelProps["onNavigate"]
  disabled: boolean
}) {
  return (
    <div className="space-y-density-3">
      {disabled ? (
        <p className="text-sm leading-6 text-muted-foreground">
          {getAutomationDisabledDescription(item.id, t)}
        </p>
      ) : item.statusLabel === AUTOMATION_STATUS_LABELS.unknown ? (
        <p className="text-sm leading-6 text-muted-foreground">
          {t("optionsOverview:automation.statusUnavailable")}
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-x-2 gap-y-density-2 sm:grid-cols-2">
          {item.summaryRows.map((row) => (
            <div
              key={row.id}
              className="rounded-md border border-border/70 bg-card/80 px-2.5 py-density-2-5 dark:border-foreground/10 dark:bg-foreground/[0.04]"
            >
              <div className="text-xs text-muted-foreground">
                {getAutomationSummaryRowLabel(item.id, row.id, t)}
              </div>
              <div className="mt-density-1 truncate text-sm font-semibold text-foreground">
                {row.valueType === SUMMARY_VALUE_TYPES.datetime ? (
                  <DateTime
                    value={row.value}
                    mode={getAutomationTimeDisplayMode(row.id)}
                    fallback={getAutomationSummaryFallback(item.id, row.id, t)}
                  />
                ) : (
                  formatSummaryValue(item.id, row, t)
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {item.actions.length > 0 ? (
        <div className="flex flex-col gap-x-2 gap-y-density-2 sm:flex-row">
          {item.actions.map((action, index) => (
            <WorkflowTransitionButton
              key={action.id}
              type="button"
              size="sm"
              variant={action.variant ?? (index === 0 ? "default" : "outline")}
              className="sm:flex-1"
              onClick={() => onNavigate(action.target)}
              leftIcon={
                index === 0 ? undefined : <Settings2 className="h-4 w-4" />
              }
            >
              {getAutomationActionLabel(item.id, action.id, t)}
            </WorkflowTransitionButton>
          ))}
        </div>
      ) : null}
    </div>
  )
}

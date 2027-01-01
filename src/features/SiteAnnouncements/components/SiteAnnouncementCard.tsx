import {
  CalendarClock,
  ChevronDown,
  ChevronUp,
  CircleCheck,
  Inbox,
} from "lucide-react"
import { type ComponentProps, type KeyboardEvent, type MouseEvent } from "react"
import { useTranslation } from "react-i18next"

import { DateTime } from "~/components/DateTime"
import { WorkflowTransitionIcon } from "~/components/icons/WorkflowTransitionIcon"
import { ActionGroup, Badge, Button, Card } from "~/components/ui"
import { ProductAnalyticsScope } from "~/contexts/ProductAnalyticsScopeContext"
import { cn } from "~/lib/utils"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import { buildAnnouncementDisplayText } from "~/services/siteAnnouncements/text"
import type { SiteAnnouncementRecord } from "~/types/siteAnnouncements"

import { AnnouncementMarkdown } from "../AnnouncementMarkdown"
import { getAnnouncementSourceUrl, getAnnouncementTimestamp } from "../utils"

interface SiteAnnouncementCardProps {
  record: SiteAnnouncementRecord
  expanded: boolean
  markingRead?: boolean
  onToggleExpanded: (record: SiteAnnouncementRecord) => void
  onMarkRead: (recordId: string) => void | Promise<void>
  isHistoricalCache?: boolean
}

const optionsEntrypoint = PRODUCT_ANALYTICS_ENTRYPOINTS.Options
const cardSurfaceId = PRODUCT_ANALYTICS_SURFACE_IDS.OptionsSiteAnnouncementCard

/** Shares source navigation and analytics across the card's responsive presentations. */
function AnnouncementSourceLink({
  sourceUrl,
  label,
  iconOnly = false,
  ...buttonProps
}: {
  sourceUrl: string | null
  label: string
  iconOnly?: boolean
} & Pick<
  ComponentProps<typeof Button>,
  "size" | "variant" | "className" | "leftIcon"
>) {
  if (!sourceUrl) return null

  return (
    <Button
      {...buttonProps}
      asChild
      title={iconOnly ? label : undefined}
      analyticsAction={PRODUCT_ANALYTICS_ACTION_IDS.OpenAnnouncementSource}
    >
      <a
        href={sourceUrl}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={iconOnly ? label : undefined}
        onClick={(event) => event.stopPropagation()}
      >
        {iconOnly ? <WorkflowTransitionIcon className="h-5 w-5" /> : label}
      </a>
    </Button>
  )
}

/**
 * Renders a single cached announcement with expand/collapse and read actions.
 */
export function SiteAnnouncementCard({
  record,
  expanded,
  markingRead,
  onToggleExpanded,
  onMarkRead,
  isHistoricalCache = false,
}: SiteAnnouncementCardProps) {
  const { t } = useTranslation("siteAnnouncements")
  const display = buildAnnouncementDisplayText(record, {
    previewLength: 120,
  })
  const sourceUrl = getAnnouncementSourceUrl(record)
  const detailsRegionId = `site-announcement-content-${record.id}`

  const handleToggle = () => {
    onToggleExpanded(record)
  }

  const handleHeaderKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault()
      handleToggle()
    }
  }

  const handleMarkRead = (event: MouseEvent) => {
    event.stopPropagation()
    void onMarkRead(record.id)
  }

  return (
    <ProductAnalyticsScope
      entrypoint={optionsEntrypoint}
      featureId={PRODUCT_ANALYTICS_FEATURE_IDS.SiteAnnouncements}
      surfaceId={cardSurfaceId}
    >
      <Card
        className={cn(
          "group overflow-hidden border-border transition-all hover:shadow-md dark:border-foreground/10",
          expanded && "ring-1 ring-theme-500/30 dark:ring-theme-400/30",
        )}
      >
        <div className="flex flex-col">
          <div
            className="flex cursor-pointer items-start gap-x-4 gap-y-density-4 px-4 py-density-4 transition-colors hover:bg-surface-subtle/50 dark:hover:bg-foreground/5"
            onClick={handleToggle}
            onKeyDown={handleHeaderKeyDown}
            role="button"
            tabIndex={0}
            aria-expanded={expanded}
            aria-controls={detailsRegionId}
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-x-4 gap-y-density-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-density-2">
                    <h3
                      className={cn(
                        "min-w-0 text-base leading-6 font-semibold break-words text-foreground",
                        !expanded && "line-clamp-2",
                      )}
                      title={display.title}
                    >
                      {display.title}
                    </h3>
                    <div className="flex min-w-0 flex-wrap gap-x-1.5 gap-y-density-1-5">
                      {!record.read && (
                        <Badge variant="info" size="sm">
                          {t("badges.unread")}
                        </Badge>
                      )}
                      {record.notifiedAt && (
                        <Badge variant="success" size="sm">
                          {t("badges.notified")}
                        </Badge>
                      )}
                      {isHistoricalCache && (
                        <Badge variant="warning" size="sm">
                          {t("badges.historicalCache")}
                        </Badge>
                      )}
                    </div>
                  </div>

                  {display.preview && !expanded && (
                    <p className="mt-density-1 line-clamp-2 text-sm leading-6 text-muted-foreground">
                      {display.preview}
                    </p>
                  )}
                </div>

                <div className="hidden shrink-0 lg:flex lg:items-center lg:gap-x-2 lg:gap-y-density-2">
                  <AnnouncementSourceLink
                    sourceUrl={sourceUrl}
                    label={t("actions.viewSource")}
                    iconOnly
                    size="icon-sm"
                    variant="ghost"
                    className="h-(--density-control-sm) w-(--density-control-sm) text-faint-foreground hover:bg-theme-50 hover:text-theme-600 dark:hover:bg-theme-400/10 dark:hover:text-theme-400"
                  />
                  {!expanded && !record.read && (
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      className="h-(--density-control-sm) w-(--density-control-sm) text-faint-foreground hover:bg-theme-50 hover:text-theme-600 disabled:pointer-events-auto dark:hover:bg-theme-400/10 dark:hover:text-theme-400"
                      onClick={handleMarkRead}
                      loading={markingRead}
                      leftIcon={<CircleCheck className="h-5 w-5" />}
                      title={t("actions.markRead")}
                    />
                  )}
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    className={cn(
                      "h-(--density-control-sm) w-(--density-control-sm) rounded-full bg-muted text-faint-foreground transition-all dark:bg-foreground/10",
                      expanded
                        ? "pointer-events-none rotate-180 bg-theme-100 text-theme-600 dark:bg-theme-500/20 dark:text-theme-400"
                        : "group-hover:bg-secondary dark:group-hover:bg-foreground/20",
                    )}
                    onClick={(event) => {
                      event.stopPropagation()
                      handleToggle()
                    }}
                    aria-label={expanded ? undefined : t("actions.expand")}
                    aria-expanded={expanded}
                    tabIndex={expanded ? -1 : undefined}
                    title={expanded ? undefined : t("actions.expand")}
                    analyticsAction={
                      expanded
                        ? undefined
                        : PRODUCT_ANALYTICS_ACTION_IDS.ExpandAnnouncement
                    }
                  >
                    <ChevronDown className="h-5 w-5" />
                  </Button>
                </div>
              </div>

              <div className="mt-density-2-5 flex flex-wrap items-center gap-x-4 gap-y-density-1-5 text-xs text-muted-foreground">
                <span className="flex items-center gap-x-1.5 gap-y-density-1-5 truncate font-medium text-secondary-foreground">
                  <Inbox className="h-3.5 w-3.5" />
                  {record.siteName || record.baseUrl}
                </span>
                <span className="inline-flex items-center rounded-md bg-muted px-1.5 py-0.5 font-medium text-muted-foreground dark:bg-foreground/10 dark:text-secondary-foreground">
                  {record.siteType}
                </span>
                <span className="inline-flex items-center gap-x-1.5 gap-y-density-1-5">
                  <CalendarClock className="h-3.5 w-3.5" />
                  <DateTime
                    value={new Date(getAnnouncementTimestamp(record))}
                    fallback="-"
                  />
                </span>
              </div>
            </div>
          </div>

          {expanded && (
            <div
              id={detailsRegionId}
              className="animate-in px-4 pb-density-4 duration-200 fade-in slide-in-from-top-2"
            >
              <div className="mb-density-4 h-px bg-muted dark:bg-foreground/5" />
              <div className="max-h-96 overflow-auto rounded-md bg-surface-subtle px-4 py-density-4 shadow-inner dark:bg-secondary">
                <AnnouncementMarkdown content={display.body} />
              </div>

              <ActionGroup className="mt-density-4">
                <AnnouncementSourceLink
                  sourceUrl={sourceUrl}
                  label={t("actions.viewSource")}
                  size="sm"
                  variant="outline"
                  leftIcon={<WorkflowTransitionIcon className="h-4 w-4" />}
                />
                {!record.read && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleMarkRead}
                    loading={markingRead}
                    leftIcon={<CircleCheck className="h-4 w-4" />}
                  >
                    {t("actions.markRead")}
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={(event) => {
                    event.stopPropagation()
                    handleToggle()
                  }}
                  leftIcon={<ChevronUp className="h-4 w-4" />}
                  analyticsAction={
                    PRODUCT_ANALYTICS_ACTION_IDS.CollapseAnnouncement
                  }
                >
                  {t("actions.collapse")}
                </Button>
              </ActionGroup>
            </div>
          )}

          {!expanded && !record.read && (
            <ActionGroup className="px-4 pb-density-3 lg:hidden">
              <AnnouncementSourceLink
                sourceUrl={sourceUrl}
                label={t("actions.viewSource")}
                size="sm"
                variant="ghost"
                className="min-h-(--density-control-sm) text-xs text-theme-600 hover:bg-theme-50 dark:text-theme-400 dark:hover:bg-theme-400/10"
                leftIcon={<WorkflowTransitionIcon className="h-3.5 w-3.5" />}
              />
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="min-h-(--density-control-tight) text-xs text-theme-600 hover:bg-theme-50 dark:text-theme-400 dark:hover:bg-theme-400/10"
                onClick={handleMarkRead}
                loading={markingRead}
                leftIcon={<CircleCheck className="h-3.5 w-3.5" />}
              >
                {t("actions.markRead")}
              </Button>
            </ActionGroup>
          )}
        </div>
      </Card>
    </ProductAnalyticsScope>
  )
}

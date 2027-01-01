import { Inbox, Megaphone } from "lucide-react"
import { useTranslation } from "react-i18next"

import { Card, CardContent, SearchableSelect } from "~/components/ui"
import { cn } from "~/lib/utils"
import type { SiteAnnouncementSiteState } from "~/types/siteAnnouncements"

import {
  ALL_ANNOUNCEMENT_SITES,
  ANNOUNCEMENT_READ_FILTERS,
  type UnreadFilter,
} from "../types"
import { announcementHost, type SiteAnnouncementSiteOption } from "../utils"

const ANNOUNCEMENT_STAT_TONES = {
  Primary: "primary",
  Info: "info",
} as const

interface SiteAnnouncementsOverviewCardProps {
  siteKey: string
  unreadFilter: UnreadFilter
  siteOptions: SiteAnnouncementSiteOption[]
  status?: SiteAnnouncementSiteState[]
  /**
   * The unscoped total across every site, used for the "All sites" row so its
   * count stays the sum of the per-site counts below it.
   */
  allSitesCount: number
  totalCount: number
  unreadCount: number
  onSiteKeyChange: (value: string) => void
  onUnreadFilterChange: (value: UnreadFilter) => void
}

/**
 * Renders the announcement overview: the site entry point plus the two
 * clickable counters that double as the read-state filter.
 */
export function SiteAnnouncementsOverviewCard({
  siteKey,
  unreadFilter,
  siteOptions,
  status = [],
  allSitesCount,
  totalCount,
  unreadCount,
  onSiteKeyChange,
  onUnreadFilterChange,
}: SiteAnnouncementsOverviewCardProps) {
  const { t } = useTranslation("siteAnnouncements")

  const byKey = new Map(status.map((site) => [site.siteKey, site]))
  const labelFor = (option: SiteAnnouncementSiteOption) => {
    const sources = (option.sourceKeys ?? [option.value]).map((key) =>
      byKey.get(key),
    )
    const site =
      sources.find((s) => s?.status === "error") ??
      sources.find((s) => s?.status === "unsupported") ??
      sources[0]
    if (!site) return option.label
    const state =
      site.status === "error"
        ? t("checkResults.failed")
        : site.status === "unsupported"
          ? t("checkResults.unsupported")
          : site.status === "never"
            ? t("checkResults.never")
            : t("checkResults.healthy")
    return [option.label, announcementHost(site.baseUrl), state].join(" · ")
  }

  const stats: Array<{
    key: UnreadFilter
    label: string
    value: number
    icon: typeof Megaphone
    tone: (typeof ANNOUNCEMENT_STAT_TONES)[keyof typeof ANNOUNCEMENT_STAT_TONES]
  }> = [
    {
      key: ANNOUNCEMENT_READ_FILTERS.All,
      label: t("summary.total"),
      value: totalCount,
      icon: Megaphone,
      tone: ANNOUNCEMENT_STAT_TONES.Primary,
    },
    {
      key: ANNOUNCEMENT_READ_FILTERS.Unread,
      label: t("summary.unread"),
      value: unreadCount,
      icon: Inbox,
      tone: ANNOUNCEMENT_STAT_TONES.Info,
    },
  ]

  return (
    <Card className="mb-density-4" padding="none">
      <CardContent className="px-4 py-density-4 sm:px-5">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-density-3">
          <div className="min-w-0">
            <h2 className="text-base leading-6 font-semibold text-foreground">
              {t("overview.title")}
            </h2>
            <p className="mt-density-1 text-xs leading-5 text-muted-foreground">
              {t("overview.description")}
            </p>
          </div>

          {/* Floating over the card: the trigger is the whole site filter, and
              its popover must not reserve layout width from the stats below. */}
          <SearchableSelect
            value={siteKey}
            onChange={onSiteKeyChange}
            options={[
              {
                value: ALL_ANNOUNCEMENT_SITES,
                label: t("filters.allSites"),
                suffix: (
                  <span
                    aria-hidden="true"
                    className="text-xs text-muted-foreground tabular-nums"
                  >
                    {allSitesCount}
                  </span>
                ),
              },
              ...siteOptions.map((option) => ({
                value: option.value,
                label: labelFor(option),
                suffix: (
                  <span
                    aria-hidden="true"
                    className="text-xs text-muted-foreground tabular-nums"
                  >
                    {option.announcementCount}
                  </span>
                ),
              })),
            ]}
            placeholder={t("filters.site")}
            searchPlaceholder={t("filters.searchSite")}
            aria-label={t("filters.site")}
            wrapOptionLabels
            className="w-full shrink-0 sm:w-80"
          />
        </div>

        <div className="mt-density-4 grid grid-cols-1 gap-x-3 gap-y-density-3 sm:grid-cols-2">
          {stats.map((stat) => {
            const isActive = unreadFilter === stat.key
            const Icon = stat.icon

            return (
              <button
                key={stat.key}
                type="button"
                aria-pressed={isActive}
                onClick={() => onUnreadFilterChange(stat.key)}
                className={cn(
                  "flex items-center gap-x-3 gap-y-density-3 rounded-lg border px-4 py-density-3 text-left transition-colors outline-none corners-concentric focus-visible:ring-2 focus-visible:ring-ring",
                  isActive
                    ? "border-primary-soft-border bg-primary-soft"
                    : "border-border bg-surface-subtle hover:border-border-strong dark:bg-card/50",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex h-10 w-10 shrink-0 items-center justify-center rounded-md ring-1",
                    stat.tone === ANNOUNCEMENT_STAT_TONES.Primary
                      ? "bg-primary-soft text-primary-soft-foreground ring-primary-soft-border"
                      : "bg-info-soft text-info-soft-foreground ring-info-border",
                  )}
                >
                  <Icon className="h-5 w-5" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-xs font-medium text-muted-foreground">
                    {stat.label}
                  </span>
                  <span
                    className={cn(
                      "mt-density-1 block text-2xl font-semibold tabular-nums",
                      isActive
                        ? "text-primary-soft-foreground"
                        : "text-foreground",
                    )}
                  >
                    {stat.value}
                  </span>
                </span>
              </button>
            )
          })}
        </div>
      </CardContent>
    </Card>
  )
}

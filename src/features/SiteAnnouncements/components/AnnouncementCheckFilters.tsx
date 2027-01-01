import {
  Archive,
  CircleAlert,
  CircleCheck,
  CircleSlash,
  Clock,
  KeyRound,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  TriangleAlert,
} from "lucide-react"
import { useId, useState } from "react"
import { useTranslation } from "react-i18next"

import { Button, Input } from "~/components/ui"
import { cn } from "~/lib/utils"
import type { SiteAnnouncementStatusView } from "~/types/siteAnnouncements"

import {
  checkGroupOrder,
  countCheckSiteTypes,
  defaultCheckResultFilters,
  failureReasons,
  type CheckGroup,
  type CheckResultFilters,
} from "../checkResults"

export const checkGroupIcons = {
  healthy: [CircleCheck, "text-success-indicator"],
  failed: [ShieldAlert, "text-destructive-indicator"],
  unsupported: [CircleSlash, "text-muted-foreground"],
  never: [Clock, "text-muted-foreground"],
} as const

export const checkFailureIcons = {
  auth: [KeyRound, "text-destructive-indicator"],
  retry: [RefreshCw, "text-warning-indicator"],
  unknown: [CircleAlert, "text-muted-foreground"],
} as const

/** Shared labels for the rail, filters and result groups. */
export function useCheckResultLabels() {
  const { t } = useTranslation("siteAnnouncements")
  return {
    groups: {
      healthy: t("checkResults.healthy"),
      failed: t("checkResults.failed"),
      unsupported: t("checkResults.unsupported"),
      never: t("checkResults.never"),
    },
    reasons: {
      auth: t("checkResults.categories.auth"),
      retry: t("checkResults.categories.retry"),
      unknown: t("checkResults.categories.unknown"),
    },
    details: {
      expired: t("checkResults.reasons.expired"),
      login: t("checkResults.reasons.login"),
      refresh: t("checkResults.reasons.refresh"),
      gateway: t("checkResults.reasons.gateway"),
      unknown: t("checkResults.reasons.unknown"),
    },
  }
}

interface Props {
  sites: SiteAnnouncementStatusView[]
  groups: Record<CheckGroup, SiteAnnouncementStatusView[]>
  failures: Record<
    (typeof failureReasons)[number],
    SiteAnnouncementStatusView[]
  >
  filters: CheckResultFilters
  activeCount: number
  matchCount: number
  onChange: (filters: CheckResultFilters) => void
}

const selectClass =
  "h-(--density-control-xs) min-w-0 max-w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"

/** Render a compact selectable filter chip. */
function FilterChip({
  pressed,
  onClick,
  children,
}: {
  pressed: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <Button
      variant="outline"
      size="xs"
      aria-pressed={pressed}
      className="h-auto min-h-(--density-control-xs) rounded-full whitespace-normal aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background aria-pressed:hover:bg-foreground/90"
      onClick={onClick}
    >
      {children}
    </Button>
  )
}

/** Keep all filter controls available even when no source matches. */
export function AnnouncementCheckFilters({
  sites,
  groups,
  failures,
  filters,
  activeCount,
  matchCount,
  onChange,
}: Props) {
  const { t } = useTranslation("siteAnnouncements")
  const labels = useCheckResultLabels()
  const [advanced, setAdvanced] = useState(true)
  const advancedId = useId()
  const update = (patch: Partial<CheckResultFilters>) =>
    onChange({ ...filters, ...patch })
  const toggleStatus = (group: CheckGroup) => {
    const statuses = filters.statuses.includes(group)
      ? filters.statuses.filter((key) => key !== group)
      : [...filters.statuses, group]
    update({
      statuses,
      failureReason:
        statuses.length && !statuses.includes("failed")
          ? ""
          : filters.failureReason,
    })
  }
  const types = countCheckSiteTypes(sites)
  const unavailable = sites.filter((site) => site.unavailable).length
  return (
    <div className="space-y-density-2 border-b border-border bg-background px-4 py-density-3">
      <div className="flex items-center gap-2">
        <Input
          containerClassName="min-w-0 flex-1"
          type="search"
          value={filters.query}
          onChange={(e) => update({ query: e.target.value })}
          onClear={() => update({ query: "" })}
          clearButtonLabel={t("search.clear")}
          placeholder={t("checkResults.search")}
          aria-label={t("checkResults.search")}
          leftIcon={<Search className="size-4" />}
          autoComplete="off"
          className="[&::-webkit-search-cancel-button]:appearance-none"
        />
        <Button
          size="xs"
          variant={advanced ? "secondary" : "outline"}
          aria-expanded={advanced}
          aria-controls={advancedId}
          onClick={() => setAdvanced(!advanced)}
          leftIcon={<SlidersHorizontal className="size-3.5" />}
        >
          {t("checkResults.filters.title")}
          {activeCount > 0 && ` (${activeCount})`}
        </Button>
      </div>
      <div
        role="group"
        aria-label={t("checkResults.railLabel")}
        className="flex flex-wrap gap-1"
      >
        <FilterChip
          pressed={!filters.statuses.length && !filters.failureReason}
          onClick={() => update({ statuses: [], failureReason: "" })}
        >
          {t("checkResults.all")} ({sites.length})
        </FilterChip>
        {checkGroupOrder.map((group) => {
          const selected = filters.statuses.includes(group)
          if (!groups[group].length && !selected) return null
          const [Icon, tone] = checkGroupIcons[group]
          return (
            <FilterChip
              key={group}
              pressed={selected}
              onClick={() => toggleStatus(group)}
            >
              <Icon
                className={cn("size-3.5", !selected && tone)}
                aria-hidden="true"
              />
              {labels.groups[group]} ({groups[group].length})
            </FilterChip>
          )
        })}
      </div>
      <div
        id={advancedId}
        hidden={!advanced}
        className="border-t border-border pt-density-2"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <select
            className={selectClass}
            aria-label={t("checkResults.filters.reason")}
            value={filters.failureReason}
            onChange={(e) => {
              const reason =
                failureReasons.find((reason) => reason === e.target.value) ?? ""
              update({ failureReason: reason })
            }}
          >
            <option value="">{t("checkResults.filters.allReasons")}</option>
            {failureReasons.map((reason) => (
              <option key={reason} value={reason}>
                {labels.reasons[reason]} ({failures[reason].length})
              </option>
            ))}
          </select>
          <select
            className={selectClass}
            aria-label={t("checkResults.filters.type")}
            value={filters.siteType}
            onChange={(e) => update({ siteType: e.target.value })}
          >
            <option value="">{t("checkResults.filters.allTypes")}</option>
            {filters.siteType &&
              !types.some(([type]) => type === filters.siteType) && (
                <option value={filters.siteType}>{filters.siteType} (0)</option>
              )}
            {types.map(([type, count]) => (
              <option key={type} value={type}>
                {type} ({count})
              </option>
            ))}
          </select>
          <FilterChip
            pressed={filters.cached}
            onClick={() => update({ cached: !filters.cached })}
          >
            <Archive className="size-3.5" aria-hidden="true" />
            {t("checkResults.filters.cached")}
          </FilterChip>
          <FilterChip
            pressed={filters.stale}
            onClick={() => update({ stale: !filters.stale })}
          >
            <Clock className="size-3.5" aria-hidden="true" />
            {t("checkResults.filters.stale")}
          </FilterChip>
          <FilterChip
            pressed={filters.unavailable}
            onClick={() => update({ unavailable: !filters.unavailable })}
          >
            <TriangleAlert className="size-3.5" aria-hidden="true" />
            {t("checkResults.filters.unavailable")}
            {unavailable > 0 && ` (${unavailable})`}
          </FilterChip>
          <select
            className={selectClass}
            aria-label={t("checkResults.filters.sort")}
            value={filters.sort}
            onChange={(e) => {
              const value = e.target.value
              update({
                sort:
                  value === "recent" || value === "cached" || value === "name"
                    ? value
                    : "",
              })
            }}
          >
            <option value="">{t("checkResults.filters.defaultOrder")}</option>
            <option value="recent">{t("checkResults.filters.recent")}</option>
            <option value="cached">
              {t("checkResults.filters.mostCached")}
            </option>
            <option value="name">{t("checkResults.filters.name")}</option>
          </select>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-2 text-xs text-muted-foreground">
        <span aria-live="polite" className="tabular-nums">
          {t("checkResults.filters.matches", {
            matched: matchCount,
            total: sites.length,
          })}
        </span>
        {activeCount > 0 && (
          <Button
            size="xs"
            variant="link"
            leftIcon={<RotateCcw className="size-3.5" />}
            onClick={() => onChange(defaultCheckResultFilters)}
          >
            {t("checkResults.filters.reset")}
          </Button>
        )}
      </div>
    </div>
  )
}

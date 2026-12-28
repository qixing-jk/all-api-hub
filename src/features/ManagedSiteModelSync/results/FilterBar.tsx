import {
  CircleCheck,
  CircleMinus,
  CircleX,
  Clock,
  List,
  Search,
} from "lucide-react"
import { type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { Input } from "~/components/ui"
import {
  MODEL_SYNC_ITEM_STATUSES,
  type ExecutionStatistics,
} from "~/types/managedSiteModelSync"

export const MODEL_SYNC_FILTER_STATUSES = {
  All: "all",
  Success: MODEL_SYNC_ITEM_STATUSES.Success,
  Failed: MODEL_SYNC_ITEM_STATUSES.Failed,
  Skipped: MODEL_SYNC_ITEM_STATUSES.Skipped,
} as const

export type FilterStatus =
  (typeof MODEL_SYNC_FILTER_STATUSES)[keyof typeof MODEL_SYNC_FILTER_STATUSES]

interface FilterBarProps {
  status: FilterStatus
  statistics: ExecutionStatistics
  keyword: string
  onStatusChange: (status: FilterStatus) => void
  onKeywordChange: (keyword: string) => void
}

/**
 * Filters execution records by status and keyword with quick counts.
 * @param props Component props container.
 * @param props.status Active status filter.
 * @param props.statistics Execution aggregate stats for badges.
 * @param props.keyword Current search keyword.
 * @param props.onStatusChange Handler to change status filter.
 * @param props.onKeywordChange Handler to change search keyword.
 * @returns Filter controls with status chips and search input.
 */
export default function FilterBar({
  status,
  statistics,
  keyword,
  onStatusChange,
  onKeywordChange,
}: FilterBarProps) {
  const { t } = useTranslation("managedSiteModelSync")

  const onlyLimited =
    statistics.failureCount > 0 &&
    statistics.failureCount === statistics.limitedCount
  const renderFilterButton = (
    value: FilterStatus,
    label: string,
    selectedClassName: string,
    icon: ReactNode,
    count?: number,
  ) => (
    <button
      type="button"
      aria-pressed={status === value}
      onClick={() => onStatusChange(value)}
      className={`flex min-h-(--density-control-xs) items-center gap-x-1.5 gap-y-density-1-5 rounded-lg px-3 py-density-1-5 text-sm font-medium transition-colors ${
        status === value
          ? selectedClassName
          : "bg-muted text-secondary-foreground hover:bg-secondary dark:bg-secondary dark:hover:bg-surface-strong"
      }`}
    >
      {icon}
      <span>{label}</span>
      {count !== undefined && count > 0 && (
        <span
          className={`ml-1 rounded-full px-1.5 py-0.5 text-xs font-semibold ${
            status === value
              ? "bg-overlay/10"
              : "bg-secondary text-muted-foreground dark:bg-surface-strong dark:text-secondary-foreground"
          }`}
        >
          {count}
        </span>
      )}
    </button>
  )

  return (
    <div className="flex flex-wrap gap-x-3 gap-y-density-3">
      <div className="flex flex-wrap gap-x-2 gap-y-density-2">
        {renderFilterButton(
          MODEL_SYNC_FILTER_STATUSES.All,
          t("execution.filters.all"),
          "bg-primary text-primary-foreground",
          <List className="h-4 w-4" />,
          statistics.total + (statistics.skippedCount ?? 0),
        )}
        {renderFilterButton(
          MODEL_SYNC_FILTER_STATUSES.Success,
          t("execution.filters.success"),
          "bg-success text-success-foreground",
          <CircleCheck className="h-4 w-4" />,
          statistics.successCount,
        )}
        {renderFilterButton(
          MODEL_SYNC_FILTER_STATUSES.Failed,
          statistics.limitedCount
            ? t("common:siteWait.failedOrLimited")
            : t("execution.filters.failed"),
          onlyLimited
            ? "bg-warning text-warning-foreground"
            : "bg-destructive text-destructive-foreground",
          onlyLimited ? (
            <Clock className="h-4 w-4" />
          ) : (
            <CircleX className="h-4 w-4" />
          ),
          statistics.failureCount,
        )}
        {renderFilterButton(
          MODEL_SYNC_FILTER_STATUSES.Skipped,
          t("execution.filters.skipped"),
          "bg-secondary text-secondary-foreground",
          <CircleMinus className="h-4 w-4" />,
          statistics.skippedCount ?? 0,
        )}
      </div>
      <div className="relative flex-1 md:max-w-xs">
        <Input
          type="text"
          placeholder={t("execution.filters.searchPlaceholder") as string}
          value={keyword}
          onChange={(e) => onKeywordChange(e.target.value)}
          leftIcon={<Search className="h-4 w-4" />}
          onClear={() => onKeywordChange("")}
          clearButtonLabel={t("common:actions.clear")}
        />
      </div>
    </div>
  )
}

import { CalendarDays, ChevronDown, RotateCcw, X } from "lucide-react"
import { useTranslation } from "react-i18next"

import { SegmentedControl } from "~/components/SegmentedControl"
import { Button, IconButton } from "~/components/ui"
import { BoundedDateField } from "~/components/ui/BoundedDateField"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/ui/popover"
import { BalanceHistoryOptionFilter } from "~/features/BalanceHistory/filtering/BalanceHistoryOptionFilter"

import { UsageHealthControls } from "../sync/UsageHealth"
import type { UsageReport } from "../workspace/useUsageAnalyticsViewModel"
import { USAGE_RANGE_DAYS } from "./ranges"

/** Keep the active range, searchable facets and sync state in one toolbar. */
export default function UsageAnalyticsFiltersCard({
  report,
}: {
  report: UsageReport
}) {
  const { t } = useTranslation("usageAnalytics")
  const { filters: f, charts } = report
  const choices = [
    {
      title: t("filters.accounts"),
      value: f.selectedAccountIds,
      options: f.accountOptions,
      onChange: f.setSelectedAccountIds,
      searchLabel: t("balanceHistory:filters.searchAccounts"),
      allLabel: t("filters.allAccounts"),
    },
    {
      title: t("filters.tokens"),
      value: f.selectedTokenIds,
      options: f.tokenOptions,
      onChange: f.setSelectedTokenIds,
      searchLabel: t("syncTab.searchPlaceholder"),
      allLabel: t("filters.allTokens"),
    },
    {
      title: t("balanceHistory:filters.tags"),
      value: f.selectedTagIds,
      options: f.tagOptions,
      onChange: f.setSelectedTagIds,
      searchLabel: t("balanceHistory:filters.searchTags"),
      allLabel: t("balanceHistory:filters.allTags"),
    },
  ]
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="contents sm:flex sm:max-w-full sm:flex-wrap sm:items-center sm:gap-1.5">
        <div className="flex max-w-full flex-wrap items-center gap-1 max-sm:w-full">
          <SegmentedControl
            aria-label={t("balanceHistory:filters.range")}
            size="sm"
            layout="fit"
            value={String(f.range)}
            onValueChange={(v) => f.setRange(Number(v))}
            options={Object.values(USAGE_RANGE_DAYS).map((days) => ({
              value: String(days),
              label: t("dashboard.days", { days }),
              buttonClassName: "px-2 text-xs",
            }))}
          />
          <Popover>
            <PopoverTrigger asChild>
              <IconButton
                aria-label={t("balanceHistory:filters.range")}
                size="sm"
                variant={f.range === null ? "secondary" : "ghost"}
              >
                <CalendarDays className="size-4" />
              </IconButton>
            </PopoverTrigger>
            <PopoverContent className="w-72 space-y-3 p-4" align="start">
              <BoundedDateField
                label={t("filters.startDay")}
                min={f.minDay}
                max={f.maxDay}
                value={f.startDay}
                onChange={f.setStartDay}
              />
              <BoundedDateField
                label={t("filters.endDay")}
                min={f.minDay}
                max={f.maxDay}
                value={f.endDay}
                onChange={f.setEndDay}
              />
            </PopoverContent>
          </Popover>
        </div>
        <div className="flex max-w-full flex-wrap items-center gap-1">
          {choices.map((choice) => (
            <Popover key={choice.title}>
              <PopoverTrigger asChild>
                <Button
                  variant={choice.value.length ? "secondary" : "outline"}
                  disabled={!choice.options.length}
                  size="sm"
                  className="rounded-full px-2 text-xs max-sm:gap-0.5 max-sm:px-1.5"
                  rightIcon={<ChevronDown className="hidden size-3 sm:block" />}
                >
                  {choice.title}
                  {choice.value.length ? " · " + choice.value.length : ""}
                </Button>
              </PopoverTrigger>
              <PopoverContent
                align="start"
                className="max-h-[70vh] w-[min(26rem,90vw)] overflow-y-auto px-4 py-0"
              >
                <BalanceHistoryOptionFilter
                  {...choice}
                  hint=""
                  maxVisibleLines={6}
                />
              </PopoverContent>
            </Popover>
          ))}
        </div>
        {charts.focusModelName && (
          <Button
            variant="secondary"
            size="sm"
            className="max-w-full rounded-full"
            rightIcon={<X className="size-3" />}
            onClick={() => charts.toggleModel(null)}
          >
            <span className="max-w-44 truncate">{charts.focusModelName}</span>
          </Button>
        )}
        {(f.range !== USAGE_RANGE_DAYS.Week ||
          choices.some((c) => c.value.length) ||
          charts.focusModelName) && (
          <IconButton
            variant="ghost"
            size="sm"
            aria-label={t("balanceHistory:actions.reset")}
            onClick={report.resetFilters}
          >
            <RotateCcw className="size-4" />
          </IconButton>
        )}
      </div>
      <UsageHealthControls report={report} />
    </div>
  )
}

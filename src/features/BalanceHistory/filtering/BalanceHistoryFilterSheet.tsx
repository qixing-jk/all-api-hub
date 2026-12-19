import {
  CalendarDays,
  CalendarRange,
  CalendarSearch,
  Funnel,
  ListFilter,
  RotateCcw,
  Users,
} from "lucide-react"
import { useRef, type ComponentProps, type RefObject } from "react"
import { useTranslation } from "react-i18next"

import Tooltip from "~/components/Tooltip"
import { Button, IconButton, InlineMessage } from "~/components/ui"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "~/components/ui/sheet"
import { getBalanceHistoryQuickRangeLabel } from "~/features/BalanceHistory/reporting/presentation"
import type { useBalanceHistoryViewModel } from "~/features/BalanceHistory/workspace/useBalanceHistoryViewModel"

import { EXTENDED_HISTORY_RANGE, HISTORY_CURRENCY_FILTERS } from "../contracts"
import { HistoryEmptyState, ManageHistoryAccounts } from "../HistoryGuidance"
import { BalanceHistoryFilters } from "./BalanceHistoryFilters"

type FilterSummaryModel = Pick<
  ReturnType<typeof useBalanceHistoryViewModel>,
  | "effectiveRange"
  | "effectiveAccountCount"
  | "hasActiveFilters"
  | "hasScopeFilters"
  | "hasReportData"
  | "hasEnabledHistory"
  | "hasDisabledHistory"
  | "captureEnabled"
  | "safeRetentionDays"
  | "extendRange"
  | "extendRangeLabel"
  | "resetFilters"
>

/** Show the report filter summary and open its controls on demand. */
export function BalanceHistoryFilterSheet({
  model,
  triggerRef,
}: {
  triggerRef: RefObject<HTMLButtonElement | null>
  model: ComponentProps<typeof BalanceHistoryFilters>["model"] &
    FilterSummaryModel
}) {
  const { t, i18n } = useTranslation("balanceHistory")
  const titleRef = useRef<HTMLHeadingElement>(null)
  const { startDayKey, endDayKey } = model.effectiveRange
  const dateRange = model.activeQuickRangeId
    ? getBalanceHistoryQuickRangeLabel(t, model.activeQuickRangeId)
    : new Intl.DateTimeFormat(i18n.resolvedLanguage ?? i18n.language, {
        dateStyle: "medium",
        timeZone: "UTC",
      }).formatRange(new Date(startDayKey), new Date(endDayKey))
  const selectedTags = model.tagOptions
    .filter((tag) => model.selectedTagIds.includes(tag.value))
    .map((tag) => tag.label)
  const tagSummary = new Intl.ListFormat(
    i18n.resolvedLanguage ?? i18n.language,
    {
      style: "short",
    },
  ).format(selectedTags)
  const summary = [
    dateRange,
    model.nativeCurrency !== HISTORY_CURRENCY_FILTERS.All &&
      model.nativeCurrency,
    t("filters.accountCount", { count: model.effectiveAccountCount }),
    tagSummary,
  ]
    .filter(Boolean)
    .join(" · ")

  const reset = () => {
    model.resetFilters()
    triggerRef.current?.focus()
  }
  return (
    <>
      <div
        role="group"
        aria-label={t("filters.title")}
        className="flex max-w-full min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-density-1"
      >
        <div className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
          <CalendarDays aria-hidden className="size-4 shrink-0" />
          <span className="truncate" title={summary}>
            {summary}
          </span>
        </div>
        <div className="ms-auto flex shrink-0 items-center gap-x-2">
          <Sheet>
            <Tooltip
              content={t("filters.title")}
              position="left"
              anchorAsChild
              includeAccessibleDescription={false}
              pointerTransparent
            >
              <SheetTrigger asChild>
                <IconButton
                  ref={triggerRef}
                  size="sm"
                  variant="outline"
                  aria-label={t("filters.title")}
                >
                  <Funnel aria-hidden className="size-4" />
                </IconButton>
              </SheetTrigger>
            </Tooltip>
            <SheetContent
              className="w-full max-w-full gap-y-0 overflow-clip sm:max-w-xl"
              onOpenAutoFocus={(event) => {
                event.preventDefault()
                titleRef.current?.focus()
              }}
            >
              <SheetHeader className="flex-row items-start gap-x-3 border-b border-border">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary-soft-foreground">
                  <Funnel aria-hidden="true" className="size-4" />
                </span>
                <div className="space-y-density-1">
                  <SheetTitle
                    ref={titleRef}
                    tabIndex={-1}
                    className="outline-none"
                  >
                    {t("filters.title")}
                  </SheetTitle>
                  <SheetDescription className="text-xs">
                    {t("filters.description")}
                  </SheetDescription>
                </div>
              </SheetHeader>
              <div className="min-h-0 flex-1 overflow-y-auto px-4">
                <BalanceHistoryFilters model={model} />
              </div>
            </SheetContent>
          </Sheet>
          {model.hasActiveFilters && model.hasReportData && (
            <IconButton
              size="sm"
              variant="ghost"
              aria-label={t("actions.reset")}
              onClick={reset}
            >
              <RotateCcw aria-hidden className="size-4" />
            </IconButton>
          )}
        </div>
      </div>
      {model.captureEnabled &&
        model.selectedTagIds.length > 0 &&
        !model.selectedAccountIds.length && (
          <InlineMessage role="note" size="sm">
            {t("filters.tagScope")}
          </InlineMessage>
        )}
      {!model.hasReportData && (
        <FilterRecovery model={model} triggerRef={triggerRef} reset={reset} />
      )}
    </>
  )
}

/** Offer recovery only when the current report has no rows to display. */
function FilterRecovery({
  model,
  triggerRef,
  reset,
}: {
  model: FilterSummaryModel
  triggerRef: RefObject<HTMLButtonElement | null>
  reset: () => void
}) {
  const { t } = useTranslation("balanceHistory")
  const filtered = model.hasScopeFilters
  const noEnabledHistory = !filtered && !model.hasEnabledHistory
  const canReenable = noEnabledHistory && model.hasDisabledHistory
  const recordingHint = model.captureEnabled
    ? t("empty.description")
    : t("hints.disabled.description")
  const {
    icon: EmptyIcon,
    title,
    description,
  } = filtered
    ? {
        icon: ListFilter,
        title: t("emptyRange.filtered"),
        description: t("emptyRange.filterHint"),
      }
    : noEnabledHistory
      ? {
          icon: Users,
          title: t("emptyRange.noEnabledHistory"),
          description: canReenable ? t("emptyRange.enableHint") : recordingHint,
        }
      : {
          icon: CalendarSearch,
          title: t("emptyRange.title"),
          description: t("emptyRange.description"),
        }
  const resetAction = model.hasActiveFilters && (
    <Button
      variant={
        filtered || (!noEnabledHistory && !model.extendRangeLabel)
          ? "default"
          : "outline"
      }
      leftIcon={<RotateCcw aria-hidden className="size-4" />}
      onClick={reset}
    >
      {t("actions.reset")}
    </Button>
  )
  const extendAction = model.hasEnabledHistory && model.extendRangeLabel && (
    <Button
      variant={filtered ? "outline" : "default"}
      leftIcon={<CalendarRange aria-hidden className="size-4" />}
      onClick={() => {
        model.extendRange()
        triggerRef.current?.focus()
      }}
    >
      {model.safeRetentionDays >= EXTENDED_HISTORY_RANGE.days
        ? t("actions.extend")
        : model.extendRangeLabel}
    </Button>
  )
  return (
    <HistoryEmptyState
      compact
      icon={
        <EmptyIcon
          aria-hidden
          className="size-[54px] rounded-full bg-primary-soft p-3.5 text-link"
        />
      }
      title={title}
      description={description}
    >
      {filtered && resetAction}
      {canReenable ? <ManageHistoryAccounts /> : extendAction}
      {!filtered && resetAction}
      {!noEnabledHistory && !extendAction && !resetAction && (
        <Button
          leftIcon={<Funnel aria-hidden className="size-4" />}
          onClick={() => triggerRef.current?.click()}
        >
          {t("actions.adjust")}
        </Button>
      )}
    </HistoryEmptyState>
  )
}

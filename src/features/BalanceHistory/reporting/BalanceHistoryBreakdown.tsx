import { ChartBar, ChartPie } from "lucide-react"
import { useEffect, useRef } from "react"
import { useTranslation } from "react-i18next"

import { EChart } from "~/components/charts/EChart"
import { BoundedDateField } from "~/components/ui/BoundedDateField"
import { BALANCE_HISTORY_BREAKDOWN_CHART_TYPES } from "~/features/BalanceHistory/contracts"
import { BalanceHistoryMetricMenu } from "~/features/BalanceHistory/reporting/BalanceHistoryMetricMenu"
import { type useBalanceHistoryViewModel } from "~/features/BalanceHistory/workspace/useBalanceHistoryViewModel"
import toast from "~/lib/notify"
import { cn } from "~/lib/utils"
import { DAILY_BALANCE_HISTORY_METRICS } from "~/services/history/dailyBalanceHistory/constants"

import { BalanceHistoryChartSwitch } from "./BalanceHistoryChartSwitch"

/** Render this reporting section from its existing ViewModel snapshot. */
export function BalanceHistoryBreakdown({
  className,
  model,
}: {
  className?: string
  model: Pick<
    ReturnType<typeof useBalanceHistoryViewModel>,
    | "effectiveBreakdownMetric"
    | "selectBreakdownMetric"
    | "nativeMetrics"
    | "nativeBreakdown"
    | "hasReferenceBalance"
    | "referenceMetrics"
    | "currencyType"
    | "estimatedTodayIncomeEnabled"
    | "breakdownData"
    | "breakdownChartType"
    | "setBreakdownChartType"
    | "breakdownBalanceDayKey"
    | "effectiveRange"
    | "setBreakdownBalanceDayKey"
    | "breakdownOption"
  >
}) {
  const { t } = useTranslation("balanceHistory")
  const {
    effectiveBreakdownMetric,
    selectBreakdownMetric,
    nativeMetrics,
    nativeBreakdown,
    hasReferenceBalance,
    estimatedTodayIncomeEnabled,
    breakdownData,
    breakdownChartType,
    setBreakdownChartType,
    breakdownBalanceDayKey,
    effectiveRange,
    setBreakdownBalanceDayKey,
    breakdownOption,
  } = model
  const { entries, hasNegativeValues } = breakdownData
  const isBalanceMetric = nativeBreakdown
    ? !("activity" in nativeBreakdown)
    : effectiveBreakdownMetric === DAILY_BALANCE_HISTORY_METRICS.Balance
  const hasComparison = entries.length > 1
  const disabledReason =
    !hasComparison || breakdownData.canUsePie
      ? undefined
      : breakdownData.values.every((value) => value === 0)
        ? t("breakdown.hints.pieDisabledForZero")
        : t("breakdown.hints.pieNotSummable")
  const disabledPie = useRef<HTMLButtonElement>(null)
  // The view model resets the selection. Explain the transition only while this panel is visible.
  useEffect(() => {
    if (
      !disabledReason ||
      breakdownChartType !== BALANCE_HISTORY_BREAKDOWN_CHART_TYPES.Pie
    )
      return
    toast.info(disabledReason, {
      title: t("breakdown.hints.switchedToBars"),
      id: "balance-history-bars",
    })
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      disabledPie.current?.animate?.(
        [
          { backgroundColor: "var(--primary-soft)" },
          { backgroundColor: "transparent" },
        ],
        { duration: 500, iterations: 2 },
      )
    }
  }, [breakdownChartType, disabledReason, t])
  const singleEntry = entries.length === 1 ? entries[0] : undefined
  return (
    <section
      aria-label={t("breakdown.title")}
      className={cn("min-w-0", className)}
    >
      <div className="space-y-2">
        <BalanceHistoryMetricMenu
          title={t("breakdown.title")}
          metric={effectiveBreakdownMetric}
          nativeMetric={nativeBreakdown}
          nativeMetrics={nativeMetrics}
          hasReferenceBalance={hasReferenceBalance}
          referenceMetrics={model.referenceMetrics}
          currencyType={model.currencyType}
          estimatedTodayIncomeEnabled={estimatedTodayIncomeEnabled}
          onChange={selectBreakdownMetric}
        />
        <div
          className={cn(
            "flex min-w-0 flex-wrap gap-x-1 gap-y-2",
            isBalanceMetric ? "items-start" : "items-center",
          )}
        >
          <span
            className={cn(
              "me-auto min-w-0 flex-1 text-xs text-balance text-muted-foreground",
              isBalanceMetric &&
                "max-[1200px]:order-last max-[1200px]:basis-full min-[1200px]:flex min-[1200px]:min-h-[30px] min-[1200px]:min-w-min min-[1200px]:items-center min-[1200px]:wrap-normal",
            )}
          >
            {t("breakdown.coverage", {
              covered: breakdownData.coveredAccounts,
              total: breakdownData.totalAccounts,
            })}
          </span>
          {/* The field spans both columns so feedback can flow beneath the switch. */}
          <div
            className={cn(
              "ms-auto grid max-w-full items-start gap-2",
              isBalanceMetric && "max-[1200px]:w-full",
              isBalanceMetric &&
                hasComparison &&
                "grid-cols-[9.25rem_min-content] max-[1200px]:grid-cols-[1fr_auto] [&>[role=group]]:col-start-2 [&>[role=group]]:row-start-1",
            )}
          >
            {isBalanceMetric && (
              <BoundedDateField
                compactCalendar
                className="col-span-full row-start-1 min-w-0"
                label={t("breakdown.controls.reference")}
                value={breakdownBalanceDayKey || effectiveRange.endDayKey}
                min={effectiveRange.startDayKey}
                max={effectiveRange.endDayKey}
                onChange={setBreakdownBalanceDayKey}
              />
            )}

            {hasComparison && (
              <BalanceHistoryChartSwitch
                label={t("breakdown.controls.chartType")}
                value={breakdownChartType}
                onChange={setBreakdownChartType}
                options={[
                  {
                    value: BALANCE_HISTORY_BREAKDOWN_CHART_TYPES.Bar,
                    label: t("breakdown.chartTypes.bars"),
                    icon: ChartBar,
                  },
                  {
                    value: BALANCE_HISTORY_BREAKDOWN_CHART_TYPES.Pie,
                    label: t("breakdown.chartTypes.pie"),
                    icon: ChartPie,
                    disabledReason,
                    disabledRef: disabledPie,
                  },
                ]}
              />
            )}
          </div>
        </div>
        {singleEntry ? (
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-sm [overflow-wrap:anywhere]">
            <span className="text-muted-foreground">{singleEntry.name}</span>
            <span className="font-semibold tabular-nums">
              {singleEntry.formattedValue}
            </span>
          </div>
        ) : breakdownOption ? (
          <>
            {hasNegativeValues && (
              <p className="text-xs text-muted-foreground">
                {t("breakdown.hints.pieAbsoluteValues")}
              </p>
            )}
            <div className="h-56 w-full">
              <EChart option={breakdownOption} />
            </div>
          </>
        ) : entries.length > 0 ? (
          <BreakdownBars
            entries={entries}
            hasNegativeValues={hasNegativeValues}
          />
        ) : (
          <div className="text-sm text-muted-foreground dark:text-secondary-foreground">
            {t("breakdown.empty")}
          </div>
        )}
      </div>
    </section>
  )
}

/** Scale both sides of zero against the same range, even for very large values. */
function BreakdownBars({
  entries,
  hasNegativeValues,
}: Pick<
  ReturnType<typeof useBalanceHistoryViewModel>["breakdownData"],
  "entries" | "hasNegativeValues"
>) {
  const { min, max } = entries.reduce(
    (range, { value }) => ({
      min: Math.min(range.min, value),
      max: Math.max(range.max, value),
    }),
    { min: 0, max: 0 },
  )
  const magnitude = Math.max(max, -min) || 1
  const range = max / magnitude - min / magnitude || 1
  const percent = (value: number) => (value / magnitude / range) * 100
  const zero = -percent(min)

  return (
    <ul className="max-h-80 space-y-density-3 overflow-y-auto pr-1 min-[1200px]:max-h-56">
      {entries.map(({ accountId, name, value, formattedValue }) => (
        <li key={accountId} className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs [overflow-wrap:anywhere]">
            <span>{name}</span>
            <span className="ms-auto text-[length:calc(0.8125rem+var(--text-size-increment))] font-semibold tabular-nums">
              {formattedValue}
            </span>
          </div>
          <div
            aria-hidden="true"
            className="relative h-1.5 rounded-full bg-border"
          >
            {hasNegativeValues && (
              <span
                className="absolute inset-y-0 w-px bg-border-strong"
                style={{ insetInlineStart: `${zero}%` }}
              />
            )}
            <span
              className={
                value < 0
                  ? "absolute inset-y-0 rounded-sm bg-destructive-indicator"
                  : "absolute inset-y-0 rounded-sm bg-[var(--chart-1)]"
              }
              style={{
                insetInlineStart: `${zero + Math.min(0, percent(value))}%`,
                width: `${Math.abs(percent(value))}%`,
              }}
            />
          </div>
        </li>
      ))}
    </ul>
  )
}

import { useTranslation } from "react-i18next"

import { EChart } from "~/components/charts/EChart"
import { SegmentedControl } from "~/components/SegmentedControl"
import { InlineMessage } from "~/components/ui"
import { BoundedDateField } from "~/components/ui/BoundedDateField"
import { BALANCE_HISTORY_BREAKDOWN_CHART_TYPES } from "~/features/BalanceHistory/contracts"
import { BalanceHistoryMetricMenu } from "~/features/BalanceHistory/reporting/BalanceHistoryMetricMenu"
import { type useBalanceHistoryViewModel } from "~/features/BalanceHistory/workspace/useBalanceHistoryViewModel"
import { cn } from "~/lib/utils"
import { DAILY_BALANCE_HISTORY_METRICS } from "~/services/history/dailyBalanceHistory/constants"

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
  const singleEntry = entries.length === 1 ? entries[0] : undefined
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
    <section
      aria-label={t("breakdown.title")}
      className={cn("min-w-0", className)}
    >
      <div
        className={
          hasComparison
            ? "space-y-density-3"
            : "flex flex-wrap items-center gap-x-4 gap-y-density-3"
        }
      >
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-1 gap-y-density-1">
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
          >
            <span>
              {t("breakdown.coverage", {
                covered: breakdownData.coveredAccounts,
                total: breakdownData.totalAccounts,
              })}
            </span>
          </BalanceHistoryMetricMenu>

          {hasComparison && (
            <SegmentedControl
              className="ms-auto [&>button]:min-h-7 [&>button]:min-w-10"
              layout="fit"
              size="sm"
              aria-label={t("breakdown.controls.chartType")}
              value={breakdownChartType}
              onValueChange={setBreakdownChartType}
              options={[
                {
                  value: BALANCE_HISTORY_BREAKDOWN_CHART_TYPES.Pie,
                  label: t("breakdown.chartTypes.pie"),
                  disabled: !breakdownData.canUsePie,
                },
                {
                  value: BALANCE_HISTORY_BREAKDOWN_CHART_TYPES.Bar,
                  label: t("breakdown.chartTypes.bars"),
                },
              ]}
            />
          )}
        </div>

        {hasComparison && hasNegativeValues && (
          <InlineMessage size="sm" tone="info" role="note">
            {t("breakdown.hints.pieDisabledForNegative")}
          </InlineMessage>
        )}

        {isBalanceMetric && (
          <BoundedDateField
            compactCalendar
            className="flex w-full max-w-sm flex-wrap items-center gap-x-3 [&>[data-slot=field-content]]:flex-[1_1_11rem]"
            label={t("breakdown.controls.reference")}
            value={breakdownBalanceDayKey || effectiveRange.endDayKey}
            min={effectiveRange.startDayKey}
            max={effectiveRange.endDayKey}
            onChange={setBreakdownBalanceDayKey}
          />
        )}

        {singleEntry ? (
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-sm [overflow-wrap:anywhere]">
            <span className="text-muted-foreground">{singleEntry.name}</span>
            <span className="font-semibold tabular-nums">
              {singleEntry.formattedValue}
            </span>
          </div>
        ) : breakdownOption ? (
          <div className="h-56 w-full">
            <EChart option={breakdownOption} />
          </div>
        ) : entries.length > 0 ? (
          <ul className="max-h-80 space-y-density-3 overflow-y-auto pr-1 min-[1200px]:max-h-56">
            {entries.map(({ name, value, formattedValue }) => (
              <li key={name} className="min-w-0 space-y-1">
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
        ) : (
          <div className="text-sm text-muted-foreground dark:text-secondary-foreground">
            {t("breakdown.empty")}
          </div>
        )}
      </div>
    </section>
  )
}

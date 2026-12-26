import {
  ChartColumn,
  ChevronDown,
  Layers,
  TrendingUp,
  Users,
} from "lucide-react"
import { useMemo, type Ref } from "react"
import { useTranslation } from "react-i18next"

import { EChart } from "~/components/charts/EChart"
import { InlineMessage } from "~/components/ui"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu"
import { CURRENCIES } from "~/constants/money"
import {
  BALANCE_HISTORY_TREND_CHART_TYPES,
  BALANCE_HISTORY_TREND_SERIES_SCOPES,
  type BalanceHistoryTrendSeriesScope,
} from "~/features/BalanceHistory/contracts"
import {
  BalanceHistoryMetricMenu,
  chartControlClass,
} from "~/features/BalanceHistory/reporting/BalanceHistoryMetricMenu"
import {
  getBalanceHistoryMetricLabel,
  getBalanceHistoryTrendScopeLabel,
} from "~/features/BalanceHistory/reporting/presentation"
import { type useBalanceHistoryViewModel } from "~/features/BalanceHistory/workspace/useBalanceHistoryViewModel"
import { cn } from "~/lib/utils"
import { DAILY_BALANCE_HISTORY_METRICS } from "~/services/history/dailyBalanceHistory/constants"

import { BalanceHistoryChartSwitch } from "./BalanceHistoryChartSwitch"
import { BalanceHistoryComparisonChart } from "./BalanceHistoryComparisonChart"
import {
  comparisonName,
  getTrendLegendInfo,
  reserveTrendNoteSpace,
} from "./echartsOptions"

/** Render this reporting section from its existing ViewModel snapshot. */
export function BalanceHistoryTrend({
  model,
  wide,
  metricTriggerRef,
}: {
  wide: boolean
  metricTriggerRef?: Ref<HTMLButtonElement>
  model: Pick<
    ReturnType<typeof useBalanceHistoryViewModel>,
    | "estimatedTodayIncomeEnabled"
    | "effectiveTrendMetric"
    | "selectTrendMetric"
    | "nativeTrendMetrics"
    | "nativeTrend"
    | "nativeTrendPresentation"
    | "nativeTrendCanSum"
    | "hasReferenceBalance"
    | "referenceMetrics"
    | "currencyType"
    | "trendScope"
    | "setTrendScope"
    | "trendChartType"
    | "setTrendChartType"
    | "hasAnyTrendMetricData"
    | "trendOption"
    | "shouldShowIncompleteTotalHint"
    | "totalTrendCoverageSummary"
  >
}) {
  const { t, i18n } = useTranslation("balanceHistory")
  const {
    estimatedTodayIncomeEnabled,
    effectiveTrendMetric,
    selectTrendMetric,
    nativeTrendMetrics,
    nativeTrend,
    nativeTrendPresentation,
    hasReferenceBalance,
    trendScope,
    setTrendScope,
    trendChartType,
    setTrendChartType,
    hasAnyTrendMetricData,
    trendOption,
    shouldShowIncompleteTotalHint,
    totalTrendCoverageSummary,
  } = model
  const metricLabel =
    nativeTrend?.label ?? getBalanceHistoryMetricLabel(t, effectiveTrendMetric)
  const singleDayRows = nativeTrendPresentation?.singleDayRows
  const comparison = nativeTrendPresentation?.comparison
  const comparisonEntries = comparison?.legend.map((entry) => ({
    ...entry,
    name: comparisonName(
      entry.archived ? t("trend.archive") : t("trend.wallet"),
      entry.name,
    ),
  }))
  const formatSourceDates = ({ start, end }: { start: string; end: string }) =>
    new Intl.DateTimeFormat(i18n.resolvedLanguage ?? i18n.language, {
      timeZone: "UTC",
      month: "numeric",
      day: "numeric",
      ...(start.slice(0, 4) !== end.slice(0, 4) && { year: "numeric" }),
    }).formatRange(new Date(start), new Date(end))
  const { hasGapBridge, crowdedLegend } = getTrendLegendInfo(trendOption)
  const recordedRange =
    nativeTrendPresentation &&
    !comparison &&
    (nativeTrendPresentation.isCropped || singleDayRows)
      ? new Intl.DateTimeFormat(i18n.resolvedLanguage ?? i18n.language, {
          dateStyle: "medium",
          timeZone: "UTC",
        }).formatRange(
          new Date(nativeTrendPresentation.start),
          new Date(nativeTrendPresentation.end),
        )
      : undefined
  const gaps = nativeTrendPresentation?.hasGaps
    ? t("native.gaps")
    : hasGapBridge
      ? t("trend.gapBridge")
      : undefined
  const date = recordedRange && (
    <span>{t("native.recordedRange", { range: recordedRange })}</span>
  )
  const showNotes = !comparison && Boolean((wide && date) || gaps)
  const shareLegend = showNotes && (wide || !crowdedLegend)
  const chartOption = useMemo(
    () =>
      shareLegend ? reserveTrendNoteSpace(trendOption, wide) : trendOption,
    [shareLegend, trendOption, wide],
  )
  const scopeLabel = getBalanceHistoryTrendScopeLabel(
    t,
    comparison ? BALANCE_HISTORY_TREND_SERIES_SCOPES.Accounts : trendScope,
  )
  const ScopeIcon =
    trendScope === BALANCE_HISTORY_TREND_SERIES_SCOPES.Total ? Layers : Users
  if (!nativeTrendMetrics.length && model.referenceMetrics.length === 0) {
    return (
      <section
        aria-label={t("trend.title")}
        className="flex flex-wrap items-center gap-x-3 gap-y-density-1 text-sm"
      >
        <h3 className="font-medium">{t("trend.title")}</h3>
        <span className="text-muted-foreground">
          {t("trend.emptyMetric", { metric: metricLabel })}
        </span>
      </section>
    )
  }
  return (
    <section aria-label={t("trend.title")} className="min-w-0">
      <div className="space-y-2">
        <div className="grid min-w-0 items-center gap-2 min-[1200px]:grid-cols-[minmax(0,1fr)_auto]">
          <BalanceHistoryMetricMenu
            triggerRef={metricTriggerRef}
            title={t("trend.title")}
            metric={effectiveTrendMetric}
            nativeMetric={nativeTrend}
            nativeMetrics={nativeTrendMetrics}
            hasReferenceBalance={hasReferenceBalance}
            referenceMetrics={model.referenceMetrics}
            currencyType={model.currencyType}
            estimatedTodayIncomeEnabled={estimatedTodayIncomeEnabled}
            onChange={selectTrendMetric}
          />
          <div className="flex min-w-0 items-center gap-2 empty:hidden">
            {(!nativeTrend || model.nativeTrendCanSum) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label={`${t("trend.controls.scope")}: ${scopeLabel}`}
                    className={chartControlClass}
                  >
                    <ScopeIcon
                      aria-hidden
                      className="size-3.5 shrink-0 text-muted-foreground"
                    />
                    <span className="truncate">{scopeLabel}</span>
                    <ChevronDown
                      aria-hidden
                      className="size-4 shrink-0 opacity-70"
                    />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-40">
                  <DropdownMenuRadioGroup
                    value={trendScope}
                    onValueChange={(value) =>
                      setTrendScope(value as BalanceHistoryTrendSeriesScope)
                    }
                  >
                    <DropdownMenuRadioItem
                      value={BALANCE_HISTORY_TREND_SERIES_SCOPES.Accounts}
                    >
                      {t("trend.scopes.accounts")}
                    </DropdownMenuRadioItem>
                    <DropdownMenuRadioItem
                      value={BALANCE_HISTORY_TREND_SERIES_SCOPES.Total}
                    >
                      {t("trend.scopes.total")}
                    </DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            )}

            {!singleDayRows && (
              <div className="ms-auto flex">
                <BalanceHistoryChartSwitch
                  label={t("trend.controls.chartType")}
                  value={trendChartType}
                  onChange={setTrendChartType}
                  options={[
                    {
                      value: BALANCE_HISTORY_TREND_CHART_TYPES.Line,
                      label: t("trend.chartTypes.line"),
                      icon: TrendingUp,
                    },
                    {
                      value: BALANCE_HISTORY_TREND_CHART_TYPES.Bar,
                      label: t("trend.chartTypes.bar"),
                      icon: ChartColumn,
                    },
                  ]}
                />
              </div>
            )}
          </div>
        </div>
        {!nativeTrend && (
          <div className="space-y-1 text-xs text-muted-foreground empty:hidden">
            {effectiveTrendMetric ===
              DAILY_BALANCE_HISTORY_METRICS.EstimatedIncome && (
              <p>{t("metricHelp.estimatedHint")}</p>
            )}
            {trendScope === BALANCE_HISTORY_TREND_SERIES_SCOPES.Total ? (
              <p>{t("trend.subtitleTotal")}</p>
            ) : (
              trendChartType === BALANCE_HISTORY_TREND_CHART_TYPES.Bar && (
                <p>{t("trend.subtitle")}</p>
              )
            )}
          </div>
        )}
        {shouldShowIncompleteTotalHint && (
          <InlineMessage
            role="note"
            tone="warning"
            size="sm"
            title={t("hints.incompleteSelection.description", {
              minCovered: totalTrendCoverageSummary.minCovered,
              maxCovered: totalTrendCoverageSummary.maxCovered,
              totalAccounts: totalTrendCoverageSummary.totalAccounts,
            })}
          >
            {t("hints.incompleteSelection.title")}
          </InlineMessage>
        )}
        {comparison && nativeTrend && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden
                className="w-4 border-t-2 border-dashed border-current opacity-70"
              />
              {t("trend.leftArchive", { unit: model.currencyType })}{" "}
              {formatSourceDates(comparison.archive)}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden className="w-4 border-t-2 border-current" />
              {t("trend.rightWallet", { unit: nativeTrend.unit })}{" "}
              {formatSourceDates(comparison.wallet)}
            </span>
            <span>
              {nativeTrend.unit === model.currencyType
                ? t("trend.sharedScale")
                : t("trend.independentScales")}
            </span>
            {model.currencyType === CURRENCIES.CNY && (
              <span>{t("trend.archiveRate")}</span>
            )}
            {gaps && <span>{gaps}</span>}
          </div>
        )}
        {singleDayRows ? (
          <div className="space-y-density-2 border-t border-border pt-density-2">
            <div className="text-xs text-muted-foreground">{date}</div>
            <InlineMessage role="note" size="sm">
              {t("dashboard.singleDay")}
            </InlineMessage>
            <ul className="max-h-48 divide-y divide-border overflow-y-auto text-sm">
              {singleDayRows.map(({ account, amount }) => (
                <li
                  key={account}
                  className="flex flex-wrap items-baseline justify-between gap-x-3 py-density-1 [overflow-wrap:anywhere]"
                >
                  <span className="text-muted-foreground">{account}</span>
                  <span className="font-semibold tabular-nums">{amount}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : hasAnyTrendMetricData ? (
          <div className="grid min-w-0 text-xs text-muted-foreground">
            {/* Share only the chart header. Taller translations push the plot down. */}
            {showNotes && (
              <div
                className={cn(
                  "pointer-events-none ms-auto flex flex-wrap items-center justify-end gap-x-2 self-start text-end",
                  shareLegend
                    ? "z-10 -mb-12 min-h-6 max-w-[42%] min-[1200px]:max-w-1/2"
                    : "mb-2",
                )}
              >
                {wide && date}
                {gaps && (
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className="w-4 shrink-0 border-t-2 border-dashed border-current opacity-60"
                    />
                    {gaps}
                  </span>
                )}
              </div>
            )}
            {comparisonEntries ? (
              <BalanceHistoryComparisonChart
                key={JSON.stringify([
                  nativeTrend?.key,
                  comparisonEntries.map(({ accountId, name }) => [
                    accountId,
                    name,
                  ]),
                ])}
                option={chartOption}
                entries={comparisonEntries}
                bars={trendChartType === BALANCE_HISTORY_TREND_CHART_TYPES.Bar}
                label={`${metricLabel}. ${scopeLabel}`}
              />
            ) : (
              <div
                className="h-56 w-full min-w-0 sm:h-80"
                role={nativeTrend ? "img" : undefined}
                aria-label={
                  nativeTrend
                    ? [
                        metricLabel,
                        scopeLabel,
                        nativeTrend.series.map(({ name }) => name).join(", "),
                      ].join(". ")
                    : undefined
                }
              >
                <EChart option={chartOption} />
              </div>
            )}
            {!wide && date && <div className="mt-2">{date}</div>}
          </div>
        ) : (
          <div className="text-sm text-muted-foreground dark:text-secondary-foreground">
            {t("trend.emptyMetric", {
              metric: metricLabel,
            })}
          </div>
        )}
      </div>
    </section>
  )
}

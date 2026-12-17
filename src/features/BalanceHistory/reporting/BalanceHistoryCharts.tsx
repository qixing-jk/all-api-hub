import type { Ref } from "react"
import { useTranslation } from "react-i18next"

import { Card } from "~/components/ui"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs"
import { useMediaQuery } from "~/hooks/useMediaQuery"
import { cn } from "~/lib/utils"

import {
  BALANCE_HISTORY_CHART_VIEWS,
  type BalanceHistoryChartView,
} from "../contracts"
import type { useBalanceHistoryViewModel } from "../workspace/useBalanceHistoryViewModel"
import { BalanceHistoryBreakdown } from "./BalanceHistoryBreakdown"
import { BalanceHistoryTrend } from "./BalanceHistoryTrend"

/** Share one breakpoint between the panel layout and the space reserved for the trend legend. */
export function BalanceHistoryCharts({
  model,
  chartView,
  setChartView,
  trendMetricTrigger,
}: {
  model: ReturnType<typeof useBalanceHistoryViewModel>
  chartView: BalanceHistoryChartView
  setChartView: (view: BalanceHistoryChartView) => void
  trendMetricTrigger: Ref<HTMLButtonElement>
}) {
  const { t, i18n } = useTranslation("balanceHistory")
  const showBothCharts = useMediaQuery("(min-width: 1200px)")
  const showBreakdownRail =
    showBothCharts && model.breakdownData.entries.length > 1
  const trend = (
    <BalanceHistoryTrend
      wide={showBothCharts}
      model={model}
      metricTriggerRef={trendMetricTrigger}
    />
  )
  const breakdown = (
    <BalanceHistoryBreakdown
      model={model}
      className={
        showBreakdownRail
          ? "self-stretch border-s border-border ps-4"
          : showBothCharts
            ? "border-t border-border pt-density-3"
            : undefined
      }
    />
  )
  return (
    <Card padding="md" className="max-sm:px-[13px] sm:py-density-5">
      {showBothCharts ? (
        <div
          className={cn(
            "grid min-w-0 items-start gap-4",
            showBreakdownRail && "grid-cols-[minmax(0,1.85fr)_minmax(0,1fr)]",
          )}
        >
          {trend}
          {breakdown}
        </div>
      ) : (
        <Tabs
          value={chartView}
          onValueChange={(value) =>
            setChartView(value as BalanceHistoryChartView)
          }
          className="space-y-2"
        >
          <TabsList
            aria-label={t("charts.view")}
            variant="line"
            className={cn(
              "grid grid-cols-[1fr_minmax(max-content,1fr)] gap-0 border-b border-border [&>button]:-mb-px [&>button]:min-h-[37px] [&>button]:px-1 [&>button[data-state=active]]:font-semibold [&>button[data-state=active]]:text-primary-soft-foreground",
              i18n.language.startsWith("en") &&
                "grid-cols-[2fr_minmax(max-content,3fr)]",
            )}
          >
            <TabsTrigger value={BALANCE_HISTORY_CHART_VIEWS.Trend}>
              {t("trend.title")}
            </TabsTrigger>
            <TabsTrigger value={BALANCE_HISTORY_CHART_VIEWS.Breakdown}>
              {t("breakdown.title")}
            </TabsTrigger>
          </TabsList>
          <TabsContent value={BALANCE_HISTORY_CHART_VIEWS.Trend}>
            {trend}
          </TabsContent>
          <TabsContent value={BALANCE_HISTORY_CHART_VIEWS.Breakdown}>
            {breakdown}
          </TabsContent>
        </Tabs>
      )}
    </Card>
  )
}

import { LineChart, RefreshCw, Scissors, Settings } from "lucide-react"
import { useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { OptionsPageSettingsTitleAction } from "~/components/OptionsPageSettingsTitleAction"
import { SegmentedControl } from "~/components/SegmentedControl"
import {
  ActionGroup,
  Alert,
  Button,
  Card,
  Heading2,
  WorkflowTransitionButton,
} from "~/components/ui"
import { Spinner } from "~/components/ui/spinner"
import { BASIC_SETTINGS_TAB_IDS } from "~/constants/basicSettingsTabs"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { SETTINGS_ANCHORS } from "~/constants/settingsAnchors"
import { BALANCE_HISTORY_CHART_VIEWS } from "~/features/BalanceHistory/contracts"
import type { BalanceHistoryChartView } from "~/features/BalanceHistory/contracts"
import { createBalanceHistoryPreview } from "~/features/BalanceHistory/data/createBalanceHistoryPreview"
import BalanceHistoryAccountSummaryTable, {
  type HistoryTableHandle,
} from "~/features/BalanceHistory/reporting/BalanceHistoryAccountSummaryTable"
import { BalanceHistoryBreakdown } from "~/features/BalanceHistory/reporting/BalanceHistoryBreakdown"
import { BalanceHistoryOverview } from "~/features/BalanceHistory/reporting/BalanceHistoryOverview"
import { BalanceHistoryTrend } from "~/features/BalanceHistory/reporting/BalanceHistoryTrend"
import { useBalanceHistoryViewModel } from "~/features/BalanceHistory/workspace/useBalanceHistoryViewModel"
import { ReportPreviewNotice } from "~/features/DevPanel/ReportPreviewNotice"
import { useReportPreview } from "~/features/DevPanel/useReportPreview"
import { useMediaQuery } from "~/hooks/useMediaQuery"
import { cn } from "~/lib/utils"
import { UNSUPPORTED_BALANCE_HISTORY_VERSION } from "~/services/history/dailyBalanceHistory/constants"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"

import { BALANCE_HISTORY_TEST_IDS } from "./testIds"

const optionsEntrypoint = PRODUCT_ANALYTICS_ENTRYPOINTS.Options
const balanceHistorySurface =
  PRODUCT_ANALYTICS_SURFACE_IDS.OptionsBalanceHistoryPage
/** Render history filters and charts from the composed reporting model. */
export default function BalanceHistory() {
  const { scenario, data, exit } = useReportPreview(
    MENU_ITEM_IDS.BALANCE_HISTORY,
    {
      title: "Balance History previews",
      standard: "Dev: Preview USD balances",
      mixed: "Dev: Preview mixed balances",
    },
    createBalanceHistoryPreview,
  )
  return (
    <BalanceHistoryPage
      key={scenario ?? "saved"}
      preview={data}
      exitPreview={exit}
    />
  )
}

/** Keep preview selections isolated from the saved report. */
function BalanceHistoryPage({
  preview,
  exitPreview,
}: {
  preview?: ReturnType<typeof createBalanceHistoryPreview>
  exitPreview: () => void
}) {
  const { t } = useTranslation("balanceHistory")
  const viewModel = useBalanceHistoryViewModel(preview)
  const navigationRef = useRef<HistoryTableHandle>(null)
  const trendMetricTrigger = useRef<HTMLButtonElement>(null)
  const [chartView, setChartView] = useState<BalanceHistoryChartView>(
    BALANCE_HISTORY_CHART_VIEWS.Trend,
  )
  const showBothCharts = useMediaQuery("(min-width: 1200px)")
  const showBreakdownRail =
    showBothCharts && viewModel.breakdownData.entries.length > 1
  const {
    isInitialLoading,
    handleRefreshNow,
    handlePruneNow,
    shouldShowCashflowWarning,
    shouldShowEnableBalanceHistoryHint,
    openBalanceHistorySettings,
    snapshotAvailableDays,
    isStoreEmpty,
    currencySymbol,
    estimatedTodayIncomeEnabled,
    tableRows,
    isLoading,
    loadError,
    retryLoad,
    hasLoadedData,
  } = viewModel
  const hasReportData =
    snapshotAvailableDays > 0 ||
    viewModel.financialHistory.series.length > 0 ||
    viewModel.nativeActivity.length > 0
  return (
    <div
      className="space-y-density-3 px-3 py-density-4 sm:space-y-density-4 sm:px-6 sm:py-density-6"
      data-options-page-pending={isInitialLoading ? "" : undefined}
    >
      <header
        data-page-motion-item
        className="flex flex-wrap items-center justify-between gap-2 [overflow-wrap:anywhere]"
      >
        <div className="flex min-w-0 items-center gap-3">
          <LineChart
            aria-hidden
            className="hidden size-10 shrink-0 rounded-lg bg-primary-soft p-2 text-link sm:block"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Heading2 className="text-xl sm:text-[length:calc(1.375rem+var(--text-size-increment))]">
                {t("title")}
              </Heading2>
              <OptionsPageSettingsTitleAction
                tabId={BASIC_SETTINGS_TAB_IDS.BalanceHistory}
                anchor={SETTINGS_ANCHORS.BALANCE_HISTORY}
                analyticsAction={{
                  featureId: PRODUCT_ANALYTICS_FEATURE_IDS.BalanceHistory,
                  actionId:
                    PRODUCT_ANALYTICS_ACTION_IDS.OpenBalanceHistorySettings,
                  surfaceId: balanceHistorySurface,
                  entrypoint: optionsEntrypoint,
                }}
              />
            </div>
            <p className="sr-only text-[length:calc(0.8125rem+var(--text-size-increment))] text-muted-foreground sm:not-sr-only">
              {t("description")}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <Button
            size="sm"
            variant="outline"
            className="max-sm:px-2"
            disabled={
              !viewModel.captureEnabled ||
              Boolean(preview) ||
              viewModel.isRefreshing
            }
            aria-busy={viewModel.isRefreshing}
            onClick={() => void handleRefreshNow()}
            leftIcon={<RefreshCw className="h-4 w-4" />}
          >
            {t("actions.refreshNow")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="max-sm:px-2"
            title={t("actions.prune")}
            disabled={Boolean(preview)}
            onClick={() => void handlePruneNow()}
            leftIcon={<Scissors className="h-4 w-4" />}
          >
            <span className="max-sm:sr-only">{t("actions.prune")}</span>
          </Button>
        </div>
      </header>

      {preview && <ReportPreviewNotice exit={exitPreview} />}

      {loadError && (
        <Alert
          variant={hasLoadedData ? "warning" : "destructive"}
          title={t("messages.error.loadTitle")}
          description={
            hasLoadedData
              ? t("messages.error.lastLoadedDescription")
              : loadError === UNSUPPORTED_BALANCE_HISTORY_VERSION
                ? t("dashboard.version")
                : t("messages.error.loadDescription")
          }
          action={
            <Button
              size="sm"
              variant="outline"
              disabled={isLoading}
              aria-busy={isLoading}
              onClick={() => void retryLoad()}
            >
              {t("common:actions.retry")}
            </Button>
          }
        />
      )}

      {viewModel.paused && (
        <Alert
          variant="warning"
          title={t("dashboard.paused")}
          action={
            <WorkflowTransitionButton
              size="sm"
              variant="outline"
              onClick={openBalanceHistorySettings}
            >
              {t("dashboard.resume")}
            </WorkflowTransitionButton>
          }
        />
      )}
      {shouldShowCashflowWarning && (
        <Alert
          variant="warning"
          title={t("warnings.cashflowDisabled.title")}
          description={t("warnings.cashflowDisabled.description")}
          action={
            <WorkflowTransitionButton
              size="sm"
              variant="outline"
              onClick={openBalanceHistorySettings}
            >
              {t("hints.disabled.actions.openSettings")}
            </WorkflowTransitionButton>
          }
        />
      )}

      {loadError &&
      !hasLoadedData ? null : shouldShowEnableBalanceHistoryHint ? (
        <Alert
          variant="default"
          title={t("hints.disabled.title")}
          description={t("hints.disabled.description")}
        >
          <ActionGroup className="mt-density-3 items-stretch justify-start">
            <WorkflowTransitionButton
              size="sm"
              variant="outline"
              onClick={openBalanceHistorySettings}
              leftIcon={<Settings className="h-4 w-4" />}
              analyticsAction={{
                featureId: PRODUCT_ANALYTICS_FEATURE_IDS.BalanceHistory,
                actionId:
                  PRODUCT_ANALYTICS_ACTION_IDS.OpenBalanceHistorySettings,
                surfaceId: balanceHistorySurface,
                entrypoint: optionsEntrypoint,
              }}
            >
              {t("hints.disabled.actions.openSettings")}
            </WorkflowTransitionButton>
          </ActionGroup>
        </Alert>
      ) : (
        <>
          {!isInitialLoading && (
            <BalanceHistoryOverview
              model={viewModel}
              onViewTrend={(key) => {
                setChartView(BALANCE_HISTORY_CHART_VIEWS.Trend)
                viewModel.selectTrendMetric(key)
                requestAnimationFrame(() => trendMetricTrigger.current?.focus())
              }}
              onJump={(filter) => navigationRef.current?.jump(filter)}
            />
          )}

          {isInitialLoading ? (
            <div className="flex justify-center py-density-6" aria-busy="true">
              <Spinner aria-label={t("messages.loading.loadingData")} />
            </div>
          ) : isStoreEmpty || !hasReportData ? (
            <Card padding="md" className="space-y-density-3">
              <h2 className="text-sm font-medium">
                {isStoreEmpty ? t("empty.title") : t("emptyRange.title")}
              </h2>
              <p className="text-sm text-muted-foreground">
                {isStoreEmpty
                  ? t("empty.description")
                  : t("emptyRange.description")}
              </p>
              <ActionGroup className="flex-wrap justify-start">
                {!isStoreEmpty && viewModel.extendRangeLabel && (
                  <Button size="sm" onClick={viewModel.extendRange}>
                    {viewModel.extendRangeLabel}
                  </Button>
                )}
                {!isStoreEmpty && viewModel.hasActiveFilters && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={viewModel.resetFilters}
                  >
                    {t("common:actions.reset")}
                  </Button>
                )}
                {!viewModel.paused && (
                  <Button
                    size="sm"
                    variant={isStoreEmpty ? "default" : "outline"}
                    disabled={!!preview || viewModel.isRefreshing}
                    onClick={() => void handleRefreshNow()}
                  >
                    {t("dashboard.capture")}
                  </Button>
                )}
                {isStoreEmpty && (
                  <WorkflowTransitionButton
                    size="sm"
                    variant="outline"
                    onClick={openBalanceHistorySettings}
                  >
                    {t("hints.disabled.actions.openSettings")}
                  </WorkflowTransitionButton>
                )}
              </ActionGroup>
            </Card>
          ) : (
            <div className="space-y-density-3 sm:space-y-density-4">
              <Card padding="md" className="space-y-density-3 sm:py-density-5">
                {!showBothCharts && (
                  <SegmentedControl
                    aria-label={t("charts.view")}
                    layout="fit"
                    size="default"
                    value={chartView}
                    onValueChange={setChartView}
                    options={[
                      {
                        value: BALANCE_HISTORY_CHART_VIEWS.Trend,
                        label: t("trend.title"),
                      },
                      {
                        value: BALANCE_HISTORY_CHART_VIEWS.Breakdown,
                        label: t("breakdown.title"),
                      },
                    ]}
                  />
                )}
                <div
                  className={cn(
                    "grid min-w-0 items-start gap-6",
                    showBreakdownRail &&
                      "grid-cols-[minmax(0,2fr)_minmax(0,1fr)]",
                  )}
                >
                  {(showBothCharts ||
                    chartView === BALANCE_HISTORY_CHART_VIEWS.Trend) && (
                    <BalanceHistoryTrend
                      model={viewModel}
                      metricTriggerRef={trendMetricTrigger}
                    />
                  )}
                  {(showBothCharts ||
                    chartView === BALANCE_HISTORY_CHART_VIEWS.Breakdown) && (
                    <BalanceHistoryBreakdown
                      model={viewModel}
                      className={
                        showBreakdownRail
                          ? "self-stretch border-s border-border ps-6"
                          : showBothCharts
                            ? "border-t border-border pt-density-3"
                            : undefined
                      }
                    />
                  )}
                </div>
              </Card>

              <Card
                padding="md"
                data-testid={BALANCE_HISTORY_TEST_IDS.accountSummary}
              >
                <BalanceHistoryAccountSummaryTable
                  navigationRef={navigationRef}
                  archived={viewModel.coverage.archived}
                  pending={viewModel.coverage.pending}
                  conflicts={viewModel.conflicts}
                  rows={tableRows}
                  isLoading={isLoading}
                  currencySymbol={currencySymbol}
                  showEstimatedIncome={estimatedTodayIncomeEnabled}
                  linkAccounts={!preview}
                  financialSeries={viewModel.financialHistory.series}
                  showReferenceColumns={snapshotAvailableDays > 0}
                />
              </Card>
            </div>
          )}
        </>
      )}
    </div>
  )
}

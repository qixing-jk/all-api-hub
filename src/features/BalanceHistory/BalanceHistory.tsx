import { LineChart, RefreshCw, Scissors, Settings } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { OptionsPageSettingsTitleAction } from "~/components/OptionsPageSettingsTitleAction"
import { PageHeader } from "~/components/PageHeader"
import Tooltip from "~/components/Tooltip"
import {
  Alert,
  Button,
  Card,
  InlineMessage,
  NoticeActionButton,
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
import { BalanceHistoryCharts } from "~/features/BalanceHistory/reporting/BalanceHistoryCharts"
import { BalanceHistoryOverview } from "~/features/BalanceHistory/reporting/BalanceHistoryOverview"
import { useBalanceHistoryViewModel } from "~/features/BalanceHistory/workspace/useBalanceHistoryViewModel"
import { ReportPreviewNotice } from "~/features/DevPanel/ReportPreviewNotice"
import { useReportPreview } from "~/features/DevPanel/useReportPreview"
import { UNSUPPORTED_BALANCE_HISTORY_VERSION } from "~/services/history/dailyBalanceHistory/constants"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"

import { HistoryGuidance, HistoryHelp } from "./HistoryGuidance"
import { BALANCE_HISTORY_TEST_IDS } from "./testIds"

const settingsAnalyticsAction = {
  featureId: PRODUCT_ANALYTICS_FEATURE_IDS.BalanceHistory,
  actionId: PRODUCT_ANALYTICS_ACTION_IDS.OpenBalanceHistorySettings,
  surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsBalanceHistoryPage,
  entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
} as const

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
  const trendMetricTrigger = useRef<HTMLButtonElement | null>(null)
  const focusOnMount = useRef(false)
  const registerTrendTrigger = useCallback(
    (button: HTMLButtonElement | null) => {
      trendMetricTrigger.current = button
      if (button && focusOnMount.current) {
        focusOnMount.current = false
        button.focus()
      }
    },
    [],
  )
  const [chartView, setChartView] = useState<BalanceHistoryChartView>(
    BALANCE_HISTORY_CHART_VIEWS.Trend,
  )
  const {
    isInitialLoading,
    handleRefreshNow,
    handlePruneNow,
    shouldShowCashflowWarning,
    openBalanceHistorySettings,
    snapshotAvailableDays,
    isStoreEmpty,
    hasReportData,
    currencySymbol,
    estimatedTodayIncomeEnabled,
    tableRows,
    isLoading,
    loadError,
    retryLoad,
    hasLoadedData,
  } = viewModel
  const settingsAction = (
    <WorkflowTransitionButton
      onClick={openBalanceHistorySettings}
      leftIcon={<Settings aria-hidden className="size-4" />}
      analyticsAction={settingsAnalyticsAction}
    >
      {t("hints.disabled.actions.openSettings")}
    </WorkflowTransitionButton>
  )
  const hasHistory = hasLoadedData && !isStoreEmpty
  const showWorkspace = hasHistory && viewModel.hasEnabledAccounts
  const refreshRef = useRef<HTMLButtonElement>(null)
  const firstRefresh = useRef(false)
  useEffect(() => {
    if (firstRefresh.current && !viewModel.isRefreshing) {
      firstRefresh.current = false
      if (document.activeElement === document.body) refreshRef.current?.focus()
    }
  }, [viewModel.isRefreshing])
  return (
    <div
      className="space-y-density-3 px-3 py-density-4 sm:space-y-density-4 sm:px-6 sm:py-density-6"
      data-options-page-pending={isInitialLoading ? "" : undefined}
    >
      <PageHeader
        icon={LineChart}
        title={t("title")}
        spacing="none"
        titleActions={
          <>
            <OptionsPageSettingsTitleAction
              tabId={BASIC_SETTINGS_TAB_IDS.BalanceHistory}
              anchor={SETTINGS_ANCHORS.BALANCE_HISTORY}
              analyticsAction={settingsAnalyticsAction}
            />
            {hasHistory && (
              <HistoryHelp compact settingsAction={settingsAction} />
            )}
          </>
        }
        description={t("description")}
        actions={
          hasHistory && (
            <>
              {showWorkspace && (
                <Button
                  ref={refreshRef}
                  size="sm"
                  variant="outline"
                  className="h-auto min-h-8 max-w-full whitespace-normal"
                  disabled={
                    !viewModel.captureEnabled ||
                    Boolean(preview) ||
                    viewModel.isRefreshing
                  }
                  aria-busy={viewModel.isRefreshing}
                  onClick={() => void handleRefreshNow()}
                  leftIcon={<RefreshCw aria-hidden className="size-4" />}
                >
                  {viewModel.refreshLabel}
                </Button>
              )}
              <Tooltip
                content={t("actions.pruneHint", {
                  days: viewModel.safeRetentionDays,
                })}
                includeAccessibleDescription
              >
                <Button
                  size="sm"
                  variant="outline"
                  className="px-2"
                  aria-label={t("actions.prune")}
                  disabled={Boolean(preview)}
                  onClick={() => void handlePruneNow()}
                >
                  <Scissors aria-hidden className="size-4" />
                  <span className="sr-only pointer-coarse:not-sr-only">
                    {t("actions.prune")}
                  </span>
                </Button>
              </Tooltip>
            </>
          )
        }
      />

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
              {t("actions.reload")}
            </Button>
          }
        />
      )}

      {showWorkspace && (viewModel.paused || shouldShowCashflowWarning) && (
        <InlineMessage role="note" tone="warning">
          {viewModel.paused
            ? t("dashboard.paused")
            : t("warnings.cashflowDisabled.description")}{" "}
          <NoticeActionButton onClick={openBalanceHistorySettings}>
            {t("hints.disabled.actions.openSettings")}
          </NoticeActionButton>
        </InlineMessage>
      )}
      {isInitialLoading ? (
        <div className="flex justify-center py-density-6" aria-busy="true">
          <Spinner aria-label={t("messages.loading.loadingData")} />
        </div>
      ) : !hasLoadedData ? null : !showWorkspace ? (
        <HistoryGuidance
          model={viewModel}
          onRefresh={() => {
            firstRefresh.current = true
            void handleRefreshNow()
          }}
          settingsAction={settingsAction}
        />
      ) : (
        <>
          <BalanceHistoryOverview
            model={viewModel}
            onViewTrend={(key) => {
              setChartView(BALANCE_HISTORY_CHART_VIEWS.Trend)
              viewModel.selectTrendMetric(key)
              // The inactive tab may mount later than the next animation frame.
              if (trendMetricTrigger.current) trendMetricTrigger.current.focus()
              else focusOnMount.current = true
            }}
            onJump={(filter) => navigationRef.current?.jump(filter)}
          />
          {hasReportData && (
            <div className="space-y-density-3 sm:space-y-density-4">
              <BalanceHistoryCharts
                model={viewModel}
                chartView={chartView}
                setChartView={setChartView}
                trendMetricTrigger={registerTrendTrigger}
              />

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

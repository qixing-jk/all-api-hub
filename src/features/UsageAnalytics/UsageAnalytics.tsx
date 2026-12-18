import { BarChart3, Pause, RefreshCw, UserPlus } from "lucide-react"
import { useTranslation } from "react-i18next"

import { OptionsPageSettingsTitleAction } from "~/components/OptionsPageSettingsTitleAction"
import { PageHeader } from "~/components/PageHeader"
import { Alert, Button } from "~/components/ui"
import { BASIC_SETTINGS_TAB_IDS } from "~/constants/basicSettingsTabs"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { SETTINGS_ANCHORS } from "~/constants/settingsAnchors"
import { ACCOUNT_MANAGEMENT_ROUTE_ACTIONS } from "~/features/AccountManagement/routeParams"
import {
  HistoryEmptyState,
  HistoryHelp,
  Illustration,
  ManageHistoryAccounts,
} from "~/features/BalanceHistory/HistoryGuidance"
import { ReportPreviewNotice } from "~/features/DevPanel/ReportPreviewNotice"
import { useReportPreview } from "~/features/DevPanel/useReportPreview"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import { pushWithinOptionsPage } from "~/utils/navigation/optionsPage"

import { UsageDashboard } from "./charts/UsageDashboard"
import { createUsageAnalyticsPreview } from "./data/createUsageAnalyticsPreview"
import { USAGE_RANGE_DAYS } from "./filtering/ranges"
import UsageAnalyticsFiltersCard from "./filtering/UsageAnalyticsFiltersCard"
import { UsageHealthControls, UsageHealthSheet } from "./sync/UsageHealth"
import { USAGE_ANALYTICS_TEST_IDS } from "./testIds"
import {
  useUsageAnalyticsViewModel,
  type UsageReport,
} from "./workspace/useUsageAnalyticsViewModel"

/**
 * Options page: usage-history charts and export.
 */
export default function UsageAnalytics() {
  const { scenario, data, exit } = useReportPreview(
    MENU_ITEM_IDS.USAGE_ANALYTICS,
    {
      title: "Usage Analytics previews",
      standard: "Dev: Preview USD usage costs",
      mixed: "Dev: Preview mixed usage costs",
    },
    createUsageAnalyticsPreview,
  )
  return (
    <UsageAnalyticsPage
      key={scenario ?? "saved"}
      preview={data}
      exitPreview={exit}
    />
  )
}

/** Keep preview selections isolated from the saved report. */
function UsageAnalyticsPage({
  preview,
  exitPreview,
}: {
  preview?: ReturnType<typeof createUsageAnalyticsPreview>
  exitPreview: () => void
}) {
  const { t } = useTranslation("usageAnalytics")
  const report = useUsageAnalyticsViewModel(preview)
  const {
    data,
    filters,
    charts,
    sync,
    handleExport,
    handleOpenAccountUsageSettings,
  } = report
  const settings = (
    <Button onClick={handleOpenAccountUsageSettings}>
      {t("actions.openAccountUsageSettings")}
    </Button>
  )
  const initial = data.isLoading && !data.store
  const hasHistory = filters.availableDayKeys.length > 0
  const noMatches =
    !charts.selectionTotals.requests &&
    !charts.selectionTotals.totalTokens &&
    !charts.recordedCosts.length &&
    report.referenceCost === undefined
  const help = {
    title: t("dashboard.help"),
    description: t("description"),
    sections: [
      [t("settings.enabled"), t("settings.enabledHint")],
      [t("dashboard.health"), t("dashboard.syncHelp")],
      [t("charts.latencyHistogram.title"), t("dashboard.latencyHelp")],
      [t("common:actions.export"), t("dashboard.exportHelp")],
    ],
  }
  return (
    <div
      data-testid={USAGE_ANALYTICS_TEST_IDS.page}
      data-options-page-pending={initial ? "" : undefined}
      className="space-y-density-4 px-4 py-density-4 sm:px-6 sm:py-density-6"
    >
      <PageHeader
        icon={BarChart3}
        title={t("title")}
        description={t("description")}
        titleActions={
          <>
            <OptionsPageSettingsTitleAction
              tabId={BASIC_SETTINGS_TAB_IDS.AccountUsage}
              anchor={SETTINGS_ANCHORS.USAGE_HISTORY_SYNC}
              label={t("actions.openAccountUsageSettings")}
              analyticsAction={{
                featureId: PRODUCT_ANALYTICS_FEATURE_IDS.UsageAnalytics,
                actionId: PRODUCT_ANALYTICS_ACTION_IDS.OpenUsageSyncSettings,
                surfaceId:
                  PRODUCT_ANALYTICS_SURFACE_IDS.OptionsUsageAnalyticsHeader,
                entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
              }}
            />
            <HistoryHelp compact content={help} settingsAction={settings} />
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {!hasHistory && <UsageHealthControls report={report} />}
            {hasHistory && (
              <Button
                size="sm"
                variant="outline"
                disabled={!!preview}
                onClick={() => void handleExport()}
              >
                {t("common:actions.export")}
              </Button>
            )}
          </div>
        }
      />
      {preview && <ReportPreviewNotice exit={exitPreview} />}
      {data.loadError && (
        <Alert
          variant={data.hasLoadedData ? "warning" : "destructive"}
          title={t("messages.error.loadTitle")}
          description={
            data.hasLoadedData
              ? t("messages.error.lastLoadedDescription")
              : t("messages.error.loadDescription")
          }
          action={
            <Button
              size="sm"
              variant="outline"
              disabled={data.isLoading}
              onClick={() => void data.loadData({ trackAnalytics: true })}
            >
              {t("common:actions.retry")}
            </Button>
          }
        />
      )}
      {hasHistory && <UsageAnalyticsFiltersCard report={report} />}
      {sync.run && (
        <div
          role="progressbar"
          aria-label={t("syncTab.actions.syncing")}
          aria-valuemax={sync.run.total}
          aria-valuenow={sync.run.completed}
          className="h-1 overflow-hidden rounded-full bg-muted"
        >
          <div
            className="h-full bg-primary transition-all"
            style={{
              width: ((sync.run.completed + 0.5) / sync.run.total) * 100 + "%",
            }}
          />
        </div>
      )}
      {hasHistory && !sync.config.enabled && (
        <p className="text-sm text-muted-foreground">
          {t("dashboard.paused")}{" "}
          <Button
            variant="link"
            size="sm"
            onClick={handleOpenAccountUsageSettings}
          >
            {t("actions.openAccountUsageSettings")}
          </Button>
        </p>
      )}
      {!initial &&
        data.hasLoadedData &&
        (!hasHistory ? (
          <UsageGuidance report={report} />
        ) : noMatches ? (
          <HistoryEmptyState
            compact
            title={t("balanceHistory:emptyRange.filtered")}
            description={t("dashboard.noMatchHint")}
            icon={<BarChart3 className="size-10 text-muted-foreground" />}
          >
            <Button onClick={report.resetFilters}>
              {t("balanceHistory:actions.reset")}
            </Button>
            <Button
              variant="outline"
              onClick={() => filters.setRange(USAGE_RANGE_DAYS.Quarter)}
            >
              {t("dashboard.days", { days: USAGE_RANGE_DAYS.Quarter })}
            </Button>
          </HistoryEmptyState>
        ) : (
          <UsageDashboard report={report} />
        ))}
      {!preview && <UsageHealthSheet report={report} />}
    </div>
  )
}

/** Explain the first action available for the current account and collection state. */
function UsageGuidance({ report }: { report: UsageReport }) {
  const { t } = useTranslation("usageAnalytics")
  const { data, sync: s } = report
  const count = data.accounts.length
  const illustration = (
    <Illustration account={!s.ids.length} disabled={!!count && !s.ids.length} />
  )
  if (!count)
    return (
      <HistoryEmptyState
        icon={illustration}
        title={t("balanceHistory:empty.noAccounts")}
        description={t("dashboard.add")}
      >
        <Button
          leftIcon={<UserPlus className="size-4" />}
          onClick={() =>
            pushWithinOptionsPage("#" + MENU_ITEM_IDS.ACCOUNT, {
              action: ACCOUNT_MANAGEMENT_ROUTE_ACTIONS.Add,
            })
          }
        >
          {t("balanceHistory:actions.addAccount")}
        </Button>
      </HistoryEmptyState>
    )
  if (!s.ids.length)
    return (
      <HistoryEmptyState
        icon={illustration}
        title={t("balanceHistory:empty.allDisabled")}
        description={
          data.accounts.some(
            (a) => Object.keys(data.store?.accounts[a.id]?.daily ?? {}).length,
          )
            ? t("balanceHistory:empty.savedDisabled", { count })
            : t("dashboard.disabledHint")
        }
      >
        <ManageHistoryAccounts />
      </HistoryEmptyState>
    )
  if (!s.config.enabled)
    return (
      <HistoryEmptyState
        icon={
          <Pause
            aria-hidden
            className="size-[54px] rounded-full bg-muted p-3.5 text-muted-foreground"
          />
        }
        title={t("dashboard.paused")}
        description={t("dashboard.pausedHint")}
      >
        <Button onClick={report.handleOpenAccountUsageSettings}>
          {t("actions.openAccountUsageSettings")}
        </Button>
      </HistoryEmptyState>
    )
  const failed = s.problemCount > 0
  return (
    <HistoryEmptyState
      icon={illustration}
      title={s.run ? t("messages.loading.syncing") : t("empty.title")}
      description={failed ? t("dashboard.syncHelp") : t("dashboard.first")}
    >
      {failed ? (
        <Button onClick={() => s.setOpen(true)}>
          {t("syncTab.actions.viewStatus")}
        </Button>
      ) : (
        <Button
          disabled={s.preview || Boolean(s.run)}
          leftIcon={<RefreshCw className="size-4" />}
          onClick={() => void s.sync(s.ids)}
        >
          {t("actions.syncNow")}
        </Button>
      )}
    </HistoryEmptyState>
  )
}

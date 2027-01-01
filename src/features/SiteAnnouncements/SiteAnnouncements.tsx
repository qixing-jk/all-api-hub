import { CheckCheck, Megaphone, RefreshCw } from "lucide-react"
import { useCallback } from "react"
import { useTranslation } from "react-i18next"

import { OptionsPageSettingsTitleAction } from "~/components/OptionsPageSettingsTitleAction"
import { PageHeader } from "~/components/PageHeader"
import { Button } from "~/components/ui"
import { EmptyState } from "~/components/ui/EmptyState"
import { BASIC_SETTINGS_TAB_IDS } from "~/constants/basicSettingsTabs"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { SETTINGS_ANCHORS } from "~/constants/settingsAnchors"
import { ProductAnalyticsScope } from "~/contexts/ProductAnalyticsScopeContext"
import { useUserPreferencesContext } from "~/contexts/UserPreferencesContext"
import { useSiteAnnouncementsWorkspace } from "~/features/SiteAnnouncements/useSiteAnnouncementsWorkspace"
import {
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import { openSettingsTab } from "~/utils/navigation"
import { pushWithinOptionsPage } from "~/utils/navigation/optionsPage"

import { SiteAnnouncementsCheckStatus } from "./components/SiteAnnouncementsCheckStatus"
import { SiteAnnouncementsList } from "./components/SiteAnnouncementsList"
import { SiteAnnouncementsOverviewCard } from "./components/SiteAnnouncementsOverviewCard"
import { SiteAnnouncementsSearchBar } from "./components/SiteAnnouncementsSearchBar"
import { ALL_ANNOUNCEMENT_SITES, ANNOUNCEMENT_READ_FILTERS } from "./types"

interface SiteAnnouncementsPageProps {
  routeParams?: Record<string, string>
  refreshKey?: number
}

const textLinkClassName =
  "font-medium text-theme-600 underline-offset-2 hover:underline focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none dark:text-theme-400"

/**
 * Options page for locally cached provider-site announcements.
 */
export default function SiteAnnouncementsPage({
  routeParams,
  refreshKey,
}: SiteAnnouncementsPageProps) {
  const { t } = useTranslation(["siteAnnouncements", "common"])
  const { siteAnnouncementNotifications } = useUserPreferencesContext()
  const {
    records,
    status,
    isLoading,
    isChecking,
    siteKey,
    setSiteKey,
    searchQuery,
    setSearchQuery,
    unreadFilter,
    setUnreadFilter,
    expandedIds,
    loadError,
    reloadData,
    siteOptions,
    selectedSites,
    onlyUnsupported,
    checkingKeys,
    checkFeedback,
    canRunManualCheck,
    totalCount,
    unreadCount,
    isPollingDisabled,
    hasCachedRecords,
    showNoAccountsSetup,
    showFilteredEmptyState,
    handleCheckNow,
    handleCheckAccounts,
    handleMarkRead,
    isMarkingRead,
    handleMarkAllRead,
    toggleExpanded,
    filteredRecords,
  } = useSiteAnnouncementsWorkspace({
    routeParams,
    refreshKey,
    pollingEnabled: siteAnnouncementNotifications.enabled,
  })

  const handleOpenPollingSettings = useCallback(() => {
    void openSettingsTab(BASIC_SETTINGS_TAB_IDS.SiteAnnouncements, {
      anchor: SETTINGS_ANCHORS.SITE_ANNOUNCEMENT_NOTIFICATIONS_ENABLED,
      preserveHistory: true,
    })
  }, [])

  const handleOpenAccountManagement = useCallback(() => {
    pushWithinOptionsPage(`#${MENU_ITEM_IDS.ACCOUNT}`)
  }, [])

  return (
    <div
      className="px-4 py-density-4 sm:px-6 sm:py-density-6"
      data-options-page-pending={isLoading ? "" : undefined}
    >
      <PageHeader
        icon={Megaphone}
        title={t("title")}
        showDescriptionOnMobile
        titleActions={
          <OptionsPageSettingsTitleAction
            tabId={BASIC_SETTINGS_TAB_IDS.SiteAnnouncements}
            anchor={SETTINGS_ANCHORS.SITE_ANNOUNCEMENT_NOTIFICATIONS_ENABLED}
            label={t("actions.pollingSettings")}
          />
        }
        description={
          <>
            <span>
              {siteAnnouncementNotifications.enabled
                ? t("description.enabledSummary")
                : t("description.disabledSummary")}
            </span>{" "}
            {siteAnnouncementNotifications.enabled && (
              <>
                <span>
                  {t("description.enabledInterval", {
                    intervalMinutes:
                      siteAnnouncementNotifications.intervalMinutes,
                  })}
                </span>{" "}
              </>
            )}
            <button
              type="button"
              className={textLinkClassName}
              onClick={handleOpenPollingSettings}
            >
              {t("description.pollingSettingsLink")}
            </button>
          </>
        }
        className="mb-density-5"
        actions={
          <ProductAnalyticsScope
            entrypoint={PRODUCT_ANALYTICS_ENTRYPOINTS.Options}
            featureId={PRODUCT_ANALYTICS_FEATURE_IDS.SiteAnnouncements}
            surfaceId={
              PRODUCT_ANALYTICS_SURFACE_IDS.OptionsSiteAnnouncementsPage
            }
          >
            <Button
              size="sm"
              type="button"
              variant="outline"
              onClick={() => void handleMarkAllRead()}
              disabled={unreadCount === 0}
              leftIcon={<CheckCheck className="h-4 w-4" />}
            >
              {t("actions.markAllRead")}
            </Button>
            {!onlyUnsupported && (
              <Button
                size="sm"
                type="button"
                loading={isChecking && !checkingKeys?.length}
                disabled={!canRunManualCheck || isChecking}
                onClick={() =>
                  void handleCheckNow(
                    PRODUCT_ANALYTICS_SURFACE_IDS.OptionsSiteAnnouncementsPage,
                  )
                }
                leftIcon={<RefreshCw className="h-4 w-4" />}
              >
                {isChecking
                  ? t("common:status.checking")
                  : t("actions.checkNow")}
              </Button>
            )}
          </ProductAnalyticsScope>
        }
      />

      <SiteAnnouncementsOverviewCard
        siteKey={siteKey}
        unreadFilter={unreadFilter}
        siteOptions={siteOptions}
        status={status}
        allSitesCount={records.length}
        totalCount={totalCount}
        unreadCount={unreadCount}
        onSiteKeyChange={setSiteKey}
        onUnreadFilterChange={setUnreadFilter}
      />

      <SiteAnnouncementsSearchBar
        value={searchQuery}
        resultCount={filteredRecords.length}
        onChange={setSearchQuery}
      />

      <SiteAnnouncementsCheckStatus
        status={status}
        records={records}
        isChecking={isChecking || isLoading}
        checkingKeys={checkingKeys}
        feedback={checkFeedback}
        selectedSites={selectedSites}
        onBack={() => setSiteKey(ALL_ANNOUNCEMENT_SITES)}
        onRetryAccounts={handleCheckAccounts}
        onViewHistory={(nextSiteKey) => {
          setSiteKey(nextSiteKey)
          setSearchQuery("")
          setUnreadFilter(ANNOUNCEMENT_READ_FILTERS.All)
        }}
      />

      {isLoading ? (
        <EmptyState
          icon={<RefreshCw className="h-10 w-10 animate-spin" />}
          title={t("loading")}
        />
      ) : loadError ? (
        <EmptyState
          icon={<Megaphone className="h-10 w-10" />}
          title={loadError}
          action={{
            label: t("actions.retryLoad"),
            loadingLabel: t("common:status.checking"),
            onClick: () => void reloadData(),
            disabled: isLoading || isChecking,
            loading: isLoading,
            leftIcon: <RefreshCw className="h-4 w-4" />,
          }}
        />
      ) : filteredRecords.length === 0 ? (
        <ProductAnalyticsScope
          entrypoint={PRODUCT_ANALYTICS_ENTRYPOINTS.Options}
          featureId={PRODUCT_ANALYTICS_FEATURE_IDS.SiteAnnouncements}
          surfaceId={
            PRODUCT_ANALYTICS_SURFACE_IDS.OptionsSiteAnnouncementsEmptyState
          }
        >
          <EmptyState
            icon={<Megaphone className="h-10 w-10" />}
            title={
              showFilteredEmptyState
                ? t("empty.filtered")
                : onlyUnsupported
                  ? t("status.unsupportedTitle")
                  : showNoAccountsSetup
                    ? t("empty.noAccounts")
                    : t("empty.title")
            }
            description={
              showFilteredEmptyState ? null : onlyUnsupported ? (
                t("checkResults.unsupportedHint")
              ) : showNoAccountsSetup ? (
                t("empty.noAccountsDesc")
              ) : !hasCachedRecords ? (
                isPollingDisabled ? (
                  <>
                    <span>{t("empty.descriptionWhenPollingDisabled")}</span>{" "}
                    <button
                      type="button"
                      className={textLinkClassName}
                      onClick={handleOpenPollingSettings}
                    >
                      {t("empty.pollingSettingsLink")}
                    </button>
                  </>
                ) : (
                  t("empty.description")
                )
              ) : null
            }
            action={
              onlyUnsupported
                ? undefined
                : {
                    label: showNoAccountsSetup
                      ? t("empty.addAccount")
                      : t("actions.checkNow"),
                    loadingLabel: showNoAccountsSetup
                      ? undefined
                      : t("common:status.checking"),
                    onClick: showNoAccountsSetup
                      ? handleOpenAccountManagement
                      : () =>
                          void handleCheckNow(
                            PRODUCT_ANALYTICS_SURFACE_IDS.OptionsSiteAnnouncementsEmptyState,
                          ),
                    disabled: showNoAccountsSetup ? false : !canRunManualCheck,
                    loading: showNoAccountsSetup ? false : isChecking,
                    leftIcon: showNoAccountsSetup ? undefined : (
                      <RefreshCw className="h-4 w-4" />
                    ),
                  }
            }
          />
        </ProductAnalyticsScope>
      ) : (
        <SiteAnnouncementsList
          records={filteredRecords}
          failedSourceKeys={
            new Set(
              status
                .filter(
                  (site) =>
                    site.status === "error" &&
                    (siteKey === ALL_ANNOUNCEMENT_SITES ||
                      selectedSites.some(
                        (selected) => selected.siteKey === site.siteKey,
                      )),
                )
                .map((site) => site.siteKey),
            )
          }
          expandedIds={expandedIds}
          navigationTargetId={routeParams?.recordId}
          onToggleExpanded={toggleExpanded}
          onMarkRead={handleMarkRead}
          isMarkingRead={isMarkingRead}
        />
      )}
    </div>
  )
}

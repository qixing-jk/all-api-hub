import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { useRegisterDevPanelSection } from "~/features/DevPanel"
import { useSingleFlightActions } from "~/hooks/useSingleFlightActions"
import notify from "~/lib/notify"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { startProductAnalyticsAction } from "~/services/productAnalytics/actions"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_ERROR_CATEGORIES,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
  type ProductAnalyticsSurfaceId,
} from "~/services/productAnalytics/contracts"
import { SiteAnnouncementsMessageTypes } from "~/services/runtimeMessaging/messageTypes"
import {
  getRuntimeMessageFailureMessage,
  getRuntimeMessageToastMessage,
} from "~/services/runtimeMessaging/result"
import { sendSiteAnnouncementsMessage } from "~/services/siteAnnouncements/messaging"
import type {
  SiteAnnouncementCheckResult,
  SiteAnnouncementRecord,
  SiteAnnouncementRecordView,
  SiteAnnouncementStatusView,
} from "~/types/siteAnnouncements"
import { SITE_ANNOUNCEMENT_STATUS } from "~/types/siteAnnouncements"
import { getErrorMessage } from "~/utils/core/error"
import { createLogger } from "~/utils/core/logger"
import { showResultToast } from "~/utils/feedback/operationFeedback"

import {
  ALL_ANNOUNCEMENT_SITES,
  ANNOUNCEMENT_READ_FILTERS,
  type UnreadFilter,
} from "./types"
import { useSiteAnnouncementsDevSection } from "./useSiteAnnouncementsDevSection"
import {
  buildSiteOptions,
  filterSiteAnnouncements,
  matchesUnreadFilter,
  matchSiteAnnouncementQuery,
  sortSiteAnnouncements,
} from "./utils"

const logger = createLogger("SiteAnnouncementsPage")

/**
 * Counts enabled accounts for announcement empty-state routing.
 */
async function resolveEnabledAccountCount(): Promise<number | null> {
  try {
    const accounts = await accountQueries.getAllAccounts()
    return accounts.filter((account) => account.disabled !== true).length
  } catch (error) {
    logger.warn(
      "Failed to load accounts for site announcements empty state",
      error,
    )
    return null
  }
}

/** Owns announcement scopes, reloads, and read/check commands used by the view. */
export function useSiteAnnouncementsWorkspace({
  routeParams,
  refreshKey,
  pollingEnabled,
}: {
  routeParams?: Record<string, string>
  refreshKey?: number
  pollingEnabled: boolean
}) {
  const { t, i18n } = useTranslation(["siteAnnouncements", "common"])
  // Language changes update rendered text without restarting data loads.
  const i18nT = i18n.t
  const [records, setRecords] = useState<SiteAnnouncementRecordView[]>([])
  const [status, setStatus] = useState<SiteAnnouncementStatusView[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [checkingKeys, setCheckingKeys] = useState<string[] | null>(null)
  const isChecking = checkingKeys !== null
  const [checkFeedback, setCheckFeedback] = useState("")
  const readActions = useSingleFlightActions<string>()
  // A manual check can fetch its list before a read succeeds but finish later
  // while waiting for status. Only replay confirmations that overlap that load.
  const readsDuringLoads = useRef(new Set<Set<string>>())
  const [siteKey, setSiteKey] = useState(ALL_ANNOUNCEMENT_SITES)
  const [searchQuery, setSearchQuery] = useState("")
  const [unreadFilter, setUnreadFilter] = useState<UnreadFilter>(
    ANNOUNCEMENT_READ_FILTERS.All,
  )
  const [expandedIds, setExpandedIds] = useState<Set<string>>(
    () => new Set(routeParams?.recordId ? [routeParams.recordId] : []),
  )
  const [hasLoadError, setHasLoadError] = useState(false)
  const loadError = hasLoadError
    ? t("siteAnnouncements:messages.loadFailed")
    : null
  const [enabledAccountCount, setEnabledAccountCount] = useState<number | null>(
    null,
  )

  const loadData = useCallback(async () => {
    const confirmedReads = new Set<string>()
    readsDuringLoads.current.add(confirmedReads)
    setIsLoading(true)
    setHasLoadError(false)
    try {
      const [recordsResponse, statusResponse, nextEnabledAccountCount] =
        await Promise.all([
          sendSiteAnnouncementsMessage(
            SiteAnnouncementsMessageTypes.ListRecords,
          ),
          sendSiteAnnouncementsMessage(SiteAnnouncementsMessageTypes.GetStatus),
          resolveEnabledAccountCount(),
        ])
      setEnabledAccountCount(nextEnabledAccountCount)

      if (!recordsResponse.success) {
        showResultToast({
          success: false,
          message: getRuntimeMessageFailureMessage(
            recordsResponse,
            i18nT("siteAnnouncements:messages.loadFailed"),
          ),
          errorFallback: i18nT("siteAnnouncements:messages.loadFailed"),
        })
        setHasLoadError(true)
        return
      }

      if (!statusResponse.success) {
        showResultToast({
          success: false,
          message: getRuntimeMessageFailureMessage(
            statusResponse,
            i18nT("siteAnnouncements:messages.loadFailed"),
          ),
          errorFallback: i18nT("siteAnnouncements:messages.loadFailed"),
        })
        setHasLoadError(true)
        return
      }

      setRecords(
        confirmedReads.size
          ? recordsResponse.data.map((record) =>
              confirmedReads.has(record.id)
                ? { ...record, read: true }
                : record,
            )
          : recordsResponse.data,
      )
      setStatus(statusResponse.data)
    } catch (error) {
      setHasLoadError(true)
      showResultToast({
        success: false,
        message: getErrorMessage(error),
        errorFallback: i18nT("siteAnnouncements:messages.loadFailed"),
      })
    } finally {
      readsDuringLoads.current.delete(confirmedReads)
      setIsLoading(false)
    }
  }, [i18nT])

  useEffect(() => {
    void loadData()
  }, [loadData, refreshKey])

  // Dev-only fixture controls: a full cache and sites needing attention are
  // otherwise only reachable by polling real sites.
  useRegisterDevPanelSection(
    useSiteAnnouncementsDevSection({ records, status, refreshData: loadData }),
  )

  useEffect(() => {
    if (routeParams?.recordId) {
      setExpandedIds((prev) => new Set(prev).add(routeParams.recordId!))
    }
  }, [routeParams?.recordId])

  const siteOptions = useMemo(
    () => buildSiteOptions(records, status),
    [records, status],
  )

  // A grouped option keeps one stable value even when a status refresh changes
  // which source arrives first. Reconcile an older source selection to that
  // value before the selector can lose its visible selection.
  useEffect(() => {
    if (siteKey === ALL_ANNOUNCEMENT_SITES) return
    const option = siteOptions.find(
      (candidate) =>
        candidate.value === siteKey || candidate.sourceKeys?.includes(siteKey),
    )
    if (option && option.value !== siteKey) setSiteKey(option.value)
  }, [siteKey, siteOptions])

  const selectedSourceKeys = useMemo(
    () =>
      siteOptions.find((option) => option.value === siteKey)?.sourceKeys ??
      siteOptions.find((option) => option.sourceKeys?.includes(siteKey))
        ?.sourceKeys ?? [siteKey],
    [siteOptions, siteKey],
  )

  // The overview counters describe the selected site, so they are computed
  // before the read-state and search filters narrow the list.
  const siteScopedRecords = useMemo(
    () =>
      filterSiteAnnouncements(records, {
        siteKey,
        siteKeys: selectedSourceKeys,
        unreadFilter: ANNOUNCEMENT_READ_FILTERS.All,
      }),
    [records, siteKey, selectedSourceKeys],
  )
  // Search narrows the visible list only. Manual checks and the overview
  // counters keep following site + read-state, so a query never silently
  // rescopes which accounts a check touches.
  const visibleRecords = useMemo(
    () =>
      siteScopedRecords.filter((record) =>
        matchesUnreadFilter(record, unreadFilter),
      ),
    [siteScopedRecords, unreadFilter],
  )
  const filteredRecords = useMemo(
    () =>
      sortSiteAnnouncements(
        visibleRecords.filter((record) =>
          matchSiteAnnouncementQuery(record, searchQuery),
        ),
      ),
    [visibleRecords, searchQuery],
  )

  const selectedSites = status.filter((site) =>
    selectedSourceKeys.includes(site.siteKey),
  )
  const scopedSites =
    siteKey === ALL_ANNOUNCEMENT_SITES ? status : selectedSites
  const availableScopedSites = scopedSites.filter((site) => !site.unavailable)
  const onlyUnsupported =
    availableScopedSites.length > 0 &&
    !availableScopedSites.some((site) => site.sourceDiscoveryIncomplete) &&
    availableScopedSites.every(
      (site) => site.status === SITE_ANNOUNCEMENT_STATUS.Unsupported,
    )
  const manualCheckAccountIds = useMemo(() => {
    const byKey = new Map(status.map((site) => [site.siteKey, site]))
    const accountIds = visibleRecords.flatMap((record) => {
      const source = byKey.get(record.siteKey)
      return source?.unavailable ? [] : [source?.accountId ?? record.accountId]
    })
    // A site may have no cached announcements yet. Its polling status still
    // identifies the selected source; never turn that selection into "all".
    if (unreadFilter === ANNOUNCEMENT_READ_FILTERS.All) {
      for (const site of status) {
        if (
          siteKey !== ALL_ANNOUNCEMENT_SITES &&
          !selectedSourceKeys.includes(site.siteKey)
        )
          continue
        if (!site.unavailable) accountIds.push(site.accountId)
      }
    }
    return [...new Set(accountIds)]
  }, [visibleRecords, status, siteKey, selectedSourceKeys, unreadFilter])
  const shouldScopeManualCheck =
    records.length > 0 ||
    siteKey !== ALL_ANNOUNCEMENT_SITES ||
    unreadFilter !== ANNOUNCEMENT_READ_FILTERS.All
  const canRunManualCheck =
    !onlyUnsupported &&
    !isLoading &&
    (!shouldScopeManualCheck || manualCheckAccountIds.length > 0)
  const totalCount = siteScopedRecords.length
  const unreadCount = siteScopedRecords.filter((record) => !record.read).length
  const isPollingDisabled = !pollingEnabled
  const hasCachedRecords = records.length > 0
  const showNoAccountsSetup = enabledAccountCount === 0 && !hasCachedRecords
  // The empty state splits on what hid the list: an empty cache is a different
  // problem from a site, read-state or search scope with no match.
  const hasSearchQuery = searchQuery.trim().length > 0
  const hasActiveFilters =
    siteKey !== ALL_ANNOUNCEMENT_SITES ||
    unreadFilter !== ANNOUNCEMENT_READ_FILTERS.All
  const showFilteredEmptyState =
    hasCachedRecords &&
    filteredRecords.length === 0 &&
    (hasSearchQuery || hasActiveFilters)

  const handleCheckNow = async (
    surfaceId: ProductAnalyticsSurfaceId,
    targets?: SiteAnnouncementStatusView[],
  ) => {
    if (isLoading || isChecking || (!targets && !canRunManualCheck)) return
    const available = targets?.filter(
      (site) => !site.unavailable && site.accountId.trim(),
    )
    const siteKeys = available && [
      ...new Set(available.map((site) => site.siteKey)),
    ]
    const ids = available && [
      ...new Set(available.map((site) => site.accountId)),
    ]
    if (ids && !ids.length) {
      setCheckFeedback(t("checkResults.unavailable"))
      return
    }
    const tracker = startProductAnalyticsAction({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.SiteAnnouncements,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.CheckSiteAnnouncementsNow,
      surfaceId,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
    setCheckingKeys(siteKeys ?? [])
    setCheckFeedback("")
    try {
      const response = await sendSiteAnnouncementsMessage(
        SiteAnnouncementsMessageTypes.CheckNow,
        ids
          ? { accountIds: ids, siteKeys }
          : shouldScopeManualCheck
            ? {
                accountIds: manualCheckAccountIds,
                ...(siteKey !== ALL_ANNOUNCEMENT_SITES
                  ? { siteKeys: selectedSourceKeys }
                  : {}),
              }
            : undefined,
      )
      const success = response?.success === true
      const checkResult: SiteAnnouncementCheckResult | null | undefined =
        response.success ? response.data : undefined
      // The scheduler also returns null on an aborted run. Never claim completion
      // or replay automatically when another context may still hold the lock.
      if (response.success && (!checkResult || checkResult.checked === 0)) {
        tracker.complete(PRODUCT_ANALYTICS_RESULTS.Failure, {
          errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
        })
        const message = checkResult
          ? t("checkResults.unavailable")
          : t("checkResults.busy")
        setCheckFeedback(message)
        notify.warning(message)
        await loadData()
        return
      }
      const checkInsights =
        checkResult && typeof checkResult.checked === "number"
          ? {
              itemCount: checkResult.checked,
              successCount: Math.max(
                checkResult.checked -
                  (typeof checkResult.failed === "number"
                    ? checkResult.failed
                    : 0) -
                  (typeof checkResult.unsupported === "number"
                    ? checkResult.unsupported
                    : 0),
                0,
              ),
              failureCount:
                typeof checkResult.failed === "number" ? checkResult.failed : 0,
            }
          : undefined
      const failedCount = checkResult?.failed ?? 0
      const unsupportedCount = checkResult?.unsupported ?? 0
      const skipped = Math.max(
        0,
        (targets?.length ?? 0) - (checkResult?.checked ?? 0),
      )
      const hasPartialIssues =
        success && failedCount + unsupportedCount + skipped > 0
      if (success) {
        if (checkInsights) {
          tracker.complete(
            hasPartialIssues
              ? PRODUCT_ANALYTICS_RESULTS.Failure
              : PRODUCT_ANALYTICS_RESULTS.Success,
            {
              ...(hasPartialIssues
                ? {
                    errorCategory:
                      failedCount > 0
                        ? PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown
                        : PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unsupported,
                  }
                : {}),
              insights: checkInsights,
            },
          )
        } else {
          tracker.complete(PRODUCT_ANALYTICS_RESULTS.Success)
        }
      } else {
        tracker.complete(
          PRODUCT_ANALYTICS_RESULTS.Failure,
          checkInsights
            ? {
                errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
                insights: checkInsights,
              }
            : { errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown },
        )
      }
      if (targets && checkInsights) {
        setCheckFeedback(
          t("checkResults.result", {
            ok: checkInsights.successCount,
            failed: failedCount,
            unsupported: unsupportedCount,
            skipped,
          }),
        )
      } else if (hasPartialIssues) {
        notify.warning(
          t("messages.checkCompletedWithIssues", {
            failed: failedCount,
            unsupported: unsupportedCount,
          }),
        )
      } else {
        showResultToast({
          success,
          message: getRuntimeMessageToastMessage(response),
          successFallback: t("messages.checkCompleted"),
          errorFallback: t("messages.checkFailed"),
        })
      }
      await loadData()
    } catch (error) {
      tracker.complete(PRODUCT_ANALYTICS_RESULTS.Failure, {
        errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
      })
      showResultToast({
        success: false,
        message: getErrorMessage(error),
        errorFallback: t("messages.checkFailed"),
      })
    } finally {
      setCheckingKeys(null)
    }
  }

  const handleCheckAccounts = (sites: SiteAnnouncementStatusView[]) =>
    handleCheckNow(
      PRODUCT_ANALYTICS_SURFACE_IDS.OptionsSiteAnnouncementsPage,
      sites,
    )

  const markRead = async (recordId: string) => {
    const tracker = startProductAnalyticsAction({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.SiteAnnouncements,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.MarkAnnouncementRead,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsSiteAnnouncementCard,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
    try {
      const response = await sendSiteAnnouncementsMessage(
        SiteAnnouncementsMessageTypes.MarkRead,
        {
          recordId,
        },
      )
      if (response?.success) {
        tracker.complete(PRODUCT_ANALYTICS_RESULTS.Success)
        for (const reads of readsDuringLoads.current) reads.add(recordId)
        setRecords((current) =>
          current.map((record) =>
            record.id === recordId ? { ...record, read: true } : record,
          ),
        )
      } else {
        tracker.complete(PRODUCT_ANALYTICS_RESULTS.Failure, {
          errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
        })
        showResultToast({
          success: false,
          message: getRuntimeMessageToastMessage(response),
          errorFallback: t("messages.markReadFailed"),
        })
      }
    } catch (error) {
      tracker.complete(PRODUCT_ANALYTICS_RESULTS.Failure, {
        errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
      })
      showResultToast({
        success: false,
        message: getErrorMessage(error),
        errorFallback: t("messages.markReadFailed"),
      })
    }
  }

  const handleMarkRead = (recordId: string) =>
    readActions.run(recordId, () => markRead(recordId))

  const handleMarkAllRead = async () => {
    const tracker = startProductAnalyticsAction({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.SiteAnnouncements,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.MarkAllAnnouncementsRead,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsSiteAnnouncementsPage,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
    try {
      const keys =
        siteKey === ALL_ANNOUNCEMENT_SITES ? [undefined] : selectedSourceKeys
      const results = await Promise.allSettled(
        keys.map((key) =>
          sendSiteAnnouncementsMessage(
            SiteAnnouncementsMessageTypes.MarkAllRead,
            { siteKey: key },
          ),
        ),
      )
      const failure = results.find(
        (result) => result.status === "rejected" || !result.value?.success,
      )
      if (!failure) {
        const counts = results.flatMap((result) =>
          result.status === "fulfilled" &&
          result.value?.success &&
          typeof result.value.data === "number"
            ? [result.value.data]
            : [],
        )
        if (counts.length === results.length) {
          tracker.complete(PRODUCT_ANALYTICS_RESULTS.Success, {
            insights: {
              itemCount: counts.reduce((total, count) => total + count, 0),
            },
          })
        } else {
          tracker.complete(PRODUCT_ANALYTICS_RESULTS.Success)
        }
      } else {
        tracker.complete(PRODUCT_ANALYTICS_RESULTS.Failure, {
          errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
        })
        showResultToast({
          success: false,
          message:
            failure.status === "rejected"
              ? getErrorMessage(failure.reason)
              : getRuntimeMessageToastMessage(failure.value),
          errorFallback: t("messages.markAllReadFailed"),
        })
      }
      await loadData()
    } catch (error) {
      tracker.complete(PRODUCT_ANALYTICS_RESULTS.Failure, {
        errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
      })
      showResultToast({
        success: false,
        message: getErrorMessage(error),
        errorFallback: t("messages.markAllReadFailed"),
      })
    }
  }

  const toggleExpanded = (record: SiteAnnouncementRecord) => {
    const isExpanding = !expandedIds.has(record.id)
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (!next.has(record.id)) {
        next.add(record.id)
      } else {
        next.delete(record.id)
      }
      return next
    })

    if (
      isExpanding &&
      records.find((item) => item.id === record.id)?.canSyncRead &&
      !record.read
    ) {
      void handleMarkRead(record.id)
    }
  }

  return {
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
    reloadData: loadData,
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
    isMarkingRead: readActions.isPending,
    handleMarkAllRead,
    toggleExpanded,
    filteredRecords,
  }
}

import { useCallback, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import {
  HISTORY_CURRENCY_FILTERS,
  type HistoryCurrencyFilter,
} from "~/features/BalanceHistory/contracts"
import {
  hasUpdatedHistory,
  isHistoryStoreEmpty,
} from "~/features/BalanceHistory/reporting/reportingSelectors"
import toast from "~/lib/notify"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { sendBalanceHistoryMessage } from "~/services/history/dailyBalanceHistory/messaging"
import { dailyBalanceHistoryStorage } from "~/services/history/dailyBalanceHistory/storage"
import { startProductAnalyticsAction } from "~/services/productAnalytics/actions"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_ERROR_CATEGORIES,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import { withProtectionBypassUserCommand } from "~/services/protectionBypass/client"
import {
  PROTECTION_BYPASS_SURFACES,
  PROTECTION_BYPASS_USER_COMMANDS,
} from "~/services/protectionBypass/contracts"
import { BalanceHistoryMessageTypes } from "~/services/runtimeMessaging/messageTypes"
import { tagStorage } from "~/services/tags/tagStorage"
import type { SiteAccount, TagStore } from "~/types"
import type { DailyBalanceHistoryStore } from "~/types/dailyBalanceHistory"
import { getErrorMessage } from "~/utils/core/error"
import { createLogger } from "~/utils/core/logger"

const logger = createLogger("BalanceHistoryPage")
const optionsEntrypoint = PRODUCT_ANALYTICS_ENTRYPOINTS.Options
const balanceHistorySurface =
  PRODUCT_ANALYTICS_SURFACE_IDS.OptionsBalanceHistoryPage

/** Load snapshots and own explicit refresh/prune feedback without hiding existing content. */
export function useBalanceHistoryData(
  selectedAccountIds: string[],
  enabled = true,
  nativeCurrency: HistoryCurrencyFilter = HISTORY_CURRENCY_FILTERS.All,
) {
  const mountedRef = useRef(false)
  const loadGenerationRef = useRef(0)
  const loadingToastIdsRef = useRef(new Set<string>())
  const { t } = useTranslation("balanceHistory")
  const [totalAccounts, setTotalAccounts] = useState(0)
  const [hasDisabledHistory, setHasDisabledHistory] = useState(false)
  const [accounts, setAccounts] = useState<SiteAccount[]>([])
  const [tagStore, setTagStore] = useState<TagStore | null>(null)
  const [store, setStore] = useState<DailyBalanceHistoryStore | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  // Only the current read returns a store or null (failure). Superseded reads
  // return undefined so they cannot overwrite newer feedback.
  const loadData = useCallback(async () => {
    if (!mountedRef.current) return
    const generation = ++loadGenerationRef.current
    const isCurrent = () => generation === loadGenerationRef.current
    try {
      setIsLoading(true)
      const [nextAccounts, nextStore, nextTagStore] = await Promise.all([
        accountQueries.getAllAccountsOrThrow(),
        dailyBalanceHistoryStorage.getStore(),
        tagStorage.getTagStore(),
      ])
      if (isCurrent()) {
        setTotalAccounts(nextAccounts.length)
        // Deleted accounts can leave history behind but cannot be re-enabled.
        const disabledIds = nextAccounts
          .filter(({ disabled }) => disabled)
          .map(({ id }) => id)
        setHasDisabledHistory(!isHistoryStoreEmpty(nextStore, disabledIds))
        setAccounts(nextAccounts.filter(({ disabled }) => !disabled))
        setStore(nextStore)
        setTagStore(nextTagStore)
        setLoadError(null)
        return nextStore
      }
    } catch (error) {
      if (isCurrent()) {
        logger.error("Failed to load data", error)
        setLoadError(getErrorMessage(error, "balance_history_load_failed"))
        return null
      }
    } finally {
      if (isCurrent()) setIsLoading(false)
    }
  }, [])

  const retryLoad = useCallback(async () => {
    await loadData()
  }, [loadData])

  useEffect(() => {
    if (!enabled) return
    mountedRef.current = true
    void retryLoad()
    const loadingToastIds = loadingToastIdsRef.current
    return () => {
      mountedRef.current = false
      loadGenerationRef.current += 1
      for (const id of loadingToastIds) toast.dismiss(id)
      loadingToastIds.clear()
    }
  }, [enabled, retryLoad])

  const [isRefreshing, setRefreshing] = useState(false)
  const handleRefreshNow = useCallback(
    async (missing?: string[]) => {
      if (!mountedRef.current || missing?.length === 0) return
      const targets = missing ?? selectedAccountIds
      setRefreshing(true)
      const tracker = startProductAnalyticsAction({
        featureId: PRODUCT_ANALYTICS_FEATURE_IDS.BalanceHistory,
        actionId: PRODUCT_ANALYTICS_ACTION_IDS.RefreshBalanceHistorySnapshots,
        surfaceId: balanceHistorySurface,
        entrypoint: optionsEntrypoint,
      })
      let toastId: string | undefined
      let captureComplete = false
      try {
        toastId = toast.loading(t("messages.loading.refreshing"))
        loadingToastIdsRef.current.add(toastId)
        await withProtectionBypassUserCommand(
          PROTECTION_BYPASS_USER_COMMANDS.RefreshAllAccounts,
          PROTECTION_BYPASS_SURFACES.Options,
          async (protectionBypassExecution) => {
            const response = await sendBalanceHistoryMessage(
              BalanceHistoryMessageTypes.RefreshNow,
              {
                ...(targets.length ? { accountIds: targets } : {}),
                protectionBypassExecution,
              },
            )

            if (!response?.success) {
              throw new Error(response?.error || "Unknown error")
            }
            if (!response.data)
              throw new Error(t("messages.error.captureResultUnavailable"))

            const {
              success: captured,
              failed: uncaptured,
              refreshedCount,
            } = response.data
            // Failed requests can persist the last known balance. Keep the
            // first-use retry in place until a refresh actually succeeds.
            if (
              captured === 0 &&
              uncaptured > 0 &&
              refreshedCount === 0 &&
              isHistoryStoreEmpty(store)
            ) {
              if (mountedRef.current)
                toast.error(t("messages.error.firstRefresh"), { id: toastId })
              return
            }

            // Only a targeted retry promises to clear pending observations.
            const reloaded = missing ? await loadData() : undefined
            captureComplete =
              uncaptured === 0 &&
              (!missing ||
                (!!reloaded &&
                  hasUpdatedHistory(reloaded, missing, nativeCurrency)))
            if (mountedRef.current) {
              if (missing && reloaded === undefined) toast.dismiss(toastId)
              else if (captureComplete)
                toast.success(t("messages.success.refreshCompleted"), {
                  id: toastId,
                })
              else if (uncaptured)
                toast.warning(
                  t("messages.warning.refreshIncomplete", {
                    captured,
                    uncaptured,
                  }),
                  { id: toastId },
                )
              else
                toast.warning(
                  reloaded
                    ? t("messages.warning.missingObservations")
                    : t("messages.error.loadTitle"),
                  { id: toastId },
                )
            }
            if (!missing) await loadData()
          },
        )
        if (captureComplete) tracker.complete(PRODUCT_ANALYTICS_RESULTS.Success)
        else
          tracker.complete(PRODUCT_ANALYTICS_RESULTS.Failure, {
            errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
          })
      } catch (error) {
        if (mountedRef.current)
          toast.error(
            isHistoryStoreEmpty(store)
              ? t("messages.error.firstRefresh")
              : t("messages.error.refreshFailed", {
                  error: getErrorMessage(error),
                }),
            { id: toastId },
          )
        tracker.complete(PRODUCT_ANALYTICS_RESULTS.Failure, {
          errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
        })
      } finally {
        if (mountedRef.current) setRefreshing(false)
        if (toastId) loadingToastIdsRef.current.delete(toastId)
      }
    },
    [loadData, selectedAccountIds, nativeCurrency, store, t],
  )

  const handlePruneNow = useCallback(async () => {
    if (!mountedRef.current) return
    const tracker = startProductAnalyticsAction({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.BalanceHistory,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.PruneBalanceHistorySnapshots,
      surfaceId: balanceHistorySurface,
      entrypoint: optionsEntrypoint,
    })
    let toastId: string | undefined
    try {
      toastId = toast.loading(t("messages.loading.pruning"))
      loadingToastIdsRef.current.add(toastId)
      const response = await sendBalanceHistoryMessage(
        BalanceHistoryMessageTypes.Prune,
      )

      if (!response?.success) {
        throw new Error(response?.error || "Unknown error")
      }

      if (mountedRef.current)
        toast.success(t("messages.success.pruneCompleted"), { id: toastId })
      await loadData()
      tracker.complete(PRODUCT_ANALYTICS_RESULTS.Success)
    } catch (error) {
      if (mountedRef.current)
        toast.error(
          t("messages.error.pruneFailed", { error: getErrorMessage(error) }),
          { id: toastId },
        )
      tracker.complete(PRODUCT_ANALYTICS_RESULTS.Failure, {
        errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
      })
    } finally {
      if (toastId) loadingToastIdsRef.current.delete(toastId)
    }
  }, [loadData, t])

  return {
    accounts,
    totalAccounts,
    hasDisabledHistory,
    tagStore,
    store,
    isLoading,
    loadError,
    retryLoad,
    hasLoadedData: store !== null,
    isRefreshing,
    handleRefreshNow,
    handlePruneNow,
  }
}

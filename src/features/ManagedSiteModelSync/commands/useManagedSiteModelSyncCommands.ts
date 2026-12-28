import type { Dispatch, SetStateAction } from "react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

import type { ManagedSiteType } from "~/constants/siteType"
import {
  MANAGED_SITE_MODEL_SYNC_ACTIONS,
  type ManagedSiteModelSyncAction,
} from "~/features/ManagedSiteModelSync/commands/actionState"
import type { useManagedSiteModelSyncData } from "~/features/ManagedSiteModelSync/data/useManagedSiteModelSyncData"
import { getModelSyncHistoryItemKey } from "~/features/ManagedSiteModelSync/results/executionIdentity"
import {
  actionBarAnalyticsScope,
  hasModelSyncFailures,
  manualPanelAnalyticsScope,
  resultsTableAnalyticsScope,
  startModelSyncAnalytics,
  useModelSyncAnalytics,
} from "~/features/ManagedSiteModelSync/workspace/modelSyncAnalytics"
import {
  TAB_VALUE,
  type ManagedSiteModelSyncTabValue,
} from "~/features/ManagedSiteModelSync/workspace/modelSyncWorkspace"
import toast from "~/lib/notify"
import type { ManagedResourceRef } from "~/services/apiAdapters/contracts/managedResourceNative"
import { getManagedResourceRefKey } from "~/services/managedSites/managedResourceIdentity"
import { sendModelSyncMessage } from "~/services/models/modelSync/messaging"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ERROR_CATEGORIES,
  PRODUCT_ANALYTICS_MODE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SOURCE_KINDS,
} from "~/services/productAnalytics/contracts"
import { withProtectionBypassUserCommand } from "~/services/protectionBypass/client"
import {
  PROTECTION_BYPASS_SURFACES,
  PROTECTION_BYPASS_USER_COMMANDS,
  type ProtectionBypassExecution,
} from "~/services/protectionBypass/contracts"
import { ModelSyncMessageTypes } from "~/services/runtimeMessaging/messageTypes"
import {
  getModelSyncItemStatus,
  MODEL_SYNC_ITEM_STATUSES,
  type ExecutionResult,
} from "~/types/managedSiteModelSync"

type CommandsInput = {
  data: ReturnType<typeof useManagedSiteModelSyncData>
  canUseResource: (ref: ManagedResourceRef) => boolean
  managedSiteType: ManagedSiteType
  managedSiteConfigFingerprint: string
  isConfigMissing: boolean
  isModelSyncUnsupported: boolean
  selection: {
    historySelectedKeys: Set<string>
    manualSelectedKeys: Set<string>
    setHistorySelectedKeys: Dispatch<SetStateAction<Set<string>>>
    setManualSelectedKeys: Dispatch<SetStateAction<Set<string>>>
  }
}
/** Execute explicit sync commands against the current target session. */
export function useManagedSiteModelSyncCommands({
  data,
  canUseResource,
  managedSiteType,
  managedSiteConfigFingerprint,
  isConfigMissing,
  isModelSyncUnsupported,
  selection,
}: CommandsInput) {
  const { t } = useTranslation([
    "managedSiteModelSync",
    "settings",
    "messages",
    "common",
  ])
  const {
    lastExecution,
    channels,
    acceptExecution: setLastExecution,
    requestGate,
  } = data
  const {
    tryStart: tryStartSyncRequest,
    isCurrent: isCurrentSyncRequest,
    finish: finishSyncRequest,
  } = requestGate
  const {
    historySelectedKeys,
    manualSelectedKeys,
    setHistorySelectedKeys,
    setManualSelectedKeys,
  } = selection
  const {
    completeModelSyncExecutionAnalytics,
    completeModelSyncActionAnalytics,
  } = useModelSyncAnalytics(managedSiteType)
  const [activeAction, setActiveAction] =
    useState<ManagedSiteModelSyncAction | null>(null)
  const [runningResourceKey, setRunningResourceKey] = useState<string | null>(
    null,
  )
  useEffect(() => {
    setActiveAction(null)
    setRunningResourceKey(null)
  }, [managedSiteConfigFingerprint, isConfigMissing, isModelSyncUnsupported])
  const runManualModelSync = async <T>(
    work: (protectionBypassExecution: ProtectionBypassExecution) => Promise<T>,
  ) => {
    return await withProtectionBypassUserCommand(
      PROTECTION_BYPASS_USER_COMMANDS.SyncManagedSiteModels,
      PROTECTION_BYPASS_SURFACES.Options,
      work,
    )
  }
  /** A cancelled inventory wait leaves the last completed execution visible. */
  function notifyCancellation(
    tracker: ReturnType<typeof startModelSyncAnalytics>,
  ) {
    toast.info(t("common:status.cancelled"))
    completeModelSyncActionAnalytics(
      tracker,
      PRODUCT_ANALYTICS_RESULTS.Cancelled,
    )
  }

  /**
   * Shows a toast notification based on the execution result, highlighting any failures and providing a retry action if needed.
   */
  function notifySyncCompletion(execution: ExecutionResult) {
    const skipped = execution.statistics.skippedCount ?? 0
    if (skipped > 0 && execution.statistics.total === 0) {
      toast.info(t("messages.info.allSkipped", { skipped }))
      return
    }
    const skipSummary =
      skipped > 0 ? ` ${t("messages.skippedSummary", { skipped })}` : ""
    const limited = execution.statistics.limitedCount ?? 0
    if (limited) {
      toast.warning(
        t("common:siteWait.syncSummary", {
          success: execution.statistics.successCount,
          failed: execution.statistics.failureCount - limited,
          limited,
        }) + skipSummary,
      )
      return
    }
    if (hasModelSyncFailures(execution)) {
      toast.warning(
        t("messages.warning.syncCompletedWithFailures", {
          success: execution.statistics.successCount,
          total: execution.statistics.total,
          failed: execution.statistics.failureCount,
        }) + skipSummary,
        {
          action: {
            label: t("execution.actions.retryFailed"),
            pendingLabel: t("common:status.retrying"),
            onClick: () =>
              handleRetryFailed(
                execution.items
                  .filter(
                    (item) =>
                      getModelSyncItemStatus(item) ===
                      MODEL_SYNC_ITEM_STATUSES.Failed,
                  )
                  .map((item) => item.resourceRef),
              ),
          },
        },
      )
      return
    }

    toast.success(
      t("messages.success.syncCompleted", {
        success: execution.statistics.successCount,
        total: execution.statistics.total,
      }) + skipSummary,
    )
  }

  const retryableFailedRefs =
    lastExecution?.items.flatMap((item) =>
      getModelSyncItemStatus(item) === MODEL_SYNC_ITEM_STATUSES.Failed &&
      item.resourceRef &&
      canUseResource(item.resourceRef)
        ? [item.resourceRef]
        : [],
    ) ?? []

  /** Retries the failed resources captured by the history view or completion toast. */
  async function handleRetryFailed(resourceRefs: ManagedResourceRef[]) {
    if (!resourceRefs.length || !resourceRefs.every(canUseResource)) return
    const requestToken = tryStartSyncRequest()
    if (!requestToken) return

    const tracker = startModelSyncAnalytics({
      ...actionBarAnalyticsScope,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.RetryFailedManagedSiteModelSync,
    })

    setActiveAction(MANAGED_SITE_MODEL_SYNC_ACTIONS.RETRY_FAILED)
    try {
      const response = await runManualModelSync(
        async (protectionBypassExecution) =>
          await sendModelSyncMessage(ModelSyncMessageTypes.TriggerSelected, {
            resourceRefs,
            protectionBypassExecution,
          }),
      )

      if (!isCurrentSyncRequest(requestToken)) return

      if (response.cancelled) return notifyCancellation(tracker)
      if (response.success) {
        notifySyncCompletion(response.data)
        setLastExecution(response.data)
        completeModelSyncExecutionAnalytics(tracker, response.data, {
          mode: PRODUCT_ANALYTICS_MODE_IDS.RetryFailed,
        })
      } else {
        toast.error(t("messages.error.syncFailed", { error: response.error }))
        completeModelSyncActionAnalytics(
          tracker,
          PRODUCT_ANALYTICS_RESULTS.Failure,
          {
            errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
          },
        )
      }
    } catch (error: any) {
      if (!isCurrentSyncRequest(requestToken)) return

      toast.error(t("messages.error.syncFailed", { error: error.message }))
      completeModelSyncActionAnalytics(
        tracker,
        PRODUCT_ANALYTICS_RESULTS.Failure,
        {
          errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
        },
      )
    } finally {
      if (finishSyncRequest(requestToken)) {
        setActiveAction(null)
      }
    }
  }

  const handleRunAll = async () => {
    const requestToken = tryStartSyncRequest()
    if (!requestToken) return

    const tracker = startModelSyncAnalytics({
      ...actionBarAnalyticsScope,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.SyncAllManagedSiteModels,
    })

    setActiveAction(MANAGED_SITE_MODEL_SYNC_ACTIONS.RUN_ALL)
    try {
      // The background runner owns fresh inventory and validates the full sync batch.
      const response = await runManualModelSync(
        async (protectionBypassExecution) =>
          await sendModelSyncMessage(ModelSyncMessageTypes.TriggerAll, {
            protectionBypassExecution,
          }),
      )

      if (!isCurrentSyncRequest(requestToken)) return

      if (response.cancelled) return notifyCancellation(tracker)
      if (response.success) {
        notifySyncCompletion(response.data)
        setLastExecution(response.data)
        completeModelSyncExecutionAnalytics(tracker, response.data, {
          mode: PRODUCT_ANALYTICS_MODE_IDS.All,
        })
      } else {
        toast.error(t("messages.error.syncFailed", { error: response.error }))
        completeModelSyncActionAnalytics(
          tracker,
          PRODUCT_ANALYTICS_RESULTS.Failure,
          {
            errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
          },
        )
      }
    } catch (error: any) {
      if (!isCurrentSyncRequest(requestToken)) return

      toast.error(t("messages.error.syncFailed", { error: error.message }))
      completeModelSyncActionAnalytics(
        tracker,
        PRODUCT_ANALYTICS_RESULTS.Failure,
        {
          errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
        },
      )
    } finally {
      if (finishSyncRequest(requestToken)) {
        setActiveAction(null)
      }
    }
  }

  const handleRunSelected = async (source: ManagedSiteModelSyncTabValue) => {
    const selectedSet =
      source === TAB_VALUE.history ? historySelectedKeys : manualSelectedKeys

    const selectableItems =
      source === TAB_VALUE.history
        ? (lastExecution?.items ?? [])
        : channels.map((channel) => ({ resourceRef: channel.ref }))
    const selectedResourceRefs = selectableItems.flatMap((item) =>
      item.resourceRef &&
      canUseResource(item.resourceRef) &&
      selectedSet.has(getManagedResourceRefKey(item.resourceRef))
        ? [item.resourceRef]
        : [],
    )
    const requestToken =
      selectedResourceRefs.length > 0 ? tryStartSyncRequest() : null
    if (selectedResourceRefs.length > 0 && !requestToken) return

    const tracker = startModelSyncAnalytics({
      ...(source === TAB_VALUE.history
        ? actionBarAnalyticsScope
        : manualPanelAnalyticsScope),
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.SyncSelectedManagedSiteModels,
    })

    if (selectedResourceRefs.length === 0) {
      toast.error(t("messages.error.noSelection"))
      completeModelSyncActionAnalytics(
        tracker,
        PRODUCT_ANALYTICS_RESULTS.Skipped,
        {
          insights: {
            mode: PRODUCT_ANALYTICS_MODE_IDS.Selected,
            sourceKind:
              source === TAB_VALUE.history
                ? PRODUCT_ANALYTICS_SOURCE_KINDS.History
                : PRODUCT_ANALYTICS_SOURCE_KINDS.Manual,
            selectedCount: 0,
          },
        },
      )
      return
    }

    if (!requestToken) return

    setActiveAction(
      source === TAB_VALUE.history
        ? MANAGED_SITE_MODEL_SYNC_ACTIONS.RUN_SELECTED_HISTORY
        : MANAGED_SITE_MODEL_SYNC_ACTIONS.RUN_SELECTED_MANUAL,
    )
    try {
      const response = await runManualModelSync(
        async (protectionBypassExecution) =>
          await sendModelSyncMessage(ModelSyncMessageTypes.TriggerSelected, {
            resourceRefs: selectedResourceRefs,
            protectionBypassExecution,
          }),
      )

      if (!isCurrentSyncRequest(requestToken)) return

      if (response.cancelled) return notifyCancellation(tracker)
      if (response.success) {
        notifySyncCompletion(response.data)
        setLastExecution(response.data)
        if (source === TAB_VALUE.history) {
          setHistorySelectedKeys(new Set())
        } else {
          setManualSelectedKeys(new Set())
        }
        completeModelSyncExecutionAnalytics(tracker, response.data, {
          mode: PRODUCT_ANALYTICS_MODE_IDS.Selected,
          sourceKind:
            source === TAB_VALUE.history
              ? PRODUCT_ANALYTICS_SOURCE_KINDS.History
              : PRODUCT_ANALYTICS_SOURCE_KINDS.Manual,
          selectedCount: selectedResourceRefs.length,
        })
      } else {
        toast.error(t("messages.error.syncFailed", { error: response.error }))
        completeModelSyncActionAnalytics(
          tracker,
          PRODUCT_ANALYTICS_RESULTS.Failure,
          {
            errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
          },
        )
      }
    } catch (error: any) {
      if (!isCurrentSyncRequest(requestToken)) return

      toast.error(t("messages.error.syncFailed", { error: error.message }))
      completeModelSyncActionAnalytics(
        tracker,
        PRODUCT_ANALYTICS_RESULTS.Failure,
        {
          errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
        },
      )
    } finally {
      if (finishSyncRequest(requestToken)) {
        setActiveAction(null)
      }
    }
  }

  const handleRunSingle = async (resourceRef: ManagedResourceRef) => {
    if (!canUseResource(resourceRef)) return
    const resourceKey = getManagedResourceRefKey(resourceRef)
    const requestToken = tryStartSyncRequest()
    if (!requestToken) return

    const tracker = startModelSyncAnalytics({
      ...resultsTableAnalyticsScope,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.SyncSingleManagedSiteModel,
    })

    setRunningResourceKey(resourceKey)
    try {
      const response = await runManualModelSync(
        async (protectionBypassExecution) =>
          await sendModelSyncMessage(ModelSyncMessageTypes.TriggerSelected, {
            resourceRefs: [resourceRef],
            protectionBypassExecution,
          }),
      )

      if (!isCurrentSyncRequest(requestToken)) return

      if (response.cancelled) return notifyCancellation(tracker)
      if (response.success) {
        const newItem = response.data.items[0]

        if (newItem) {
          if (newItem.retryAt) {
            notifySyncCompletion(response.data)
          } else if (newItem.ok) {
            toast.success(
              t("messages.success.syncCompleted", {
                success: 1,
                total: 1,
              }),
            )
          } else {
            toast.error(
              t("messages.error.syncFailed", {
                error: newItem.message || "Unknown error",
              }),
            )
          }

          setLastExecution((prev) => {
            if (!prev) {
              return response.data
            }

            const updatedItems = prev.items.map((item) =>
              getModelSyncHistoryItemKey(item) === resourceKey ? newItem : item,
            )

            const successCount = updatedItems.filter(
              (item) =>
                getModelSyncItemStatus(item) ===
                MODEL_SYNC_ITEM_STATUSES.Success,
            ).length
            const failureCount = updatedItems.filter(
              (item) =>
                getModelSyncItemStatus(item) ===
                MODEL_SYNC_ITEM_STATUSES.Failed,
            ).length
            const skippedCount =
              updatedItems.length - successCount - failureCount

            return {
              ...prev,
              items: updatedItems,
              statistics: {
                ...prev.statistics,
                total: successCount + failureCount,
                successCount,
                failureCount,
                limitedCount: updatedItems.filter(
                  (item) => !item.ok && item.retryAt,
                ).length,
                ...(prev.statistics.skippedCount !== undefined ||
                skippedCount > 0
                  ? { skippedCount }
                  : {}),
              },
            }
          })
        }
        completeModelSyncExecutionAnalytics(tracker, response.data, {
          mode: PRODUCT_ANALYTICS_MODE_IDS.Single,
          sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.Row,
          selectedCount: 1,
        })
      } else {
        toast.error(t("messages.error.syncFailed", { error: response.error }))
        completeModelSyncActionAnalytics(
          tracker,
          PRODUCT_ANALYTICS_RESULTS.Failure,
          {
            errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
          },
        )
      }
    } catch (error: any) {
      if (!isCurrentSyncRequest(requestToken)) return

      toast.error(t("messages.error.syncFailed", { error: error.message }))
      completeModelSyncActionAnalytics(
        tracker,
        PRODUCT_ANALYTICS_RESULTS.Failure,
        {
          errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
        },
      )
    } finally {
      if (finishSyncRequest(requestToken)) {
        setRunningResourceKey(null)
      }
    }
  }

  return {
    activeAction,
    runningResourceKey,
    retryableFailedRefs,
    handleRetryFailed,
    handleRunAll,
    handleRunSelected,
    handleRunSingle,
  }
}

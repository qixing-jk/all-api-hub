import { useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

import { isBatchSelectableEntry } from "~/features/KeyManagement/runtimeKeyExportEligibility"
import { type KeyManagementEntry } from "~/features/KeyManagement/types"
import { saveAccountRuntimeKeysToApiCredentialProfiles } from "~/features/TokenProvisioning/secretDelivery/apiCredentialProfileSaveAction"
import { type AccountRuntimeKey } from "~/services/accounts/keys/accountRuntimeKeys"
import { startProductAnalyticsAction } from "~/services/productAnalytics/actions"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_ERROR_CATEGORIES,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import type { DisplaySiteData } from "~/types"
import {
  isResolvedManagedSiteTokenBatchExportItemInput,
  type ManagedSiteTokenBatchExportExecutionResult,
  type ManagedSiteTokenBatchExportItemInput,
} from "~/types/managedSiteTokenBatchExport"
import { createLogger } from "~/utils/core/logger"

import { useBatchSelection } from "./useBatchSelection"

const logger = createLogger("TokenList")

const isBatchSnapshotEligible = (
  items: ReadonlyArray<Pick<KeyManagementEntry, "runtimeKey">>,
  eligibilityByRuntimeKeyId: ReadonlyMap<string, boolean>,
) =>
  items.every(
    (item) => eligibilityByRuntimeKeyId.get(item.runtimeKey.id) === true,
  )

interface BatchTokenActionsInput {
  actionEntries: KeyManagementEntry[]
  filteredActionEntries: KeyManagementEntry[]
  onManagedSiteImportSuccess?: (
    runtimeKey: AccountRuntimeKey,
  ) => void | Promise<void>
}

/** Owns batch selection, eligibility, and frozen export execution snapshots. */
export function useBatchTokenActions({
  actionEntries,
  filteredActionEntries,
  onManagedSiteImportSuccess,
}: BatchTokenActionsInput) {
  const { t } = useTranslation(["keyManagement", "settings"])
  const [batchExportOpen, setBatchExportOpen] = useState(false)
  const [batchExportItems, setBatchExportItems] = useState<
    ManagedSiteTokenBatchExportItemInput[]
  >([])

  const [isBatchApiProfilesSaving, setIsBatchApiProfilesSaving] =
    useState(false)
  const eligibleEntries = useMemo(
    () => actionEntries.filter(isBatchSelectableEntry),
    [actionEntries],
  )
  const selection = useBatchSelection(eligibleEntries, filteredActionEntries)
  const { selectedEntries, clearSelection } = selection
  const selectedManagedSiteBatchItems = useMemo(
    (): ManagedSiteTokenBatchExportItemInput[] =>
      selectedEntries.map((entry) => ({
        account: entry.runtimeKey.account as DisplaySiteData,
        runtimeKey: entry.runtimeKey,
      })),
    [selectedEntries],
  )

  const currentBatchEligibilityByRuntimeKeyId = useMemo(
    () =>
      new Map(
        actionEntries.map((entry) => [
          entry.runtimeKey.id,
          isBatchSelectableEntry(entry),
        ]),
      ),
    [actionEntries],
  )
  const isBatchExportSnapshotEligible = useMemo(
    () =>
      isBatchSnapshotEligible(
        batchExportItems.filter(isResolvedManagedSiteTokenBatchExportItemInput),
        currentBatchEligibilityByRuntimeKeyId,
      ),
    [batchExportItems, currentBatchEligibilityByRuntimeKeyId],
  )

  useEffect(() => {
    if (batchExportOpen && !isBatchExportSnapshotEligible) {
      setBatchExportOpen(false)
      setBatchExportItems([])
    }
  }, [batchExportOpen, isBatchExportSnapshotEligible])

  const openBatchExportDialog = () => {
    setBatchExportItems(selectedManagedSiteBatchItems)
    setBatchExportOpen(true)
  }

  const closeBatchExportDialog = () => {
    setBatchExportOpen(false)
    setBatchExportItems([])
  }

  const handleBatchSaveToApiProfiles = async () => {
    if (selectedEntries.length === 0 || isBatchApiProfilesSaving) return

    const tracker = startProductAnalyticsAction({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.KeyManagement,
      actionId:
        PRODUCT_ANALYTICS_ACTION_IDS.SaveAccountRuntimeKeysToApiCredentialProfiles,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsKeyManagementPage,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })

    setIsBatchApiProfilesSaving(true)
    try {
      await saveAccountRuntimeKeysToApiCredentialProfiles({
        items: selectedEntries,
        t,
        logger,
        source: "TokenListBatchAction",
      })
      tracker.complete(PRODUCT_ANALYTICS_RESULTS.Success)
      clearSelection()
    } catch {
      tracker.complete(PRODUCT_ANALYTICS_RESULTS.Failure, {
        errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
      })
    } finally {
      setIsBatchApiProfilesSaving(false)
    }
  }

  const handleBatchExportCompleted = (
    result: ManagedSiteTokenBatchExportExecutionResult,
  ) => {
    if (!onManagedSiteImportSuccess) return

    const selectedTokenByIdentity = new Map(
      batchExportItems.flatMap((item) =>
        isResolvedManagedSiteTokenBatchExportItemInput(item)
          ? [[item.runtimeKey.id, item.runtimeKey] as const]
          : [],
      ),
    )

    for (const item of result.items) {
      if (!item.success) continue
      const token = selectedTokenByIdentity.get(item.id)
      if (!token) continue
      void Promise.resolve(onManagedSiteImportSuccess(token))
    }
  }

  return {
    batchExportOpen,
    batchExportItems,
    isBatchApiProfilesSaving,
    ...selection,
    selectedManagedSiteBatchItems,
    isBatchExportSnapshotEligible,
    openBatchExportDialog,
    closeBatchExportDialog,
    handleBatchSaveToApiProfiles,
    handleBatchExportCompleted,
  }
}

import { useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

import { isBatchSelectableEntry } from "~/features/KeyManagement/runtimeKeyExportEligibility"
import { type KeyManagementEntry } from "~/features/KeyManagement/types"
import { createKiloCodeAccountSelection } from "~/features/KiloCodeExport/createKiloCodeAccountSelection"
import type { KiloCodeAccountExportSelection } from "~/features/KiloCodeExport/kiloCodeAccountExport"
import { saveAccountRuntimeKeysToApiCredentialProfiles } from "~/features/TokenProvisioning/secretDelivery/apiCredentialProfileSaveAction"
import { type AccountRuntimeKey } from "~/services/accounts/keys/accountRuntimeKeys"
import { createAccountRuntimeKeyExportSource } from "~/services/accounts/utils/credentialExport"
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
import type {
  ManagedSiteTokenBatchExportExecutionResult,
  ResolvedManagedSiteTokenBatchExportItemInput,
} from "~/types/managedSiteTokenBatchExport"
import { createLogger } from "~/utils/core/logger"

import { useBatchSelection } from "./useBatchSelection"

const logger = createLogger("TokenList")

/** Keep each selected key paired with its account snapshot across both exports. */
function toBatchItem({
  runtimeKey,
}: KeyManagementEntry): ResolvedManagedSiteTokenBatchExportItemInput {
  return { account: runtimeKey.account as DisplaySiteData, runtimeKey }
}

/** Reject a frozen preview if a key rotates while the gateway choice is saving. */
function isGatewaySnapshotCurrent(
  items: ResolvedManagedSiteTokenBatchExportItemInput[],
  eligibleEntries: KeyManagementEntry[],
) {
  if (!items.length) return true
  const current = new Map(
    eligibleEntries.map((entry) => [entry.runtimeKey.id, entry]),
  )
  return items.every(({ account, runtimeKey }) => {
    const entry = current.get(runtimeKey.id)
    if (!entry || entry.runtimeKey.secret !== runtimeKey.secret) return false
    const next = toBatchItem(entry)
    return (
      createAccountRuntimeKeyExportSource(next.account, next.runtimeKey)
        .cacheKey ===
      createAccountRuntimeKeyExportSource(account, runtimeKey).cacheKey
    )
  })
}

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
    ResolvedManagedSiteTokenBatchExportItemInput[]
  >([])

  const [isBatchApiProfilesSaving, setIsBatchApiProfilesSaving] =
    useState(false)
  const eligibleEntries = useMemo(
    () => actionEntries.filter(isBatchSelectableEntry),
    [actionEntries],
  )
  const selection = useBatchSelection(eligibleEntries, filteredActionEntries)
  const { selectedEntries, clearSelection } = selection
  const selectedBatchItems = useMemo(
    () => selectedEntries.map(toBatchItem),
    [selectedEntries],
  )

  const [kiloSelections, setKiloSelections] = useState<
    KiloCodeAccountExportSelection[]
  >([])
  const getKiloSelections = () =>
    selectedBatchItems.map(({ account, runtimeKey }) =>
      createKiloCodeAccountSelection(
        account,
        runtimeKey,
        t("common:labels.token"),
      ),
    )

  // A refresh may remove a key, rotate its secret or change the linked endpoint.
  // Never silently export the remainder or replace a source the user reviewed.
  if (kiloSelections.length) {
    const current = new Map(
      getKiloSelections().map((item) => [item.selectionId, item]),
    )
    const invalidated = kiloSelections.some((item) => {
      const next = current.get(item.selectionId)
      return (
        !next ||
        next.credential.cacheKey !== item.credential.cacheKey ||
        next.providerName !== item.providerName
      )
    })
    if (invalidated) setKiloSelections([])
  }

  const isBatchExportSnapshotEligible = useMemo(
    () => isGatewaySnapshotCurrent(batchExportItems, eligibleEntries),
    [batchExportItems, eligibleEntries],
  )

  useEffect(() => {
    if (batchExportOpen && !isBatchExportSnapshotEligible) {
      setBatchExportOpen(false)
      setBatchExportItems([])
    }
  }, [batchExportOpen, isBatchExportSnapshotEligible])

  const openBatchExportDialog = () => {
    setBatchExportItems(selectedBatchItems)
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
      batchExportItems.map(({ runtimeKey }) => [runtimeKey.id, runtimeKey]),
    )

    for (const item of result.items) {
      if (!item.success) continue
      const token = selectedTokenByIdentity.get(item.id)
      if (!token) continue
      void Promise.resolve(onManagedSiteImportSuccess(token))
    }
  }

  return {
    kiloSelections,
    openKiloExport: () => setKiloSelections(getKiloSelections()),
    closeKiloExport: () => setKiloSelections([]),
    batchExportOpen,
    batchExportItems,
    isBatchApiProfilesSaving,
    ...selection,
    isBatchExportSnapshotEligible,
    openBatchExportDialog,
    closeBatchExportDialog,
    handleBatchSaveToApiProfiles,
    handleBatchExportCompleted,
  }
}

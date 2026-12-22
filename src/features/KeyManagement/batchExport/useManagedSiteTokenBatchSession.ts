import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"

import {
  PREVIEW_LOAD_ORIGINS,
  type PreviewLoadOrigin,
} from "~/constants/previewLoadOrigin"
import {
  applyResolvedChannelKeyToPreviewItem,
  countPreviewItems,
  normalizeModels,
  toModelOptions,
} from "~/features/KeyManagement/batchExport/managedSiteTokenBatchExportPreview"
import {
  getManagedSiteTokenBatchExportRetryItemIds,
  MANAGED_SITE_BATCH_EXECUTION_FAILURE_KINDS,
  mergeManagedSiteTokenBatchExportExecutionResults,
  mergeManagedSiteTokenBatchRetryPreview,
  reconcileManagedSiteTokenBatchExportPreview,
  selectManagedSiteTokenBatchPreviewInputs,
  type ManagedSiteBatchExecutionFailure,
} from "~/features/KeyManagement/batchExport/managedSiteTokenBatchExportSession"
import { getBatchSelectionChecked } from "~/features/KeyManagement/batchSelection"
import type { ManagedResourceRef } from "~/services/apiAdapters/contracts/managedResourceNative"
import {
  MANAGED_SITE_TOKEN_BATCH_IMPORT_TARGET_CHANGED_ERROR_CODE,
  ManagedSiteTokenBatchImportTargetChangedError,
} from "~/services/managedSites/batchImport/tokenBatchImportExecution"
import { prepareManagedSiteTokenBatchExportPreview } from "~/services/managedSites/batchImport/tokenBatchImportPreview"
import { getManagedResourceRefKey } from "~/services/managedSites/managedResourceIdentity"
import {
  createAutomaticProtectionBypassExecution,
  withProtectionBypassUserCommand,
} from "~/services/protectionBypass/client"
import {
  PROTECTION_BYPASS_AUTOMATIC_TRIGGERS,
  PROTECTION_BYPASS_FEATURES,
  PROTECTION_BYPASS_SURFACES,
  PROTECTION_BYPASS_USER_COMMANDS,
} from "~/services/protectionBypass/contracts"
import type {
  ManagedSiteBatchImportIntent,
  ManagedSiteTokenBatchExportExecutionResult,
  ManagedSiteTokenBatchExportItemInput,
  ManagedSiteTokenBatchExportMatchedChannel,
  ManagedSiteTokenBatchExportPreview,
  ManagedSiteTokenBatchExportPreviewItem,
} from "~/types/managedSiteTokenBatchExport"
import {
  isExecutableManagedSiteTokenBatchExportPreviewItem as isExecutablePreviewItem,
  MANAGED_SITE_TOKEN_BATCH_EXPORT_BLOCKED_REASON_CODES,
  MANAGED_SITE_TOKEN_BATCH_EXPORT_PREVIEW_STATUSES,
  MANAGED_SITE_TOKEN_BATCH_IMPORT_SOURCES,
  MANAGED_SITE_TOKEN_BATCH_IMPORT_VERIFICATIONS,
} from "~/types/managedSiteTokenBatchExport"
import { getErrorMessage } from "~/utils/core/error"

/** Owns one batch-import session, including preview edits, invalidation and retry results. */
export function useManagedSiteTokenBatchSession({
  isOpen: requestedOpen,
  staleRuntimeKeyIds,
  items,
  intent,
  managedSiteConfigFingerprint,
  isVerificationDialogOpen,
  closeVerificationDialog,
}: {
  isOpen: boolean
  staleRuntimeKeyIds?: ReadonlySet<string>
  items: ManagedSiteTokenBatchExportItemInput[]
  intent: ManagedSiteBatchImportIntent
  managedSiteConfigFingerprint: string
  isVerificationDialogOpen: boolean
  closeVerificationDialog: () => void
}) {
  const [isRunning, setIsRunning] = useState(false)
  const [executionResult, setExecutionResult] =
    useState<ManagedSiteTokenBatchExportExecutionResult | null>(null)
  const [retryItemIds, setRetryItemIds] = useState<Set<string>>(new Set())
  const runtimeKeySnapshotCurrent =
    !staleRuntimeKeyIds?.size ||
    (retryItemIds.size > 0 &&
      !Array.from(retryItemIds).some((id) => staleRuntimeKeyIds.has(id)))
  const showRetryReceipt =
    requestedOpen &&
    !runtimeKeySnapshotCurrent &&
    !isRunning &&
    retryItemIds.size > 0
  // Never start preview work for an already stale selection.
  const isOpen =
    requestedOpen &&
    (runtimeKeySnapshotCurrent || isRunning || executionResult !== null)
  const [preview, setPreview] =
    useState<ManagedSiteTokenBatchExportPreview | null>(null)
  const [activeIntent, setActiveIntent] =
    useState<ManagedSiteBatchImportIntent>(intent)
  const [intentWorkflowIsOpen, setIntentWorkflowIsOpen] = useState(isOpen)
  if (intentWorkflowIsOpen !== isOpen) {
    setIntentWorkflowIsOpen(isOpen)
    if (isOpen) {
      setActiveIntent(intent)
    }
  }
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [editedModelsByItemId, setEditedModelsByItemId] = useState<
    Map<string, string[]>
  >(new Map())
  const [isLoadingPreview, setIsLoadingPreview] = useState(false)
  const [previewLoadOrigin, setPreviewLoadOrigin] =
    useState<PreviewLoadOrigin>(null)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [executionFailure, setExecutionError] =
    useState<ManagedSiteBatchExecutionFailure | null>(null)
  const [isTargetChanged, setIsTargetChanged] = useState(false)
  const [isConfirmOpen, setIsConfirmOpen] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const [verifyingItemId, setVerifyingItemId] = useState<string | null>(null)
  const workflowSignalRef = useRef<AbortSignal | null>(null)
  const resolvedChannelKeysByItemIdRef = useRef<
    Record<string, Record<string, string>>
  >({})
  const previewRef = useRef<ManagedSiteTokenBatchExportPreview | null>(null)
  const selectedIdsRef = useRef<Set<string>>(new Set())
  const editedModelsByItemIdRef = useRef<Map<string, string[]>>(new Map())
  const retryBaselineRef = useRef<{
    result: ManagedSiteTokenBatchExportExecutionResult
    preview: ManagedSiteTokenBatchExportPreview | null
    ids: Set<string>
  } | null>(null)
  const latestItemsRef = useRef(items)
  const openedItemsRef = useRef(items)
  const wasOpenRef = useRef(false)
  const pendingPreviewLoadOriginRef = useRef<PreviewLoadOrigin>(null)
  const managedSiteConfigFingerprintRef = useRef(managedSiteConfigFingerprint)

  useLayoutEffect(() => {
    previewRef.current = preview
    selectedIdsRef.current = selectedIds
    editedModelsByItemIdRef.current = editedModelsByItemId
    latestItemsRef.current = items
  }, [editedModelsByItemId, items, preview, selectedIds])

  useEffect(() => {
    if (!isOpen) {
      setActiveIntent(intent)
    }
  }, [intent, isOpen])

  useLayoutEffect(() => {
    if (
      managedSiteConfigFingerprintRef.current !== managedSiteConfigFingerprint
    ) {
      managedSiteConfigFingerprintRef.current = managedSiteConfigFingerprint
      resolvedChannelKeysByItemIdRef.current = {}
      previewRef.current = null
      selectedIdsRef.current = new Set()
      editedModelsByItemIdRef.current = new Map()
      retryBaselineRef.current = null
      pendingPreviewLoadOriginRef.current = null
      setPreview(null)
      setSelectedIds(new Set())
      setEditedModelsByItemId(new Map())
      setPreviewError(null)
      setExecutionError(null)
      setIsTargetChanged(false)
      setIsConfirmOpen(false)
      setIsRunning(false)
      setExecutionResult(null)
      setRetryItemIds(new Set())
      setVerifyingItemId(null)
      setIsLoadingPreview(isOpen)
      closeVerificationDialog()
    }

    if (!isOpen) return

    // The signal also invalidates credential writes waiting inside a native adapter.
    const controller = new AbortController()
    workflowSignalRef.current = controller.signal
    return () => {
      workflowSignalRef.current = null
      controller.abort()
    }
  }, [closeVerificationDialog, isOpen, managedSiteConfigFingerprint])

  useEffect(() => {
    if (!isOpen && isVerificationDialogOpen) {
      closeVerificationDialog()
    }
  }, [closeVerificationDialog, isOpen, isVerificationDialogOpen])

  useEffect(() => {
    // A stale retry returns to the receipt. Unchanged failures can still retry.
    if (showRetryReceipt) return
    if (!isOpen) {
      setPreview(null)
      setSelectedIds(new Set())
      setEditedModelsByItemId(new Map())
      setIsLoadingPreview(false)
      setPreviewLoadOrigin(null)
      setPreviewError(null)
      setExecutionError(null)
      setIsTargetChanged(false)
      setIsConfirmOpen(false)
      setIsRunning(false)
      setExecutionResult(null)
      setRetryItemIds(new Set())
      setRefreshKey(0)
      setVerifyingItemId(null)
      wasOpenRef.current = false
      pendingPreviewLoadOriginRef.current = null
      resolvedChannelKeysByItemIdRef.current = {}
      retryBaselineRef.current = null
      return
    }

    if (!wasOpenRef.current) {
      openedItemsRef.current = latestItemsRef.current
      wasOpenRef.current = true
    }

    const previewController = new AbortController()
    const requestOrigin =
      pendingPreviewLoadOriginRef.current ?? PREVIEW_LOAD_ORIGINS.AUTOMATIC
    pendingPreviewLoadOriginRef.current = null
    setPreviewLoadOrigin(requestOrigin)
    if (requestOrigin === PREVIEW_LOAD_ORIGINS.AUTOMATIC) {
      setPreview(null)
      setSelectedIds(new Set())
      setEditedModelsByItemId(new Map())
    }
    setPreviewError(null)
    setExecutionError(null)
    setIsTargetChanged(false)
    setExecutionResult(null)
    setIsLoadingPreview(true)
    const workflow = workflowSignalRef.current
    const isPreviewActive = () =>
      !previewController.signal.aborted && workflow?.aborted === false
    const retryBaseline = retryBaselineRef.current
    const retryIds = retryBaseline?.ids ?? null
    const previewInputs = selectManagedSiteTokenBatchPreviewInputs(
      openedItemsRef.current,
      retryIds,
    )

    void (async () => {
      try {
        const preparePreview = (
          protectionBypassExecution: Parameters<
            typeof prepareManagedSiteTokenBatchExportPreview
          >[0]["protectionBypassExecution"],
        ) =>
          prepareManagedSiteTokenBatchExportPreview({
            items: previewInputs,
            intent: activeIntent,
            resolvedChannelKeysByItemId: resolvedChannelKeysByItemIdRef.current,
            protectionBypassExecution,
            signal: previewController.signal,
          })
        const nextPreview =
          requestOrigin === PREVIEW_LOAD_ORIGINS.MANUAL
            ? await withProtectionBypassUserCommand(
                PROTECTION_BYPASS_USER_COMMANDS.ManageApiKeys,
                PROTECTION_BYPASS_SURFACES.Options,
                preparePreview,
              )
            : await preparePreview(
                createAutomaticProtectionBypassExecution(
                  PROTECTION_BYPASS_FEATURES.KeyManagement,
                  PROTECTION_BYPASS_AUTOMATIC_TRIGGERS.UiLifecycle,
                  PROTECTION_BYPASS_SURFACES.Options,
                ),
              )
        if (!isPreviewActive()) return
        const previousPreview = retryBaseline
          ? retryBaseline.preview
          : previewRef.current
        if (
          retryIds &&
          (!previousPreview ||
            previousPreview.targetFingerprint !== nextPreview.targetFingerprint)
        ) {
          throw new ManagedSiteTokenBatchImportTargetChangedError()
        }
        const combinedPreview = mergeManagedSiteTokenBatchRetryPreview(
          previousPreview,
          nextPreview,
          retryIds,
        )
        const reconciled = reconcileManagedSiteTokenBatchExportPreview({
          // Recovering from a preview error clears the visible preview. Keep
          // retained rows out of the default selection on the next attempt.
          previousPreview: previewRef.current ?? previousPreview,
          nextPreview: combinedPreview,
          selectedIds: selectedIdsRef.current,
          editedModelsByItemId: editedModelsByItemIdRef.current,
        })
        setPreview(reconciled.preview)
        setSelectedIds(reconciled.selectedIds)
      } catch (error) {
        if (!isPreviewActive()) return
        setPreviewError(getErrorMessage(error))
      } finally {
        if (isPreviewActive()) {
          setIsLoadingPreview(false)
          setPreviewLoadOrigin(null)
        }
      }
    })()

    return () => previewController.abort()
  }, [
    activeIntent,
    isOpen,
    managedSiteConfigFingerprint,
    refreshKey,
    showRetryReceipt,
  ])

  const executableItems = useMemo(
    () =>
      preview?.items.filter(
        (item) =>
          isExecutablePreviewItem(item) &&
          (retryItemIds.size === 0 || retryItemIds.has(item.id)),
      ) ?? [],
    [preview, retryItemIds],
  )
  const selectedExecutableCount = executableItems.filter((item) =>
    selectedIds.has(item.id),
  ).length
  const executableSelectionChecked = getBatchSelectionChecked(
    selectedExecutableCount,
    executableItems.length,
  )
  const allExecutableSelected = executableSelectionChecked === true

  const selectedExecutionIds = useMemo(
    () => Array.from(selectedIds),
    [selectedIds],
  )
  const modelOptions = useMemo(
    () =>
      toModelOptions(
        normalizeModels(
          preview?.items.flatMap((item) => item.draft?.models ?? []) ?? [],
        ),
      ),
    [preview],
  )

  const handleRefreshPreview = () => {
    if (
      isLoadingPreview ||
      pendingPreviewLoadOriginRef.current ||
      isRunning ||
      verifyingItemId
    ) {
      return
    }
    if (isVerificationDialogOpen) return
    pendingPreviewLoadOriginRef.current = PREVIEW_LOAD_ORIGINS.MANUAL
    setPreviewLoadOrigin(PREVIEW_LOAD_ORIGINS.MANUAL)
    setIsLoadingPreview(true)
    setExecutionError(null)
    setIsTargetChanged(false)
    setRefreshKey((value) => value + 1)
  }

  const handleRetryPreview = () => {
    handleRefreshPreview()
    if (pendingPreviewLoadOriginRef.current === PREVIEW_LOAD_ORIGINS.MANUAL) {
      setPreviewError(null)
      setPreview(null)
    }
  }

  const handleUseCompleteChecks = () => {
    if (
      activeIntent.source !==
        MANAGED_SITE_TOKEN_BATCH_IMPORT_SOURCES.REPAIR_CREATED ||
      activeIntent.verification !==
        MANAGED_SITE_TOKEN_BATCH_IMPORT_VERIFICATIONS.TRUSTED_NEW ||
      isLoadingPreview ||
      isRunning ||
      verifyingItemId ||
      isVerificationDialogOpen
    ) {
      return
    }

    pendingPreviewLoadOriginRef.current = PREVIEW_LOAD_ORIGINS.MANUAL
    setActiveIntent({
      source: MANAGED_SITE_TOKEN_BATCH_IMPORT_SOURCES.REPAIR_CREATED,
      verification: MANAGED_SITE_TOKEN_BATCH_IMPORT_VERIFICATIONS.COMPLETE,
    })
    setPreviewLoadOrigin(PREVIEW_LOAD_ORIGINS.MANUAL)
    setExecutionError(null)
    setIsTargetChanged(false)
    setIsLoadingPreview(true)
    setRefreshKey((value) => value + 1)
  }

  const retryReceipt = showRetryReceipt ? retryBaselineRef.current : null
  const receipt = retryReceipt ? retryReceipt.result : executionResult
  const receiptPreview = retryReceipt ? retryReceipt.preview : preview
  const retryableIds = receipt
    ? getManagedSiteTokenBatchExportRetryItemIds(receipt).filter(
        (id) => !staleRuntimeKeyIds?.has(id),
      )
    : []
  const canRetry = retryableIds.length > 0
  const handleRetry = () => {
    if (
      !receipt ||
      !canRetry ||
      isRunning ||
      (!showRetryReceipt && (isLoadingPreview || verifyingItemId)) ||
      isVerificationDialogOpen
    ) {
      return
    }

    const ids = new Set(retryableIds)
    retryBaselineRef.current = { result: receipt, preview: receiptPreview, ids }
    setRetryItemIds(ids)
    setSelectedIds(new Set(ids))
    setIsConfirmOpen(false)
    setVerifyingItemId(null)
    setExecutionResult(null)
    setActiveIntent({
      source: activeIntent.source,
      verification: MANAGED_SITE_TOKEN_BATCH_IMPORT_VERIFICATIONS.COMPLETE,
    })
    pendingPreviewLoadOriginRef.current = PREVIEW_LOAD_ORIGINS.MANUAL
    setPreviewLoadOrigin(PREVIEW_LOAD_ORIGINS.MANUAL)
    setPreviewError(null)
    setExecutionError(null)
    setIsTargetChanged(false)
    setIsLoadingPreview(true)
    setRefreshKey((value) => value + 1)
  }

  const mergeResolvedChannelKeyForItem = (
    itemId: string,
    resourceRef: ManagedResourceRef,
    key: string,
  ) => {
    resolvedChannelKeysByItemIdRef.current = {
      ...resolvedChannelKeysByItemIdRef.current,
      [itemId]: {
        ...(resolvedChannelKeysByItemIdRef.current[itemId] ?? {}),
        [getManagedResourceRefKey(resourceRef)]: key,
      },
    }
  }

  const applyResolvedChannelKeyForItem = (
    item: ManagedSiteTokenBatchExportPreviewItem,
    candidate: ManagedSiteTokenBatchExportMatchedChannel,
    resolvedKey: string,
  ) => {
    setPreview((currentPreview) => {
      if (!currentPreview) return currentPreview

      const nextItems = currentPreview.items.map((previewItem) =>
        previewItem.id === item.id
          ? applyResolvedChannelKeyToPreviewItem({
              item: previewItem,
              candidate,
              resolvedKey,
              siteType: currentPreview.siteType,
            })
          : previewItem,
      )

      return {
        ...currentPreview,
        items: nextItems,
        ...countPreviewItems(nextItems),
      }
    })
    setSelectedIds((currentSelectedIds) => {
      const nextSelectedIds = new Set(currentSelectedIds)
      const currentPreviewItem =
        previewRef.current?.items.find(
          (previewItem) => previewItem.id === item.id,
        ) ?? item
      const updatedItem = applyResolvedChannelKeyToPreviewItem({
        item: currentPreviewItem,
        candidate,
        resolvedKey,
        siteType: previewRef.current?.siteType,
      })

      if (
        updatedItem.status ===
        MANAGED_SITE_TOKEN_BATCH_EXPORT_PREVIEW_STATUSES.SKIPPED
      ) {
        nextSelectedIds.delete(item.id)
      }

      return nextSelectedIds
    })
  }

  const handleToggleAll = () => {
    if (!preview || executionResult || isRunning) return
    updatePreviewSelection(
      allExecutableSelected
        ? new Set()
        : new Set(executableItems.map((item) => item.id)),
    )
  }

  const handleToggleItem = (item: ManagedSiteTokenBatchExportPreviewItem) => {
    if (
      !isExecutablePreviewItem(item) ||
      executionResult ||
      isRunning ||
      (retryItemIds.size > 0 && !retryItemIds.has(item.id))
    )
      return
    const next = new Set(selectedIdsRef.current)
    if (next.has(item.id)) {
      next.delete(item.id)
    } else {
      next.add(item.id)
    }
    updatePreviewSelection(next)
  }

  const updatePreviewSelection = (
    nextSelectedIds: Set<string>,
    nextEditedModels = editedModelsByItemIdRef.current,
  ) => {
    const currentPreview = previewRef.current
    if (!currentPreview) return
    const reconciled = reconcileManagedSiteTokenBatchExportPreview({
      previousPreview: currentPreview,
      nextPreview: currentPreview,
      selectedIds: nextSelectedIds,
      editedModelsByItemId: nextEditedModels,
    })
    previewRef.current = reconciled.preview
    selectedIdsRef.current = reconciled.selectedIds
    setPreview(reconciled.preview)
    setSelectedIds(reconciled.selectedIds)
  }

  const handleItemModelsChange = (
    item: ManagedSiteTokenBatchExportPreviewItem,
    models: string[],
  ) => {
    if (
      !item.draft ||
      executionResult ||
      isRunning ||
      (retryItemIds.size > 0 && !retryItemIds.has(item.id))
    )
      return

    const normalizedModels = normalizeModels(models)

    const nextEditedModels = new Map(editedModelsByItemIdRef.current)
    nextEditedModels.set(item.id, normalizedModels)
    editedModelsByItemIdRef.current = nextEditedModels
    setEditedModelsByItemId(nextEditedModels)
    const nextSelectedIds = new Set(selectedIdsRef.current)
    if (normalizedModels.length === 0) {
      nextSelectedIds.delete(item.id)
    } else if (
      item.status ===
        MANAGED_SITE_TOKEN_BATCH_EXPORT_PREVIEW_STATUSES.BLOCKED &&
      item.blockingReasonCode ===
        MANAGED_SITE_TOKEN_BATCH_EXPORT_BLOCKED_REASON_CODES.MODELS_REQUIRED
    ) {
      nextSelectedIds.add(item.id)
    }
    updatePreviewSelection(nextSelectedIds, nextEditedModels)
  }

  const captureWorkflow = () => {
    const signal = workflowSignalRef.current
    return { signal, isActive: () => signal?.aborted === false }
  }
  const beginExecution = () => {
    setIsConfirmOpen(false)
    setIsRunning(true)
    setExecutionError(null)
    setIsTargetChanged(false)
  }
  const completeExecution = (
    result: ManagedSiteTokenBatchExportExecutionResult,
  ) => {
    const cumulativeResult = mergeManagedSiteTokenBatchExportExecutionResults(
      retryBaselineRef.current?.result ?? null,
      result,
      // Match the submitted selection, including rows skipped during preparation.
      // Unchecked candidates keep their previous result and remain retryable.
      selectedIds,
    )
    retryBaselineRef.current = null
    setRetryItemIds(new Set())
    setExecutionResult(cumulativeResult)
    return cumulativeResult
  }
  const failExecution = (error: unknown) => {
    const targetChanged =
      error instanceof ManagedSiteTokenBatchImportTargetChangedError ||
      (typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code ===
          MANAGED_SITE_TOKEN_BATCH_IMPORT_TARGET_CHANGED_ERROR_CODE)
    setIsTargetChanged(targetChanged)
    setExecutionError(
      targetChanged
        ? { kind: MANAGED_SITE_BATCH_EXECUTION_FAILURE_KINDS.TARGET_CHANGED }
        : {
            kind: MANAGED_SITE_BATCH_EXECUTION_FAILURE_KINDS.UPSTREAM,
            message: getErrorMessage(error),
          },
    )
    if (retryBaselineRef.current) {
      setExecutionResult(retryBaselineRef.current.result)
      retryBaselineRef.current = null
      setRetryItemIds(new Set())
    }
  }
  return {
    preview: receiptPreview,
    canRetry,
    activeIntent,
    selectedIds,
    modelOptions,
    previewError: showRetryReceipt ? null : previewError,
    executionFailure,
    isTargetChanged,
    isLoadingPreview: !showRetryReceipt && isLoadingPreview,
    previewLoadOrigin: showRetryReceipt ? null : previewLoadOrigin,
    isRunning,
    executionResult: receipt,
    retainedExecutionItems:
      retryBaselineRef.current?.result.items.filter(
        (item) => !retryItemIds.has(item.id),
      ) ?? [],
    retryItemIds,
    isConfirmOpen: !showRetryReceipt && isConfirmOpen,
    verifyingItemId,
    selectedExecutionIds,
    executableItems,
    selectedExecutableCount,
    executableSelectionChecked,
    captureWorkflow,
    beginExecution,
    completeExecution,
    failExecution,
    finishExecution: () => setIsRunning(false),
    showConfirmation: () => setIsConfirmOpen(true),
    closeConfirmation: () => setIsConfirmOpen(false),
    setVerificationProgress: setVerifyingItemId,
    setVerificationFailure: (message: string | null) =>
      setExecutionError(
        message === null
          ? null
          : {
              kind: MANAGED_SITE_BATCH_EXECUTION_FAILURE_KINDS.VERIFICATION,
              message,
            },
      ),
    resolveChannelKey: (
      item: ManagedSiteTokenBatchExportPreviewItem,
      candidate: ManagedSiteTokenBatchExportMatchedChannel,
      key: string,
    ) => {
      mergeResolvedChannelKeyForItem(item.id, candidate.ref, key)
      applyResolvedChannelKeyForItem(item, candidate, key)
    },
    handleRefreshPreview,
    handleRetryPreview,
    handleUseCompleteChecks,
    handleRetry,
    handleToggleAll,
    handleToggleItem,
    handleItemModelsChange,
  }
}

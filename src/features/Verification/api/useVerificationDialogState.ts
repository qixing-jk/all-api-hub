import { useCallback, useEffect, useRef, useState } from "react"

import {
  orderCatalogHistoryWrite,
  pendingCatalogWrite,
  trackCatalogClear,
  usePendingCatalogClear,
  usePendingCatalogWrite,
} from "~/features/Verification/api/catalogHistoryClears"
import {
  buildProbeState,
  createIdleProbe,
  extractProbeResults,
} from "~/features/Verification/api/probeState"
import type { ProbeItemState } from "~/features/Verification/api/types"
import {
  API_VERIFICATION_PROBE_IDS,
  type ApiVerificationApiType,
  type ApiVerificationProbeId,
  type ModelProbeScope,
} from "~/services/verification/aiApiVerification"
import {
  createVerificationHistorySummary,
  serializeVerificationHistoryTarget,
  verificationResultHistoryStorage,
  type ApiVerificationHistorySummary,
  type ApiVerificationHistoryTarget,
} from "~/services/verification/verificationResultHistory"
import { createLogger } from "~/utils/core/logger"

const logger = createLogger("VerificationDialogState")

/** Keep current work and the key's inventory when rolling back a failed clear. */
function restoreMissingRows(
  rows: ProbeItemState[],
  previous: ProbeItemState[],
) {
  return rows.map((row) => {
    if (row.result || row.isRunning || !row.definition.requiresModelId)
      return row
    const old = previous.find(
      (item) => item.definition.id === row.definition.id,
    )
    return old?.result ? old : row
  })
}

type LoadVerificationHistoryParams = {
  apiType: ApiVerificationApiType
  isCancelled?: () => boolean
  onResolvedModelId?: (modelId: string) => void
  shouldApplySummaryToProbes?: (
    summary: ApiVerificationHistorySummary,
  ) => boolean
}

/**
 * Shared probe + persisted-summary state for verification dialogs.
 */
export function useVerificationDialogState(
  historyTarget: ApiVerificationHistoryTarget | null,
  modelModality?: ModelProbeScope,
  context?: {
    apiType: ApiVerificationApiType
    isOpen: boolean
    separateInventory?: boolean
  },
) {
  const [probes, setProbeState] = useState<ProbeItemState[]>([])
  const [persistedSummary, setPersistedSummaryState] =
    useState<ApiVerificationHistorySummary | null>(null)

  const probesRef = useRef<ProbeItemState[]>([])
  const persistedSummaryRef = useRef<ApiVerificationHistorySummary | null>(null)
  const loadTokenRef = useRef(0)
  const waitingReadToken = useRef<number | null>(null)
  const rolledBackTarget = useRef<ApiVerificationHistoryTarget | null>(null)
  const modalityRef = useRef(modelModality)
  modalityRef.current = modelModality
  // Key inventory can change while a model history operation is awaiting storage.
  const separateInventory = context?.separateInventory
  const currentTarget = useRef(historyTarget)
  currentTarget.current = historyTarget
  const pendingClear = usePendingCatalogClear(
    separateInventory ? historyTarget : null,
  )
  const pendingWrite = usePendingCatalogWrite(
    separateInventory ? historyTarget : null,
  )
  const [restoringTarget, setRestoringTarget] =
    useState<ApiVerificationHistoryTarget | null>(null)
  const currentInventory = useCallback(
    () =>
      separateInventory
        ? probesRef.current.find(
            (probe) =>
              probe.definition.id === API_VERIFICATION_PROBE_IDS.Models &&
              !probe.historical,
          )
        : undefined,
    [separateInventory],
  )

  const applyProbes = useCallback(
    (next: ProbeItemState[], invalidatePendingLoad = true) => {
      if (invalidatePendingLoad) {
        loadTokenRef.current += 1
      }

      probesRef.current = next
      setProbeState(next)
    },
    [],
  )

  const applyPersistedSummary = useCallback(
    (
      next: ApiVerificationHistorySummary | null,
      invalidatePendingLoad = true,
    ) => {
      if (invalidatePendingLoad) {
        loadTokenRef.current += 1
      }

      persistedSummaryRef.current = next
      setPersistedSummaryState(next)
    },
    [],
  )

  const previousContextRef = useRef({
    apiType: context?.apiType,
    modelModality,
  })
  const contextApiType = context?.apiType
  const isOpen = context?.isOpen
  useEffect(() => {
    const previous = previousContextRef.current
    previousContextRef.current = { apiType: contextApiType, modelModality }
    if (!isOpen || !contextApiType) return
    if (
      previous.apiType === contextApiType &&
      previous.modelModality === modelModality
    )
      return

    const protocolChanged = previous.apiType !== contextApiType
    const summary = persistedSummaryRef.current
    const next = buildProbeState(
      contextApiType,
      protocolChanged && summary?.apiType === contextApiType ? summary : null,
      modelModality,
    )
    const existing = new Map(
      probesRef.current.map((probe) => [probe.definition.id, probe]),
    )
    applyProbes(
      next.map((probe) => {
        const retained = !protocolChanged
          ? existing.get(probe.definition.id)
          : undefined
        return retained ? { ...retained, definition: probe.definition } : probe
      }),
      // A replacement dialog awaiting a clear must still restore the saved
      // summary on failure. It will match against the protocol at read time.
      waitingReadToken.current !== loadTokenRef.current,
    )
  }, [contextApiType, isOpen, modelModality, applyProbes])

  const persistCurrentResults = useCallback(
    async (
      nextApiType: ApiVerificationApiType,
      nextProbes: ProbeItemState[],
      preferredModelId?: string,
      nextHistoryTarget: ApiVerificationHistoryTarget | null = historyTarget,
      completedProbe?: ApiVerificationProbeId,
    ) => {
      if (!nextHistoryTarget) return null

      const requestToken = ++loadTokenRef.current
      const reconcile = Boolean(
        separateInventory &&
        (pendingWrite ||
          restoringTarget === nextHistoryTarget ||
          rolledBackTarget.current === nextHistoryTarget ||
          pendingCatalogWrite(nextHistoryTarget)),
      )
      const save = async () => {
        let rows = nextProbes
        let saved: ApiVerificationHistorySummary | null | undefined
        // Only the just-completed row belongs to this save. A rolled-back
        // screen or a still-loading replacement dialog is not a store snapshot.
        const mergeRows = (
          current: ProbeItemState[],
          summary: ApiVerificationHistorySummary | null,
        ) => {
          const restored = buildProbeState(
            nextApiType,
            summary?.apiType === nextApiType ? summary : null,
            modelModality,
          )
          return current.map((row) => {
            if (
              !row.definition.requiresModelId ||
              row.definition.id === completedProbe
            )
              return row
            return (
              restored.find(
                (item) => item.definition.id === row.definition.id,
              ) ?? row
            )
          })
        }
        const failedClear = pendingClear && !(await pendingClear)
        if (failedClear || reconcile) {
          const readSaved = () =>
            verificationResultHistoryStorage.getLatestSummary(nextHistoryTarget)
          try {
            // Retry only the local read, never the model request.
            saved = await readSaved().catch(readSaved)
          } catch (error) {
            logger.error("Failed to read history after deletion failed", {
              error,
            })
            return null
          }
          rows = mergeRows(nextProbes, saved)
        }
        const nextSummary = createVerificationHistorySummary({
          target: nextHistoryTarget,
          apiType: nextApiType,
          results: extractProbeResults(rows),
          preferredModelId,
        })
        if (!nextSummary) return null

        let persisted: ApiVerificationHistorySummary | null
        let committed = true
        try {
          if (saved === undefined) {
            persisted =
              await verificationResultHistoryStorage.upsertLatestSummary(
                nextSummary,
              )
          } else {
            const recovery =
              await verificationResultHistoryStorage.recoverLatestSummary(
                nextSummary,
                saved,
              )
            persisted = recovery.summary
            committed = recovery.committed
          }
        } catch (error) {
          // History is optional; a storage failure must not replace live probe results.
          logger.error("Failed to persist verification history", { error })
          return null
        }
        if (loadTokenRef.current !== requestToken) {
          return persisted
        }

        if (saved !== undefined) {
          const current = probesRef.current
          const refreshed = mergeRows(current, persisted)
          applyProbes(
            refreshed.map((row, index) =>
              current[index]!.isRunning ? current[index]! : row,
            ),
            false,
          )
          // A skipped write leaves the new probe visible only in this view.
          // A later probe must not save that superseded row again.
          rolledBackTarget.current = committed ? null : nextHistoryTarget
        }
        applyPersistedSummary(persisted, false)
        return persisted
      }
      return separateInventory
        ? orderCatalogHistoryWrite(
            serializeVerificationHistoryTarget(nextHistoryTarget),
            save,
            Boolean(pendingClear || reconcile),
          )
        : save()
    },
    [
      applyPersistedSummary,
      applyProbes,
      historyTarget,
      modelModality,
      separateInventory,
      pendingClear,
      pendingWrite,
      restoringTarget,
    ],
  )

  const clearVerificationHistory = useCallback(
    async (
      apiType: ApiVerificationApiType,
      target: ApiVerificationHistoryTarget | null = historyTarget,
    ) => {
      if (
        !target ||
        pendingClear ||
        (separateInventory && pendingCatalogWrite(target))
      )
        return
      const requestToken = ++loadTokenRef.current
      const clearing = verificationResultHistoryStorage.clearTarget(target)
      if (separateInventory) {
        rolledBackTarget.current = null
        const isCurrentTarget = () =>
          currentTarget.current &&
          serializeVerificationHistoryTarget(currentTarget.current) ===
            serializeVerificationHistoryTarget(target)
        // Start new probes with a clean slate so they cannot re-save old verdicts.
        const previousSummary = persistedSummaryRef.current
        const previousProbes = probesRef.current
        const inventory = currentInventory()
        applyPersistedSummary(null, false)
        applyProbes(
          buildProbeState(apiType, null, modalityRef.current, inventory),
          false,
        )
        try {
          await trackCatalogClear(target, clearing)
          // Another model can still be displaying the same key's inventory.
          if (
            isCurrentTarget() &&
            inventory &&
            inventory === currentInventory()
          ) {
            applyProbes(
              probesRef.current.map((probe) =>
                probe === inventory ? createIdleProbe(probe.definition) : probe,
              ),
              false,
            )
          }
        } catch (error) {
          if (isCurrentTarget()) {
            rolledBackTarget.current = currentTarget.current
            const currentApi = previousContextRef.current.apiType ?? apiType
            applyPersistedSummary(previousSummary, false)
            const previous =
              currentApi === apiType
                ? previousProbes
                : buildProbeState(
                    currentApi,
                    previousSummary?.apiType === currentApi
                      ? previousSummary
                      : null,
                    modalityRef.current,
                  )
            applyProbes(restoreMissingRows(probesRef.current, previous), false)
          }
          throw error
        }
        return
      }
      await clearing
      if (loadTokenRef.current !== requestToken) return
      applyPersistedSummary(null, false)
      applyProbes(buildProbeState(apiType, null, modalityRef.current), false)
    },
    [
      applyPersistedSummary,
      applyProbes,
      currentInventory,
      historyTarget,
      separateInventory,
      pendingClear,
    ],
  )

  const loadVerificationHistory = useCallback(
    async ({
      apiType,
      isCancelled,
      onResolvedModelId,
      shouldApplySummaryToProbes,
    }: LoadVerificationHistoryParams) => {
      if (!historyTarget) return null

      const requestToken = ++loadTokenRef.current
      const recovering =
        pendingClear ||
        (separateInventory && pendingCatalogWrite(historyTarget))

      try {
        if (recovering) {
          waitingReadToken.current = requestToken
          setRestoringTarget(historyTarget)
          if (pendingClear) await pendingClear
          const writing = pendingCatalogWrite(historyTarget)
          if (writing) await writing
        }
        const summary =
          await verificationResultHistoryStorage.getLatestSummary(historyTarget)
        if (isCancelled?.() || loadTokenRef.current !== requestToken) {
          return summary
        }

        const currentApi = recovering
          ? (previousContextRef.current.apiType ?? apiType)
          : apiType
        const shouldApplySummary =
          summary &&
          (recovering
            ? summary.apiType === currentApi
            : (shouldApplySummaryToProbes?.(summary) ?? true))

        applyPersistedSummary(summary, false)
        applyProbes(
          buildProbeState(
            currentApi,
            shouldApplySummary ? summary : null,
            modalityRef.current,
            currentInventory(),
          ),
          false,
        )

        if (shouldApplySummary && summary?.resolvedModelId) {
          onResolvedModelId?.(summary.resolvedModelId)
        }

        return summary
      } catch {
        // A failed re-read must not erase the in-memory rollback.
        if (
          recovering ||
          isCancelled?.() ||
          loadTokenRef.current !== requestToken
        )
          return null

        applyPersistedSummary(null, false)
        applyProbes(
          buildProbeState(
            apiType,
            null,
            modalityRef.current,
            currentInventory(),
          ),
          false,
        )
        return null
      } finally {
        if (waitingReadToken.current === requestToken) {
          waitingReadToken.current = null
          setRestoringTarget(null)
        }
      }
    },
    [
      applyPersistedSummary,
      applyProbes,
      currentInventory,
      historyTarget,
      separateInventory,
      pendingClear,
    ],
  )

  return {
    isClearingHistory: Boolean(pendingClear),
    isRecoveringHistory: Boolean(
      pendingWrite || (historyTarget && restoringTarget === historyTarget),
    ),
    currentInventory,
    probes,
    setProbes: applyProbes,
    probesRef,
    persistedSummary,
    setPersistedSummary: applyPersistedSummary,
    persistedSummaryRef,
    persistCurrentResults,
    clearVerificationHistory,
    loadVerificationHistory,
  }
}

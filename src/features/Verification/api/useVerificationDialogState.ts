import { useCallback, useEffect, useRef, useState } from "react"

import {
  pendingCatalogWrite,
  trackCatalogClear,
  trackCatalogWrite,
  usePendingCatalogClear,
  usePendingCatalogWrite,
} from "~/features/Verification/api/catalogHistoryClears"
import {
  buildProbeState,
  createIdleProbe,
  extractProbeResults,
  getProbeHistoryResult,
} from "~/features/Verification/api/probeState"
import type { ProbeItemState } from "~/features/Verification/api/types"
import {
  API_VERIFICATION_PROBE_IDS,
  getProbesForModality,
  type ApiVerificationApiType,
  type ApiVerificationProbeId,
  type ModelProbeScope,
} from "~/services/verification/aiApiVerification"
import {
  createVerificationHistorySummary,
  serializeVerificationHistoryTarget,
  toPersistedProbeSummary,
  verificationResultHistoryStorage,
  type ApiVerificationHistorySummary,
  type ApiVerificationHistoryTarget,
} from "~/services/verification/verificationResultHistory"
import { compatibleModelSummary } from "~/services/verification/verificationResultHistory/selectors"
import type { VerificationHistoryDraft } from "~/services/verification/verificationResultHistory/storage"
import { createLogger } from "~/utils/core/logger"

const logger = createLogger("VerificationDialogState")

/** Compare only the fields that survive a history round trip. */
function matchesSavedProbe(live: ProbeItemState, saved: ProbeItemState) {
  // Only a CLI comparison represents its original request. A cancelled
  // ordinary rerun can carry a write fallback, but did not produce that result.
  const result = live.cliRetry ? getProbeHistoryResult(live) : live.result
  return (
    result &&
    saved.result &&
    JSON.stringify(toPersistedProbeSummary(result)) ===
      JSON.stringify(toPersistedProbeSummary(saved.result))
  )
}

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
    /** Account dialogs allow model edits while individual requests are running. */
    editableModel?: boolean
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
  const editableModel = context?.editableModel
  const separateInventory = context?.separateInventory
  const currentTarget = useRef(historyTarget)
  currentTarget.current = historyTarget
  // Queued operations retain their original draft when settings change.
  const drafts = useRef(new Map<string, VerificationHistoryDraft>())
  const pendingClear = usePendingCatalogClear(
    separateInventory || editableModel ? historyTarget : null,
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

  // Editable models project history separately. Starting or stopping a suite
  // changes live rows only, so the saved header can still finish loading.
  const applyProbes = useCallback(
    (next: ProbeItemState[], invalidatePendingLoad = !editableModel) => {
      if (invalidatePendingLoad) {
        loadTokenRef.current += 1
      }

      probesRef.current = next
      setProbeState(next)
    },
    [editableModel],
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
    if (!isOpen) drafts.current.clear()
  }, [isOpen])

  const resetRequestResults = (apiType: ApiVerificationApiType) => {
    if (editableModel && historyTarget)
      drafts.current.set(serializeVerificationHistoryTarget(historyTarget), {
        replace: true,
      })
    applyPersistedSummary(null)
    applyProbes(buildProbeState(apiType, null, modelModality))
  }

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
      !editableModel && protocolChanged && summary?.apiType === contextApiType
        ? summary
        : null,
      modelModality,
    )
    const existing = new Map(
      probesRef.current.map((probe) => [probe.definition.id, probe]),
    )
    const rows = next.map((probe) => {
      const retained = !protocolChanged
        ? existing.get(probe.definition.id)
        : undefined
      existing.delete(probe.definition.id)
      if (!retained) return probe
      return editableModel
        ? retained
        : { ...retained, definition: probe.definition }
    })
    if (editableModel && !protocolChanged) {
      // Keep at most one live row per probe ID, including work hidden by
      // a temporary modality change. Settlement still updates that same row.
      for (const row of existing.values()) {
        if (row.targetKey) rows.push(row)
      }
    }
    applyProbes(
      rows,
      // Editable models project the saved summary onto the active protocol
      // separately. Rebuilding live rows must not cancel the model's read.
      !editableModel && waitingReadToken.current !== loadTokenRef.current,
    )
  }, [contextApiType, isOpen, modelModality, applyProbes, editableModel])

  const persistCurrentResults = useCallback(
    async (
      nextApiType: ApiVerificationApiType,
      nextProbes: ProbeItemState[],
      preferredModelId?: string,
      nextHistoryTarget: ApiVerificationHistoryTarget | null = historyTarget,
      completedProbe?: ApiVerificationProbeId,
    ) => {
      if (!nextHistoryTarget) return null

      // An off-screen completion must neither cancel the selected model's
      // read nor replace its header. A return to this model will read the write.
      const targetKey = serializeVerificationHistoryTarget(nextHistoryTarget)
      const isSelected = () =>
        currentTarget.current &&
        serializeVerificationHistoryTarget(currentTarget.current) === targetKey
      // A reopened account dialog may still be loading a previous dialog's
      // save. Only a committed replacement can supersede that read.
      const requestToken = editableModel ? null : ++loadTokenRef.current
      const reconcile = Boolean(
        separateInventory &&
        (pendingClear ||
          pendingWrite ||
          restoringTarget === nextHistoryTarget ||
          rolledBackTarget.current === nextHistoryTarget ||
          pendingCatalogWrite(nextHistoryTarget)),
      )
      const singleProbe =
        reconcile || (editableModel && completedProbe !== undefined)
      // The same live row can now belong to another model. Submit only the
      // completed probe and let storage recover any unsaved siblings.
      const rows = singleProbe
        ? nextProbes.filter((row) => row.definition.id === completedProbe)
        : nextProbes
      const nextSummary = createVerificationHistorySummary({
        target: nextHistoryTarget,
        apiType: nextApiType,
        results: extractProbeResults(rows),
        preferredModelId,
      })
      if (!nextSummary) return null

      let draft = drafts.current.get(targetKey)
      if (editableModel && !draft) {
        draft = { replace: false }
        drafts.current.set(targetKey, draft)
      }
      const save = async () => {
        try {
          if (!singleProbe && !editableModel)
            return await verificationResultHistoryStorage.upsertLatestSummary(
              nextSummary,
            )
          const mergeInOrder = () => {
            if (!editableModel)
              return nextProbes.map((row) => row.definition.id)
            // Only a redirected inventory result follows the new selection.
            // Failed or switched-key requests still merge into the run's model.
            const redirected =
              historyTarget &&
              targetKey !== serializeVerificationHistoryTarget(historyTarget)
            return getProbesForModality(
              redirected ? modalityRef.current : modelModality,
              nextApiType,
            ).map((probe) => probe.id)
          }
          // Submit before awaiting deletion or any other operation so the
          // store orders both replacements and merges under the same lock.
          const stored =
            await verificationResultHistoryStorage.recoverLatestSummary(
              nextSummary,
              singleProbe
                ? { draft, mergeInOrder: mergeInOrder() }
                : { draft, replace: true },
            )
          if (!reconcile) return stored
          // This read only refreshes the view. It never feeds another write.
          return await verificationResultHistoryStorage
            .getLatestSummary(nextHistoryTarget)
            .catch(() => stored)
        } catch (error) {
          logger.error("Failed to persist verification history", { error })
          return undefined
        }
      }
      const stored = await (reconcile || editableModel
        ? trackCatalogWrite(targetKey, save())
        : save())
      if (stored === undefined) return null
      const persisted = compatibleModelSummary(stored)
      // Account history follows committed writes in FIFO order. Switching
      // protocol only changes the projection, and a newer attempt may fail.
      // A settings reset replaces the draft and invalidates earlier results.
      if (editableModel) {
        if (
          !isSelected() ||
          drafts.current.get(targetKey) !== draft ||
          draft?.committed !== stored
        )
          return persisted
      } else if (loadTokenRef.current !== requestToken) return persisted

      if (reconcile) {
        const refreshed = buildProbeState(
          nextApiType,
          persisted?.apiType === nextApiType ? persisted : null,
          modelModality,
        )
        let superseded = false
        applyProbes(
          probesRef.current.map((row) => {
            if (!row.definition.requiresModelId || row.isRunning) return row
            const stored = refreshed.find(
              (item) => item.definition.id === row.definition.id,
            )
            if (!stored) return row
            // The compact history omits output, progress and request details.
            // Keep the full live result when its persisted fields still match.
            if (matchesSavedProbe(row, stored)) return row
            if (row.definition.id === completedProbe) {
              superseded = true
              return row
            }
            return stored
          }),
          false,
        )
        // A later save must never re-submit a live row superseded in storage.
        rolledBackTarget.current = superseded ? nextHistoryTarget : null
      }
      applyPersistedSummary(persisted, Boolean(editableModel))
      return persisted
    },
    [
      applyPersistedSummary,
      applyProbes,
      historyTarget,
      modelModality,
      separateInventory,
      editableModel,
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
      // Keep the initial read if deletion fails. Catalog dialogs clear their
      // rows optimistically and still need to invalidate the read immediately.
      const requestToken = editableModel
        ? loadTokenRef.current
        : ++loadTokenRef.current
      const targetKey = serializeVerificationHistoryTarget(target)
      const draft = drafts.current.get(targetKey)
      const clearing = draft
        ? verificationResultHistoryStorage.clearTarget(target, draft)
        : verificationResultHistoryStorage.clearTarget(target)
      if (separateInventory) {
        rolledBackTarget.current = null
        const isCurrentTarget = () =>
          currentTarget.current &&
          serializeVerificationHistoryTarget(currentTarget.current) ===
            targetKey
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
      if (editableModel && "modelId" in target) {
        // A switch can supersede the header read while deletion is pending.
        // Remove only the old runs, never a newer result for the same row.
        const previous = new Set(
          probesRef.current.filter(
            (row) =>
              !row.definition.requiresModelId ||
              row.targetModelId === target.modelId,
          ),
        )
        await trackCatalogClear(target, clearing)
        // Invalidate only the pre-clear snapshot, never a subsequent model read.
        if (loadTokenRef.current === requestToken) loadTokenRef.current += 1
        applyProbes(
          probesRef.current.map((row) =>
            previous.has(row) ? createIdleProbe(row.definition) : row,
          ),
          false,
        )
        // An earlier save can commit while this clear waits for the lock.
        // Keep a subsequent save if it has already committed under the lock.
        if (
          persistedSummaryRef.current?.targetKey === targetKey &&
          !drafts.current.get(targetKey)?.committed
        )
          applyPersistedSummary(null, false)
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
      editableModel,
      pendingClear,
    ],
  )

  const loadVerificationHistory = useCallback(
    async ({
      apiType,
      isCancelled,
      onResolvedModelId,
    }: LoadVerificationHistoryParams) => {
      if (!historyTarget) return null

      const requestToken = ++loadTokenRef.current
      const recovering =
        pendingClear ||
        ((separateInventory || editableModel) &&
          pendingCatalogWrite(historyTarget))

      try {
        if (recovering) {
          waitingReadToken.current = requestToken
          setRestoringTarget(historyTarget)
          if (pendingClear) await pendingClear
          const writing = pendingCatalogWrite(historyTarget)
          if (writing) await writing
        }
        const stored = drafts.current.get(
          serializeVerificationHistoryTarget(historyTarget),
        )?.replace
          ? null
          : await verificationResultHistoryStorage.getLatestSummary(
              historyTarget,
            )
        const summary = compatibleModelSummary(stored)
        if (isCancelled?.() || loadTokenRef.current !== requestToken) {
          return summary
        }

        const currentApi =
          recovering || editableModel
            ? (previousContextRef.current.apiType ?? apiType)
            : apiType
        // Protocol isn't part of the storage key. Never seed rows or a later
        // save with another protocol's verdicts for the same model.
        const shouldApplySummary = summary?.apiType === currentApi

        applyPersistedSummary(summary, false)
        if (!editableModel)
          applyProbes(
            buildProbeState(
              currentApi,
              shouldApplySummary ? summary : null,
              modalityRef.current,
              currentInventory(),
            ),
            false,
          )

        if (stored?.apiType === currentApi && stored.resolvedModelId) {
          onResolvedModelId?.(stored.resolvedModelId)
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
        if (!editableModel)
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
      editableModel,
      pendingClear,
    ],
  )

  return {
    resetRequestResults,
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

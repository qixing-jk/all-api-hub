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
        (pendingClear ||
          pendingWrite ||
          restoringTarget === nextHistoryTarget ||
          rolledBackTarget.current === nextHistoryTarget ||
          pendingCatalogWrite(nextHistoryTarget)),
      )
      const nextSummary = createVerificationHistorySummary({
        target: nextHistoryTarget,
        apiType: nextApiType,
        results: extractProbeResults(
          reconcile
            ? nextProbes.filter((row) => row.definition.id === completedProbe)
            : nextProbes,
        ),
        preferredModelId,
      })
      if (!nextSummary) return null

      const save = async () => {
        try {
          if (!reconcile)
            return await verificationResultHistoryStorage.upsertLatestSummary(
              nextSummary,
            )
          // Submit before awaiting deletion or any other operation. The store
          // merges this row under its write lock, in the original request order.
          const stored =
            await verificationResultHistoryStorage.recoverLatestSummary(
              nextSummary,
              nextProbes.map((row) => row.definition.id),
            )
          // This read only refreshes the view. It never feeds another write.
          return await verificationResultHistoryStorage
            .getLatestSummary(nextHistoryTarget)
            .catch(() => stored)
        } catch (error) {
          logger.error("Failed to persist verification history", { error })
          return undefined
        }
      }
      const persisted = await (reconcile
        ? trackCatalogWrite(
            serializeVerificationHistoryTarget(nextHistoryTarget),
            save(),
          )
        : save())
      if (persisted === undefined) return null
      if (loadTokenRef.current !== requestToken) return persisted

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
      applyPersistedSummary(persisted, false)
      return persisted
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

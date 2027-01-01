import type { ProbeItemState } from "~/features/Verification/api/types"
import {
  API_VERIFICATION_PROBE_STATUSES,
  buildStoppedProbeResult,
  getProbesForModality,
  type ApiVerificationApiType,
  type ApiVerificationMode,
  type ApiVerificationProbeId,
  type ApiVerificationProbeResult,
  type ModelProbeScope,
} from "~/services/verification/aiApiVerification"
import {
  toPersistedProbeSummary,
  type ApiVerificationHistorySummary,
} from "~/services/verification/verificationResultHistory"

/** Start a probe without carrying over a previous key's result or progress. */
export function createIdleProbe(
  definition: ProbeItemState["definition"],
): ProbeItemState {
  return { definition, isRunning: false, attempts: 0, result: null }
}

/**
 * Build the probe list state for the selected API type and model modality.
 * The list is shown immediately so users can run/retry individual items.
 */
export function buildProbeState(
  apiType: ApiVerificationApiType,
  persistedSummary?: ApiVerificationHistorySummary | null,
  modality?: ModelProbeScope,
  inventory?: ProbeItemState,
): ProbeItemState[] {
  const defs = getProbesForModality(modality, apiType)
  const persistedById = new Map(
    (persistedSummary?.probes ?? []).map((probe) => [probe.id, probe]),
  )

  return defs.map((definition): ProbeItemState => {
    // The same key's live model list remains useful when switching models.
    if (inventory?.definition.id === definition.id) return inventory
    const persistedProbe = persistedById.get(definition.id)
    if (!persistedProbe) return createIdleProbe(definition)
    return {
      ...createIdleProbe(definition),
      historical: true,
      result: {
        id: persistedProbe.id,
        mode: persistedProbe.mode,
        requestProfile: persistedProbe.requestProfile,
        ...(persistedProbe.requestProfileEnhanced
          ? { requestProfileEnhanced: true }
          : {}),
        status: persistedProbe.status,
        latencyMs: persistedProbe.latencyMs,
        metrics: persistedProbe.metrics,
        summary: persistedProbe.summary,
        summaryKey: persistedProbe.summaryKey,
        summaryParams: persistedProbe.summaryParams,
      },
    }
  })
}

/** A one-off CLI comparison belongs to the original request's history. */
function getProbeHistoryResult(probe: ProbeItemState) {
  return probe.cliRetry?.original ?? probe.historyResult ?? probe.result
}

/** Compare only the fields that survive a history round trip. */
export function matchesSavedProbe(live: ProbeItemState, saved: ProbeItemState) {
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

/** Flatten completed probe results for persistence. */
export function extractProbeResults(
  probes: ProbeItemState[],
): ApiVerificationProbeResult[] {
  return probes.flatMap((probe) => {
    const result = getProbeHistoryResult(probe)
    return result ? [result] : []
  })
}

/**
 * Keep an interrupted probe from reading as a result it never produced,
 * leaving every other entry untouched.
 */
export function withStoppedProbe(
  probes: ProbeItemState[],
  probeId: ApiVerificationProbeId,
  mode?: ApiVerificationMode,
): ProbeItemState[] {
  return probes.map((probe) =>
    probe.definition.id === probeId
      ? {
          ...probe,
          isRunning: false,
          result: buildStoppedProbeResult(probeId, mode),
          historical: false,
        }
      : probe,
  )
}

/**
 * Stop the whole list: probes that already produced a result keep it, and the
 * probes the run never reached are reported as stopped rather than as pending.
 */
export function withUnfinishedProbesStopped(
  probes: ProbeItemState[],
): ProbeItemState[] {
  return probes.map((probe) =>
    probe.result
      ? { ...probe, isRunning: false }
      : {
          ...probe,
          isRunning: false,
          result: buildStoppedProbeResult(probe.definition.id),
          historical: false,
        },
  )
}

/** Saved summaries span keys. Inventory spans models. Live tests require both. */
export function projectAccountProbes({
  storedProbes,
  rows,
  probeTargetKey,
  effectiveModelId,
  modelsProbeKeyId,
  selectedRuntimeKeyId,
}: {
  storedProbes: ProbeItemState[]
  rows: ProbeItemState[]
  probeTargetKey: string
  effectiveModelId?: string
  modelsProbeKeyId?: string
  selectedRuntimeKeyId?: string
}) {
  const live = new Map(storedProbes.map((row) => [row.definition.id, row]))
  const visible = rows.map((row) => {
    const probe = live.get(row.definition.id)
    live.delete(row.definition.id)
    if (!probe || probe.historical) return row
    if (!probe.definition.requiresModelId) {
      if (
        modelsProbeKeyId === selectedRuntimeKeyId &&
        (probe.isRunning || probe.result)
      )
        return probe
    } else if (probe.targetKey === probeTargetKey) return probe

    if (probe.isRunning) return runningPlaceholder(probe)
    // History spans keys. Hide a just-saved copy of the other key's failure,
    // but keep a distinct historical result if the live save was rejected.
    const otherKey = probe.targetModelId === effectiveModelId && probe.targetKey
    const selected = row.historical ? row : createIdleProbe(row.definition)
    // Only the provider's message crosses targets. Keep the live failure
    // intact for switching back, including its original recovery actions.
    if (
      probe.result?.status === API_VERIFICATION_PROBE_STATUSES.Fail &&
      probe.result.input &&
      typeof probe.result.input === "object" &&
      "modelId" in probe.result.input &&
      typeof probe.result.input.modelId === "string"
    ) {
      const verdict =
        otherKey && matchesSavedProbe(probe, selected)
          ? createIdleProbe(row.definition)
          : selected
      return { ...verdict, previousTargetError: probe.result.summary }
    }
    return otherKey ? createIdleProbe(row.definition) : selected
  })
  for (const probe of live.values()) {
    if (probe.isRunning) visible.push(runningPlaceholder(probe))
  }
  return visible
}

/** Preserve Stop and the prompt snapshot while hiding another target's details. */
function runningPlaceholder(probe: ProbeItemState) {
  return {
    ...createIdleProbe(probe.definition),
    isRunning: true,
    startedAt: probe.startedAt,
  }
}

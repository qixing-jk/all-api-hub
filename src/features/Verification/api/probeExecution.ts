import type { CliRetry } from "~/features/Verification/api/cliRetry"
import {
  createIdleProbe,
  withStoppedProbe,
} from "~/features/Verification/api/probeState"
import type { ProbeItemState } from "~/features/Verification/api/types"
import {
  API_VERIFICATION_PROBE_IDS,
  API_VERIFICATION_PROBE_STATUSES,
  type ApiVerificationMode,
  type ApiVerificationProbeId,
  type ApiVerificationProbeResult,
} from "~/services/verification/aiApiVerification"
import type { VerificationProgressCallback } from "~/services/verification/aiApiVerification/generationProgress"
import {
  buildSafeProbeFailureDiagnostics,
  isAbortError,
  toSanitizedErrorSummary,
} from "~/services/verification/aiApiVerification/utils"

type ProbeExecution = {
  probeId: ApiVerificationProbeId
  cliRetry?: CliRetry
  targetKey?: string
  targetModelId?: string
  mode: ApiVerificationMode
  signal?: AbortSignal
  isStopped: () => boolean
  isCurrent: () => boolean
  isAbortFailure?: (error: unknown) => boolean
  readProbes: () => ProbeItemState[]
  replaceProbes: (probes: ProbeItemState[]) => void
  execute: (
    onProgress: VerificationProgressCallback,
  ) => Promise<ApiVerificationProbeResult>
  acceptResult: (
    probes: ProbeItemState[],
    result: ApiVerificationProbeResult,
  ) => Promise<unknown>
  failure: {
    secrets: () => string[]
    summary: string
    report: (sanitizedMessage: string) => void
  }
  stoppedMode?: () => ApiVerificationMode | undefined
}

/** Own attempts, stop acceptance, safe failure results and their persistence ordering. */
export async function executeDialogProbe({
  probeId,
  targetKey,
  targetModelId,
  cliRetry,
  mode,
  signal,
  isStopped,
  isCurrent,
  isAbortFailure = (error) => isAbortError(error, signal),
  readProbes,
  replaceProbes,
  execute,
  acceptResult,
  failure,
  stoppedMode = () => mode,
}: ProbeExecution): Promise<{
  result: ApiVerificationProbeResult | null
  error?: unknown
}> {
  if (!isCurrent()) return { result: null }
  replaceProbes(
    readProbes().map((stored) => {
      if (stored.definition.id !== probeId) return stored
      const probe =
        targetKey && stored.targetKey && stored.targetKey !== targetKey
          ? createIdleProbe(stored.definition)
          : stored
      return {
        ...probe,
        isRunning: true,
        targetKey,
        targetModelId,
        cliRetry,
        historyResult: probe.cliRetry?.original ?? probe.historyResult,
        progress: undefined,
        startedAt: Date.now(),
        historical: false,
        attempts: probe.attempts + 1,
      }
    }),
  )

  let settled = false
  const settleStopped = () => {
    settled = true
    replaceProbes(withStoppedProbe(readProbes(), probeId, stoppedMode()))
    return { result: null }
  }
  const accept = async (result: ApiVerificationProbeResult) => {
    settled = true
    const probes = readProbes().map((probe) =>
      probe.definition.id === probeId
        ? {
            ...probe,
            isRunning: false,
            historyResult: undefined,
            result,
            progress:
              result.status === API_VERIFICATION_PROBE_STATUSES.Pass
                ? undefined
                : probe.progress,
          }
        : probe,
    )
    replaceProbes(probes)
    await acceptResult(probes, result)
    return isCurrent() ? result : null
  }

  let result: ApiVerificationProbeResult
  try {
    result = await execute((progress) => {
      if (settled || !isCurrent() || isStopped()) return
      replaceProbes(
        readProbes().map((probe) =>
          probe.definition.id === probeId ? { ...probe, progress } : probe,
        ),
      )
    })
  } catch (error) {
    if (!isCurrent()) return { result: null }
    if (isAbortFailure(error) || isStopped()) return settleStopped()

    const sanitizedMessage = toSanitizedErrorSummary(error, failure.secrets())
    failure.report(sanitizedMessage)
    const result: ApiVerificationProbeResult = {
      id: probeId,
      mode: probeId === API_VERIFICATION_PROBE_IDS.Models ? undefined : mode,
      status: API_VERIFICATION_PROBE_STATUSES.Fail,
      latencyMs: 0,
      summary: failure.summary,
      ...buildSafeProbeFailureDiagnostics(error, sanitizedMessage),
    }
    return { result: await accept(result), error }
  }
  // Acceptance errors belong to the caller, not API failure classification.
  if (!isCurrent()) return { result: null }
  // An aborted request can still resolve successfully; acceptance follows intent.
  if (isStopped()) return settleStopped()
  return { result: await accept(result) }
}

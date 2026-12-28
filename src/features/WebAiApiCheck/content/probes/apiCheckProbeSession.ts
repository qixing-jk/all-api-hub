import type { startProductAnalyticsAction } from "~/services/productAnalytics/actions"
import { PRODUCT_ANALYTICS_RESULTS } from "~/services/productAnalytics/contracts"
import {
  API_VERIFICATION_PROBE_IDS,
  type ApiVerificationApiType,
  type ApiVerificationProbeId,
  type ApiVerificationProbeResult,
} from "~/services/verification/aiApiVerification"

type Tracker = ReturnType<typeof startProductAnalyticsAction>
type CancellationDetails = Parameters<Tracker["complete"]>[1]
type ProbeContext = {
  apiType: ApiVerificationApiType
  baseUrl: string
  apiKey: string
  modelId: string
}
/** Internal comparison only. Contains the key and must never reach rendered props. */
export const getApiCheckProbeContextKey = (context: ProbeContext) =>
  [
    context.apiType,
    context.baseUrl.trim(),
    context.apiKey.trim(),
    context.modelId.trim(),
  ].join("\n")

/** Owns task identity, cancellation, batch admission and credential-scoped result acceptance. */
export function createApiCheckProbeSession({
  cancelRun,
  onRunningChange,
}: {
  cancelRun: (runId: string) => Promise<unknown>
  onRunningChange?: (ids: ApiVerificationProbeId[]) => void
}) {
  let generation = 0
  const active = new Map<
    ApiVerificationProbeId,
    {
      runId: string
      tracker: Tracker | null
      cancellationDetails?: CancellationDetails
      cancelled: boolean
      generation: number
    }
  >()
  const results = new Map<
    ApiVerificationProbeId,
    { context: string; result: ApiVerificationProbeResult }
  >()
  let batch: {
    generation: number
    stopped: boolean
    runs: Map<ApiVerificationProbeId, string>
  } | null = null
  const requestCancellation = (runId: string) => {
    void cancelRun(runId).catch(() => {})
  }
  // A credential edit can remove a row without cancelling its request.
  const notifyRunning = () =>
    onRunningChange?.(
      Array.from(active.keys()).filter((id) => !active.get(id)?.cancelled),
    )

  return {
    beginProbe(
      probeId: ApiVerificationProbeId,
      runId: string,
      tracker: Tracker | null,
      context: ProbeContext,
      {
        comparison = false,
        cancellationDetails,
      }: {
        comparison?: boolean
        cancellationDetails?: CancellationDetails
      } = {},
    ) {
      const previous = active.get(probeId)
      if (previous) {
        requestCancellation(previous.runId)
        previous.cancelled = true
        previous.tracker?.complete(PRODUCT_ANALYTICS_RESULTS.Cancelled)
        previous.tracker = null
      }
      const resultContext = getApiCheckProbeContextKey(context)
      // A one-off CLI comparison never supersedes the result saved for this configuration.
      if (!comparison) results.delete(probeId)
      const run = {
        runId,
        tracker,
        cancellationDetails,
        cancelled: false,
        generation,
      }
      active.set(probeId, run)
      notifyRunning()
      return {
        isCurrent: () =>
          active.get(probeId) === run && run.generation === generation,
        shouldIgnoreResult: () =>
          run.cancelled ||
          active.get(probeId) !== run ||
          run.generation !== generation,
        acceptResult(result: ApiVerificationProbeResult) {
          if (
            run.cancelled ||
            active.get(probeId) !== run ||
            run.generation !== generation
          )
            return false
          if (!comparison)
            results.set(probeId, { context: resultContext, result })
          return true
        },
        finish() {
          if (active.get(probeId) !== run) return
          active.delete(probeId)
          notifyRunning()
        },
      }
    },
    hasAcceptedResult: () => results.size > 0,
    resultsForContext(context: ProbeContext): ApiVerificationProbeResult[] {
      const key = getApiCheckProbeContextKey(context)
      // Keep stable probe order without asking a refreshed catalog which
      // results could have been accepted before its metadata changed.
      return Object.values(API_VERIFICATION_PROBE_IDS)
        .map((id) => results.get(id))
        .filter(
          (entry): entry is NonNullable<typeof entry> =>
            entry !== undefined && entry.context === key,
        )
        .map((entry) => entry.result)
    },
    stopProbe(probeId: ApiVerificationProbeId) {
      const run = active.get(probeId)
      if (!run) return false
      requestCancellation(run.runId)
      run.cancelled = true
      notifyRunning()
      run.tracker?.complete(
        PRODUCT_ANALYTICS_RESULTS.Cancelled,
        run.cancellationDetails,
      )
      run.tracker = null
      return true
    },
    beginBatch() {
      const current = {
        generation,
        stopped: false,
        runs: new Map<ApiVerificationProbeId, string>(),
      }
      batch = current
      return {
        isCurrent: () => batch === current && current.generation === generation,
        isStopped: () =>
          current.stopped ||
          batch !== current ||
          current.generation !== generation,
        selectProbe(probeId: ApiVerificationProbeId, runId: string) {
          current.runs.set(probeId, runId)
        },
        finish() {
          if (batch !== current || current.generation !== generation)
            return false
          batch = null
          return true
        },
      }
    },
    stopBatch() {
      if (!batch || batch.stopped) return false
      batch.stopped = true
      for (const [probeId, runId] of batch.runs) {
        const run = active.get(probeId)
        if (run?.runId !== runId) continue
        run.cancelled = true
        requestCancellation(runId)
      }
      notifyRunning()
      return true
    },
    reset() {
      generation += 1
      for (const run of active.values()) {
        requestCancellation(run.runId)
        run.tracker?.complete(PRODUCT_ANALYTICS_RESULTS.Cancelled)
      }
      active.clear()
      notifyRunning()
      results.clear()
      batch = null
    },
  }
}

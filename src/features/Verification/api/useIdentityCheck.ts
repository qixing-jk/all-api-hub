import { useEffect, useRef, useState } from "react"

import {
  FINGERPRINT_STATUSES,
  IDENTITY_SAMPLE_COUNT,
  IDENTITY_VERDICTS,
  IDENTITY_MODES as MODE,
} from "~/services/verification/modelQuality/identityConstants"
import {
  getFingerprintAvailability,
  type IdentityReport,
  type IdentityRetry,
  type IdentityRunner,
  type IdentityTarget,
} from "~/services/verification/modelQuality/modelAuthenticity"

import { VERIFICATION_TOOL_STATUSES as STATUS } from "./types"
import type { UseVerificationToolsOptions } from "./useVerificationTools"

export const IDENTITY_PENDING = "pending"

type RunState = {
  mode?: IdentityTarget["mode"]
  running?: boolean
  stopped?: boolean
  failed?: boolean
  retryFailed?: boolean
  completed: number
  /** Requests expected by the current run; the full batch when idle. */
  total?: number
  report?: IdentityReport
  lastSingle?: boolean
}

type Attempt = {
  mode?: IdentityTarget["mode"]
  lastSingle?: boolean
  total: number
  /** Previous report kept visible while a retry fills in its unusable samples. */
  keep?: IdentityReport
  retry?: IdentityRetry
}

/** A report belongs to one manual run and one connection. */
export function useIdentityCheck({
  contextKey,
  modelId,
  enabled,
  blocked,
  resolveRequest,
  runner,
}: {
  contextKey: string
  modelId: string
  enabled: boolean
  blocked: boolean
  resolveRequest: UseVerificationToolsOptions["resolveRequest"]
  runner?: IdentityRunner
}) {
  const [state, update] = useState<RunState>({ completed: 0 })
  const active = useRef<AbortController | null>(null)
  useEffect(() => {
    update({ completed: 0 })
    return () => {
      active.current?.abort()
      active.current = null
    }
  }, [contextKey, enabled, modelId])
  const running = !!state.running
  const canRun = enabled && !blocked && !!runner && !running
  const stop = () => {
    active.current?.abort()
    active.current = null
    // A stopped retry still has the complete report it started from.
    update((previous) => ({
      mode: previous.mode,
      lastSingle: previous.lastSingle,
      report: previous.report,
      completed: previous.completed,
      total: previous.total,
      stopped: true,
    }))
  }
  const start = async ({ mode, lastSingle, total, keep, retry }: Attempt) => {
    if (!canRun || !runner || active.current) return
    const controller = new AbortController()
    active.current = controller
    update({
      mode,
      lastSingle,
      running: true,
      completed: 0,
      total,
      ...(keep ? { report: keep } : {}),
    })
    const markFailed = () => {
      if (keep)
        update({
          mode,
          lastSingle,
          completed: 0,
          report: keep,
          retryFailed: true,
        })
      else update({ mode, failed: true, completed: 0 })
    }
    try {
      const request = await resolveRequest(controller.signal)
      controller.signal.throwIfAborted()
      if (!request || request.modelId !== modelId.trim()) {
        markFailed()
        return
      }
      const {
        apiType,
        apiKey,
        baseUrl,
        requestHeaders,
        requestProfile,
        requestProfileEnhanced,
      } = request
      const report = await runner(
        {
          mode,
          apiType,
          apiKey,
          baseUrl,
          modelId: request.modelId,
          requestHeaders,
          requestProfile,
          requestProfileEnhanced,
          abortSignal: controller.signal,
          ...(retry ? { retry } : {}),
        },
        (completed) => {
          if (!controller.signal.aborted && active.current === controller)
            update((prev) => ({
              ...prev,
              completed: Math.max(prev.completed, completed),
            }))
        },
      )
      if (!controller.signal.aborted) update({ mode, report, completed: 0 })
    } catch {
      if (!controller.signal.aborted) markFailed()
    } finally {
      if (active.current === controller) active.current = null
    }
  }
  const run = async (mode?: IdentityTarget["mode"]) => {
    // Carry only the previous limitation through cancellation, never old evidence.
    const lastSingle =
      mode === MODE.Explore &&
      (state.report
        ? getFingerprintAvailability(state.report).single
        : state.lastSingle)
    await start({ mode, lastSingle, total: IDENTITY_SAMPLE_COUNT })
  }
  /** Re-run only the failed or unusable samples of the current report. */
  const retrySamples = async (sample?: number) => {
    const report = state.report
    if (!report || active.current) return
    const slots = report.slots
    // Reports without retained slots cannot be completed in place.
    if (!slots?.length)
      return run(state.mode === MODE.Explore ? MODE.Explore : undefined)
    const unusable = slots
      .filter((slot) => !slot.valid)
      .map((slot) => slot.sample)
    const samples =
      sample === undefined
        ? unusable
        : unusable.filter((value) => value === sample)
    if (!samples.length) return
    const mode = state.mode
    const referenceBanks = (["dubias", "modelTrace"] as const).filter(
      (bank) =>
        report[bank].status !== FINGERPRINT_STATUSES.Unavailable &&
        report[bank].status !== FINGERPRINT_STATUSES.Unsupported,
    )
    const lastSingle =
      mode === MODE.Explore
        ? getFingerprintAvailability(report).single
        : state.lastSingle
    await start({
      mode,
      lastSingle,
      total: samples.length,
      keep: report,
      retry: {
        samples,
        slots,
        requests: report.requests ?? [],
        referenceBanks,
      },
    })
  }
  const retry = () => retrySamples()
  const retrySample = (sample: number) => retrySamples(sample)
  const overall = running
    ? STATUS.Running
    : state.stopped
      ? STATUS.Stopped
      : state.failed
        ? IDENTITY_VERDICTS.Unknown
        : (state.report?.verdict ?? IDENTITY_PENDING)
  return {
    ...state,
    modelId,
    running,
    canRun,
    run,
    retry,
    retrySample,
    stop,
    overall,
  } as const
}
export type IdentityController = ReturnType<typeof useIdentityCheck>

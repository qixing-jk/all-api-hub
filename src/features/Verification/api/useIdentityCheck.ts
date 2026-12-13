import { useEffect, useRef, useState } from "react"

import { IDENTITY_VERDICTS } from "~/services/verification/modelQuality/identityConstants"
import type {
  IdentityReport,
  IdentityRunner,
} from "~/services/verification/modelQuality/modelAuthenticity"

import { VERIFICATION_TOOL_STATUSES as STATUS } from "./types"
import type { UseVerificationToolsOptions } from "./useVerificationTools"

export const IDENTITY_PENDING = "pending"

type RunState = {
  running?: boolean
  stopped?: boolean
  failed?: boolean
  completed: number
  report?: IdentityReport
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
    update((previous) => ({ completed: previous.completed, stopped: true }))
  }
  const run = async () => {
    if (!canRun || !runner || active.current) return
    const controller = new AbortController()
    active.current = controller
    update({ running: true, completed: 0 })
    try {
      const request = await resolveRequest(controller.signal)
      controller.signal.throwIfAborted()
      if (!request || request.modelId !== modelId.trim()) {
        update({ failed: true, completed: 0 })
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
          apiType,
          apiKey,
          baseUrl,
          modelId: request.modelId,
          requestHeaders,
          requestProfile,
          requestProfileEnhanced,
          abortSignal: controller.signal,
        },
        (completed) => {
          if (!controller.signal.aborted && active.current === controller)
            update((prev) => ({
              running: true,
              completed: Math.max(prev.completed, completed),
            }))
        },
      )
      if (!controller.signal.aborted) update({ report, completed: 0 })
    } catch {
      if (!controller.signal.aborted) update({ failed: true, completed: 0 })
    } finally {
      if (active.current === controller) active.current = null
    }
  }
  const overall = running
    ? STATUS.Running
    : state.stopped
      ? STATUS.Stopped
      : state.failed
        ? IDENTITY_VERDICTS.Unknown
        : (state.report?.verdict ?? IDENTITY_PENDING)
  return { ...state, modelId, running, canRun, run, stop, overall } as const
}
export type IdentityController = ReturnType<typeof useIdentityCheck>

import { describe, expect, it, vi } from "vitest"

import { getCliRetries } from "~/features/Verification/api/cliRetry"
import { executeDialogProbe } from "~/features/Verification/api/probeExecution"
import {
  buildProbeState,
  extractProbeResults,
} from "~/features/Verification/api/probeState"
import { isVerificationAbortError } from "~/features/Verification/verificationDialogUtils"
import {
  API_TYPES,
  API_VERIFICATION_MODES,
  API_VERIFICATION_PROBE_IDS,
  type ApiVerificationProbeResult,
} from "~/services/verification/aiApiVerification"
import { createDeferred } from "~~/tests/test-utils/deferred"

function createExecution() {
  let probes = buildProbeState(API_TYPES.OPENAI_COMPATIBLE)
  const acceptResult = vi.fn().mockResolvedValue(undefined)
  const report = vi.fn()
  const options = {
    probeId: API_VERIFICATION_PROBE_IDS.Models,
    mode: API_VERIFICATION_MODES.Streaming,
    isStopped: () => false,
    isCurrent: () => true,
    readProbes: () => probes,
    replaceProbes: (next: typeof probes) => {
      probes = next
    },
    acceptResult,
    failure: {
      secrets: () => ["private-key"],
      summary: "Safe failure",
      report,
    },
  }
  return { options, acceptResult, report }
}

describe("dialog probe execution", () => {
  it("shows partial output while running and keeps it after a failure", async () => {
    const { options } = createExecution()
    const connectionError = new Error("connection lost")
    let runningState: ReturnType<typeof options.readProbes>[number] | undefined
    const outcome = await executeDialogProbe({
      ...options,
      execute: async (onProgress) => {
        onProgress({
          text: "Partial answer",
          reasoning: "",
          tools: [],
          step: 1,
        })
        runningState = options.readProbes()[0]
        throw connectionError
      },
    })
    expect(outcome.error).toBe(connectionError)
    expect(runningState).toMatchObject({
      isRunning: true,
      progress: { text: "Partial answer" },
    })
    expect(options.readProbes()[0]).toMatchObject({
      isRunning: false,
      progress: { text: "Partial answer" },
      result: { status: "fail" },
    })
  })
  it("accepts the complete answer and rejects progress arriving after acceptance", async () => {
    const { options } = createExecution()
    let publish:
      | Parameters<Parameters<typeof executeDialogProbe>[0]["execute"]>[0]
      | undefined
    const final: ApiVerificationProbeResult = {
      id: options.probeId,
      status: "pass",
      latencyMs: 1,
      summary: "Complete answer",
      output: { text: "Complete answer" },
    }
    await executeDialogProbe({
      ...options,
      execute: async (onProgress) => {
        publish = onProgress
        onProgress({ text: "Partial", reasoning: "", tools: [], step: 1 })
        return final
      },
    })
    expect(options.readProbes()[0]).toMatchObject({
      result: final,
      isRunning: false,
    })
    expect(options.readProbes()[0]?.progress).toBeUndefined()
    publish?.({ text: "Late partial", reasoning: "", tools: [], step: 1 })
    expect(options.readProbes()[0]?.progress).toBeUndefined()
  })
  it.each(["pass", "fail", "stopped"] as const)(
    "replaces only the rerun probe's historical state on %s",
    async (outcome) => {
      const { options } = createExecution()
      options.replaceProbes(
        options.readProbes().map((probe) => ({ ...probe, historical: true })),
      )
      await executeDialogProbe({
        ...options,
        isStopped: () => outcome === "stopped",
        execute: async () => {
          expect(options.readProbes()[0]).toMatchObject({
            historical: false,
            isRunning: true,
          })
          if (outcome === "fail") throw new Error("Test failure")
          return {
            id: options.probeId,
            status: "pass",
            latencyMs: 1,
            summary: "Current result",
          }
        },
      })
      expect(options.readProbes()[0]).toMatchObject({
        historical: false,
        isRunning: false,
      })
      expect(options.readProbes()[1]?.historical).toBe(true)
    },
  )
  it("does not classify result acceptance failure as a failed API request", async () => {
    const { options, acceptResult, report } = createExecution()
    const persistenceError = new Error("History storage unavailable")
    acceptResult.mockRejectedValue(persistenceError)
    const passed: ApiVerificationProbeResult = {
      id: options.probeId,
      status: "pass",
      latencyMs: 1,
      summary: "Models found",
    }

    await expect(
      executeDialogProbe({
        ...options,
        execute: async () => passed,
      }),
    ).rejects.toBe(persistenceError)

    expect(acceptResult).toHaveBeenCalledOnce()
    expect(report).not.toHaveBeenCalled()
    expect(options.readProbes()[0]).toMatchObject({
      isRunning: false,
      result: passed,
    })
  })

  it("preserves the caller's abort classification for upstream failure objects", async () => {
    const { options, acceptResult } = createExecution()
    const upstreamFailure = { code: "ABORT_ERR" }
    const outcome = await executeDialogProbe({
      ...options,
      isAbortFailure: (error: unknown) => isVerificationAbortError(error),
      execute: async () => {
        throw upstreamFailure
      },
    })

    expect(outcome.result?.status).toBe("fail")
    expect(acceptResult).toHaveBeenCalledOnce()
  })

  it("accepts concurrent probe results without replacing a sibling's result", async () => {
    const { options, acceptResult } = createExecution()
    let resolveFirst!: (result: ApiVerificationProbeResult) => void
    const firstResult: ApiVerificationProbeResult = {
      id: API_VERIFICATION_PROBE_IDS.Models,
      status: "pass",
      latencyMs: 1,
      summary: "Models found",
    }
    const first = executeDialogProbe({
      ...options,
      execute: () =>
        new Promise((resolve) => {
          resolveFirst = resolve
        }),
    })
    const secondResult: ApiVerificationProbeResult = {
      ...firstResult,
      id: API_VERIFICATION_PROBE_IDS.TextGeneration,
      summary: "Generated",
    }
    await executeDialogProbe({
      ...options,
      probeId: secondResult.id,
      execute: async () => secondResult,
    })
    resolveFirst(firstResult)
    await first

    expect(
      options
        .readProbes()
        .filter((probe) => probe.result)
        .map((probe) => probe.result),
    ).toEqual([firstResult, secondResult])
    expect(acceptResult).toHaveBeenCalledTimes(2)
    expect(
      options.readProbes().filter((probe) => probe.attempts === 1),
    ).toHaveLength(2)
  })

  it.each(["models first", "stop first"])(
    "keeps the original history through a comparison and cancelled rerun (%s)",
    async (order) => {
      const { options, acceptResult } = createExecution()
      const probeId = API_VERIFICATION_PROBE_IDS.TextGeneration
      const original: ApiVerificationProbeResult = {
        id: probeId,
        mode: options.mode,
        status: "fail",
        latencyMs: 5,
        summary: "Codex CLI required",
        input: {
          apiType: API_TYPES.OPENAI_COMPATIBLE,
          modelId: "model",
          prompt: "OK",
        },
        output: { inferredHttpStatus: 400 },
      }
      const pass = { ...original, status: "pass" as const, summary: "OK" }
      const text = { ...options, probeId }
      await executeDialogProbe({ ...text, execute: async () => original })
      await executeDialogProbe({
        ...text,
        cliRetry: getCliRetries(original)[0],
        execute: async () => ({
          ...pass,
          requestProfile: "codex",
          requestProfileEnhanced: true,
        }),
      })
      const pending = createDeferred<ApiVerificationProbeResult>()
      let stopped = false
      const rerun = executeDialogProbe({
        ...text,
        isStopped: () => stopped,
        execute: () => pending.promise,
      })
      const stop = async () => {
        stopped = true
        pending.resolve(pass)
        await rerun
      }
      const models: ApiVerificationProbeResult = {
        id: options.probeId,
        status: "pass",
        latencyMs: 4,
        summary: "Models found",
      }
      if (order === "stop first") await stop()
      await executeDialogProbe({ ...options, execute: async () => models })
      if (order === "models first") await stop()
      const [snapshot] = acceptResult.mock.lastCall!
      expect(extractProbeResults(snapshot)).toEqual([models, original])
      expect(
        options.readProbes().find((p) => p.definition.id === probeId)?.result
          ?.summaryKey,
      ).toBe("verifyDialog.summaries.stopped")
      await executeDialogProbe({ ...text, execute: async () => pass })
      expect(extractProbeResults(options.readProbes())).toEqual([models, pass])
    },
  )

  it("settles a late successful response as stopped without persisting it", async () => {
    const { options, acceptResult } = createExecution()
    let stopped = false
    const execution = executeDialogProbe({
      ...options,
      isStopped: () => stopped,
      execute: async () => {
        stopped = true
        return {
          id: options.probeId,
          status: "pass",
          latencyMs: 1,
          summary: "Late response",
        }
      },
    })

    expect(await execution).toEqual({ result: null })
    expect(acceptResult).not.toHaveBeenCalled()
    expect(options.readProbes()[0]).toMatchObject({
      isRunning: false,
      attempts: 1,
    })
    expect(options.readProbes()[0]?.result?.status).not.toBe("pass")
  })

  it("reports only sanitized failures and persists the safe fallback", async () => {
    const { options, acceptResult, report } = createExecution()
    const error = new Error("Request rejected for private-key")
    const outcome = await executeDialogProbe({
      ...options,
      execute: async () => {
        throw error
      },
    })

    expect(outcome.error).toBe(error)
    expect(outcome.result).toMatchObject({
      id: options.probeId,
      status: "fail",
      summary: "Safe failure",
    })
    expect(report).toHaveBeenCalledTimes(1)
    expect(report.mock.calls[0]?.[0]).not.toContain("private-key")
    expect(JSON.stringify(outcome.result)).not.toContain("private-key")
    expect(acceptResult).toHaveBeenCalledWith(
      options.readProbes(),
      outcome.result,
    )
  })
})

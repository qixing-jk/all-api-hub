import { act, renderHook, waitFor } from "@testing-library/react"
import { http, HttpResponse } from "msw"
import { describe, expect, it, vi } from "vitest"

import { getCliRetries } from "~/features/Verification/api/cliRetry"
import { useApiCheckProbeRunner } from "~/features/WebAiApiCheck/content/probes/useApiCheckProbeRunner"
import { modelMetadataService } from "~/services/models/modelMetadata"
import { MODEL_METADATA_URL } from "~/services/models/modelMetadata/constants"
import {
  API_VERIFICATION_MODES,
  type ApiVerificationProbeResult,
} from "~/services/verification/aiApiVerification"
import * as generationProgress from "~/services/verification/webAiApiCheck/generationProgress"
import {
  sendWebAiApiCheckMessage,
  WebAiApiCheckMessageTypes,
} from "~/services/verification/webAiApiCheck/messaging"
import { server } from "~~/tests/msw/server"
import { createDeferred } from "~~/tests/test-utils/deferred"

vi.mock(
  "~/services/verification/webAiApiCheck/messaging",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/services/verification/webAiApiCheck/messaging")
    >()),
    sendWebAiApiCheckMessage: vi.fn(),
  }),
)
vi.mock("~/services/productAnalytics/actions", () => ({
  startProductAnalyticsAction: () => ({ complete: vi.fn() }),
  resolveProductAnalyticsErrorCategoryFromError: () => "unknown",
}))

function renderProbeRunner(
  overrides: Partial<Parameters<typeof useApiCheckProbeRunner>[0]> = {},
) {
  return renderHook(
    (props) =>
      useApiCheckProbeRunner({
        t: ((key: string) => key) as never,
        apiType: "openai-compatible",
        verificationMode: API_VERIFICATION_MODES.Streaming,
        trigger: "contextMenu",
        baseUrl: "https://proxy.example.com",
        apiKey: "sk-test-key",
        modelId: "test-model",
        setValidationError: vi.fn(),
        recordBaseUrlHistory: vi.fn(),
        ...props,
      }),
    { initialProps: overrides },
  )
}

describe("API check probe session", () => {
  it.each(["stop", "complete"])(
    "keeps the original history through a CLI comparison (%s)",
    async (end) => {
      vi.mocked(sendWebAiApiCheckMessage).mockReset()
      const original: ApiVerificationProbeResult = {
        id: "text-generation",
        mode: "non-streaming",
        status: "fail",
        latencyMs: 10,
        summary: "Codex CLI required",
        input: {
          apiType: "openai-compatible",
          modelId: "test-model",
          prompt: "Original",
        },
        output: { inferredHttpStatus: 400 },
      }
      const pending = createDeferred<{ success: false; error: string }>()
      vi.mocked(sendWebAiApiCheckMessage)
        .mockResolvedValueOnce({ success: true, result: original })
        .mockReturnValueOnce(pending.promise)
        .mockResolvedValueOnce({ success: true })
      const { result } = renderProbeRunner()
      const snapshot = () =>
        result.current.getCurrentVerificationResultsSnapshot()?.results
      const row = () => result.current.probes.find((p) => p.id === original.id)
      act(() => result.current.runProbe(original.id))
      await waitFor(() => expect(snapshot()).toEqual([original]))
      act(() =>
        result.current.runProbe(original.id, getCliRetries(original)[0]!),
      )
      expect(snapshot()).toEqual([original])
      if (end === "stop") act(() => result.current.stopProbe(original.id))
      await act(async () =>
        pending.resolve({ success: false, error: "second error" }),
      )
      expect(snapshot()).toEqual([original])
      expect(row()?.cliRetry?.original).toEqual(original)
      expect(row()?.result?.mode).toBe("non-streaming")
      expect(row()?.result?.summary).toBe(
        end === "stop" ? "Stopped" : "second error",
      )
      vi.mocked(sendWebAiApiCheckMessage).mockReset()
    },
  )

  it("keeps a model list result across model changes without saving it for the new target", async () => {
    vi.mocked(sendWebAiApiCheckMessage).mockResolvedValueOnce({
      success: false,
      error: "List unavailable",
    })
    const { result, rerender } = renderProbeRunner()
    const models = () =>
      result.current.probes.find((probe) => probe.id === "models")
    act(() => result.current.runProbe("models"))
    await waitFor(() =>
      expect(models()?.result?.summary).toBe("List unavailable"),
    )
    expect(
      result.current.getCurrentVerificationResultsSnapshot()?.results,
    ).toEqual([models()?.result])

    rerender({ modelId: "text-embedding-3-small" })
    expect(models()?.result?.summary).toBe("List unavailable")
    expect(models()?.attempts).toBe(1)
    expect(result.current.getCurrentVerificationResultsSnapshot()).toBeNull()

    rerender({ apiKey: "another-key" })
    expect(models()?.result).toBeNull()
    rerender({ baseUrl: "https://other.example.com" })
    expect(models()?.result).toBeNull()
  })

  it("shows an accepted result when the embedding row returns before completion", async () => {
    const pending = createDeferred<{ success: false; error: string }>()
    vi.mocked(sendWebAiApiCheckMessage).mockReturnValueOnce(pending.promise)
    const target = { modelId: "text-embedding-3-small" }
    const { result, rerender } = renderProbeRunner(target)
    const embedding = () =>
      result.current.probes.find((probe) => probe.id === "embedding")
    act(() => result.current.runProbe("embedding"))
    rerender({ apiKey: "", modelId: "" })
    expect(embedding()).toBeUndefined()
    rerender(target)
    await act(async () =>
      pending.resolve({ success: false, error: "Embedding unavailable" }),
    )
    expect(
      result.current.getCurrentVerificationResultsSnapshot()?.results[0]
        ?.summary,
    ).toBe("Embedding unavailable")
    expect(embedding()).toMatchObject({
      attempts: 1,
      result: { summary: "Embedding unavailable" },
    })
    rerender({ ...target, apiKey: "another-key" })
    expect(embedding()?.result).toBeNull()
  })

  it("keeps an earlier request stoppable without showing its output under another key", async () => {
    let finish!: (value: unknown) => void
    vi.mocked(sendWebAiApiCheckMessage).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }) as never,
    )
    const { result, rerender } = renderProbeRunner()
    const probe = () =>
      result.current.probes.find((p) => p.id === "text-generation")!
    act(() => result.current.runProbe("text-generation"))
    rerender({ apiKey: "another-key" })
    expect(probe().isRunning).toBe(true)
    await act(async () => finish({ success: false, error: "original failure" }))
    expect(probe()).toMatchObject({
      isRunning: false,
      attempts: 0,
      result: null,
    })
    expect(result.current.hasAnyResult).toBe(false)
    expect(result.current.getCurrentVerificationResultsSnapshot()).toBeNull()

    rerender({ baseUrl: "https://other.example.com" })
    expect(probe().result).toBeNull()

    rerender({ apiKey: " sk-test-key ", modelId: "test-model " })
    expect(probe().result?.summary).toBe("original failure")
    expect(JSON.stringify(probe())).not.toContain("sk-test-key")
    expect(
      result.current.getCurrentVerificationResultsSnapshot()?.results,
    ).toEqual([probe().result])
  })

  it("keeps the accepted complete response when a progress delivery arrives late", async () => {
    let publish!: Parameters<
      typeof generationProgress.subscribeGenerationProgress
    >[1]
    const subscription = vi
      .spyOn(generationProgress, "subscribeGenerationProgress")
      .mockImplementation((_id, callback) => {
        publish = callback
        return vi.fn()
      })
    let finish!: (value: unknown) => void
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }) as never,
    )
    try {
      const { result, rerender } = renderProbeRunner()
      act(() => result.current.runProbe("text-generation"))
      act(() => publish({ text: "Partial", reasoning: "", tools: [], step: 1 }))
      const probe = () =>
        result.current.probes.find((p) => p.id === "text-generation")!
      expect(probe().progress?.text).toBe("Partial")
      rerender({ apiKey: "another-key" })
      expect(probe().progress).toBeUndefined()
      rerender({})
      await act(async () =>
        finish({
          success: true,
          result: {
            id: "text-generation",
            status: "pass",
            latencyMs: 1,
            summary: "Complete",
            output: { text: "Complete answer" },
          },
        }),
      )
      expect(probe().result?.output).toEqual({ text: "Complete answer" })
      expect(probe().progress).toBeUndefined()
      act(() =>
        publish({ text: "Late partial", reasoning: "", tools: [], step: 1 }),
      )
      expect(probe().progress).toBeUndefined()
    } finally {
      subscription.mockRestore()
    }
  })
  it("keeps partial output after stopping a rerun without reusing its earlier passing verdict", async () => {
    let publish!: Parameters<
      typeof generationProgress.subscribeGenerationProgress
    >[1]
    const subscription = vi
      .spyOn(generationProgress, "subscribeGenerationProgress")
      .mockImplementation((_id, callback) => {
        publish = callback
        return vi.fn()
      })
    let finish!: (value: unknown) => void
    const passed = {
      success: true,
      result: {
        id: "text-generation",
        status: "pass",
        latencyMs: 1,
        summary: "old passing answer",
      },
    }
    vi.mocked(sendWebAiApiCheckMessage)
      .mockResolvedValueOnce(passed as never)
      .mockImplementation(
        (type) =>
          (type === WebAiApiCheckMessageTypes.RunProbe
            ? new Promise((resolve) => {
                finish = resolve
              })
            : Promise.resolve({ success: true, cancelled: true })) as never,
      )
    try {
      const { result } = renderProbeRunner()
      act(() => result.current.runProbe("text-generation"))
      await waitFor(() =>
        expect(
          result.current.probes.find((probe) => probe.id === "text-generation")
            ?.result?.status,
        ).toBe("pass"),
      )
      expect(
        result.current.getCurrentVerificationResultsSnapshot()?.results,
      ).toHaveLength(1)
      act(() => result.current.runProbe("text-generation"))
      expect(result.current.getCurrentVerificationResultsSnapshot()).toBeNull()
      act(() =>
        publish({
          text: "unfinished answer",
          reasoning: "",
          tools: [],
          step: 1,
        }),
      )
      act(() => result.current.stopProbe("text-generation"))
      const stopped = () =>
        result.current.probes.find((probe) => probe.id === "text-generation")!
      expect(stopped().progress?.text).toBe("unfinished answer")
      expect(stopped().result?.summaryKey).toBe(
        "verifyDialog.summaries.stopped",
      )
      await act(async () => finish(passed))
      expect(stopped().result?.summaryKey).toBe(
        "verifyDialog.summaries.stopped",
      )
      expect(stopped().isRunning).toBe(false)
      expect(result.current.getCurrentVerificationResultsSnapshot()).toBeNull()
      await act(async () => modelMetadataService.initialize())
    } finally {
      subscription.mockRestore()
    }
  })
  it("loads remote capabilities before relying on names for an unknown model", async () => {
    modelMetadataService.clearCache()
    server.use(
      http.get(MODEL_METADATA_URL, () =>
        HttpResponse.json({
          models: [
            {
              id: "future-deployment",
              name: "Future deployment",
              provider_id: "future",
              modalities: { input: ["text"], output: ["image"] },
            },
          ],
        }),
      ),
    )
    const { result, unmount } = renderProbeRunner({
      modelId: "future-deployment",
    })
    try {
      await waitFor(() =>
        expect(result.current.probes.map((probe) => probe.id)).toEqual([
          "models",
          "image-generation",
        ]),
      )
    } finally {
      unmount()
      modelMetadataService.clearCache()
    }
  })

  it("does not dispatch cancellation or change results when stopping an idle probe", () => {
    vi.mocked(sendWebAiApiCheckMessage).mockClear()
    const { result } = renderProbeRunner()
    const probes = result.current.probes
    act(() => result.current.stopProbe("text-generation"))
    expect(sendWebAiApiCheckMessage).not.toHaveBeenCalled()
    expect(result.current.probes).toBe(probes)
    expect(result.current.isAnyProbeRunning).toBe(false)
  })

  it("keeps a new probe running when a reset batch finishes late", async () => {
    const pending: ((value: unknown) => void)[] = []
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      (type) =>
        (type === WebAiApiCheckMessageTypes.RunProbe
          ? new Promise((resolve) => pending.push(resolve))
          : Promise.resolve({ success: true, cancelled: true })) as never,
    )
    const { result } = renderProbeRunner()
    act(() => result.current.runAll())
    act(() => result.current.resetProbeState("openai-compatible"))
    let probe!: ReturnType<typeof result.current.runProbe>
    act(() => {
      probe = result.current.runProbe("text-generation")
    })
    await act(async () => {
      pending[0]!({ success: false, error: "old batch" })
    })
    expect(result.current.isAnyProbeRunning).toBe(true)
    await act(async () => {
      pending[1]!({ success: false, error: "new probe" })
      await probe
    })
    expect(result.current.isAnyProbeRunning).toBe(false)
  })

  it("does not stop a manual probe when a cancelled batch finishes", async () => {
    const pending: ((value: unknown) => void)[] = []
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      (type) =>
        (type === WebAiApiCheckMessageTypes.RunProbe
          ? new Promise((resolve) => pending.push(resolve))
          : Promise.resolve({ success: true, cancelled: true })) as never,
    )
    const { result } = renderProbeRunner()
    act(() => result.current.runAll())
    act(() => result.current.stopRunAll())
    act(() => result.current.runProbe("text-generation"))
    await act(async () =>
      pending[0]!({ success: false, error: "cancelled batch" }),
    )
    expect(
      result.current.probes.find((probe) => probe.id === "text-generation")
        ?.isRunning,
    ).toBe(true)
    await act(async () =>
      pending[1]!({ success: false, error: "manual result" }),
    )
    expect(
      result.current.probes.find((probe) => probe.id === "text-generation")
        ?.result?.summary,
    ).toBe("manual result")
  })

  it("cancels and ignores a pending result when a new modal session resets the probes", async () => {
    let resolve!: (value: {
      success: true
      result: ApiVerificationProbeResult
    }) => void
    const pending = new Promise<{
      success: true
      result: ApiVerificationProbeResult
    }>((done) => {
      resolve = done
    })
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      (type) =>
        (type === WebAiApiCheckMessageTypes.RunProbe
          ? pending
          : Promise.resolve({ success: true, cancelled: true })) as never,
    )
    const { result } = renderProbeRunner()
    act(() => result.current.runProbe("text-generation"))
    await waitFor(() => expect(result.current.isAnyProbeRunning).toBe(true))
    act(() => result.current.resetProbeState("openai-compatible"))
    await act(async () =>
      resolve({
        success: true,
        result: {
          id: "text-generation",
          status: "pass",
          latencyMs: 0,
          summary: "old result",
          input: {
            apiType: "openai-compatible",
            baseUrl: "https://proxy.example.com",
          },
        },
      }),
    )
    expect(result.current.hasAnyResult).toBe(false)
    expect(result.current.getCurrentVerificationResultsSnapshot()).toBeNull()
    expect(sendWebAiApiCheckMessage).toHaveBeenCalledWith(
      WebAiApiCheckMessageTypes.CancelRunProbe,
      { runId: expect.any(String) },
    )
  })

  it("cancels a superseded single probe and keeps the newer result", async () => {
    const pending: {
      resolve: (value: unknown) => void
      promise: Promise<unknown>
    }[] = []
    for (let i = 0; i < 2; i += 1) {
      let resolve!: (value: unknown) => void
      const promise = new Promise((done) => {
        resolve = done
      })
      pending.push({ resolve, promise })
    }
    let dispatched = 0
    vi.mocked(sendWebAiApiCheckMessage)
      .mockClear()
      .mockImplementation(
        (type) =>
          (type === WebAiApiCheckMessageTypes.RunProbe
            ? pending[dispatched++]!.promise
            : Promise.resolve({ success: true, cancelled: true })) as never,
      )
    const { result } = renderProbeRunner()
    act(() => result.current.runProbe("text-generation"))
    act(() => result.current.runProbe("text-generation"))
    await act(async () => {
      pending.forEach((deferred, index) =>
        deferred.resolve({
          success: true,
          result: {
            id: "text-generation",
            status: "pass",
            latencyMs: 0,
            summary: index === 0 ? "old" : "new",
            input: {
              apiType: "openai-compatible",
              baseUrl: "https://proxy.example.com",
            },
          },
        }),
      )
    })
    expect(
      result.current.probes.find((probe) => probe.id === "text-generation")
        ?.result?.summary,
    ).toBe("new")
    expect(sendWebAiApiCheckMessage).toHaveBeenCalledWith(
      WebAiApiCheckMessageTypes.CancelRunProbe,
      { runId: expect.any(String) },
    )
  })

  it("dynamically adapts probes for embedding models and runs embedding probe during runAll", async () => {
    vi.mocked(sendWebAiApiCheckMessage)
      .mockClear()
      .mockResolvedValue({
        success: true,
        result: {
          id: "embedding",
          status: "pass",
          latencyMs: 10,
          summary: "Embedding passed",
        },
      } as never)
    const hook = renderProbeRunner({ modelId: "text-embedding-3-small" })
    expect(hook.result.current.modelModality).toBe("embedding")
    expect(hook.result.current.probes.map((p) => p.id)).toEqual([
      "models",
      "embedding",
    ])

    await act(async () => {
      await hook.result.current.runAll()
    })

    const probeCalls = vi
      .mocked(sendWebAiApiCheckMessage)
      .mock.calls.filter(
        ([type]) => type === WebAiApiCheckMessageTypes.RunProbe,
      )
    expect(probeCalls.map(([, payload]: any) => payload.probeId)).toEqual([
      "models",
      "embedding",
    ])
  })

  it("reconciles probes when modelId changes between modalities", () => {
    const hook = renderProbeRunner({ modelId: "gpt-4o" })
    expect(hook.result.current.modelModality).toBe("text")
    expect(hook.result.current.probes.map((p) => p.id)).toEqual([
      "models",
      "text-generation",
      "tool-calling",
      "structured-output",
      "web-search",
    ])

    hook.rerender({ modelId: "dall-e-3" })
    expect(hook.result.current.modelModality).toBe("image")
    expect(hook.result.current.probes.map((p) => p.id)).toEqual([
      "models",
      "image-generation",
    ])
  })
})

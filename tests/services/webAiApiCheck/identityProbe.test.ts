import { expect, it, vi } from "vitest"

import { runIdentityProbe } from "~/services/verification/lazyRunners"
import { IDENTITY_MODES } from "~/services/verification/modelQuality/identityConstants"
import {
  resolveIdentityProbe,
  resolveWebAiApiCheckCancelRunProbeMessage,
} from "~/services/verification/webAiApiCheck/backgroundProbeHandlers"
import { runIdentityInBackground } from "~/services/verification/webAiApiCheck/identityClient"
import {
  sendWebAiApiCheckMessage,
  WebAiApiCheckMessageTypes,
} from "~/services/verification/webAiApiCheck/messaging"

vi.mock("~/services/verification/lazyRunners", () => ({
  runIdentityProbe: vi.fn(),
}))
vi.mock(
  "~/services/verification/webAiApiCheck/messaging",
  async (original) => ({
    ...(await original<
      typeof import("~/services/verification/webAiApiCheck/messaging")
    >()),
    sendWebAiApiCheckMessage: vi.fn(async () => ({ success: false })),
  }),
)

const request = {
  runId: "owned",
  baseUrl: "https://example.invalid/v1",
  apiKey: "key",
  apiType: "openai-compatible",
  modelId: "gpt-5.4",
  requestProfile: "default",
  requestHeaders: { "X-Route": "test" },
} as const
it.each([
  { modelId: " " },
  { prompt: "custom" },
  { mode: "invalid" },
  { probe: "custom" },
  { apiType: "invalid" },
  { requestHeaders: { x: "bad\nheader" } },
  { requestProfile: "invalid" },
  { baseUrl: "not a url" },
])("rejects invalid identity request %j before dispatch", async (override) => {
  await expect(
    resolveIdentityProbe({ ...request, ...override } as typeof request),
  ).resolves.toEqual({ success: false })
  expect(runIdentityProbe).not.toHaveBeenCalled()
})

it("honors a stop delivered before registration and forwards only the new run's progress to its tab", async () => {
  await resolveWebAiApiCheckCancelRunProbeMessage({ runId: request.runId })
  await expect(resolveIdentityProbe(request, 7)).resolves.toEqual({
    success: false,
  })
  expect(runIdentityProbe).not.toHaveBeenCalled()
  const result = {
    verdict: "unknown",
    valid: 0,
    ids: [],
    dubias: { status: "partial" },
    modelTrace: { status: "partial" },
  } as const
  vi.mocked(runIdentityProbe).mockImplementationOnce(async (_, notify) => {
    notify?.(2)
    return { ...result, ids: [] }
  })
  await expect(
    resolveIdentityProbe(
      { ...request, mode: IDENTITY_MODES.Explore, runId: "retry" },
      7,
    ),
  ).resolves.toEqual({ success: true, result })
  expect(runIdentityProbe).toHaveBeenCalledWith(
    expect.objectContaining({
      mode: "explore",
      baseUrl: "https://example.invalid",
      apiKey: request.apiKey,
      requestHeaders: request.requestHeaders,
      requestProfile: "default",
      abortSignal: expect.any(AbortSignal),
    }),
    expect.any(Function),
  )
  expect(sendWebAiApiCheckMessage).toHaveBeenCalledWith(
    WebAiApiCheckMessageTypes.GenerationProgress,
    {
      runId: "retry",
      progress: { step: 2, text: "", reasoning: "", tools: [] },
    },
    { tabId: 7 },
  )
})

it("forwards a per-sample retry plan through the background probe", async () => {
  const retry = {
    samples: [2],
    slots: [1, 2, 3].map((sample) => ({
      sample,
      challenge: {
        prompt: `challenge-${sample}`,
        expected_count: 300 + sample,
      },
      valid: sample !== 2,
      received: true,
      text: "",
    })),
    requests: [],
  }
  const result = {
    verdict: "unknown",
    valid: 2,
    ids: [],
    dubias: { status: "partial" },
    modelTrace: { status: "partial" },
  } as const
  vi.mocked(runIdentityProbe).mockResolvedValueOnce({ ...result, ids: [] })
  await expect(resolveIdentityProbe({ ...request, retry }, 7)).resolves.toEqual(
    { success: true, result: { ...result, ids: [] } },
  )
  expect(runIdentityProbe).toHaveBeenCalledWith(
    expect.objectContaining({ retry }),
    expect.any(Function),
  )
})

it("sends the retry plan with the background identity request", async () => {
  const retry = {
    samples: [2],
    slots: [1, 2, 3].map((sample) => ({
      sample,
      challenge: {
        prompt: `challenge-${sample}`,
        expected_count: 300 + sample,
      },
      valid: sample !== 2,
      received: true,
      text: "",
    })),
    requests: [],
  }
  vi.mocked(sendWebAiApiCheckMessage).mockClear()
  await expect(
    runIdentityInBackground({
      apiKey: "key",
      apiType: request.apiType,
      modelId: request.modelId,
      baseUrl: request.baseUrl,
      retry,
    }),
  ).rejects.toThrow("Identity probe failed")
  expect(sendWebAiApiCheckMessage).toHaveBeenCalledWith(
    WebAiApiCheckMessageTypes.RunIdentityProbe,
    expect.objectContaining({ retry }),
  )
})

it("does not replay a failed background run", async () => {
  vi.mocked(sendWebAiApiCheckMessage).mockClear()
  await expect(
    runIdentityInBackground({
      apiKey: "key",
      apiType: request.apiType,
      modelId: request.modelId,
      baseUrl: request.baseUrl,
    }),
  ).rejects.toThrow("Identity probe failed")
  expect(sendWebAiApiCheckMessage).toHaveBeenCalledOnce()
})

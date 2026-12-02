import { beforeEach, describe, expect, it, vi } from "vitest"

// Use shared API type constants to keep test inputs aligned with supported values.
import { API_TYPES } from "~/services/verification/aiApiVerification"
import { runApiVerificationProbe } from "~/services/verification/aiApiVerification/apiVerificationService"
import { runApiVerificationTestSuite } from "~~/tests/test-utils/apiVerificationSuite"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

const mockFetchOpenAICompatibleModelIds = vi.fn()
const mockFetchAnthropicModelIds = vi.fn()
const mockFetchGoogleModelIds = vi.fn()

vi.mock("~/services/aiApi/openaiCompatible", () => ({
  fetchOpenAICompatibleModelIds: (...args: any[]) =>
    mockFetchOpenAICompatibleModelIds(...args),
  discoverOpenAICompatibleModels: async (...args: any[]) => ({
    models: (await mockFetchOpenAICompatibleModelIds(...args)).map(
      (id: string) => ({ id }),
    ),
    resolvedBaseUrl: args[0].baseUrl,
  }),
}))

vi.mock("~/services/aiApi/anthropic", () => ({
  fetchAnthropicModelIds: (...args: any[]) =>
    mockFetchAnthropicModelIds(...args),
  discoverAnthropicModels: async (...args: any[]) => ({
    models: (await mockFetchAnthropicModelIds(...args)).map((id: string) => ({
      id,
    })),
    pagesFetched: 1,
    truncated: false,
    droppedInvalidCount: 0,
    deduplicatedCount: 0,
  }),
}))

vi.mock("~/services/aiApi/google", () => ({
  fetchGoogleModelIds: (...args: any[]) => mockFetchGoogleModelIds(...args),
  discoverGoogleModels: async (...args: any[]) => ({
    models: (await mockFetchGoogleModelIds(...args)).map((id: string) => ({
      id,
    })),
    pagesFetched: 1,
    truncated: false,
    droppedInvalidCount: 0,
    deduplicatedCount: 0,
  }),
}))

const mockGenerateText = vi.fn()

vi.mock("ai", () => ({
  generateText: (...args: any[]) => mockGenerateText(...args),
  Output: { object: (spec: any) => spec },
  jsonSchema: (schema: any) => schema,
  stepCountIs: (...args: any[]) => ({ type: "stepCountIs", args }),
  tool: (definition: any) => definition,
}))

vi.mock("@ai-sdk/openai-compatible", () => ({
  createOpenAICompatible: () => (modelId: string) => ({ modelId }),
}))

vi.mock("@ai-sdk/openai", () => ({
  createOpenAI: () => {
    const provider = (modelId: string) => ({ modelId })
    provider.tools = {
      webSearch: () => ({ tool: "webSearch" }),
    }
    return provider
  },
}))

vi.mock("@ai-sdk/anthropic", () => ({
  createAnthropic: () => (modelId: string) => ({ modelId }),
}))

vi.mock("@ai-sdk/google", () => ({
  createGoogle: () => {
    const provider = (modelId: string) => ({ modelId })
    provider.tools = {
      googleSearch: () => ({ tool: "googleSearch" }),
    }
    return provider
  },
}))

describe("apiVerificationService", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockFetchOpenAICompatibleModelIds.mockReset()
    mockFetchAnthropicModelIds.mockReset()
    mockFetchGoogleModelIds.mockReset()
    mockGenerateText.mockReset()
  })

  it("retains sanitized generation evidence with the accepted result", async () => {
    mockGenerateText.mockResolvedValue({
      text: "OK",
      steps: [
        {
          content: [
            {
              type: "reasoning",
              text: "Choose OK without exposing fixture-secret",
            },
            { type: "text", text: "OK" },
          ],
        },
      ],
    })
    const result = await runApiVerificationProbe({
      probeId: "text-generation",
      mode: "non-streaming",
      modelId: "model",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://example.com",
      apiKey: "fixture-secret",
    })
    expect(result).toMatchObject({
      status: "pass",
      generation: {
        parts: [
          { type: "reasoning", text: expect.stringContaining("Choose OK") },
          { type: "text", text: "OK" },
        ],
      },
    })
    expect(JSON.stringify(result)).not.toContain("fixture-secret")
    const { toPersistedProbeSummary } =
      await import("~/services/verification/verificationResultHistory/utils")
    expect(toPersistedProbeSummary(result)).not.toHaveProperty("generation")
  })

  it("runs openai-compatible suite successfully", async () => {
    mockFetchOpenAICompatibleModelIds.mockResolvedValueOnce(["m1", "m2"])
    mockGenerateText
      .mockResolvedValueOnce({ text: "OK" })
      .mockResolvedValueOnce({
        toolCalls: [{ toolName: "verify_tool" }],
        toolResults: [],
      })
      .mockResolvedValueOnce({ output: { ok: true } })
      .mockResolvedValueOnce({ toolResults: [], sources: [] })
      .mockResolvedValueOnce({ output: { ok: true } })

    const report = await runApiVerificationTestSuite({
      mode: "non-streaming",
      baseUrl: "https://example.com",
      apiKey: "secret",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
    })

    expect(report.baseUrl).toBe("https://example.com")
    expect(report.apiType).toBe(API_TYPES.OPENAI_COMPATIBLE)
    expect(report.modelId).toBe("m1")

    const models = report.results.find((r) => r.id === "models")
    expect(models?.status).toBe("pass")

    const text = report.results.find((r) => r.id === "text-generation")
    expect(text?.status).toBe("pass")

    const tools = report.results.find((r) => r.id === "tool-calling")
    expect(tools?.status).toBe("pass")

    const structured = report.results.find((r) => r.id === "structured-output")
    expect(structured?.status).toBe("pass")

    const web = report.results.find((r) => r.id === "web-search")
    expect(web?.status).toBe("unsupported")
  })

  it("prefers explicit modelId override", async () => {
    mockFetchOpenAICompatibleModelIds.mockResolvedValueOnce(["m1"])
    mockGenerateText
      .mockResolvedValueOnce({ text: "OK" })
      .mockResolvedValueOnce({
        toolCalls: [{ toolName: "verify_tool" }],
        toolResults: [],
      })
      .mockResolvedValueOnce({ output: { ok: true } })

    const report = await runApiVerificationTestSuite({
      mode: "non-streaming",
      baseUrl: "https://example.com",
      apiKey: "secret",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      modelId: "override-model",
      fallbackModelId: "fallback-model",
    })

    expect(report.modelId).toBe("override-model")
    expect(mockGenerateText).toHaveBeenCalledTimes(3)
    expect(atIndex(mockGenerateText.mock.calls, 0)[0].model.modelId).toBe(
      "override-model",
    )
  })

  it("uses the supplied fallback model when no explicit model is selected", async () => {
    mockFetchOpenAICompatibleModelIds.mockResolvedValueOnce(["m1"])
    mockGenerateText
      .mockResolvedValueOnce({ text: "OK" })
      .mockResolvedValueOnce({
        toolCalls: [{ toolName: "verify_tool" }],
        toolResults: [],
      })
      .mockResolvedValueOnce({ output: { ok: true } })

    const report = await runApiVerificationTestSuite({
      mode: "non-streaming",
      baseUrl: "https://example.com",
      apiKey: "secret",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      fallbackModelId: "hint-model",
    })

    expect(report.modelId).toBe("hint-model")
  })

  it.each([
    ["   ", " fallback ", "fallback"],
    ["", "   ", "discovered"],
    [" explicit ", "fallback", "explicit"],
  ])(
    "normalizes suite models %j and %j",
    async (modelId, fallbackModelId, expected) => {
      mockFetchOpenAICompatibleModelIds.mockResolvedValue(["discovered"])
      mockGenerateText.mockResolvedValue({
        text: "OK",
        output: { ok: true },
        toolCalls: [{ toolName: "verify_tool" }],
      })
      const report = await runApiVerificationTestSuite({
        mode: "non-streaming",
        baseUrl: "https://example.com",
        apiKey: "secret",
        apiType: API_TYPES.OPENAI_COMPATIBLE,
        modelId,
        fallbackModelId,
      })
      expect(report.modelId).toBe(expected)
      expect(atIndex(mockGenerateText.mock.calls, 0)[0].model.modelId).toBe(
        expected,
      )
    },
  )

  it("uses a trimmed fallback for a single probe with a blank explicit model", async () => {
    mockGenerateText.mockResolvedValue({ text: "OK" })
    const result = await runApiVerificationProbe({
      mode: "non-streaming",
      baseUrl: "https://example.com",
      apiKey: "secret",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      probeId: "text-generation",
      modelId: "   ",
      fallbackModelId: " fallback ",
    })
    expect(result.status).toBe("pass")
    expect(atIndex(mockGenerateText.mock.calls, 0)[0].model.modelId).toBe(
      "fallback",
    )
  })

  it("redacts apiKey from error summaries", async () => {
    mockFetchOpenAICompatibleModelIds.mockResolvedValueOnce(["m1"])
    mockGenerateText
      .mockResolvedValueOnce({ text: "OK" })
      .mockRejectedValueOnce(new Error("invalid key: secret"))
      .mockResolvedValueOnce({ output: { ok: true } })

    const report = await runApiVerificationTestSuite({
      mode: "non-streaming",
      baseUrl: "https://example.com",
      apiKey: "secret",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
    })

    const tools = report.results.find((r) => r.id === "tool-calling")
    expect(tools?.status).toBe("fail")
    expect(tools?.summary).not.toContain("secret")
    expect(tools?.summary).toContain("[REDACTED]")
  })

  it.each([undefined, "streaming", "non-streaming"] as const)(
    "retains %s mode when the suite has no model available",
    async (mode) => {
      mockFetchOpenAICompatibleModelIds.mockResolvedValueOnce([])

      const report = await runApiVerificationTestSuite({
        mode,
        baseUrl: "https://example.com",
        apiKey: "secret",
        apiType: API_TYPES.OPENAI_COMPATIBLE,
      })

      const tools = report.results.find((r) => r.id === "tool-calling")
      expect(tools?.status).toBe("fail")
      for (const result of report.results) {
        expect(result.mode).toBe(
          result.id === "models" ? undefined : (mode ?? "streaming"),
        )
      }
      expect(mockGenerateText).not.toHaveBeenCalled()
    },
  )

  it("runs google suite and reports probe outcomes", async () => {
    mockFetchGoogleModelIds.mockResolvedValueOnce(["gemini-test"])
    mockGenerateText
      .mockResolvedValueOnce({ text: "OK" })
      .mockResolvedValueOnce({
        toolCalls: [{ toolName: "verify_tool" }],
        toolResults: [],
      })
      .mockResolvedValueOnce({ output: { ok: true } })
      .mockResolvedValueOnce({ toolResults: [], sources: [] })

    const report = await runApiVerificationTestSuite({
      mode: "non-streaming",
      baseUrl: "https://example.com",
      apiKey: "secret",
      apiType: API_TYPES.GOOGLE,
      modelId: "gemini-test",
    })

    expect(report.results.find((r) => r.id === "tool-calling")?.status).toBe(
      "pass",
    )
    expect(
      report.results.find((r) => r.id === "structured-output")?.status,
    ).toBe("pass")
    expect(report.results.find((r) => r.id === "web-search")?.status).toBe(
      "fail",
    )
  })

  it("discovers modelId for google suite when omitted", async () => {
    mockFetchGoogleModelIds.mockResolvedValueOnce([
      "embedding-001",
      "gemini-1.5-pro",
    ])

    mockGenerateText
      .mockResolvedValueOnce({ text: "OK" })
      .mockResolvedValueOnce({
        toolCalls: [{ toolName: "verify_tool" }],
        toolResults: [],
      })
      .mockResolvedValueOnce({ output: { ok: true } })
      .mockResolvedValueOnce({ toolResults: [], sources: [] })

    const report = await runApiVerificationTestSuite({
      mode: "non-streaming",
      baseUrl: "https://example.com",
      apiKey: "secret",
      apiType: API_TYPES.GOOGLE,
    })

    expect(report.modelId).toBe("gemini-1.5-pro")
    expect(atIndex(mockGenerateText.mock.calls, 0)[0].model.modelId).toBe(
      "gemini-1.5-pro",
    )
  })

  it("runs a single probe and returns input/output diagnostics", async () => {
    mockGenerateText.mockResolvedValueOnce({ text: "OK" })

    const result = await runApiVerificationProbe({
      mode: "non-streaming",
      baseUrl: "https://example.com",
      apiKey: "secret",
      apiType: API_TYPES.OPENAI,
      modelId: "gpt-test",
      probeId: "text-generation",
    })

    expect(result.id).toBe("text-generation")
    expect(result.status).toBe("pass")
    expect(result.input).toMatchObject({
      apiType: API_TYPES.OPENAI,
      baseUrl: "https://example.com",
      modelId: "gpt-test",
    })
    expect(result.output).toMatchObject({ text: "OK" })
  })

  it("reports an invalid model endpoint without attempting a provider request", async () => {
    const result = await runApiVerificationProbe({
      baseUrl: "  not a url  ",
      apiKey: "secret",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      probeId: "models",
    })
    expect(result.status).toBe("fail")
    expect(result.summary).toBe("Invalid protocol API base URL")
    expect(result.input).toMatchObject({
      baseUrl: "not a url",
      endpoint: "models",
    })
    expect(mockFetchOpenAICompatibleModelIds).not.toHaveBeenCalled()
  })

  it("runs models probe for openai apiType", async () => {
    mockFetchOpenAICompatibleModelIds.mockResolvedValueOnce(["gpt-test"])

    const result = await runApiVerificationProbe({
      mode: "non-streaming",
      baseUrl: "https://example.com/v1",
      apiKey: "secret",
      apiType: API_TYPES.OPENAI,
      probeId: "models",
    })

    expect(result.status).toBe("pass")
    expect(mockFetchOpenAICompatibleModelIds).toHaveBeenCalledWith({
      baseUrl: "https://example.com/v1",
      apiKey: "secret",
      abortSignal: undefined,
    })
    expect(result.input).toMatchObject({
      apiType: API_TYPES.OPENAI,
      endpoint: "models",
      baseUrl: "https://example.com/v1",
    })
    expect(result.output as any).toMatchObject({
      suggestedModelId: "gpt-test",
    })
  })

  it("runs models probe for anthropic apiType", async () => {
    mockFetchAnthropicModelIds.mockResolvedValueOnce([
      "claude-3-5-haiku-latest",
    ])

    const result = await runApiVerificationProbe({
      mode: "non-streaming",
      baseUrl: "https://api.anthropic.com/v1/messages",
      apiKey: "secret",
      apiType: API_TYPES.ANTHROPIC,
      probeId: "models",
    })

    expect(result.status).toBe("pass")
    expect(mockFetchAnthropicModelIds).toHaveBeenCalledWith({
      baseUrl: "https://api.anthropic.com/v1",
      apiKey: "secret",
      abortSignal: undefined,
    })
    expect(result.input).toMatchObject({
      apiType: API_TYPES.ANTHROPIC,
      endpoint: "models",
      baseUrl: "https://api.anthropic.com/v1",
    })
    expect(result.output as any).toMatchObject({
      suggestedModelId: "claude-3-5-haiku-latest",
    })
  })

  it("runs models probe for google apiType and prefers gemini model ids", async () => {
    mockFetchGoogleModelIds.mockResolvedValueOnce([
      "embedding-001",
      "gemini-1.5-pro",
    ])

    const result = await runApiVerificationProbe({
      mode: "non-streaming",
      baseUrl: "https://proxy.example.com/api/v1beta/models",
      apiKey: "secret",
      apiType: API_TYPES.GOOGLE,
      probeId: "models",
    })

    expect(result.status).toBe("pass")
    expect(mockFetchGoogleModelIds).toHaveBeenCalledWith({
      baseUrl: "https://proxy.example.com/api/v1beta",
      apiKey: "secret",
      abortSignal: undefined,
    })
    expect(result.input).toMatchObject({
      apiType: API_TYPES.GOOGLE,
      endpoint: "models",
      baseUrl: "https://proxy.example.com/api/v1beta",
    })
    expect(result.output as any).toMatchObject({
      suggestedModelId: "gemini-1.5-pro",
    })
  })

  it.each([undefined, "streaming", "non-streaming"] as const)(
    "retains mode %s when a probe modelId is blank",
    async (mode) => {
      const result = await runApiVerificationProbe({
        mode,
        baseUrl: "https://example.com",
        apiKey: "secret",
        apiType: API_TYPES.OPENAI,
        modelId: "   ",
        probeId: "tool-calling",
      })

      expect(result.status).toBe("fail")
      expect(result.summaryKey).toBe("verifyDialog.summaries.noModelIdProvided")
      expect(result.mode).toBe(mode ?? "streaming")
      expect(mockGenerateText).not.toHaveBeenCalled()
    },
  )

  it("redacts secrets from models probe failure summaries", async () => {
    mockFetchOpenAICompatibleModelIds.mockRejectedValueOnce(
      new Error("Unauthorized: secret"),
    )

    const result = await runApiVerificationProbe({
      mode: "non-streaming",
      baseUrl: "https://example.com",
      apiKey: "secret",
      apiType: API_TYPES.OPENAI,
      probeId: "models",
    })

    expect(result.status).toBe("fail")
    expect(result.summary).not.toContain("secret")
    expect(result.summary).toContain("[REDACTED]")
  })

  it.each([
    {
      name: "timeout",
      error: Object.assign(new Error("Request timed out"), {
        name: "TimeoutError",
      }),
      failureKind: "timeout",
      summaryKey: "verifyDialog.summaries.requestTimedOut",
    },
    {
      name: "network failure",
      error: new TypeError("Failed to fetch"),
      failureKind: "network",
    },
    {
      name: "upstream failure",
      error: Object.assign(new Error("Internal Server Error"), { status: 500 }),
      failureKind: "upstream",
      inferredHttpStatus: 500,
    },
    {
      name: "malformed HTTP 200 response",
      error: Object.assign(new SyntaxError("Invalid response format"), {
        response: { status: 200 },
      }),
      failureKind: "malformed",
      inferredHttpStatus: undefined,
    },
  ])("classifies a models probe $name", async (scenario) => {
    mockFetchOpenAICompatibleModelIds.mockRejectedValueOnce(scenario.error)

    const result = await runApiVerificationProbe({
      baseUrl: "https://example.com/v1",
      apiKey: "secret",
      apiType: API_TYPES.OPENAI,
      probeId: "models",
    })

    expect(result.status).toBe("fail")
    expect(result.output).toMatchObject({ failureKind: scenario.failureKind })
    if ("summaryKey" in scenario) {
      expect(result.summaryKey).toBe(scenario.summaryKey)
    }
    if ("inferredHttpStatus" in scenario) {
      if (scenario.inferredHttpStatus === undefined) {
        expect(result.output).not.toHaveProperty("inferredHttpStatus")
      } else {
        expect(result.output).toHaveProperty(
          "inferredHttpStatus",
          scenario.inferredHttpStatus,
        )
      }
    }
  })

  it("returns unsupported for web-search probe on anthropic apiType", async () => {
    const result = await runApiVerificationProbe({
      mode: "non-streaming",
      baseUrl: "https://example.com",
      apiKey: "secret",
      apiType: API_TYPES.ANTHROPIC,
      modelId: "claude-test",
      probeId: "web-search",
    })

    expect(result.status).toBe("unsupported")
    expect(result.summaryKey).toBe(
      "verifyDialog.summaries.webSearchUnsupportedAnthropic",
    )
  })
})

import { beforeEach, describe, expect, it, vi } from "vitest"

import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

const mocks = vi.hoisted(() => ({
  generateText: vi.fn(),
  createModel: vi.fn(),
  createOpenAIProvider: vi.fn(),
  createGoogleProvider: vi.fn(),
  fetchOpenAICompatibleModelIds: vi.fn(),
  fetchAnthropicModelIds: vi.fn(),
  fetchGoogleModelIds: vi.fn(),
  discoverOpenAICompatibleModels: vi.fn(),
  discoverAnthropicModels: vi.fn(),
  discoverGoogleModels: vi.fn(),
}))

vi.mock("ai", () => ({
  generateText: mocks.generateText,
  Output: {
    object: vi.fn((definition) => definition),
  },
  jsonSchema: vi.fn((schema) => schema),
  tool: vi.fn((definition) => definition),
}))

vi.mock("~/services/verification/aiApiVerification/providers", () => ({
  createModel: mocks.createModel,
  createOpenAIProvider: mocks.createOpenAIProvider,
  createGoogleProvider: mocks.createGoogleProvider,
}))

vi.mock("~/services/aiApi/openaiCompatible", () => ({
  fetchOpenAICompatibleModelIds: mocks.fetchOpenAICompatibleModelIds,
  discoverOpenAICompatibleModels: mocks.discoverOpenAICompatibleModels,
}))

vi.mock("~/services/aiApi/anthropic", () => ({
  fetchAnthropicModelIds: mocks.fetchAnthropicModelIds,
  discoverAnthropicModels: mocks.discoverAnthropicModels,
}))

vi.mock("~/services/aiApi/google", () => ({
  fetchGoogleModelIds: mocks.fetchGoogleModelIds,
  discoverGoogleModels: mocks.discoverGoogleModels,
}))

function createAbortedSignalFixture() {
  const controller = new AbortController()
  const abortError = new DOMException("Aborted", "AbortError")
  controller.abort(abortError)
  return { abortError, abortSignal: controller.signal }
}

describe("AI API verification probes", () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    mocks.generateText.mockReset()
    mocks.createModel.mockReset()
    mocks.createOpenAIProvider.mockReset()
    mocks.createGoogleProvider.mockReset()
    mocks.fetchOpenAICompatibleModelIds.mockReset()
    mocks.fetchAnthropicModelIds.mockReset()
    mocks.fetchGoogleModelIds.mockReset()
    mocks.discoverOpenAICompatibleModels.mockReset()
    mocks.discoverAnthropicModels.mockReset()
    mocks.discoverGoogleModels.mockReset()
    mocks.discoverAnthropicModels.mockResolvedValue({
      models: [],
      pagesFetched: 1,
      truncated: false,
    })
    mocks.discoverGoogleModels.mockResolvedValue({
      models: [],
      pagesFetched: 1,
      truncated: false,
    })

    mocks.createOpenAIProvider.mockImplementation(() => {
      const provider = ((modelId: string) => ({
        provider: "openai",
        modelId,
      })) as any
      provider.tools = {
        webSearch: vi.fn((options) => ({ type: "webSearch", options })),
      }
      return provider
    })

    mocks.createGoogleProvider.mockImplementation(() => {
      const provider = ((modelId: string) => ({
        provider: "google",
        modelId,
      })) as any
      provider.tools = {
        googleSearch: vi.fn((options) => ({ type: "googleSearch", options })),
      }
      return provider
    })

    mocks.createModel.mockImplementation((params) => params)
  })

  describe("runModelsProbe", () => {
    it("omits OpenCode identity headers while keeping custom model-discovery overrides", async () => {
      mocks.discoverOpenAICompatibleModels.mockResolvedValueOnce({
        models: [{ id: "test-model" }],
        resolvedBaseUrl: "https://opencode.ai/zen/v1",
      })
      const { runModelsProbe } =
        await import("~/services/verification/aiApiVerification/probes/modelsProbe")

      await runModelsProbe({
        apiType: "openai-compatible",
        baseUrl: "https://opencode.ai/zen/v1",
        apiKey: "synthetic-key",
        requestProfile: "opencode",
        requestHeaders: {
          "x-opencode-session": "generated-session",
          "user-agent": "All-API-Hub/4.17.0 (OpenCode-compatible)",
          "x-route-fixture": "keep-me",
        },
      })

      expect(mocks.discoverOpenAICompatibleModels).toHaveBeenCalledWith(
        expect.objectContaining({
          requestHeaders: { "x-route-fixture": "keep-me" },
        }),
      )
    })

    it("allows OpenCode model discovery when no optional profile headers were supplied", async () => {
      mocks.discoverOpenAICompatibleModels.mockResolvedValueOnce({
        models: [{ id: "test-model" }],
        resolvedBaseUrl: "https://opencode.ai/zen/v1",
      })
      const { runModelsProbe } =
        await import("~/services/verification/aiApiVerification/probes/modelsProbe")

      await runModelsProbe({
        apiType: "openai-compatible",
        baseUrl: "https://opencode.ai/zen/v1",
        apiKey: "synthetic-key",
        requestProfile: "opencode",
      })

      expect(mocks.discoverOpenAICompatibleModels).toHaveBeenCalledWith(
        expect.objectContaining({ requestHeaders: {} }),
      )
    })

    it("keeps a custom User-Agent during OpenCode model discovery", async () => {
      mocks.discoverOpenAICompatibleModels.mockResolvedValueOnce({
        models: [{ id: "test-model" }],
        resolvedBaseUrl: "https://opencode.ai/zen/v1",
      })
      const { runModelsProbe } =
        await import("~/services/verification/aiApiVerification/probes/modelsProbe")

      await runModelsProbe({
        apiType: "openai-compatible",
        baseUrl: "https://opencode.ai/zen/v1",
        apiKey: "synthetic-key",
        requestProfile: "opencode",
        requestHeaders: {
          "x-opencode-session": "generated-session",
          "user-agent": "Custom-Gateway-UA/1.0",
        },
      })

      expect(mocks.discoverOpenAICompatibleModels).toHaveBeenCalledWith(
        expect.objectContaining({
          requestHeaders: { "user-agent": "Custom-Gateway-UA/1.0" },
        }),
      )
    })
    it("preserves the structured unauthorized-client restriction for recovery guidance", async () => {
      mocks.discoverOpenAICompatibleModels.mockRejectedValueOnce(
        Object.assign(new Error("UNAUTHENTICATED"), {
          statusCode: 401,
          data: {
            error: {
              message:
                "unauthorized client detected, contact support for assistance at https://discord.gg/HgekCyHJqB",
            },
            message: "UNAUTHENTICATED",
            success: false,
            type: "unauthorized_client_error",
          },
        }),
      )

      const { runModelsProbe } =
        await import("~/services/verification/aiApiVerification/probes/modelsProbe")
      const { result } = await runModelsProbe({
        apiType: "openai-compatible",
        baseUrl: "https://example.com/v1",
        apiKey: "secret",
      })

      expect(result).toMatchObject({
        status: "fail",
        output: {
          inferredHttpStatus: 401,
          failureKind: "upstream",
          upstreamCode: "unauthorized_client_error",
        },
      })
    })

    it("keeps ordinary 401 failures on the existing authentication path", async () => {
      mocks.discoverOpenAICompatibleModels.mockRejectedValueOnce(
        Object.assign(new Error("Invalid API key"), {
          statusCode: 401,
          data: { error: { message: "Invalid API key" } },
        }),
      )

      const { runModelsProbe } =
        await import("~/services/verification/aiApiVerification/probes/modelsProbe")
      const { result } = await runModelsProbe({
        apiType: "openai-compatible",
        baseUrl: "https://example.com/v1",
        apiKey: "secret",
      })

      expect(result).toMatchObject({
        status: "fail",
        summary: "Invalid API key",
        output: { inferredHttpStatus: 401 },
      })
      expect(result.output).not.toHaveProperty("upstreamCode")
    })

    it("recognizes the client restriction code preserved by the API transport", async () => {
      mocks.discoverOpenAICompatibleModels.mockRejectedValueOnce(
        new ApiError(
          "unauthorized client detected",
          401,
          "/v1/models",
          API_ERROR_CODES.HTTP_401,
          "unauthorized_client_error",
        ),
      )

      const { runModelsProbe } =
        await import("~/services/verification/aiApiVerification/probes/modelsProbe")
      const { result } = await runModelsProbe({
        apiType: "openai-compatible",
        baseUrl: "https://example.com/v1",
        apiKey: "secret",
      })

      expect(result).toMatchObject({
        status: "fail",
        output: {
          inferredHttpStatus: 401,
          upstreamCode: "unauthorized_client_error",
        },
      })
    })

    it("returns every discovered model and endpoint fallback metadata", async () => {
      const ids = Array.from({ length: 25 }, (_, index) => `model-${index}`)
      mocks.discoverOpenAICompatibleModels.mockResolvedValueOnce({
        models: [
          ...ids.map((id) => ({ id, created: 123, owned_by: "vendor" })),
          { id: "model-0", created: 123, owned_by: "vendor" },
        ],
        resolvedBaseUrl: "https://example.com/",
        sanitization: { deduplicatedCount: 1 },
      })

      const { runModelsProbe } =
        await import("~/services/verification/aiApiVerification/probes/modelsProbe")
      const { result } = await runModelsProbe({
        apiType: "openai-compatible",
        baseUrl: "https://example.com/v1",
        apiKey: "secret",
      })

      expect(result.output).toMatchObject({
        modelCount: 25,
        modelIdsPreview: ids.slice(0, 20),
        models: expect.arrayContaining([
          { id: "model-0", created: 123, ownedBy: "vendor" },
        ]),
        resolvedBaseUrl: "https://example.com/",
        fallbackApplied: { pathFallback: true },
      })
    })

    it("marks unsupported API types as unsupported instead of failed", async () => {
      const { runModelsProbe } =
        await import("~/services/verification/aiApiVerification/probes/modelsProbe")

      await expect(
        runModelsProbe({
          apiType: "unsupported" as never,
          baseUrl: "https://example.com",
          apiKey: "secret",
        }),
      ).resolves.toMatchObject({
        result: {
          status: "unsupported",
          summaryKey: "verifyDialog.summaries.modelsProbeUnsupportedForApiType",
        },
      })
    })

    it("preserves native Google metadata and partial pagination warnings", async () => {
      mocks.discoverGoogleModels.mockResolvedValueOnce({
        models: [
          {
            id: "gemini-2.5-pro",
            displayName: "Gemini 2.5 Pro",
            description: "Model description",
            inputTokenLimit: 1048576,
            supportedMethods: ["generateContent"],
          },
        ],
        pagesFetched: 2,
        truncated: false,
        partialError: true,
        failureReason: "Fixture page limit",
        authFallback: true,
        droppedInvalidCount: 1,
        deduplicatedCount: 2,
      })

      const { runModelsProbe } =
        await import("~/services/verification/aiApiVerification/probes/modelsProbe")
      const { result } = await runModelsProbe({
        apiType: "google",
        baseUrl: "https://generativelanguage.googleapis.com",
        apiKey: "secret",
      })

      expect(result).toMatchObject({
        status: "pass",
        output: {
          models: [
            {
              id: "gemini-2.5-pro",
              displayName: "Gemini 2.5 Pro",
              description: "Model description",
              inputTokenLimit: 1048576,
              supportedMethods: ["generateContent"],
            },
          ],
          pagination: {
            pagesFetched: 2,
            partialError: true,
            failedPage: 3,
            failureReason: "Fixture page limit",
          },
          sanitization: { droppedInvalidCount: 1, deduplicatedCount: 2 },
          fallbackApplied: { authFallback: "bearer" },
        },
      })
    })

    it("rethrows aborted model-list fetches", async () => {
      const { abortError, abortSignal } = createAbortedSignalFixture()
      mocks.discoverOpenAICompatibleModels.mockRejectedValueOnce(abortError)

      const { runModelsProbe } =
        await import("~/services/verification/aiApiVerification/probes/modelsProbe")

      await expect(
        runModelsProbe({
          apiType: "openai",
          baseUrl: "https://example.com",
          apiKey: "sk-secret",
          abortSignal,
        }),
      ).rejects.toBe(abortError)
    })

    it("preserves structured model-list failure status for analytics", async () => {
      mocks.discoverOpenAICompatibleModels.mockRejectedValueOnce({
        statusCode: 401,
        message: "private auth failure sk-secret",
      })

      const { runModelsProbe } =
        await import("~/services/verification/aiApiVerification/probes/modelsProbe")

      const { result } = await runModelsProbe({
        apiType: "openai-compatible",
        baseUrl: "https://example.com",
        apiKey: "sk-secret",
      })

      expect(result).toMatchObject({
        id: "models",
        status: "fail",
        summaryKey: "verifyDialog.summaries.unauthorized",
        summaryParams: { status: 401 },
        output: { inferredHttpStatus: 401 },
      })
      expect(result.summary).not.toContain("sk-secret")
    })

    it.each([
      ["Chinese JSON parsing errors", new Error("JSON解析失败"), "malformed"],
      [
        "HTML responses at a successful status",
        new ApiError(
          "Response content type mismatch: expected JSON but got text/html",
          200,
          "models",
          API_ERROR_CODES.CONTENT_TYPE_MISMATCH,
        ),
        "malformed",
      ],
      [
        "localized transport JSON parsing errors",
        new ApiError(
          "响应数据格式错误",
          200,
          "models",
          API_ERROR_CODES.JSON_PARSE_ERROR,
        ),
        "malformed",
      ],
      [
        "JSON syntax errors at position 500 without an HTTP status",
        new SyntaxError(
          "Expected ':' after property name in JSON at position 500",
        ),
        "malformed",
      ],
      ["WebKit Load failed errors", new TypeError("Load failed"), "network"],
      [
        "provider model load failures",
        new ApiError(
          "Model load failed: insufficient memory",
          undefined,
          "models",
          API_ERROR_CODES.BUSINESS_ERROR,
        ),
        "upstream",
      ],
      [
        "Google invalid model list responses",
        new TypeError("Upstream returned an invalid Google model list"),
        "malformed",
      ],
      [
        "Anthropic invalid model list responses",
        new TypeError("Upstream returned an invalid Anthropic model list"),
        "malformed",
      ],
      [
        "HTTP 500 responses with network-like text",
        Object.assign(new Error("HTTP 500: Failed to fetch"), { status: 500 }),
        "upstream",
      ],
    ] as const)(
      "classifies %s correctly",
      async (_name, error, failureKind) => {
        mocks.discoverOpenAICompatibleModels.mockRejectedValueOnce(error)
        const { runModelsProbe } =
          await import("~/services/verification/aiApiVerification/probes/modelsProbe")

        const { result } = await runModelsProbe({
          apiType: "openai-compatible",
          baseUrl: "https://example.com",
          apiKey: "secret",
        })

        expect(result.output).toMatchObject({ failureKind })
      },
    )
  })

  describe("runWebSearchProbe", () => {
    it("returns unsupported for anthropic endpoints", async () => {
      const { runWebSearchProbe } =
        await import("~/services/verification/aiApiVerification/probes/webSearchProbe")

      await expect(
        runWebSearchProbe({
          mode: "non-streaming",
          apiType: "anthropic",
          baseUrl: "https://example.com",
          apiKey: "secret",
          modelId: "claude-3-5-sonnet",
        }),
      ).resolves.toMatchObject({
        id: "web-search",
        status: "unsupported",
        summaryKey: "verifyDialog.summaries.webSearchUnsupportedAnthropic",
      })
    })

    it("passes for OpenAI endpoints when a web search tool result is present", async () => {
      mocks.generateText.mockResolvedValueOnce({
        toolResults: [{ toolName: "web_search" }],
        sources: [],
      })

      const { runWebSearchProbe } =
        await import("~/services/verification/aiApiVerification/probes/webSearchProbe")

      await expect(
        runWebSearchProbe({
          mode: "non-streaming",
          apiType: "openai",
          baseUrl: "https://example.com",
          apiKey: "sk-secret",
          modelId: "gpt-4.1",
        }),
      ).resolves.toMatchObject({
        id: "web-search",
        status: "pass",
        summaryKey: "verifyDialog.summaries.webSearchSucceeded",
        output: {
          sourcesCount: 0,
          toolResultsCount: 1,
        },
      })
    })

    it("fails for Google endpoints when grounding returns no sources or tool results", async () => {
      mocks.generateText.mockResolvedValueOnce({
        toolResults: [],
        sources: [],
      })

      const { runWebSearchProbe } =
        await import("~/services/verification/aiApiVerification/probes/webSearchProbe")

      await expect(
        runWebSearchProbe({
          mode: "non-streaming",
          apiType: "google",
          baseUrl: "https://generativelanguage.googleapis.com",
          apiKey: "AIza-secret",
          modelId: "gemini-2.5-pro",
        }),
      ).resolves.toMatchObject({
        id: "web-search",
        status: "fail",
        summaryKey: "verifyDialog.summaries.webSearchGroundingNoResults",
      })
    })

    it("returns a sanitized failure summary when the provider call throws", async () => {
      mocks.generateText.mockRejectedValueOnce(
        Object.assign(new Error("request failed sk-secret"), {
          statusCode: 403,
        }),
      )

      const { runWebSearchProbe } =
        await import("~/services/verification/aiApiVerification/probes/webSearchProbe")

      const result = await runWebSearchProbe({
        mode: "non-streaming",
        apiType: "openai",
        baseUrl: "https://example.com",
        apiKey: "sk-secret",
        modelId: "gpt-4.1",
      })

      expect(result).toMatchObject({
        id: "web-search",
        status: "fail",
        summaryKey: "verifyDialog.summaries.forbidden",
        summaryParams: { status: 403 },
        output: { inferredHttpStatus: 403 },
      })
      expect(result.summary).not.toContain("sk-secret")
    })

    it("rethrows aborted OpenAI web-search requests", async () => {
      const { abortError, abortSignal } = createAbortedSignalFixture()
      mocks.generateText.mockRejectedValueOnce(abortError)

      const { runWebSearchProbe } =
        await import("~/services/verification/aiApiVerification/probes/webSearchProbe")

      await expect(
        runWebSearchProbe({
          mode: "non-streaming",
          apiType: "openai",
          baseUrl: "https://example.com",
          apiKey: "sk-secret",
          modelId: "gpt-4.1",
          abortSignal,
        }),
      ).rejects.toBe(abortError)
    })

    it("fails for OpenAI endpoints when neither tool results nor sources are returned", async () => {
      mocks.generateText.mockResolvedValueOnce({
        toolResults: [],
        sources: [],
      })

      const { runWebSearchProbe } =
        await import("~/services/verification/aiApiVerification/probes/webSearchProbe")

      await expect(
        runWebSearchProbe({
          mode: "non-streaming",
          apiType: "openai",
          baseUrl: "https://example.com",
          apiKey: "sk-secret",
          modelId: "gpt-4.1",
        }),
      ).resolves.toMatchObject({
        id: "web-search",
        status: "fail",
        summaryKey: "verifyDialog.summaries.webSearchNoResults",
        output: {
          sourcesCount: 0,
          toolResultsCount: 0,
        },
      })
    })

    it("passes for Google endpoints when grounded sources are returned", async () => {
      mocks.generateText.mockResolvedValueOnce({
        toolResults: [],
        sources: [{ title: "AI SDK update" }],
      })

      const { runWebSearchProbe } =
        await import("~/services/verification/aiApiVerification/probes/webSearchProbe")

      await expect(
        runWebSearchProbe({
          mode: "non-streaming",
          apiType: "google",
          baseUrl: "https://generativelanguage.googleapis.com",
          apiKey: "AIza-secret",
          modelId: "gemini-2.5-pro",
        }),
      ).resolves.toMatchObject({
        id: "web-search",
        status: "pass",
        summaryKey: "verifyDialog.summaries.webSearchGroundingSucceeded",
        output: {
          sourcesCount: 1,
          toolResultsCount: 0,
          sourcesPreview: [{ title: "AI SDK update" }],
        },
      })
    })

    it("passes for Google endpoints when the google_search tool result is present even without sources", async () => {
      mocks.generateText.mockResolvedValueOnce({
        toolResults: [{ toolName: "google_search" }],
        sources: [],
      })

      const { runWebSearchProbe } =
        await import("~/services/verification/aiApiVerification/probes/webSearchProbe")

      await expect(
        runWebSearchProbe({
          mode: "non-streaming",
          apiType: "google",
          baseUrl: "https://generativelanguage.googleapis.com",
          apiKey: "AIza-secret",
          modelId: "gemini-2.5-pro",
        }),
      ).resolves.toMatchObject({
        id: "web-search",
        status: "pass",
        summaryKey: "verifyDialog.summaries.webSearchGroundingSucceeded",
        output: {
          sourcesCount: 0,
          toolResultsCount: 1,
        },
      })
    })

    it("rethrows aborted Google web-search requests", async () => {
      const { abortError, abortSignal } = createAbortedSignalFixture()
      mocks.generateText.mockRejectedValueOnce(abortError)

      const { runWebSearchProbe } =
        await import("~/services/verification/aiApiVerification/probes/webSearchProbe")

      await expect(
        runWebSearchProbe({
          mode: "non-streaming",
          apiType: "google",
          baseUrl: "https://generativelanguage.googleapis.com",
          apiKey: "AIza-secret",
          modelId: "gemini-2.5-pro",
          abortSignal,
        }),
      ).rejects.toBe(abortError)
    })

    it("treats omitted OpenAI tool-results and sources arrays as an empty-result failure", async () => {
      mocks.generateText.mockResolvedValueOnce({})

      const { runWebSearchProbe } =
        await import("~/services/verification/aiApiVerification/probes/webSearchProbe")

      await expect(
        runWebSearchProbe({
          mode: "non-streaming",
          apiType: "openai",
          baseUrl: "https://example.com",
          apiKey: "sk-secret",
          modelId: "gpt-4.1",
        }),
      ).resolves.toMatchObject({
        id: "web-search",
        status: "fail",
        summaryKey: "verifyDialog.summaries.webSearchNoResults",
        output: {
          sourcesCount: 0,
          toolResultsCount: 0,
          sourcesPreview: [],
        },
      })
    })

    it("treats omitted Google grounding arrays as an empty-result failure", async () => {
      mocks.generateText.mockResolvedValueOnce({})

      const { runWebSearchProbe } =
        await import("~/services/verification/aiApiVerification/probes/webSearchProbe")

      await expect(
        runWebSearchProbe({
          mode: "non-streaming",
          apiType: "google",
          baseUrl: "https://generativelanguage.googleapis.com",
          apiKey: "AIza-secret",
          modelId: "gemini-2.5-pro",
        }),
      ).resolves.toMatchObject({
        id: "web-search",
        status: "fail",
        summaryKey: "verifyDialog.summaries.webSearchGroundingNoResults",
        output: {
          sourcesCount: 0,
          toolResultsCount: 0,
          sourcesPreview: [],
        },
      })
    })

    it("returns unsupported for API types without a web-search implementation", async () => {
      const { runWebSearchProbe } =
        await import("~/services/verification/aiApiVerification/probes/webSearchProbe")

      await expect(
        runWebSearchProbe({
          mode: "non-streaming",
          apiType: "openai-compatible",
          baseUrl: "https://example.com",
          apiKey: "sk-secret",
          modelId: "gpt-4.1",
        }),
      ).resolves.toMatchObject({
        id: "web-search",
        status: "unsupported",
        summaryKey: "verifyDialog.summaries.webSearchUnsupportedForApiType",
      })
    })
  })

  describe("runTextGenerationProbe", () => {
    it("passes when the model replies with OK text", async () => {
      mocks.generateText.mockResolvedValueOnce({
        text: "  OK  ",
      })

      const { runTextGenerationProbe } =
        await import("~/services/verification/aiApiVerification/probes/textGenerationProbe")

      await expect(
        runTextGenerationProbe({
          mode: "non-streaming",
          apiType: "openai",
          baseUrl: "https://example.com",
          apiKey: "sk-secret",
          modelId: "gpt-4.1",
        }),
      ).resolves.toMatchObject({
        id: "text-generation",
        status: "pass",
        summaryKey: "verifyDialog.summaries.textGenerationSucceeded",
        output: {
          text: "  OK  ",
        },
        details: undefined,
      })
    })

    it("fails with a response preview when the reply does not contain OK", async () => {
      mocks.generateText.mockResolvedValueOnce({
        text: "No thanks",
      })

      const { runTextGenerationProbe } =
        await import("~/services/verification/aiApiVerification/probes/textGenerationProbe")

      await expect(
        runTextGenerationProbe({
          mode: "non-streaming",
          apiType: "openai",
          baseUrl: "https://example.com",
          apiKey: "sk-secret",
          modelId: "gpt-4.1",
        }),
      ).resolves.toMatchObject({
        id: "text-generation",
        status: "fail",
        summaryKey: "verifyDialog.summaries.textGenerationUnexpectedResponse",
        output: {
          text: "No thanks",
        },
        details: {
          responsePreview: "No thanks",
        },
      })
    })

    it("sanitizes thrown text-generation errors", async () => {
      mocks.generateText.mockRejectedValueOnce(
        Object.assign(new Error("bad gateway sk-secret"), {
          response: { status: 502 },
        }),
      )

      const { runTextGenerationProbe } =
        await import("~/services/verification/aiApiVerification/probes/textGenerationProbe")

      const result = await runTextGenerationProbe({
        mode: "non-streaming",
        apiType: "openai",
        baseUrl: "https://example.com",
        apiKey: "sk-secret",
        modelId: "gpt-4.1",
      })

      expect(result).toMatchObject({
        id: "text-generation",
        status: "fail",
        summaryParams: { status: 502 },
        output: { inferredHttpStatus: 502 },
      })
      expect(result.summary).not.toContain("sk-secret")
    })

    it("rethrows aborted text-generation requests", async () => {
      const { abortError, abortSignal } = createAbortedSignalFixture()
      mocks.generateText.mockRejectedValueOnce(abortError)

      const { runTextGenerationProbe } =
        await import("~/services/verification/aiApiVerification/probes/textGenerationProbe")

      await expect(
        runTextGenerationProbe({
          mode: "non-streaming",
          apiType: "openai",
          baseUrl: "https://example.com",
          apiKey: "sk-secret",
          modelId: "gpt-4.1",
          abortSignal,
        }),
      ).rejects.toBe(abortError)
    })
  })

  describe("runStructuredOutputProbe", () => {
    it("passes when the model returns the expected structured output", async () => {
      mocks.generateText.mockResolvedValueOnce({
        output: { ok: true },
      })

      const { runStructuredOutputProbe } =
        await import("~/services/verification/aiApiVerification/probes/structuredOutputProbe")

      await expect(
        runStructuredOutputProbe({
          mode: "non-streaming",
          apiType: "openai",
          baseUrl: "https://example.com",
          apiKey: "sk-secret",
          modelId: "gpt-4.1",
        }),
      ).resolves.toMatchObject({
        id: "structured-output",
        status: "pass",
        summaryKey: "verifyDialog.summaries.structuredOutputSucceeded",
        output: {
          output: { ok: true },
        },
      })
    })

    it("fails when the structured payload does not contain the expected flag", async () => {
      mocks.generateText.mockResolvedValueOnce({
        output: null,
      })

      const { runStructuredOutputProbe } =
        await import("~/services/verification/aiApiVerification/probes/structuredOutputProbe")

      await expect(
        runStructuredOutputProbe({
          mode: "non-streaming",
          apiType: "openai",
          baseUrl: "https://example.com",
          apiKey: "sk-secret",
          modelId: "gpt-4.1",
        }),
      ).resolves.toMatchObject({
        id: "structured-output",
        status: "fail",
        summaryKey: "verifyDialog.summaries.structuredOutputInvalid",
        output: {
          output: null,
        },
      })
    })

    it("sanitizes thrown structured-output errors", async () => {
      mocks.generateText.mockRejectedValueOnce(
        Object.assign(new Error("invalid schema sk-secret"), {
          status: "429",
        }),
      )

      const { runStructuredOutputProbe } =
        await import("~/services/verification/aiApiVerification/probes/structuredOutputProbe")

      const result = await runStructuredOutputProbe({
        mode: "non-streaming",
        apiType: "openai",
        baseUrl: "https://example.com",
        apiKey: "sk-secret",
        modelId: "gpt-4.1",
      })

      expect(result).toMatchObject({
        id: "structured-output",
        status: "fail",
        summaryParams: { status: 429 },
        output: { inferredHttpStatus: 429 },
      })
      expect(result.summary).not.toContain("sk-secret")
    })

    it("rethrows aborted structured-output requests", async () => {
      const { abortError, abortSignal } = createAbortedSignalFixture()
      mocks.generateText.mockRejectedValueOnce(abortError)

      const { runStructuredOutputProbe } =
        await import("~/services/verification/aiApiVerification/probes/structuredOutputProbe")

      await expect(
        runStructuredOutputProbe({
          mode: "non-streaming",
          apiType: "openai",
          baseUrl: "https://example.com",
          apiKey: "sk-secret",
          modelId: "gpt-4.1",
          abortSignal,
        }),
      ).rejects.toBe(abortError)
    })
  })

  describe("runToolCallingProbe", () => {
    it("passes when the verify_tool tool call is present", async () => {
      mocks.generateText.mockResolvedValueOnce({
        text: "done",
        toolCalls: [{ toolName: "verify_tool" }],
        toolResults: [],
      })

      const { runToolCallingProbe } =
        await import("~/services/verification/aiApiVerification/probes/toolCallingProbe")

      await expect(
        runToolCallingProbe({
          mode: "non-streaming",
          apiType: "openai",
          baseUrl: "https://example.com",
          apiKey: "sk-secret",
          modelId: "gpt-4.1",
        }),
      ).resolves.toMatchObject({
        id: "tool-calling",
        status: "pass",
        summaryKey: "verifyDialog.summaries.toolCallSucceeded",
      })
    })

    it("passes when the verify_tool result is present even without a toolCalls entry", async () => {
      mocks.generateText.mockResolvedValueOnce({
        toolResults: [{ toolName: "verify_tool", result: { now: "ok" } }],
      })

      const { runToolCallingProbe } =
        await import("~/services/verification/aiApiVerification/probes/toolCallingProbe")

      const result = await runToolCallingProbe({
        mode: "non-streaming",
        apiType: "openai",
        baseUrl: "https://example.com",
        apiKey: "sk-secret",
        modelId: "gpt-4.1",
      })

      expect(result).toMatchObject({
        id: "tool-calling",
        status: "pass",
        summaryKey: "verifyDialog.summaries.toolCallSucceeded",
        output: {
          text: null,
          toolCalls: [],
          toolResults: [{ toolName: "verify_tool", result: { now: "ok" } }],
        },
      })
    })

    it("fails with a detailed payload when no tool call is detected", async () => {
      mocks.generateText.mockResolvedValueOnce({
        toolCalls: undefined,
        toolResults: undefined,
      })

      const { runToolCallingProbe } =
        await import("~/services/verification/aiApiVerification/probes/toolCallingProbe")

      await expect(
        runToolCallingProbe({
          mode: "non-streaming",
          apiType: "openai",
          baseUrl: "https://example.com",
          apiKey: "sk-secret",
          modelId: "gpt-4.1",
        }),
      ).resolves.toMatchObject({
        id: "tool-calling",
        status: "fail",
        summaryKey: "verifyDialog.summaries.noToolCallDetected",
        output: {
          text: null,
          toolCalls: [],
          toolResults: [],
        },
      })
    })

    it("exposes the generated verify_tool executor shape for callers that inspect the tool contract", async () => {
      mocks.generateText.mockResolvedValueOnce({
        toolCalls: [{ toolName: "verify_tool" }],
        toolResults: [],
      })

      const { runToolCallingProbe } =
        await import("~/services/verification/aiApiVerification/probes/toolCallingProbe")

      await runToolCallingProbe({
        mode: "non-streaming",
        apiType: "openai",
        baseUrl: "https://example.com",
        apiKey: "sk-secret",
        modelId: "gpt-4.1",
      })

      const toolDefinition = atIndex(mocks.generateText.mock.calls, 0)[0].tools
        .verify_tool
      await expect(toolDefinition.execute()).resolves.toEqual({
        now: expect.any(String),
      })
    })

    it("sanitizes thrown tool-calling errors and preserves inferred status metadata", async () => {
      mocks.generateText.mockRejectedValueOnce(
        new Error("403 sk-secret forbidden"),
      )

      const { runToolCallingProbe } =
        await import("~/services/verification/aiApiVerification/probes/toolCallingProbe")

      const result = await runToolCallingProbe({
        mode: "non-streaming",
        apiType: "openai",
        baseUrl: "https://example.com",
        apiKey: "sk-secret",
        modelId: "gpt-4.1",
      })

      expect(result).toMatchObject({
        id: "tool-calling",
        status: "fail",
      })
      expect(result.summary).not.toContain("sk-secret")
    })

    it("falls back to a generic request failure message when sanitization returns nothing", async () => {
      mocks.generateText.mockRejectedValueOnce({
        message: "",
      })

      const { runToolCallingProbe } =
        await import("~/services/verification/aiApiVerification/probes/toolCallingProbe")

      const result = await runToolCallingProbe({
        mode: "non-streaming",
        apiType: "openai",
        baseUrl: "https://example.com",
        apiKey: "sk-secret",
        modelId: "gpt-4.1",
      })

      expect(result).toMatchObject({
        id: "tool-calling",
        status: "fail",
        summary: expect.any(String),
      })
    })

    it("rethrows aborted tool-calling requests", async () => {
      const { abortError, abortSignal } = createAbortedSignalFixture()
      mocks.generateText.mockRejectedValueOnce(abortError)

      const { runToolCallingProbe } =
        await import("~/services/verification/aiApiVerification/probes/toolCallingProbe")

      await expect(
        runToolCallingProbe({
          mode: "non-streaming",
          apiType: "openai",
          baseUrl: "https://example.com",
          apiKey: "sk-secret",
          modelId: "gpt-4.1",
          abortSignal,
        }),
      ).rejects.toBe(abortError)
    })
  })
})

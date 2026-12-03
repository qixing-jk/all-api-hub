import { beforeEach, describe, expect, it, vi } from "vitest"

import { ANTHROPIC_VERSION } from "~/services/aiApi/anthropic/auth"

const mocks = vi.hoisted(() => ({
  fetchApi: vi.fn(),
  anthropicLogger: {
    error: vi.fn(),
  },
  googleLogger: {
    error: vi.fn(),
  },
}))

vi.mock("~/services/apiTransport/request", () => ({
  fetchApi: mocks.fetchApi,
}))

vi.mock("~/utils/core/logger", () => ({
  createLogger: (scope: string) =>
    scope === "AiApi.Anthropic" ? mocks.anthropicLogger : mocks.googleLogger,
}))

describe("AI API model fetchers", () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
  })

  describe("fetchAnthropicModelIds", () => {
    it("retains native metadata and earlier pages when a later page fails", async () => {
      mocks.fetchApi
        .mockResolvedValueOnce({
          data: [
            {
              id: "claude-3-7-sonnet",
              display_name: "Sonnet",
              created_at: "2025-01-02T00:00:00Z",
            },
          ],
          has_more: true,
          last_id: "cursor-1",
        })
        .mockRejectedValueOnce(
          new Error("later page failed: synthetic-anthropic-key"),
        )

      const { discoverAnthropicModels } =
        await import("~/services/aiApi/anthropic")
      await expect(
        discoverAnthropicModels({
          baseUrl: "https://anthropic.example.test",
          apiKey: "synthetic-anthropic-key",
        }),
      ).resolves.toMatchObject({
        models: [
          {
            id: "claude-3-7-sonnet",
            displayName: "Sonnet",
            created: Date.parse("2025-01-02T00:00:00Z"),
          },
        ],
        pagesFetched: 1,
        partialError: true,
        failureReason: "later page failed: [REDACTED]",
      })
    })

    it("paginates, de-duplicates ids, and stops when pagination metadata ends", async () => {
      mocks.fetchApi
        .mockResolvedValueOnce({
          data: [{ id: "claude-3-5-sonnet" }, { id: "claude-3-5-sonnet" }],
          has_more: true,
          last_id: "cursor-1",
        })
        .mockResolvedValueOnce({
          data: [{ id: "claude-3-7-sonnet" }, { id: 123 }, {}],
          has_more: false,
          last_id: "cursor-2",
        })

      const { fetchAnthropicModelIds } =
        await import("~/services/aiApi/anthropic")

      await expect(
        fetchAnthropicModelIds({
          baseUrl: "https://anthropic.example.test",
          apiKey: "synthetic-anthropic-key",
        }),
      ).resolves.toEqual(["claude-3-5-sonnet", "claude-3-7-sonnet"])

      expect(mocks.fetchApi).toHaveBeenNthCalledWith(
        1,
        {
          directRequestReason: "credential_isolation" as const,
          baseUrl: "https://anthropic.example.test/v1",
          auth: { authType: "none" },
        },
        expect.objectContaining({
          endpoint: "models?limit=200",
          errorResponseDecoder: expect.any(Function),
          options: {
            headers: {
              "x-api-key": "synthetic-anthropic-key",
              "anthropic-version": ANTHROPIC_VERSION,
            },
          },
        }),
        true,
      )
      expect(mocks.fetchApi).toHaveBeenNthCalledWith(
        2,
        expect.anything(),
        expect.objectContaining({
          endpoint: "models?limit=200&after_id=cursor-1",
        }),
        true,
      )
    })

    it("stops when the next cursor repeats to avoid an infinite loop", async () => {
      mocks.fetchApi
        .mockResolvedValueOnce({
          data: [{ id: "claude-3-opus" }],
          has_more: true,
          last_id: "cursor-1",
        })
        .mockResolvedValueOnce({
          data: [{ id: "claude-3-sonnet" }],
          has_more: true,
          last_id: "cursor-1",
        })

      const { discoverAnthropicModels } =
        await import("~/services/aiApi/anthropic")

      await expect(
        discoverAnthropicModels({
          baseUrl: "https://anthropic.example.test",
          apiKey: "synthetic-anthropic-key",
        }),
      ).resolves.toMatchObject({
        models: [{ id: "claude-3-opus" }, { id: "claude-3-sonnet" }],
        pagesFetched: 2,
        truncated: true,
      })

      expect(mocks.fetchApi).toHaveBeenCalledTimes(2)
    })

    it("marks a page-cap continuation as truncated", async () => {
      mocks.fetchApi.mockImplementation(async (_request, { endpoint }) => {
        const page = Number(
          new URLSearchParams(endpoint.split("?")[1])
            .get("after_id")
            ?.split("-")[1] ?? 1,
        )
        return {
          data: [{ id: `claude-${page}` }],
          has_more: true,
          last_id: `cursor-${page + 1}`,
        }
      })

      const { discoverAnthropicModels } =
        await import("~/services/aiApi/anthropic")

      await expect(
        discoverAnthropicModels({
          baseUrl: "https://anthropic.example.test",
          apiKey: "synthetic-anthropic-key",
        }),
      ).resolves.toMatchObject({ pagesFetched: 20, truncated: true })
    })

    it("rejects malformed responses and incomplete legacy model lists", async () => {
      mocks.fetchApi.mockResolvedValueOnce({ data: null })
      const { discoverAnthropicModels, fetchAnthropicModelIds } =
        await import("~/services/aiApi/anthropic")

      await expect(
        discoverAnthropicModels({
          baseUrl: "https://anthropic.example.test",
          apiKey: "synthetic-anthropic-key",
        }),
      ).rejects.toThrow("Upstream returned an invalid Anthropic model list")

      mocks.fetchApi
        .mockResolvedValueOnce({
          data: [{ id: "claude-page-1" }],
          has_more: true,
          last_id: "cursor-1",
        })
        .mockRejectedValueOnce(new Error("later page failed"))

      await expect(
        fetchAnthropicModelIds({
          baseUrl: "https://anthropic.example.test",
          apiKey: "synthetic-anthropic-key",
        }),
      ).rejects.toThrow("Failed to fetch the complete Anthropic model list")
    })

    it("propagates cancellation after a partial Anthropic page instead of returning incomplete success", async () => {
      const abortController = new AbortController()
      const abortError = new DOMException(
        "The operation was aborted",
        "AbortError",
      )
      mocks.fetchApi
        .mockResolvedValueOnce({
          data: [{ id: "claude-3-opus" }],
          has_more: true,
          last_id: "cursor-1",
        })
        .mockImplementationOnce(async () => {
          abortController.abort()
          throw abortError
        })

      const { discoverAnthropicModels } =
        await import("~/services/aiApi/anthropic")

      await expect(
        discoverAnthropicModels({
          baseUrl: "https://anthropic.example.test",
          apiKey: "synthetic-anthropic-key",
          abortSignal: abortController.signal,
        }),
      ).rejects.toBe(abortError)
    })

    it("logs and rethrows API failures", async () => {
      const failure = Object.assign(
        new Error("anthropic forbidden private-value"),
        {
          statusCode: 403,
        },
      )
      mocks.fetchApi.mockRejectedValueOnce(failure)

      const { fetchAnthropicModelIds } =
        await import("~/services/aiApi/anthropic")

      await expect(
        fetchAnthropicModelIds({
          baseUrl: "https://anthropic.example.test",
          apiKey: "synthetic-anthropic-key",
          requestHeaders: { "x-client-secret": "private-value" },
        }),
      ).rejects.toThrow("anthropic forbidden")

      expect(mocks.fetchApi).toHaveBeenCalledTimes(1)

      expect(mocks.anthropicLogger.error).toHaveBeenCalledWith(
        "Failed to fetch anthropic model list",
        expect.objectContaining({
          endpoint: "models?limit=200",
          error: "anthropic forbidden [REDACTED]",
        }),
      )
    })

    it("retries a 401 with Bearer auth and keeps it for later pages", async () => {
      const unauthorized = Object.assign(new Error("unauthorized"), {
        statusCode: 401,
      })
      mocks.fetchApi
        .mockRejectedValueOnce(unauthorized)
        .mockResolvedValueOnce({
          data: [{ id: "claude-page-1" }],
          has_more: true,
          last_id: "cursor-1",
        })
        .mockResolvedValueOnce({
          data: [{ id: "claude-page-2" }],
          has_more: false,
        })

      const { fetchAnthropicModelIds } =
        await import("~/services/aiApi/anthropic")

      await expect(
        fetchAnthropicModelIds({
          baseUrl: "https://bearer-anthropic.example.invalid/proxy",
          apiKey: "synthetic-anthropic-key",
        }),
      ).resolves.toEqual(["claude-page-1", "claude-page-2"])

      expect(mocks.fetchApi).toHaveBeenNthCalledWith(
        1,
        expect.anything(),
        expect.objectContaining({
          options: expect.objectContaining({
            headers: {
              "x-api-key": "synthetic-anthropic-key",
              "anthropic-version": ANTHROPIC_VERSION,
            },
          }),
        }),
        true,
      )
      expect(mocks.fetchApi).toHaveBeenNthCalledWith(
        2,
        expect.anything(),
        expect.objectContaining({
          options: expect.objectContaining({
            headers: {
              Authorization: "Bearer synthetic-anthropic-key",
              "anthropic-version": ANTHROPIC_VERSION,
            },
          }),
        }),
        true,
      )
      expect(mocks.fetchApi).toHaveBeenNthCalledWith(
        3,
        expect.anything(),
        expect.objectContaining({
          endpoint: "models?limit=200&after_id=cursor-1",
          options: expect.objectContaining({
            headers: {
              Authorization: "Bearer synthetic-anthropic-key",
              "anthropic-version": ANTHROPIC_VERSION,
            },
          }),
        }),
        true,
      )
    })

    it("caps anthropic pagination once the model limit is reached", async () => {
      mocks.fetchApi.mockResolvedValueOnce({
        data: Array.from({ length: 2000 }, (_, index) => ({
          id: `claude-${index}`,
        })),
        has_more: true,
        last_id: "cursor-2000",
      })

      const { fetchAnthropicModelIds } =
        await import("~/services/aiApi/anthropic")

      const result = await fetchAnthropicModelIds({
        baseUrl: "https://anthropic.example.test",
        apiKey: "synthetic-anthropic-key",
      })

      expect(result).toHaveLength(2000)
      expect(result[0]).toBe("claude-0")
      expect(result[1999]).toBe("claude-1999")
      expect(mocks.fetchApi).toHaveBeenCalledTimes(1)
    })

    it("marks rows omitted after the model cap as truncated", async () => {
      mocks.fetchApi.mockResolvedValueOnce({
        data: [
          ...Array.from({ length: 2000 }, (_, index) => ({
            id: `claude-${index}`,
          })),
          { id: "claude-over-cap" },
        ],
        has_more: false,
      })

      const { discoverAnthropicModels } =
        await import("~/services/aiApi/anthropic")
      await expect(
        discoverAnthropicModels({
          baseUrl: "https://anthropic.example.test",
          apiKey: "synthetic-anthropic-key",
        }),
      ).resolves.toMatchObject({ models: expect.any(Array), truncated: true })
    })

    it("marks a unique row omitted on the final page as truncated", async () => {
      mocks.fetchApi
        .mockResolvedValueOnce({
          data: Array.from({ length: 1999 }, (_, index) => ({
            id: `claude-${index}`,
          })),
          has_more: true,
          last_id: "cursor-1",
        })
        .mockResolvedValueOnce({
          data: [{ id: "claude-final-1" }, { id: "claude-final-2" }],
          has_more: false,
        })

      const { discoverAnthropicModels } =
        await import("~/services/aiApi/anthropic")
      await expect(
        discoverAnthropicModels({
          baseUrl: "https://anthropic.example.test",
          apiKey: "synthetic-anthropic-key",
        }),
      ).resolves.toMatchObject({ models: expect.any(Array), truncated: true })
    })

    it("does not mark a complete final page as truncated at the page cap", async () => {
      mocks.fetchApi.mockImplementation(async (_request, { endpoint }) => {
        const page = Number(
          new URLSearchParams(endpoint.split("?")[1])
            .get("after_id")
            ?.split("-")[1] ?? 1,
        )
        return {
          data: [{ id: `claude-${page}` }],
          has_more: page < 20,
          last_id: `cursor-${page + 1}`,
        }
      })

      const { discoverAnthropicModels } =
        await import("~/services/aiApi/anthropic")
      await expect(
        discoverAnthropicModels({
          baseUrl: "https://anthropic.example.test",
          apiKey: "synthetic-anthropic-key",
        }),
      ).resolves.toMatchObject({ pagesFetched: 20, truncated: false })
    })

    it("keeps a repeated continuation token marked as truncated at the model cap", async () => {
      mocks.fetchApi.mockImplementation(async (_request, { endpoint }) => {
        const token = new URLSearchParams(endpoint.split("?")[1]).get(
          "pageToken",
        )
        const page = token ? Number(token.split("-")[1]) : 1
        return page < 20
          ? {
              models: [{ name: `models/gemini-${page}` }],
              nextPageToken: `page-${page + 1}`,
            }
          : {
              models: Array.from({ length: 1981 }, (_, index) => ({
                name: `models/gemini-last-${index}`,
              })),
              nextPageToken: "page-20",
            }
      })

      const { discoverGoogleModels } = await import("~/services/aiApi/google")
      await expect(
        discoverGoogleModels({
          baseUrl: "https://google.example.test",
          apiKey: "synthetic-google-key",
        }),
      ).resolves.toMatchObject({ models: expect.any(Array), truncated: true })
    })
  })

  describe("fetchGoogleModelIds", () => {
    it("retains Google model details and reports the page that was fetched", async () => {
      mocks.fetchApi.mockResolvedValueOnce({
        models: [
          {
            name: "models/gemini-2.5-pro",
            displayName: "Gemini 2.5 Pro",
            description: "A model description",
            inputTokenLimit: 1048576,
            outputTokenLimit: 65536,
            supportedGenerationMethods: ["generateContent"],
          },
        ],
      })

      const { discoverGoogleModels } = await import("~/services/aiApi/google")
      await expect(
        discoverGoogleModels({
          baseUrl: "https://google.example.test",
          apiKey: "synthetic-google-key",
        }),
      ).resolves.toMatchObject({
        models: [
          {
            id: "gemini-2.5-pro",
            displayName: "Gemini 2.5 Pro",
            description: "A model description",
            inputTokenLimit: 1048576,
            outputTokenLimit: 65536,
            supportedMethods: ["generateContent"],
          },
        ],
        pagesFetched: 1,
        truncated: false,
      })
    })

    it("normalizes models/* names, de-duplicates results, and follows page tokens", async () => {
      mocks.fetchApi
        .mockResolvedValueOnce({
          models: [
            { name: "models/gemini-2.5-pro" },
            { name: "models/gemini-2.5-pro" },
            { name: "gemini-1.5-flash" },
          ],
          nextPageToken: "page-2",
        })
        .mockResolvedValueOnce({
          models: [{ name: "models/gemini-2.5-flash" }, { name: null }],
          nextPageToken: "",
        })

      const { fetchGoogleModelIds } = await import("~/services/aiApi/google")

      await expect(
        fetchGoogleModelIds({
          baseUrl: "https://google.example.test",
          apiKey: "synthetic-google-key",
        }),
      ).resolves.toEqual([
        "gemini-2.5-pro",
        "gemini-1.5-flash",
        "gemini-2.5-flash",
      ])

      expect(mocks.fetchApi).toHaveBeenNthCalledWith(
        1,
        {
          directRequestReason: "credential_isolation" as const,
          baseUrl: "https://google.example.test/v1beta",
          auth: { authType: "none" },
        },
        expect.objectContaining({
          endpoint: "models",
          errorResponseDecoder: expect.any(Function),
          options: {
            headers: {
              "x-goog-api-key": "synthetic-google-key",
            },
          },
        }),
        true,
      )
      expect(mocks.fetchApi).toHaveBeenNthCalledWith(
        2,
        expect.anything(),
        expect.objectContaining({
          endpoint: "models?pageToken=page-2",
        }),
        true,
      )
    })

    it("retries a 401 with Bearer auth and keeps it for later pages", async () => {
      const unauthorized = Object.assign(new Error("unauthorized"), {
        statusCode: 401,
      })
      mocks.fetchApi
        .mockRejectedValueOnce(unauthorized)
        .mockResolvedValueOnce({
          models: [{ name: "models/gemini-page-1" }],
          nextPageToken: "page-2",
        })
        .mockResolvedValueOnce({
          models: [{ name: "models/gemini-page-2" }],
        })

      const { fetchGoogleModelIds } = await import("~/services/aiApi/google")

      await expect(
        fetchGoogleModelIds({
          baseUrl: "https://bearer-google.example.invalid/proxy",
          apiKey: "synthetic-google-key",
        }),
      ).resolves.toEqual(["gemini-page-1", "gemini-page-2"])

      expect(mocks.fetchApi).toHaveBeenNthCalledWith(
        1,
        expect.anything(),
        expect.objectContaining({
          options: expect.objectContaining({
            headers: {
              "x-goog-api-key": "synthetic-google-key",
            },
          }),
        }),
        true,
      )
      expect(mocks.fetchApi).toHaveBeenNthCalledWith(
        2,
        expect.anything(),
        expect.objectContaining({
          options: expect.objectContaining({
            headers: {
              Authorization: "Bearer synthetic-google-key",
            },
          }),
        }),
        true,
      )
      expect(mocks.fetchApi).toHaveBeenNthCalledWith(
        3,
        expect.anything(),
        expect.objectContaining({
          endpoint: "models?pageToken=page-2",
          options: expect.objectContaining({
            headers: {
              Authorization: "Bearer synthetic-google-key",
            },
          }),
        }),
        true,
      )
    })

    it("stops when the next page token repeats", async () => {
      mocks.fetchApi
        .mockResolvedValueOnce({
          models: [{ name: "models/gemini-2.0-flash" }],
          nextPageToken: "same-token",
        })
        .mockResolvedValueOnce({
          models: [{ name: "models/gemini-2.0-flash" }],
          nextPageToken: "same-token",
        })

      const { discoverGoogleModels } = await import("~/services/aiApi/google")

      await expect(
        discoverGoogleModels({
          baseUrl: "https://google.example.test",
          apiKey: "synthetic-google-key",
        }),
      ).resolves.toMatchObject({
        models: [{ id: "gemini-2.0-flash" }],
        truncated: true,
      })

      expect(mocks.fetchApi).toHaveBeenCalledTimes(2)
    })

    it("marks a page-cap continuation as truncated", async () => {
      mocks.fetchApi.mockImplementation(async (_request, { endpoint }) => {
        const page = Number(
          new URLSearchParams(endpoint.split("?")[1])
            .get("pageToken")
            ?.split("-")[1] ?? 1,
        )
        return {
          models: [{ name: `models/gemini-${page}` }],
          nextPageToken: `page-${page + 1}`,
        }
      })

      const { discoverGoogleModels } = await import("~/services/aiApi/google")

      await expect(
        discoverGoogleModels({
          baseUrl: "https://google.example.test",
          apiKey: "synthetic-google-key",
        }),
      ).resolves.toMatchObject({ pagesFetched: 20, truncated: true })
    })

    it("rejects malformed responses and incomplete legacy model lists", async () => {
      mocks.fetchApi.mockResolvedValueOnce({ models: null })
      const { discoverGoogleModels, fetchGoogleModelIds } =
        await import("~/services/aiApi/google")

      await expect(
        discoverGoogleModels({
          baseUrl: "https://google.example.test",
          apiKey: "synthetic-google-key",
        }),
      ).rejects.toThrow("Upstream returned an invalid Google model list")

      mocks.fetchApi
        .mockResolvedValueOnce({
          models: [{ name: "models/gemini-page-1" }],
          nextPageToken: "page-2",
        })
        .mockRejectedValueOnce(new Error("later page failed"))

      await expect(
        fetchGoogleModelIds({
          baseUrl: "https://google.example.test",
          apiKey: "synthetic-google-key",
        }),
      ).rejects.toThrow("Failed to fetch the complete Google model list")
    })

    it("propagates cancellation after a partial Google page instead of returning incomplete success", async () => {
      const abortController = new AbortController()
      const abortError = new DOMException(
        "The operation was aborted",
        "AbortError",
      )
      mocks.fetchApi
        .mockResolvedValueOnce({
          models: [{ name: "models/gemini-2.0-flash" }],
          nextPageToken: "page-1",
        })
        .mockImplementationOnce(async () => {
          abortController.abort()
          throw abortError
        })

      const { discoverGoogleModels } = await import("~/services/aiApi/google")

      await expect(
        discoverGoogleModels({
          baseUrl: "https://google.example.test",
          apiKey: "synthetic-google-key",
          abortSignal: abortController.signal,
        }),
      ).rejects.toBe(abortError)
    })

    it("logs and rethrows Google API failures", async () => {
      const failure = new Error("google down")
      mocks.fetchApi.mockRejectedValueOnce(failure)

      const { fetchGoogleModelIds } = await import("~/services/aiApi/google")

      await expect(
        fetchGoogleModelIds({
          baseUrl: "https://google.example.test",
          apiKey: "synthetic-google-key",
        }),
      ).rejects.toThrow("google down")

      expect(mocks.googleLogger.error).toHaveBeenCalledWith(
        "Failed to fetch google model list",
        expect.objectContaining({
          endpoint: "models",
          error: "google down",
        }),
      )
    })

    it("caps Google pagination once the model limit is reached", async () => {
      mocks.fetchApi.mockResolvedValueOnce({
        models: Array.from({ length: 2000 }, (_, index) => ({
          name: `models/gemini-${index}`,
        })),
        nextPageToken: "page-2",
      })

      const { fetchGoogleModelIds } = await import("~/services/aiApi/google")

      const result = await fetchGoogleModelIds({
        baseUrl: "https://google.example.test",
        apiKey: "synthetic-google-key",
      })

      expect(result).toHaveLength(2000)
      expect(result[0]).toBe("gemini-0")
      expect(result[1999]).toBe("gemini-1999")
      expect(mocks.fetchApi).toHaveBeenCalledTimes(1)
    })

    it("marks same-page rows omitted after the model cap as truncated", async () => {
      mocks.fetchApi.mockResolvedValueOnce({
        models: [
          ...Array.from({ length: 2000 }, (_, index) => ({
            name: `models/gemini-${index}`,
          })),
          { name: "models/gemini-over-cap" },
        ],
      })

      const { discoverGoogleModels } = await import("~/services/aiApi/google")
      await expect(
        discoverGoogleModels({
          baseUrl: "https://google.example.test",
          apiKey: "synthetic-google-key",
        }),
      ).resolves.toMatchObject({ models: expect.any(Array), truncated: true })
    })

    it("does not mark a complete final page as truncated at the page cap", async () => {
      mocks.fetchApi.mockImplementation(async (_request, { endpoint }) => {
        const page = Number(
          new URLSearchParams(endpoint.split("?")[1])
            .get("pageToken")
            ?.split("-")[1] ?? 1,
        )
        return {
          models: [{ name: `models/gemini-${page}` }],
          ...(page < 20 ? { nextPageToken: `page-${page + 1}` } : {}),
        }
      })

      const { discoverGoogleModels } = await import("~/services/aiApi/google")
      await expect(
        discoverGoogleModels({
          baseUrl: "https://google.example.test",
          apiKey: "synthetic-google-key",
        }),
      ).resolves.toMatchObject({ pagesFetched: 20, truncated: false })
    })
  })
})

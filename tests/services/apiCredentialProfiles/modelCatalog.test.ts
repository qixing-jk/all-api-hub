import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  buildApiCredentialProfilePricingResponse,
  fetchApiCredentialModelIds,
  normalizeApiCredentialModelIds,
} from "~/services/apiCredentialProfiles/modelCatalog"
import { API_TYPES } from "~/services/verification/aiApiVerification"

const {
  fetchAnthropicModelCatalogMock,
  fetchGoogleModelCatalogMock,
  fetchOpenAICompatibleModelIdsMock,
} = vi.hoisted(() => ({
  fetchAnthropicModelCatalogMock: vi.fn(),
  fetchGoogleModelCatalogMock: vi.fn(),
  fetchOpenAICompatibleModelIdsMock: vi.fn(),
}))

vi.mock("~/services/aiApi/anthropic", () => ({
  fetchAnthropicModelCatalog: (...args: unknown[]) =>
    fetchAnthropicModelCatalogMock(...args),
}))

vi.mock("~/services/aiApi/google", () => ({
  fetchGoogleModelCatalog: (...args: unknown[]) =>
    fetchGoogleModelCatalogMock(...args),
}))

vi.mock("~/services/aiApi/openaiCompatible", () => ({
  fetchOpenAICompatibleModelIds: (...args: unknown[]) =>
    fetchOpenAICompatibleModelIdsMock(...args),
}))

describe("modelCatalog", () => {
  it.each([API_TYPES.OPENAI_COMPATIBLE, API_TYPES.ANTHROPIC, API_TYPES.GOOGLE])(
    "passes credential headers to %s model discovery",
    async (apiType) => {
      const requestHeaders = { "user-agent": "client/1" }
      await fetchApiCredentialModelIds({
        apiType,
        baseUrl: "https://api.example",
        apiKey: "key",
        requestHeaders,
      })
      const fetcher =
        apiType === API_TYPES.ANTHROPIC
          ? fetchAnthropicModelCatalogMock
          : apiType === API_TYPES.GOOGLE
            ? fetchGoogleModelCatalogMock
            : fetchOpenAICompatibleModelIdsMock
      expect(fetcher).toHaveBeenCalledWith(
        expect.objectContaining({ requestHeaders }),
      )
    },
  )
  beforeEach(() => {
    fetchAnthropicModelCatalogMock
      .mockReset()
      .mockResolvedValue({ ids: [], incomplete: false })
    fetchGoogleModelCatalogMock
      .mockReset()
      .mockResolvedValue({ ids: [], incomplete: false })
    fetchOpenAICompatibleModelIdsMock.mockReset()
  })

  it("routes profile model-id lookups to the provider-specific fetcher", async () => {
    fetchOpenAICompatibleModelIdsMock.mockResolvedValueOnce(["gpt-4.1"])
    fetchOpenAICompatibleModelIdsMock.mockResolvedValueOnce(["gpt-4o"])
    fetchAnthropicModelCatalogMock.mockResolvedValueOnce({
      ids: ["claude-3-7-sonnet"],
      incomplete: false,
    })
    fetchGoogleModelCatalogMock.mockResolvedValueOnce({
      ids: ["gemini-2.5-pro"],
      incomplete: false,
    })

    await expect(
      fetchApiCredentialModelIds({
        apiType: API_TYPES.OPENAI,
        baseUrl: "https://openai.example.com",
        apiKey: "openai-key",
      }),
    ).resolves.toEqual(["gpt-4.1"])
    await expect(
      fetchApiCredentialModelIds({
        apiType: API_TYPES.OPENAI_COMPATIBLE,
        baseUrl: "https://proxy.example.com",
        apiKey: "proxy-key",
      }),
    ).resolves.toEqual(["gpt-4o"])
    await expect(
      fetchApiCredentialModelIds({
        apiType: API_TYPES.ANTHROPIC,
        baseUrl: "https://anthropic.example.com",
        apiKey: "anthropic-key",
      }),
    ).resolves.toEqual(["claude-3-7-sonnet"])
    await expect(
      fetchApiCredentialModelIds({
        apiType: API_TYPES.GOOGLE,
        baseUrl: "https://google.example.com",
        apiKey: "google-key",
      }),
    ).resolves.toEqual(["gemini-2.5-pro"])
  })

  it("passes abort signals to provider-specific model-id fetchers", async () => {
    const abortController = new AbortController()
    fetchOpenAICompatibleModelIdsMock.mockResolvedValueOnce(["gpt-4o"])
    fetchAnthropicModelCatalogMock.mockResolvedValueOnce({
      ids: ["claude-3-7-sonnet"],
      incomplete: false,
    })
    fetchGoogleModelCatalogMock.mockResolvedValueOnce({
      ids: ["gemini-2.5-pro"],
      incomplete: false,
    })

    await fetchApiCredentialModelIds({
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://proxy.example.com",
      apiKey: "proxy-key",
      abortSignal: abortController.signal,
    })
    await fetchApiCredentialModelIds({
      apiType: API_TYPES.ANTHROPIC,
      baseUrl: "https://anthropic.example.com",
      apiKey: "anthropic-key",
      abortSignal: abortController.signal,
    })
    await fetchApiCredentialModelIds({
      apiType: API_TYPES.GOOGLE,
      baseUrl: "https://google.example.com",
      apiKey: "google-key",
      abortSignal: abortController.signal,
    })

    expect(fetchOpenAICompatibleModelIdsMock).toHaveBeenCalledWith(
      expect.objectContaining({ abortSignal: abortController.signal }),
    )
    expect(fetchAnthropicModelCatalogMock).toHaveBeenCalledWith(
      expect.objectContaining({ abortSignal: abortController.signal }),
    )
    expect(fetchGoogleModelCatalogMock).toHaveBeenCalledWith(
      expect.objectContaining({ abortSignal: abortController.signal }),
    )
  })

  it("throws for unsupported profile api types", async () => {
    await expect(
      fetchApiCredentialModelIds({
        apiType: "unsupported" as any,
        baseUrl: "https://example.com",
        apiKey: "key",
      }),
    ).rejects.toThrow("Unsupported apiType")
  })

  it("normalizes profile ids before assembling descriptor-backed pricing rows", () => {
    expect(
      normalizeApiCredentialModelIds([
        " gpt-4o ",
        "",
        "gpt-4o",
        "claude-3-haiku",
        123,
      ] as any),
    ).toEqual(["gpt-4o", "claude-3-haiku"])

    expect(
      buildApiCredentialProfilePricingResponse([
        " gpt-4o ",
        "gpt-4o",
        "claude-3-haiku",
      ]).data,
    ).toEqual([
      expect.objectContaining({ model_name: "gpt-4o" }),
      expect.objectContaining({ model_name: "claude-3-haiku" }),
    ])
  })
})

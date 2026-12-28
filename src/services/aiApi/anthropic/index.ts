import { executeWithUnauthorizedFallback } from "~/services/aiApi/authFallback"
import { sanitizeHeaderOverrideError } from "~/services/apiTransport/headerOverrides"
import { fetchApi } from "~/services/apiTransport/request"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { createLogger } from "~/utils/core/logger"

import {
  MAX_DISCOVERED_MODELS,
  MAX_MODEL_DISCOVERY_PAGES,
  ModelDiscoveryIds,
  type PagedModelDiscovery,
} from "../modelDiscovery"
import { toVersionedProtocolMount } from "../protocolAddress"
import {
  ANTHROPIC_AUTH_MODES,
  createAnthropicAuthHeaders,
  getAnthropicAuthMode,
  isAnthropicUnauthorized,
  rememberAnthropicBearerAuth,
  type AnthropicAuthMode,
} from "./auth"
import { decodeAnthropicResponseError } from "./responseError"

type AnthropicAuthParams = {
  baseUrl: string
  apiKey: string
  requestHeaders?: Record<string, string>
  abortSignal?: AbortSignal
  beforeDispatch?: () => Promise<void>
}

type AnthropicModelItem = {
  id?: unknown
  display_name?: unknown
  created_at?: unknown
}

type AnthropicModelsListResponse = {
  data?: AnthropicModelItem[]
  has_more?: unknown
  last_id?: unknown
}

const logger = createLogger("AiApi.Anthropic")

const PAGE_LIMIT = 200

export type AnthropicDiscoveredModel = {
  id: string
  displayName?: string
  created?: number
}

export type AnthropicModelDiscovery =
  PagedModelDiscovery<AnthropicDiscoveredModel>

/** Fetches Anthropic model IDs and the protocol-native display metadata. */
export async function discoverAnthropicModels(
  params: AnthropicAuthParams,
): Promise<AnthropicModelDiscovery> {
  const baseUrl = toVersionedProtocolMount("anthropic", params.baseUrl)
  if (!baseUrl) throw new Error("Invalid Anthropic API base URL")
  const request = {
    directRequestReason: API_DIRECT_REQUEST_REASONS.CredentialIsolation,
    beforeDispatch: params.beforeDispatch,
    requestHeaders: params.requestHeaders,
    baseUrl,
    auth: { authType: AuthTypeEnum.None },
  }

  const models: AnthropicDiscoveredModel[] = []
  const modelIds = new ModelDiscoveryIds()
  let afterId = ""
  let authMode = getAnthropicAuthMode(params.baseUrl)
  let pagesFetched = 0
  let truncated = false
  let failureReason: string | undefined
  let authFallback = false

  for (let page = 0; page < MAX_MODEL_DISCOVERY_PAGES; page += 1) {
    const searchParams = new URLSearchParams()
    searchParams.set("limit", String(PAGE_LIMIT))
    if (afterId) searchParams.set("after_id", afterId)

    const endpoint = `models?${searchParams.toString()}`

    const fetchPage = (mode: AnthropicAuthMode) =>
      fetchApi<AnthropicModelsListResponse>(
        request,
        {
          endpoint,
          errorResponseDecoder: decodeAnthropicResponseError,
          options: {
            signal: params.abortSignal,
            headers: createAnthropicAuthHeaders(params.apiKey, mode),
          },
        },
        true,
      )

    try {
      const authResult = await executeWithUnauthorizedFallback({
        initialMode: authMode,
        fallbackMode: ANTHROPIC_AUTH_MODES.Bearer,
        run: fetchPage,
        isUnauthorized: isAnthropicUnauthorized,
        rememberFallback: () => rememberAnthropicBearerAuth(params.baseUrl),
      })
      const response: AnthropicModelsListResponse = authResult.result
      authFallback ||= authResult.mode !== authMode
      authMode = authResult.mode

      if (!Array.isArray(response?.data)) {
        throw new TypeError("Upstream returned an invalid Anthropic model list")
      }
      pagesFetched += 1
      for (const model of response.data) {
        const id = typeof model?.id === "string" ? model.id : ""
        if (models.length >= MAX_DISCOVERED_MODELS) {
          if (id && !modelIds.has(id)) truncated = true
          if (truncated) break
        }
        if (!modelIds.accept(id)) continue
        const displayName =
          typeof model.display_name === "string"
            ? model.display_name
            : undefined
        const created =
          typeof model.created_at === "string"
            ? Date.parse(model.created_at)
            : undefined
        models.push({
          id,
          ...(displayName ? { displayName } : {}),
          ...(created && Number.isFinite(created) ? { created } : {}),
        })
      }

      const hasMore = response?.has_more === true
      const lastId =
        typeof response?.last_id === "string" ? response.last_id : ""

      if (models.length >= MAX_DISCOVERED_MODELS) {
        truncated ||= hasMore
        break
      }
      if (!hasMore) break
      if (page + 1 === MAX_MODEL_DISCOVERY_PAGES) {
        truncated = true
        break
      }
      if (!lastId || lastId === afterId) {
        truncated = true
        break
      }
      afterId = lastId
    } catch (error) {
      logger.error("Failed to fetch anthropic model list", {
        endpoint,
        error: sanitizeHeaderOverrideError(error, params.requestHeaders),
      })
      if (
        pagesFetched === 0 ||
        params.abortSignal?.aborted ||
        (error instanceof Error && error.name === "AbortError")
      ) {
        throw error
      }
      failureReason = sanitizeHeaderOverrideError(
        error,
        params.requestHeaders,
        [params.apiKey],
      )
      break
    }
  }

  return {
    models,
    pagesFetched,
    truncated,
    ...(failureReason !== undefined
      ? { partialError: true, failureReason }
      : {}),
    ...(authFallback ? { authFallback } : {}),
    droppedInvalidCount: modelIds.droppedInvalidCount,
    deduplicatedCount: modelIds.deduplicatedCount,
  }
}

/** Fetches Anthropic model IDs with pagination status. */
export async function fetchAnthropicModelCatalog(params: AnthropicAuthParams) {
  const discovery = await discoverAnthropicModels(params)
  if (discovery.partialError) {
    throw new Error("Failed to fetch the complete Anthropic model list")
  }
  return {
    ids: discovery.models.map(({ id }) => id),
    incomplete: discovery.truncated,
  }
}

/** Fetches Anthropic model IDs for existing consumers. */
export async function fetchAnthropicModelIds(
  params: AnthropicAuthParams,
): Promise<string[]> {
  return (await fetchAnthropicModelCatalog(params)).ids
}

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
  createGoogleAuthHeaders,
  getGoogleAuthMode,
  GOOGLE_AUTH_MODES,
  isGoogleUnauthorized,
  rememberGoogleBearerAuth,
  type GoogleAuthMode,
} from "./auth"
import { decodeGoogleResponseError } from "./responseError"

type GoogleAuthParams = {
  baseUrl: string
  apiKey: string
  requestHeaders?: Record<string, string>
  abortSignal?: AbortSignal
  beforeDispatch?: () => Promise<void>
}

type GoogleModelsListResponse = {
  models?: Array<{
    name?: unknown
    displayName?: unknown
    description?: unknown
    inputTokenLimit?: unknown
    outputTokenLimit?: unknown
    supportedGenerationMethods?: unknown
  }>
  nextPageToken?: unknown
}

const logger = createLogger("AiApi.Google")

export type GoogleDiscoveredModel = {
  id: string
  displayName?: string
  description?: string
  inputTokenLimit?: number
  outputTokenLimit?: number
  supportedMethods?: string[]
}

export type GoogleModelDiscovery = PagedModelDiscovery<GoogleDiscoveredModel>

/** Fetches Google model IDs and protocol-native model metadata. */
export async function discoverGoogleModels(
  params: GoogleAuthParams,
): Promise<GoogleModelDiscovery> {
  const baseUrl = toVersionedProtocolMount("google", params.baseUrl)
  if (!baseUrl) throw new Error("Invalid Google API base URL")
  const request = {
    directRequestReason: API_DIRECT_REQUEST_REASONS.CredentialIsolation,
    beforeDispatch: params.beforeDispatch,
    requestHeaders: params.requestHeaders,
    baseUrl,
    auth: { authType: AuthTypeEnum.None },
  }

  const models: GoogleDiscoveredModel[] = []
  const modelIds = new ModelDiscoveryIds()
  let nextPageToken = ""
  let authMode = getGoogleAuthMode(params.baseUrl)
  let pagesFetched = 0
  let truncated = false
  let failureReason: string | undefined
  let authFallback = false

  for (let page = 0; page < MAX_MODEL_DISCOVERY_PAGES; page += 1) {
    const searchParams = new URLSearchParams()
    if (nextPageToken) searchParams.set("pageToken", nextPageToken)

    const endpoint = searchParams.size
      ? `models?${searchParams.toString()}`
      : "models"

    try {
      const fetchPage = (mode: GoogleAuthMode) =>
        fetchApi<GoogleModelsListResponse>(
          request,
          {
            endpoint,
            errorResponseDecoder: decodeGoogleResponseError,
            options: {
              signal: params.abortSignal,
              headers: createGoogleAuthHeaders(params.apiKey, mode),
            },
          },
          true,
        )

      const authResult = await executeWithUnauthorizedFallback({
        initialMode: authMode,
        fallbackMode: GOOGLE_AUTH_MODES.Bearer,
        run: fetchPage,
        isUnauthorized: isGoogleUnauthorized,
        rememberFallback: () => rememberGoogleBearerAuth(params.baseUrl),
      })
      const response = authResult.result
      authFallback ||= authResult.mode !== authMode
      authMode = authResult.mode

      if (!Array.isArray(response?.models)) {
        throw new TypeError("Upstream returned an invalid Google model list")
      }
      pagesFetched += 1
      for (const model of response.models) {
        const rawName = typeof model?.name === "string" ? model.name : ""
        const name = rawName.startsWith("models/")
          ? rawName.slice("models/".length)
          : rawName

        if (models.length >= MAX_DISCOVERED_MODELS) {
          if (name && !modelIds.has(name)) truncated = true
          if (truncated) break
        }

        if (!modelIds.accept(name)) continue
        const displayName =
          typeof model.displayName === "string" ? model.displayName : undefined
        const description =
          typeof model.description === "string"
            ? model.description.slice(0, 160)
            : undefined
        const inputTokenLimit =
          typeof model.inputTokenLimit === "number"
            ? model.inputTokenLimit
            : undefined
        const outputTokenLimit =
          typeof model.outputTokenLimit === "number"
            ? model.outputTokenLimit
            : undefined
        const supportedMethods = Array.isArray(model.supportedGenerationMethods)
          ? model.supportedGenerationMethods.filter(
              (method): method is string => typeof method === "string",
            )
          : undefined
        models.push({
          id: name,
          ...(displayName ? { displayName } : {}),
          ...(description ? { description } : {}),
          ...(inputTokenLimit !== undefined ? { inputTokenLimit } : {}),
          ...(outputTokenLimit !== undefined ? { outputTokenLimit } : {}),
          ...(supportedMethods?.length ? { supportedMethods } : {}),
        })
      }

      const token =
        typeof response?.nextPageToken === "string"
          ? response.nextPageToken
          : ""
      if (models.length >= MAX_DISCOVERED_MODELS) {
        truncated ||= Boolean(token)
        break
      }
      if (!token) break
      if (token === nextPageToken) {
        truncated = true
        break
      }
      if (page + 1 === MAX_MODEL_DISCOVERY_PAGES) {
        truncated = true
        break
      }
      nextPageToken = token
    } catch (error) {
      logger.error("Failed to fetch google model list", {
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

/** Fetches Google model IDs with pagination status. */
export async function fetchGoogleModelCatalog(params: GoogleAuthParams) {
  const discovery = await discoverGoogleModels(params)
  if (discovery.partialError) {
    throw new Error("Failed to fetch the complete Google model list")
  }
  return {
    ids: discovery.models.map(({ id }) => id),
    incomplete: discovery.truncated,
  }
}

/** Fetches Google model IDs for existing consumers. */
export async function fetchGoogleModelIds(
  params: GoogleAuthParams,
): Promise<string[]> {
  return (await fetchGoogleModelCatalog(params)).ids
}

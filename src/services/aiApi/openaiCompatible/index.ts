import { ApiError } from "~/services/apiTransport/errors"
import { sanitizeHeaderOverrideError } from "~/services/apiTransport/headerOverrides"
import { bindApiTransportRequest } from "~/services/apiTransport/recovery"
import { fetchApiData } from "~/services/apiTransport/request"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import type {
  OpenAIAuthParams,
  UpstreamModelItem,
  UpstreamModelList,
} from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { createLogger } from "~/utils/core/logger"

import { toProtocolRoot, toVersionedProtocolMount } from "../protocolAddress"
import { decodeOpenAICompatibleResponseError } from "./responseError"

/**
 * Unified logger scoped to OpenAI-compatible upstream model fetch helpers.
 */
const logger = createLogger("AiApi.OpenAICompatible")

interface OpenAICompatibleModelDiscovery<T> {
  models: T
  resolvedBaseUrl: string
}

type OpenAICompatibleModelDiscoveryParams = Omit<OpenAIAuthParams, "apiKey"> & {
  apiKey?: string
}

export const isOpenAICompatibleModelList = (
  value: unknown,
): value is UpstreamModelList =>
  Array.isArray(value) &&
  value.every(
    (item) =>
      typeof item === "object" &&
      item !== null &&
      typeof (item as { id?: unknown }).id === "string",
  )

const isMissingModelRoute = (error: unknown) =>
  error instanceof ApiError &&
  (error.statusCode === 404 || error.statusCode === 405)

const resolveCandidateModelBaseUrls = (mount: string): string[] => {
  const root = toProtocolRoot("openai-compatible", mount)
  return root && root !== mount ? [mount, root] : [mount]
}

/**
 * Discovers models from an OpenAI-compatible protocol mount. The versioned
 * mount is tried first because that is where compatible providers serve
 * `/models`; the protocol root stays as a compatibility fallback for providers
 * that publish the list without a version segment or under a legacy path.
 */
const discoverOpenAICompatibleModelPayload = async <T>(
  params: OpenAICompatibleModelDiscoveryParams,
  parseModels: (value: unknown) => T,
): Promise<OpenAICompatibleModelDiscovery<T>> => {
  const baseUrl = toVersionedProtocolMount("openai-compatible", params.baseUrl)
  if (!baseUrl) throw new Error("Invalid OpenAI-compatible API base URL")
  const candidateBaseUrls = resolveCandidateModelBaseUrls(baseUrl)
  const request = {
    beforeDispatch: params.beforeDispatch,
    requestHeaders: params.requestHeaders,
    ...(params.requestScheduling
      ? { requestScheduling: params.requestScheduling }
      : {}),
    baseUrl,
    auth: {
      authType: AuthTypeEnum.AccessToken,
      accessToken: params.apiKey,
    },
  }
  let lastError: unknown
  for (const [index, candidateBaseUrl] of candidateBaseUrls.entries()) {
    try {
      const payload = await fetchApiData<unknown>(
        bindApiTransportRequest(
          { ...request, baseUrl: candidateBaseUrl },
          API_DIRECT_REQUEST_REASONS.CallerManaged,
        ),
        {
          endpoint: "models",
          errorResponseDecoder: decodeOpenAICompatibleResponseError,
          ...(params.abortSignal
            ? { options: { signal: params.abortSignal } }
            : {}),
        },
      )
      const models = parseModels(payload)

      return {
        models,
        resolvedBaseUrl: candidateBaseUrl,
      }
    } catch (error) {
      if (
        params.abortSignal?.aborted ||
        (error instanceof Error && error.name === "AbortError")
      ) {
        throw error
      }
      lastError = error
      const hasFallback = index < candidateBaseUrls.length - 1
      if (hasFallback && isMissingModelRoute(error)) {
        continue
      }

      logger.error(
        "Failed to fetch upstream model list",
        sanitizeHeaderOverrideError(error, params.requestHeaders),
      )
      throw error
    }
  }

  logger.error(
    "Failed to fetch upstream model list",
    sanitizeHeaderOverrideError(lastError, params.requestHeaders),
  )
  throw lastError
}

export const discoverOpenAICompatibleModels = async (
  params: OpenAIAuthParams,
): Promise<OpenAICompatibleModelDiscovery<UpstreamModelList>> =>
  discoverOpenAICompatibleModelPayload(params, (value) => {
    if (!isOpenAICompatibleModelList(value)) {
      throw new TypeError("Upstream returned an invalid model list")
    }
    return value
  })

/** Fetches the provider payload before applying an OpenAI model-list schema. */
export const fetchOpenAICompatibleModelPayload = async (
  params: OpenAICompatibleModelDiscoveryParams,
): Promise<unknown> =>
  (await discoverOpenAICompatibleModelPayload(params, (value) => value)).models

export const fetchOpenAICompatibleModels = async (params: OpenAIAuthParams) =>
  (await discoverOpenAICompatibleModels(params)).models

export const fetchOpenAICompatibleModelIds = async (
  params: OpenAIAuthParams,
) => {
  const upstreamModels = await fetchOpenAICompatibleModels(params)
  return upstreamModels.map((item: UpstreamModelItem) => item.id)
}

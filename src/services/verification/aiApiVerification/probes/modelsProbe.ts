import { discoverAnthropicModels } from "~/services/aiApi/anthropic"
import { discoverGoogleModels } from "~/services/aiApi/google"
import { MAX_DISCOVERED_MODELS } from "~/services/aiApi/modelDiscovery"
import { discoverOpenAICompatibleModels } from "~/services/aiApi/openaiCompatible"
import { toVersionedProtocolMount } from "~/services/aiApi/protocolAddress"
import { API_ERROR_CODES } from "~/services/apiTransport/errors"
import { isRecord } from "~/utils/core/object"
import { sanitizeSensitiveErrorText } from "~/utils/core/sanitizeSensitiveErrorText"

import { pickDefaultVerificationModelId } from "../modelModality"
import {
  MODEL_IDS_PREVIEW_LIMIT,
  MODEL_LIST_FAILURE_KINDS,
  type DiscoveredVerificationModel,
  type ModelListFailureKind,
  type ModelsProbeOutput,
} from "../modelsProbeOutput"
import { nowMs, okLatency } from "../probeTiming"
import type {
  ApiVerificationApiType,
  ApiVerificationProbeResult,
} from "../types"
import {
  API_TYPES,
  API_VERIFICATION_PROBE_IDS,
  API_VERIFICATION_PROBE_STATUSES,
  API_VERIFICATION_REQUEST_PROFILES,
} from "../types"
import {
  getProbeFailureDetails,
  getProbeSecrets,
  isAbortError,
  isRequestTimeoutError,
  type ProbeCredentials,
} from "../utils"

export type {
  DiscoveredVerificationModel,
  ModelsProbeOutput,
} from "../modelsProbeOutput"

type RunModelsProbeParams = ProbeCredentials & {
  baseUrl: string
  apiType: ApiVerificationApiType
  requestProfile?: import("../types").ApiVerificationRequestProfile
  abortSignal?: AbortSignal
}

/**
 * Probe models listing reachability and parseability and return a suggested model id.
 */
export async function runModelsProbe(
  params: RunModelsProbeParams,
): Promise<{ result: ApiVerificationProbeResult; modelId?: string }> {
  const startedAt = nowMs()
  if (!Object.values(API_TYPES).includes(params.apiType)) {
    return {
      result: {
        id: API_VERIFICATION_PROBE_IDS.Models,
        status: API_VERIFICATION_PROBE_STATUSES.Unsupported,
        latencyMs: okLatency(startedAt),
        summary: "Models probe is not supported for this API type",
        summaryKey: "verifyDialog.summaries.modelsProbeUnsupportedForApiType",
        summaryParams: {},
        input: {
          endpoint: "models",
          baseUrl: sanitizeSensitiveErrorText(params.baseUrl),
          apiType: params.apiType,
        },
        output: { failureKind: MODEL_LIST_FAILURE_KINDS.Unsupported },
      },
    }
  }
  try {
    const normalizedBaseUrl = toVersionedProtocolMount(
      params.apiType,
      params.baseUrl,
    )
    if (!normalizedBaseUrl) throw new Error("Invalid protocol API base URL")
    const request = {
      baseUrl: normalizedBaseUrl,
      apiKey: params.apiKey,
      requestHeaders:
        params.requestProfile === API_VERIFICATION_REQUEST_PROFILES.OpenCode
          ? Object.fromEntries(
              Object.entries(params.requestHeaders ?? {}).filter(
                ([name]) =>
                  name.toLowerCase() !== "x-opencode-session" &&
                  name.toLowerCase() !== "user-agent",
              ),
            )
          : params.requestHeaders,
      abortSignal: params.abortSignal,
    }

    let resolvedBaseUrl = normalizedBaseUrl
    let discoveredModels: DiscoveredVerificationModel[]
    let pagination: NonNullable<ModelsProbeOutput["pagination"]>
    let sanitization: ModelsProbeOutput["sanitization"]
    let authFallback = false
    if (
      params.apiType === API_TYPES.OPENAI_COMPATIBLE ||
      params.apiType === API_TYPES.OPENAI
    ) {
      const discovery = await discoverOpenAICompatibleModels(request)
      resolvedBaseUrl = discovery.resolvedBaseUrl
      discoveredModels = discovery.models.map((model) => ({
        id: model.id,
        ownedBy: model.owned_by,
        created: model.created,
      }))
      pagination = {
        pagesFetched: 1,
        truncated: discovery.models.length > MAX_DISCOVERED_MODELS,
      }
    } else {
      const discovery =
        params.apiType === API_TYPES.ANTHROPIC
          ? await discoverAnthropicModels(request)
          : await discoverGoogleModels(request)
      discoveredModels = discovery.models
      pagination = {
        pagesFetched: discovery.pagesFetched,
        truncated: discovery.truncated,
        ...(discovery.partialError
          ? {
              partialError: true,
              failedPage: discovery.pagesFetched + 1,
              failureReason: discovery.failureReason,
            }
          : {}),
      }
      authFallback = discovery.authFallback ?? false
      sanitization = {
        droppedInvalidCount: discovery.droppedInvalidCount,
        deduplicatedCount: discovery.deduplicatedCount,
      }
    }

    const uniqueModels: DiscoveredVerificationModel[] = []
    const seenModelIds = new Set<string>()
    let duplicateCount = 0
    for (const model of discoveredModels) {
      if (seenModelIds.has(model.id)) {
        duplicateCount += 1
        continue
      }
      seenModelIds.add(model.id)
      uniqueModels.push(model)
    }
    const overLimit = uniqueModels.length > MAX_DISCOVERED_MODELS
    discoveredModels = uniqueModels.slice(0, MAX_DISCOVERED_MODELS)
    const modelCount = discoveredModels.length
    const hasModels = modelCount > 0
    if (duplicateCount > 0 || overLimit) {
      sanitization = {
        droppedInvalidCount: sanitization?.droppedInvalidCount ?? 0,
        deduplicatedCount:
          (sanitization?.deduplicatedCount ?? 0) + duplicateCount,
      }
    }
    pagination.truncated ||= overLimit

    const modelIds = discoveredModels.map(({ id }) => id)

    const pathFallback = resolvedBaseUrl !== normalizedBaseUrl
    const suggestedModelId = pickDefaultVerificationModelId(modelIds)

    return {
      modelId: suggestedModelId,
      result: {
        id: API_VERIFICATION_PROBE_IDS.Models,
        status: hasModels
          ? API_VERIFICATION_PROBE_STATUSES.Pass
          : API_VERIFICATION_PROBE_STATUSES.Fail,
        latencyMs: okLatency(startedAt),
        summary: hasModels
          ? `Fetched ${modelCount} models`
          : "No models returned",
        summaryKey: hasModels
          ? "verifyDialog.summaries.modelsFetched"
          : "verifyDialog.summaries.noModelsReturned",
        summaryParams: hasModels ? { count: modelCount } : {},
        input: {
          endpoint: "models",
          baseUrl: sanitizeSensitiveErrorText(resolvedBaseUrl),
          apiType: params.apiType,
        },
        output: {
          modelCount,
          suggestedModelId: suggestedModelId ?? null,
          modelIdsPreview: modelIds.slice(0, MODEL_IDS_PREVIEW_LIMIT),
          ...(!hasModels
            ? { failureKind: MODEL_LIST_FAILURE_KINDS.Empty }
            : {}),
          models: discoveredModels,
          resolvedBaseUrl: sanitizeSensitiveErrorText(resolvedBaseUrl),
          pagination,
          ...(sanitization ? { sanitization } : {}),
          ...(authFallback || pathFallback
            ? {
                fallbackApplied: {
                  ...(pathFallback ? { pathFallback: true } : {}),
                  ...(authFallback ? { authFallback: "bearer" as const } : {}),
                },
              }
            : {}),
        },
        details: hasModels ? { modelCount } : undefined,
      },
    }
  } catch (error) {
    if (isAbortError(error, params.abortSignal)) {
      throw error
    }

    const { output, ...failure } = getProbeFailureDetails(
      error,
      getProbeSecrets(params),
    )
    return {
      result: {
        id: API_VERIFICATION_PROBE_IDS.Models,
        status: API_VERIFICATION_PROBE_STATUSES.Fail,
        latencyMs: okLatency(startedAt),
        ...failure,
        input: {
          endpoint: "models",
          baseUrl: sanitizeSensitiveErrorText(
            toVersionedProtocolMount(params.apiType, params.baseUrl) ??
              params.baseUrl.trim(),
          ),
          apiType: params.apiType,
        },
        output: {
          ...output,
          failureKind: classifyModelsProbeFailure(
            error,
            output?.inferredHttpStatus,
          ),
        },
      },
    }
  }
}

/** Prefer transport evidence over wording supplied by the provider. */
function classifyModelsProbeFailure(
  error: unknown,
  httpStatus?: number,
): ModelListFailureKind {
  if (isRequestTimeoutError(error)) return MODEL_LIST_FAILURE_KINDS.Timeout
  if (
    (isRecord(error) && error.code === API_ERROR_CODES.BUSINESS_ERROR) ||
    (httpStatus !== undefined && httpStatus >= 400)
  )
    return MODEL_LIST_FAILURE_KINDS.Upstream
  if (isModelListParseError(error)) return MODEL_LIST_FAILURE_KINDS.Malformed
  if (isNetworkRequestError(error)) return MODEL_LIST_FAILURE_KINDS.Network
  return MODEL_LIST_FAILURE_KINDS.Upstream
}

/** Recognizes failures caused by parsing a provider model-list response. */
function isModelListParseError(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  return (
    ("code" in error &&
      (error.code === API_ERROR_CODES.JSON_PARSE_ERROR ||
        error.code === API_ERROR_CODES.CONTENT_TYPE_MISMATCH)) ||
    error.name === "SyntaxError" ||
    /invalid (?:google |anthropic )?model list|invalid response format|failed to parse.*(?:json|response)|json.{0,12}(?:parse|解析|格式|语法)|(?:parse|解析).{0,12}json/iu.test(
      error.message,
    )
  )
}

/** Recognizes connection failures, including those wrapped as error causes. */
function isNetworkRequestError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false
  const record = error as {
    name?: unknown
    code?: unknown
    message?: unknown
    cause?: unknown
  }
  const code = typeof record.code === "string" ? record.code : ""
  const message = typeof record.message === "string" ? record.message : ""
  const networkCode =
    /^(?:ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ERR_NETWORK)$/u.test(
      code,
    )
  const networkMessage =
    /failed to fetch|network request failed|fetch failed|^load failed$|socket hang up/iu.test(
      message,
    )
  return (
    networkCode ||
    networkMessage ||
    (record.name === "TypeError" && /network/iu.test(message)) ||
    (!!record.cause &&
      record.cause !== error &&
      isNetworkRequestError(record.cause))
  )
}

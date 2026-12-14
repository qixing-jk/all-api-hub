import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"

import { REFABLE_ENDPOINTS } from "./constants"
import { fetchRefableIdentity } from "./identity"
import {
  parseRefableModelIdentity,
  type RefableModelIdentity,
} from "./modelIdentity"
import { withRefableSession } from "./session"
import { fetchRefableData, invalidRefableResponse } from "./transport"

/**
 * One catalogue row from `/api/models/available`: the account-visible catalog
 * with exact published USD prices per million tokens.
 */
export type RefableAvailableModel = RefableModelIdentity & {
  description: string | null
  knowledgeCutoff: string | null
  releaseDate: string | null
  contextLength: number | null
  maxOutput: number | null
  isVision: boolean
  isFunctionCall: boolean
  isImageGeneration: boolean
  isVideoGeneration: boolean
  inputPriceUsdPerMillion: number | null
  outputPriceUsdPerMillion: number | null
  cacheReadPriceUsdPerMillion: number | null
  cacheWritePriceUsdPerMillion: number | null
  /** Per-request billing price; `null` on token-billed rows. */
  perRequestPriceUsd: number | null
}

const nullableNonNegative = (value: unknown): number | null => {
  if (value === null || value === undefined) return null
  if (typeof value === "number" && Number.isFinite(value) && value >= 0)
    return value
  return null
}

const nullableString = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null

/** The account-visible model catalogue is the console's own verified list. */
export async function fetchRefableAvailableModels(
  request: ApiServiceRequest,
): Promise<readonly RefableAvailableModel[]> {
  return withRefableSession(request, async (scoped) => {
    await fetchRefableIdentity(scoped)
    const endpoint = REFABLE_ENDPOINTS.ModelsAvailable
    const data = await fetchRefableData(scoped, endpoint)
    return parseRefableAvailableModels(data)
  })
}

/** Parse the account-visible model list after transport envelope validation. */
export function parseRefableAvailableModels(
  data: unknown,
): readonly RefableAvailableModel[] {
  const endpoint = REFABLE_ENDPOINTS.ModelsAvailable
  if (!isRecord(data) || !Array.isArray(data.list))
    return invalidRefableResponse(endpoint)
  return data.list.map((value): RefableAvailableModel => {
    if (!isRecord(value)) return invalidRefableResponse(endpoint)
    return {
      ...parseRefableModelIdentity(value, endpoint),
      description: nullableString(value.description),
      knowledgeCutoff: nullableString(value.knowledge_cutoff),
      releaseDate: nullableString(value.release_date),
      contextLength: nullableNonNegative(value.context_length),
      maxOutput: nullableNonNegative(value.max_output),
      isVision: value.is_vision === true,
      isFunctionCall: value.is_function_call === true,
      isImageGeneration: value.is_image_generation === true,
      isVideoGeneration: value.is_video_generation === true,
      inputPriceUsdPerMillion: nullableNonNegative(value.input_price),
      outputPriceUsdPerMillion: nullableNonNegative(value.output_price),
      cacheReadPriceUsdPerMillion: nullableNonNegative(value.cache_price),
      cacheWritePriceUsdPerMillion: nullableNonNegative(
        value.cache_write_price,
      ),
      perRequestPriceUsd: nullableNonNegative(value.per_request_price),
    }
  })
}

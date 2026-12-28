import { fetchAnthropicModelCatalog } from "~/services/aiApi/anthropic"
import { fetchGoogleModelCatalog } from "~/services/aiApi/google"
import { fetchOpenAICompatibleModelIds } from "~/services/aiApi/openaiCompatible"
import type { ModelCatalogSnapshot } from "~/services/modelCatalog/snapshot"
import {
  buildModelListCatalogPricingResponse,
  normalizeModelListModelIds,
} from "~/services/modelList/pricingResponse"
import {
  API_TYPES,
  type ApiVerificationApiType,
} from "~/services/verification/aiApiVerification"

interface FetchApiCredentialModelCatalogParams {
  apiType: ApiVerificationApiType
  baseUrl: string
  apiKey: string
  requestHeaders?: Record<string, string>
  abortSignal?: AbortSignal
  beforeDispatch?: () => Promise<void>
}

/** Keep pagination status for verification without changing ID-only consumers. */
export async function fetchApiCredentialModelCatalog({
  apiType,
  ...request
}: FetchApiCredentialModelCatalogParams) {
  if (apiType === API_TYPES.OPENAI_COMPATIBLE || apiType === API_TYPES.OPENAI) {
    return {
      ids: await fetchOpenAICompatibleModelIds(request),
      incomplete: false,
    }
  }

  if (apiType === API_TYPES.ANTHROPIC)
    return fetchAnthropicModelCatalog(request)
  if (apiType === API_TYPES.GOOGLE) return fetchGoogleModelCatalog(request)
  throw new Error("Unsupported apiType")
}

/** Fetch raw model ids using a stored API credential profile. */
export async function fetchApiCredentialModelIds(
  params: FetchApiCredentialModelCatalogParams,
): Promise<string[]> {
  return (await fetchApiCredentialModelCatalog(params)).ids
}

export const normalizeApiCredentialModelIds = normalizeModelListModelIds

/**
 * Build catalog facts for model ids discovered using a credential.
 */
export function buildApiCredentialProfilePricingResponse(
  modelIds: string[],
): ModelCatalogSnapshot {
  return buildModelListCatalogPricingResponse({
    models: modelIds.map((id) => ({ id })),
  })
}

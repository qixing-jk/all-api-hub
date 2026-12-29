import { z } from "zod"

import { TRUSTED_ROUTER_API_BASE_URL } from "~/services/accountSiteDefinitions/identifiers"
import { TRUSTED_ROUTER_RESPONSE_ERRORS } from "~/services/apiService/trustedrouter/constants"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { fetchApiResponse } from "~/services/apiTransport/request"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types/auth"
import { isRecord } from "~/utils/core/object"

const TRUSTED_ROUTER_MODELS_ENDPOINT = "/models"

const pricingTierSchema = z.object({
  /** Largest prompt the tier covers, inclusive; null means no upper bound. */
  max_prompt_tokens: z.number().int().positive().nullish(),
  prompt: z.unknown().optional(),
  completion: z.unknown().optional(),
  input_cache_read: z.unknown().optional(),
})

/**
 * One row of the public catalog. `pricing` keeps its raw keys because the price
 * mapper has to notice a charge it does not know instead of dropping it.
 */
const publicModelSchema = z.object({
  id: z.string().trim().min(1),
  name: z.string().optional(),
  description: z.string().nullish(),
  context_length: z.number().int().positive().nullish().catch(undefined),
  architecture: z
    .object({ output_modalities: z.array(z.string()).optional() })
    .nullish(),
  pricing: z.looseObject({ tiers: z.array(pricingTierSchema).optional() }),
})

export type TrustedRouterPublicModel = z.infer<typeof publicModelSchema>

/** Parse public model rows without requiring a live transport. */
export function parseTrustedRouterCatalog(
  body: unknown,
): TrustedRouterPublicModel[] {
  if (!isRecord(body) || !Array.isArray(body.data)) {
    throw new ApiError(
      "Invalid TrustedRouter model catalog response",
      undefined,
      TRUSTED_ROUTER_MODELS_ENDPOINT,
      API_ERROR_CODES.JSON_PARSE_ERROR,
    )
  }
  const models = z.array(publicModelSchema).safeParse(body.data)
  if (!models.success) throw new Error(TRUSTED_ROUTER_RESPONSE_ERRORS.Model)
  return models.data
}

/**
 * Fetches the public model catalog. It needs no credential, so none is sent.
 */
export async function fetchTrustedRouterPublicModelCatalog(): Promise<
  TrustedRouterPublicModel[]
> {
  const response = await fetchApiResponse<unknown>(
    {
      directRequestReason: API_DIRECT_REQUEST_REASONS.ProviderProtocol,
      baseUrl: TRUSTED_ROUTER_API_BASE_URL,
      auth: { authType: AuthTypeEnum.None },
    },
    {
      endpoint: TRUSTED_ROUTER_MODELS_ENDPOINT,
      options: {
        method: "GET",
        cache: "no-store",
        headers: { Accept: "application/json" },
      },
      currentTabTransport: "disabled",
      tempWindowFallback: { statusCodes: [], codes: [] },
    },
  )
  if (!response.ok) {
    throw new ApiError(
      "Failed to load TrustedRouter model catalog",
      response.status,
      TRUSTED_ROUTER_MODELS_ENDPOINT,
    )
  }
  return parseTrustedRouterCatalog(response.body)
}

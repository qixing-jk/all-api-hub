import { SITE_TYPES } from "~/constants/siteType"
import { fetchOpenAICompatibleModelPayload } from "~/services/aiApi/openaiCompatible"
import type { ModelCatalogCapability } from "~/services/apiAdapters/contracts/modelCatalog"
import {
  MODEL_PRICING_RUNTIME_KEY_FALLBACKS,
  type ModelPricingCapability,
} from "~/services/apiAdapters/contracts/modelPricing"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import type { ModelCatalogSnapshot } from "~/services/modelCatalog/snapshot"
import { normalizeModelDescriptors } from "~/services/models/modelDescriptor"
import { isRecord } from "~/utils/core/object"

type RouterParkModelRequest = ApiServiceRequest & {
  auth: ApiServiceRequest["auth"] & { apiKey?: string }
}

/** Accept the gateway's native `{data, has_more}` list as well as a bare list. */
const readRouterParkModelIds = (value: unknown): string[] => {
  const list: unknown = Array.isArray(value)
    ? value
    : isRecord(value) && "data" in value
      ? value.data
      : value
  if (
    !Array.isArray(list) ||
    !list.every(
      (item) =>
        typeof item === "string" ||
        (isRecord(item) && typeof item.id === "string"),
    )
  )
    throw new TypeError("Router Park returned an invalid model list")
  return list.map((item) => (typeof item === "string" ? item : item.id))
}

/**
 * The gateway list is public; an optional runtime key may accompany discovery.
 * The account pricing path uses the same list without a runtime key.
 */
async function fetchRouterParkModels(request: RouterParkModelRequest) {
  return fetchOpenAICompatibleModelPayload({
    baseUrl: request.baseUrl,
    apiKey: request.auth.apiKey,
    abortSignal: request.abortSignal,
  })
}

/** Read and normalize the public response before applying visibility policy. */
function parseRouterParkModels(payload: unknown) {
  const ids = readRouterParkModelIds(payload)
  return normalizeModelDescriptors(ids.map((id) => ({ id })))
}

export const routerParkModelCatalog: ModelCatalogCapability = {
  fetchModels: async (request) =>
    parseRouterParkModels(await fetchRouterParkModels(request)),
}

/**
 * The gateway publishes model visibility without pricing. Preserve each
 * visible model with explicit unavailable-price metadata.
 */
const unavailablePricing = (
  modelId: string,
): ModelCatalogSnapshot["data"][number] => ({
  model_name: modelId,
  quota_type: 0,
  model_ratio: 0,
  model_price: 0,
  completion_ratio: 1,
  enable_groups: [],
  supported_endpoint_types: ["openai", "anthropic"],
  price_metadata: {
    source: "provider-catalog",
    precision: "unavailable",
    unavailable_reason: "official-price-missing",
  },
})

export const routerParkModelPricing: ModelPricingCapability = {
  runtimeKeyFallback: MODEL_PRICING_RUNTIME_KEY_FALLBACKS.ACCOUNT_PRICING,
  async fetchPricing(request) {
    return createRouterParkSnapshot(await fetchRouterParkModels(request))
  },
}

/** This public snapshot intentionally disables monetary pricing. */
export function createRouterParkSnapshot(
  payload: unknown,
): ModelCatalogSnapshot {
  const models = parseRouterParkModels(payload)
  return {
    success: true,
    groupAccess: { kind: "not-applicable" },
    groupRatios: {},
    data: models.map((model) => unavailablePricing(model.id)),
    model_list_source: {
      kind: "provider-catalog",
      provider: SITE_TYPES.ROUTERPARK,
      supportsPricing: false,
      actionPolicy: {
        supportsGroupFiltering: false,
        supportsAccountSummary: true,
        supportsTokenCompatibility: false,
        supportsCredentialVerification: true,
        supportsBatchCredentialVerification: true,
        supportsCliVerification: true,
      },
    },
  }
}

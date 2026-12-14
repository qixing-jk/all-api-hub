import { SITE_TYPES } from "~/constants/siteType"
import { OPENROUTER_DISPLAY_NAME } from "~/services/accountSiteDefinitions/identifiers"
import type { ProviderModelCatalogCapability } from "~/services/apiAdapters/contracts/providerModelCatalog"
import { normalizeOpenRouterModel } from "~/services/apiAdapters/openrouter/models/modelPresentation"
import { normalizeOpenRouterPricingPlan } from "~/services/apiAdapters/openrouter/models/pricingPlan"
import { fetchOpenRouterPersonalizedModelCatalog } from "~/services/apiService/openrouter/personalizedModelCatalog"
import { fetchOpenRouterPublicModelCatalog } from "~/services/apiService/openrouter/publicModelCatalog"
import type { OpenRouterPublicModel } from "~/services/apiService/openrouter/publicModelCatalogSchemas"
import { ApiError } from "~/services/apiTransport/errors"
import { MODEL_GROUP_ACCESS_EVIDENCE_KINDS } from "~/services/modelCatalog/snapshot"
import { createAccountBoundCatalogActionPolicy } from "~/services/modelList/catalogActionPolicy"
import {
  MODEL_CATALOG_SCOPES,
  MODEL_LIST_SOURCE_KINDS,
  MODEL_PRICE_PRECISION_KINDS,
  MODEL_PRICE_SOURCE_KINDS,
  MODEL_UNAVAILABLE_PRICE_REASONS,
  type ModelCatalogScope,
} from "~/services/modelList/pricingModel"
import type { ProviderModelCatalogModel } from "~/services/modelList/providerCatalogAdmission"
import { PRICING_METERS } from "~/services/modelPricing/pricingConstants"
import {
  isAbortError,
  toSanitizedErrorSummary,
} from "~/services/verification/aiApiVerification/utils"
import { isRecord } from "~/utils/core/object"

const OPENROUTER_PUBLIC_MODEL_CATALOG_CACHE_TTL_MS = 5 * 60 * 1000
const OPENROUTER_PROVIDER_MODEL_CATALOG_SOURCE_ID = "openrouter-public"

const toCatalogDisclosureError = (
  error: unknown,
  secrets: string[],
  abortSignal?: AbortSignal,
): unknown => {
  if (isAbortError(error)) return error
  if (abortSignal?.aborted) {
    return new DOMException("The operation was aborted", "AbortError")
  }
  const message = toSanitizedErrorSummary(error, secrets)
  if (error instanceof ApiError) {
    return new ApiError(
      message,
      error.statusCode,
      error.endpoint,
      error.code,
      error.upstreamCode,
    )
  }
  if (error instanceof TypeError) return new TypeError(message)
  return new Error(message)
}

/** Maps one OpenRouter DTO into the product-owned canonical model shape. */
function adaptOpenRouterModel(
  model: OpenRouterPublicModel,
): ProviderModelCatalogModel {
  const normalized = normalizeOpenRouterModel(model)
  const pricingPlan = normalizeOpenRouterPricingPlan(model.pricing)
  pricingPlan.source.url = `https://openrouter.ai/${model.id.split("/").map(encodeURIComponent).join("/")}`
  const topProvider = isRecord(model.top_provider) ? model.top_provider : {}
  const requestLimits = isRecord(model.per_request_limits)
    ? model.per_request_limits
    : {}
  const minimumLimit = (...values: unknown[]) => {
    const limits = values.filter(
      (value): value is number =>
        typeof value === "number" && Number.isSafeInteger(value) && value >= 0,
    )
    return limits.length ? Math.min(...limits) : undefined
  }
  // OpenRouter's top provider and per-request limits constrain this catalog
  // quote; model context length alone is not a maximum input allowance.
  pricingPlan.limits = {
    inputTokens: minimumLimit(requestLimits.prompt_tokens),
    outputTokens: minimumLimit(
      requestLimits.completion_tokens,
      topProvider.max_completion_tokens,
    ),
    totalTokens: minimumLimit(model.context_length, topProvider.context_length),
  }
  const {
    inputPrice,
    outputPrice,
    cacheReadPrice,
    cacheWritePrice,
    hasInvalidPrimaryPrice,
  } = normalized.pricing
  const hasPrimaryPrice = inputPrice !== undefined && outputPrice !== undefined
  const requestRate = pricingPlan.rates[PRICING_METERS.REQUEST]

  return {
    model_name: model.id,
    ...(normalized.displayName ? { display_name: normalized.displayName } : {}),
    ...(normalized.description
      ? { model_description: normalized.description }
      : {}),
    ...(normalized.vendorEvidence
      ? { vendorEvidence: normalized.vendorEvidence }
      : {}),
    ...(normalized.presentation
      ? { presentation: normalized.presentation }
      : {}),
    pricingPlan,
    ...(requestRate
      ? {
          publishedUnitPrices: [
            {
              asset: { kind: "currency" as const, code: requestRate.currency },
              meter: PRICING_METERS.REQUEST,
              unit: requestRate.unit,
              amount: requestRate.amount,
              per: requestRate.per,
            },
          ],
        }
      : {}),
    quota_type: 0,
    model_ratio: 0,
    model_price: 0,
    ...(hasPrimaryPrice ||
    cacheReadPrice !== undefined ||
    cacheWritePrice !== undefined
      ? {
          token_price_usd_per_million: {
            ...(hasPrimaryPrice
              ? { input: inputPrice, output: outputPrice }
              : {}),
            ...(cacheReadPrice !== undefined
              ? { cache_read: cacheReadPrice }
              : {}),
            ...(cacheWritePrice !== undefined
              ? { cache_write: cacheWritePrice }
              : {}),
          },
        }
      : {}),
    price_metadata: hasPrimaryPrice
      ? {
          source: MODEL_PRICE_SOURCE_KINDS.PROVIDER_CATALOG,
          precision: MODEL_PRICE_PRECISION_KINDS.EXACT,
        }
      : {
          source: MODEL_PRICE_SOURCE_KINDS.PROVIDER_CATALOG,
          precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
          unavailable_reason: hasInvalidPrimaryPrice
            ? MODEL_UNAVAILABLE_PRICE_REASONS.OFFICIAL_PRICE_INVALID
            : MODEL_UNAVAILABLE_PRICE_REASONS.OFFICIAL_PRICE_MISSING,
        },
    completion_ratio: 1,
    enable_groups: [],
    supported_endpoint_types: [],
  }
}

/** Decorates normalized OpenRouter rows with their catalog visibility scope. */
export function createOpenRouterCatalogPricingResponse(
  models: OpenRouterPublicModel[],
  catalogScope: ModelCatalogScope,
) {
  return {
    data: models.map(adaptOpenRouterModel),
    groupRatios: {},
    success: true,
    groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE },
    model_list_source: {
      kind: MODEL_LIST_SOURCE_KINDS.PROVIDER_CATALOG,
      provider: SITE_TYPES.OPENROUTER,
      catalogScope,
      supportsRuntimeModelList: false,
      supportsPricing: true,
      actionPolicy: createAccountBoundCatalogActionPolicy({
        hasAccountContext: catalogScope === MODEL_CATALOG_SCOPES.PERSONALIZED,
      }),
    },
  } as const
}

export const openRouterProviderModelCatalog: ProviderModelCatalogCapability = {
  source: {
    id: OPENROUTER_PROVIDER_MODEL_CATALOG_SOURCE_ID,
    provider: SITE_TYPES.OPENROUTER,
    displayName: OPENROUTER_DISPLAY_NAME,
    cacheTtlMs: OPENROUTER_PUBLIC_MODEL_CATALOG_CACHE_TTL_MS,
  },
  async fetchPricing(request) {
    try {
      const models = await fetchOpenRouterPublicModelCatalog(
        request.abortSignal,
      )
      return createOpenRouterCatalogPricingResponse(
        models,
        MODEL_CATALOG_SCOPES.PROVIDER,
      )
    } catch (error) {
      throw toCatalogDisclosureError(error, [], request.abortSignal)
    }
  },
  personalized: {
    // Ticket 01's sanitized live response recorded `private, no-store`:
    // .scratch/openrouter-model-catalog/issues/01-validate-personalized-catalog-contract.md
    // React Query may retain the current account result in memory, but it is
    // always immediately stale and never enters the provider-wide cache.
    cacheTtlMs: 0,
    async fetchPricing(request) {
      try {
        const models = await fetchOpenRouterPersonalizedModelCatalog({
          accountId: request.accountId,
          managementKey: request.credential,
          abortSignal: request.abortSignal,
        })
        return createOpenRouterCatalogPricingResponse(
          models,
          MODEL_CATALOG_SCOPES.PERSONALIZED,
        )
      } catch (error) {
        throw toCatalogDisclosureError(
          error,
          [request.credential],
          request.abortSignal,
        )
      }
    },
  },
}

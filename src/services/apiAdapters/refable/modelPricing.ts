import { CURRENCIES } from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import type { ModelPricingCapability } from "~/services/apiAdapters/contracts/modelPricing"
import { fetchRefableCnyRate } from "~/services/apiService/refable/currency"
import { fetchRefableAvailableModels } from "~/services/apiService/refable/models"
import type { ModelCatalogSnapshot } from "~/services/modelCatalog/snapshot"
import {
  MODEL_CATALOG_SCOPES,
  MODEL_LIST_SOURCE_KINDS,
  MODEL_PRICE_PRECISION_KINDS,
  MODEL_PRICE_SOURCE_KINDS,
  MODEL_UNAVAILABLE_PRICE_REASONS,
} from "~/services/modelList/pricingModel"
import {
  MODEL_DISPLAY_FACT_LABELS,
  MODEL_DISPLAY_PRICE_UNITS,
  type ModelDisplayFact,
} from "~/services/models/modelDisplayFacts"

/**
 * The account catalogue publishes exact USD prices per million tokens, plus
 * an optional per-request price for per-request-billed groups. Published rates
 * are the group's own prices; a group multiplier never applies on top.
 */
export const refableModelPricing: ModelPricingCapability = {
  runtimeKeyFallback: "account-pricing",
  async fetchPricing(request): Promise<ModelCatalogSnapshot> {
    const models = await fetchRefableAvailableModels(request)
    const cnyRate = await fetchRefableCnyRate(request)
    return buildRefableCatalog(models, request.baseUrl, cnyRate)
  },
}

/** Per-request groups have a separate tariff alongside token pricing. */
export function buildRefableCatalog(
  models: Awaited<ReturnType<typeof fetchRefableAvailableModels>>,
  baseUrl: string,
  cnyRate?: number,
): ModelCatalogSnapshot {
  const url = `${new URL(baseUrl).origin}/user/models`
  return {
    success: true,
    // The key's model group changes billing mode, not the account catalog.
    groupAccess: { kind: "not-applicable" },
    groupRatios: {},
    data: models.map((model) => {
      const priced =
        model.inputPriceUsdPerMillion !== null &&
        model.outputPriceUsdPerMillion !== null
      const facts: ModelDisplayFact[] = []
      if (model.contextLength)
        facts.push({
          type: "token-quantity",
          label: MODEL_DISPLAY_FACT_LABELS.ContextLimit,
          value: model.contextLength,
        })
      if (model.maxOutput)
        facts.push({
          type: "token-quantity",
          label: MODEL_DISPLAY_FACT_LABELS.MaximumOutputTokens,
          value: model.maxOutput,
        })
      // Per-request-billed groups publish a flat call price alongside the
      // token rates, so the call price is its own labeled fact.
      if (model.perRequestPriceUsd !== null)
        facts.push({
          type: "currency-price",
          label: MODEL_DISPLAY_FACT_LABELS.RequestPrice,
          amount: model.perRequestPriceUsd,
          currency: CURRENCIES.USD,
          unit: MODEL_DISPLAY_PRICE_UNITS.Request,
        })
      return {
        model_name: model.name,
        owner_by: model.providerType,
        // The console publishes token rates and, for per-request-billed
        // groups, a flat call price on the same row. Declaring the row as
        // per-call would drop its published token rates from the list, so
        // token billing stays primary and the call price is carried as a
        // request rate beside them.
        quota_type: 0,
        model_ratio: 0,
        model_price: model.perRequestPriceUsd ?? 0,
        completion_ratio: 1,
        enable_groups: [],
        supported_endpoint_types:
          model.isImageGeneration || model.isVideoGeneration
            ? []
            : ["/v1/chat/completions"],
        presentation: { summaryFacts: facts },
        ...(priced
          ? {
              token_price_usd_per_million: {
                input: model.inputPriceUsdPerMillion!,
                output: model.outputPriceUsdPerMillion!,
                ...(model.cacheReadPriceUsdPerMillion !== null
                  ? { cache_read: model.cacheReadPriceUsdPerMillion }
                  : {}),
                ...(model.cacheWritePriceUsdPerMillion !== null
                  ? { cache_write: model.cacheWritePriceUsdPerMillion }
                  : {}),
              },
            }
          : {}),
        price_metadata: {
          ...(cnyRate !== undefined ? { usd_to_cny_rate: cnyRate } : {}),
          source: MODEL_PRICE_SOURCE_KINDS.PROVIDER_CATALOG,
          precision: priced
            ? MODEL_PRICE_PRECISION_KINDS.EXACT
            : MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
          ...(!priced
            ? {
                unavailable_reason:
                  MODEL_UNAVAILABLE_PRICE_REASONS.OFFICIAL_PRICE_MISSING,
              }
            : {}),
          source_url: url,
        },
      }
    }),
    model_list_source: {
      kind: MODEL_LIST_SOURCE_KINDS.PROVIDER_CATALOG,
      provider: SITE_TYPES.REFABLE,
      catalogScope: MODEL_CATALOG_SCOPES.PROVIDER,
      supportsPricing: true,
      actionPolicy: {
        supportsGroupFiltering: false,
        supportsAccountSummary: false,
        supportsTokenCompatibility: true,
        supportsCredentialVerification: true,
        supportsBatchCredentialVerification: true,
        supportsCliVerification: true,
      },
    },
  }
}

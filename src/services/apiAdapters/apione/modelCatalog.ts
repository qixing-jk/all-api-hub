import { SITE_TYPES } from "~/constants/siteType"
import {
  APIONE_MODELS_PATH,
  APIONE_ORIGIN,
} from "~/services/accountSiteDefinitions/identifiers"
import type { ModelPricingCapability } from "~/services/apiAdapters/contracts/modelPricing"
import { fetchSquare } from "~/services/apiService/apione/catalog"
import type { ModelCatalogSnapshot } from "~/services/modelCatalog/snapshot"
import { MODEL_GROUP_ACCESS_EVIDENCE_KINDS } from "~/services/modelCatalog/snapshot"
import { createModelDisplayLabel as label } from "~/services/models/modelDisplayFacts"

/** Convert the square's integer microdollars to USD. */
function fromMicro(value: unknown) {
  return typeof value === "string" && /^\d+$/.test(value)
    ? Number(value) / 1_000_000
    : undefined
}

/** Square rates are reference USD per million tokens before API group discounts. */
export const apioneModelPricing: ModelPricingCapability = {
  runtimeKeyFallback: "account-pricing",
  async fetchPricing(request) {
    return buildApioneCatalog(await fetchSquare(request))
  },
}

/** Project the public square into the same snapshot for live and replayed data. */
export function buildApioneCatalog(
  models: Awaited<ReturnType<typeof fetchSquare>>,
): ModelCatalogSnapshot {
  return {
    success: true,
    groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE },
    groupRatios: {},
    data: models.map(({ id, name, owner, available, price }) => {
      const input = fromMicro(price?.inputPriceMicro)
      const output = fromMicro(price?.outputPriceMicro)
      const cache = fromMicro(price?.cacheReadPriceMicro)
      const priced =
        !price?.billingMode &&
        input !== undefined &&
        output !== undefined &&
        (input > 0 || output > 0)
      return {
        model_name: id,
        display_name: name,
        owner_by: owner,
        ...(available === undefined ? {} : { availability: { available } }),
        quota_type: 0,
        model_ratio: 0,
        completion_ratio: 1,
        model_price: 0,
        enable_groups: [],
        supported_endpoint_types: [],
        presentation: {
          summaryFacts: [
            {
              type: "text",
              label: label("displayFacts.catalogScope", "Catalog scope"),
              value: label(
                "displayFacts.providerReferenceCatalog",
                "Full site catalogue",
              ),
            },
          ],
        },
        ...(priced
          ? {
              token_price_usd_per_million: {
                input,
                output,
                ...(cache !== undefined ? { cache_read: cache } : {}),
              },
            }
          : {}),
        price_metadata: {
          source: "provider-catalog",
          source_url: APIONE_ORIGIN + APIONE_MODELS_PATH,
          ...(priced
            ? { precision: "exact" as const }
            : {
                precision: "unavailable" as const,
                unavailable_reason: "official-price-missing" as const,
                billing_mode_known: false,
              }),
        },
      }
    }),
    model_list_source: {
      kind: "provider-catalog",
      provider: SITE_TYPES.APIONE,
      catalogScope: "provider",
      supportsPricing: true,
      supportsRuntimeModelList: false,
      actionPolicy: {
        supportsGroupFiltering: false,
        supportsAccountSummary: false,
        supportsTokenCompatibility: false,
        supportsCredentialVerification: false,
        supportsBatchCredentialVerification: false,
        supportsCliVerification: false,
      },
    },
  }
}

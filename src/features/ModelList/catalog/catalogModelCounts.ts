import type { ModelCatalogSnapshot } from "~/services/modelCatalog/snapshot"
import {
  isModelPriceUnavailable,
  MODEL_UNAVAILABLE_PRICE_REASONS,
} from "~/services/modelList/pricingModel"
import { hasPricingPlanRates } from "~/services/modelPricing/pricingRates"
import { hasNativeRequestPrice } from "~/services/models/modelDisplayFacts"

/** Count usable price data across USD, native currency and quota catalogs. */
export function countCatalogModels(
  models: ModelCatalogSnapshot["data"] | undefined,
) {
  const rows = Array.isArray(models) ? models : []
  let missingPriceCount = 0
  let nativeOnlyPriceCount = 0
  for (const model of rows) {
    if (
      !isModelPriceUnavailable(model) ||
      model.quotaPricing ||
      model.publishedOffers?.some(
        (offer) =>
          offer.scope.kind === "route" && offer.publishedUnitPrices?.length,
      ) ||
      (model.pricingPlan && hasPricingPlanRates(model.pricingPlan))
    )
      continue
    // A native charge is visible, but cannot participate in currency filters.
    missingPriceCount++
    if (hasNativeRequestPrice(model.presentation)) nativeOnlyPriceCount++
  }
  return {
    totalModels: rows.length,
    missingPriceCount,
    nativeOnlyPriceCount,
  }
}

/** Empty sources and unpriced sources have distinct filter behavior. */
export function hasOnlyUnpricedModels(
  totalModels: number,
  missingPriceCount: number,
) {
  return totalModels > 0 && missingPriceCount === totalModels
}

/** A loaded key with an unresolved group needs recovery instead of a success toast. */
export function hasUnresolvedKeyGroup(
  catalog: ModelCatalogSnapshot | null | undefined,
) {
  return (
    catalog?.data.some(
      (model) =>
        model.price_metadata?.unavailable_reason ===
        MODEL_UNAVAILABLE_PRICE_REASONS.KEY_GROUP_UNKNOWN,
    ) ?? false
  )
}

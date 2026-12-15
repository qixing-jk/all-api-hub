import type { ModelCatalogSnapshot } from "~/services/modelCatalog/snapshot"
import { isModelPriceUnavailable } from "~/services/modelList/pricingModel"
import { hasPricingPlanRates } from "~/services/modelPricing/pricingRates"

/** Count usable price data across USD, native currency and quota catalogs. */
export function countCatalogModels(
  models: ModelCatalogSnapshot["data"] | undefined,
) {
  if (!Array.isArray(models)) return { totalModels: 0, missingPriceCount: 0 }
  const missingPriceCount = models.reduce((count, model) => {
    if (
      !isModelPriceUnavailable(model) ||
      model.quotaPricing ||
      (model.pricingPlan && hasPricingPlanRates(model.pricingPlan))
    )
      return count
    return count + 1
  }, 0)
  return { totalModels: models.length, missingPriceCount }
}

/** Empty sources and unpriced sources have distinct filter behavior. */
export function hasOnlyUnpricedModels(
  totalModels: number,
  missingPriceCount: number,
) {
  return totalModels > 0 && missingPriceCount === totalModels
}

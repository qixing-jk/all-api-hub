import { SITE_TYPES, type AccountSiteType } from "~/constants/siteType"
import type { ModelPricingCapability } from "~/services/apiAdapters/contracts/modelPricing"
import { resolveNewApiModelPricingVariant } from "~/services/apiAdapters/newApi/pricing/modelPricingVariant"

/**
 * Create account model-pricing operations bound to the New API-family site type.
 */
export function createNewApiModelPricing(
  siteType: AccountSiteType,
): ModelPricingCapability {
  return {
    ...(siteType === SITE_TYPES.RIX_API
      ? { cacheVersion: "metered-video-seconds-v1" }
      : {}),
    ...(siteType === SITE_TYPES.QULINK
      ? { cacheVersion: "points-routes-v2" }
      : {}),
    fetchPricing: resolveNewApiModelPricingVariant(siteType),
  }
}

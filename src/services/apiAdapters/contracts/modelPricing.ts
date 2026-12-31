import type { ApiServiceRequest } from "~/services/apiTransport/type"
import type { ModelCatalogSnapshot } from "~/services/modelCatalog/snapshot"
import type { ModelListSourceActionPolicy } from "~/services/modelList/pricingModel"

export type ModelPricingRequest = ApiServiceRequest

export const MODEL_PRICING_RUNTIME_KEY_FALLBACKS = {
  ACCOUNT_PRICING: "account-pricing",
  MODEL_CATALOG: "model-catalog",
} as const

export type ModelPricingCapability = {
  /** Fixed catalog policy known before loading. Dynamic policies stay on the response. */
  actionPolicy?: ModelListSourceActionPolicy
  /** Retires persisted and in-memory snapshots when the adapter's pricing contract changes. */
  cacheVersion?: string
  fetchPricing(request: ModelPricingRequest): Promise<ModelCatalogSnapshot>
  /** Restrict account pricing to a selected key's explicit group bindings. */
  fetchPricingForGroups?(
    request: ModelPricingRequest,
    groups: readonly string[],
  ): Promise<ModelCatalogSnapshot>
  /** Fetches pricing for one exact model without loading the rest of the catalog. */
  fetchPricingForModel?(
    request: ModelPricingRequest,
    modelId: string,
  ): Promise<ModelCatalogSnapshot>
  /** Persists a provider routing preference; the host refresh owns catalog readback. */
  updateGroup?(
    request: ModelPricingRequest,
    model: string,
    group: string,
  ): Promise<void>
  /** Invalidates provider-owned shared snapshots before a manual refresh. */
  invalidateCache?(): void
  /** Opt into account pricing or the adapter's key catalog instead of generic key discovery. */
  runtimeKeyFallback?: (typeof MODEL_PRICING_RUNTIME_KEY_FALLBACKS)[keyof typeof MODEL_PRICING_RUNTIME_KEY_FALLBACKS]
}

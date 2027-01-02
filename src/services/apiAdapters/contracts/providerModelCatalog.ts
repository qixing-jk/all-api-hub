import type { AccountSiteType } from "~/constants/siteType"
import type { ModelListSourceActionPolicy } from "~/services/modelList/pricingModel"
import type { ProviderModelCatalogPricingResponse } from "~/services/modelList/providerCatalogAdmission"

export type ProviderModelCatalogRequest = {
  abortSignal?: AbortSignal
}

export type PersonalizedProviderModelCatalogRequest = {
  accountId: string
  /** Saved provider identity, when the provider can verify credential ownership. */
  userId?: string | number
  credential: string
  abortSignal?: AbortSignal
}

export type PersonalizedProviderModelCatalogCapability = {
  cacheTtlMs: number
  fetchPricing(
    request: PersonalizedProviderModelCatalogRequest,
  ): Promise<ProviderModelCatalogPricingResponse>
  /** Fetches one exact personalized model without loading unrelated catalog rows. */
  fetchPricingForModel?(
    request: PersonalizedProviderModelCatalogRequest,
    modelId: string,
  ): Promise<ProviderModelCatalogPricingResponse>
}

export type ProviderModelCatalogCapability = {
  /** Fixed catalog policy known before loading. Dynamic policies stay on the response. */
  actionPolicy?: ModelListSourceActionPolicy
  source: {
    id: string
    provider: AccountSiteType
    displayName: string
    cacheTtlMs: number
    catalogUrl?: string
  }
  fetchPricing(
    request: ProviderModelCatalogRequest,
  ): Promise<ProviderModelCatalogPricingResponse>
  /** Fetches one exact provider model without loading unrelated catalog rows. */
  fetchPricingForModel?(
    request: ProviderModelCatalogRequest,
    modelId: string,
  ): Promise<ProviderModelCatalogPricingResponse>
  personalized?: PersonalizedProviderModelCatalogCapability
  /** Applied to account-bound views after reading the shared catalog snapshot. */
  selectedAccountActionPolicy?: ModelListSourceActionPolicy
}

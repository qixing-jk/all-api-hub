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
}

export type ProviderModelCatalogCapability = {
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
  personalized?: PersonalizedProviderModelCatalogCapability
  /** Applied to account-bound views after reading the shared catalog snapshot. */
  selectedAccountActionPolicy?: ModelListSourceActionPolicy
}

import type { AccountSiteType } from "~/constants/siteType"
import {
  type AccountSiteModelListDisplayCapabilitySource,
  type AccountSiteModelListStatusScope,
} from "~/services/accounts/accountSiteProfile/contracts"
import { getAccountSiteModelListProfile } from "~/services/accounts/accountSiteProfile/modelList"
import { canListAccountRuntimeKeys } from "~/services/accounts/keys/keyProductCapabilities"
import {
  getInventorySecretAvailability,
  INVENTORY_SECRET_AVAILABILITIES,
} from "~/services/apiAdapters/contracts/inventorySecret"
import type { ModelCatalogCapability } from "~/services/apiAdapters/contracts/modelCatalog"
import {
  MODEL_PRICING_RUNTIME_KEY_FALLBACKS,
  type ModelPricingCapability,
} from "~/services/apiAdapters/contracts/modelPricing"
import type { ProviderModelCatalogCapability } from "~/services/apiAdapters/contracts/providerModelCatalog"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import type { DisplaySiteData } from "~/types"

export const MODEL_LIST_ACCOUNT_SOURCE_ROUTES = {
  DirectPricing: "direct_pricing",
  ProviderCatalog: "provider_catalog",
  TokenScopedRuntimeCatalog: "token_scoped_runtime_catalog",
  Unsupported: "unsupported",
} as const

export const MODEL_LIST_ACCOUNT_SOURCE_UNSUPPORTED_REASONS = {
  NoSupportedRoute: "no_supported_route",
} as const

type ModelListAccountSourceUnsupportedReason =
  (typeof MODEL_LIST_ACCOUNT_SOURCE_UNSUPPORTED_REASONS)[keyof typeof MODEL_LIST_ACCOUNT_SOURCE_UNSUPPORTED_REASONS]

interface ModelListAccountSourceBaseReadiness {
  statusScope: AccountSiteModelListStatusScope
  displayCapabilitiesSource: AccountSiteModelListDisplayCapabilitySource
}

type ModelListAccountSourceReadiness =
  | (ModelListAccountSourceBaseReadiness & {
      route: typeof MODEL_LIST_ACCOUNT_SOURCE_ROUTES.DirectPricing
      modelPricing: ModelPricingCapability
      modelCatalog?: ModelCatalogCapability
    })
  | (ModelListAccountSourceBaseReadiness & {
      route: typeof MODEL_LIST_ACCOUNT_SOURCE_ROUTES.TokenScopedRuntimeCatalog
      modelCatalog: ModelCatalogCapability
      requiresTokenKeyResolution: boolean
    })
  | (ModelListAccountSourceBaseReadiness & {
      route: typeof MODEL_LIST_ACCOUNT_SOURCE_ROUTES.ProviderCatalog
      providerModelCatalog: ProviderModelCatalogCapability
    })
  | (ModelListAccountSourceBaseReadiness & {
      route: typeof MODEL_LIST_ACCOUNT_SOURCE_ROUTES.Unsupported
      reason: ModelListAccountSourceUnsupportedReason
    })

type ModelListAccountSourceContext = Parameters<
  typeof resolveModelListAccountSourceReadiness
>[0] &
  Parameters<typeof canListAccountRuntimeKeys>[0]

/** Personalized providers use the saved account token rather than public access. */
export function hasPersonalizedModelCatalogCredential(
  account: Pick<DisplaySiteData, "token">,
): boolean {
  return account.token.trim().length > 0
}

/**
 * Resolves which account-backed model-list source can be used for an account site.
 */
export function resolveModelListAccountSourceReadiness(account: {
  siteType: AccountSiteType
}): ModelListAccountSourceReadiness {
  const profile = getAccountSiteModelListProfile(account.siteType)
  const accountCapabilities = getSiteTypeCapabilities(account.siteType).account
  const base = {
    statusScope: profile.statusScope,
    displayCapabilitiesSource: profile.displayCapabilitiesSource,
  }

  if (accountCapabilities?.modelPricing) {
    return {
      ...base,
      route: MODEL_LIST_ACCOUNT_SOURCE_ROUTES.DirectPricing,
      modelPricing: accountCapabilities.modelPricing,
      modelCatalog:
        accountCapabilities.modelPricing.runtimeKeyFallback ===
        MODEL_PRICING_RUNTIME_KEY_FALLBACKS.MODEL_CATALOG
          ? accountCapabilities.modelCatalog
          : undefined,
    }
  }

  if (accountCapabilities?.providerModelCatalog) {
    return {
      ...base,
      route: MODEL_LIST_ACCOUNT_SOURCE_ROUTES.ProviderCatalog,
      providerModelCatalog: accountCapabilities.providerModelCatalog,
    }
  }

  if (accountCapabilities?.modelCatalog) {
    return {
      ...base,
      route: MODEL_LIST_ACCOUNT_SOURCE_ROUTES.TokenScopedRuntimeCatalog,
      modelCatalog: accountCapabilities.modelCatalog,
      requiresTokenKeyResolution: Boolean(
        accountCapabilities.keyResourceManagement &&
        getInventorySecretAvailability(
          accountCapabilities.keyResourceManagement,
        ) === INVENTORY_SECRET_AVAILABILITIES.Recoverable,
      ),
    }
  }

  return {
    ...base,
    route: MODEL_LIST_ACCOUNT_SOURCE_ROUTES.Unsupported,
    reason: MODEL_LIST_ACCOUNT_SOURCE_UNSUPPORTED_REASONS.NoSupportedRoute,
  }
}

/** The aggregate uses catalog policy without selected-account overrides. */
function allowsAggregateVerification(
  readiness: ModelListAccountSourceReadiness,
): boolean {
  switch (readiness.route) {
    case MODEL_LIST_ACCOUNT_SOURCE_ROUTES.Unsupported:
      return false
    case MODEL_LIST_ACCOUNT_SOURCE_ROUTES.ProviderCatalog:
      return (
        readiness.providerModelCatalog.actionPolicy
          ?.supportsBatchCredentialVerification !== false
      )
    case MODEL_LIST_ACCOUNT_SOURCE_ROUTES.DirectPricing:
      return (
        readiness.modelPricing.actionPolicy
          ?.supportsBatchCredentialVerification !== false
      )
    case MODEL_LIST_ACCOUNT_SOURCE_ROUTES.TokenScopedRuntimeCatalog:
      return true
  }
}

/**
 * Projects what a saved account can attempt before its directory is loaded.
 * A loadable catalog can be public or unpriced. Verification still depends on
 * the loaded rows, response policy and the availability of a usable key.
 */
export function getModelListAccountSourceAvailability(
  account: ModelListAccountSourceContext,
  readiness: ModelListAccountSourceReadiness = resolveModelListAccountSourceReadiness(
    account,
  ),
) {
  const canLoadCatalog =
    readiness.route !== MODEL_LIST_ACCOUNT_SOURCE_ROUTES.Unsupported
  // A personalized provider without its saved credential loads public rows,
  // which cannot establish that its managed keys are available to this account.
  const canUsePersonalizedCatalog =
    readiness.route === MODEL_LIST_ACCOUNT_SOURCE_ROUTES.ProviderCatalog &&
    readiness.providerModelCatalog.personalized
  const hasPersonalizedCredential =
    !canUsePersonalizedCatalog || hasPersonalizedModelCatalogCredential(account)
  const canListRuntimeKeys =
    canLoadCatalog &&
    hasPersonalizedCredential &&
    canListAccountRuntimeKeys(account)

  return {
    canLoadCatalog,
    canLoadFallbackKeys: canListRuntimeKeys,
    canOfferAggregateVerification:
      canListRuntimeKeys &&
      hasPersonalizedCredential &&
      allowsAggregateVerification(readiness),
  }
}

import type { AccountPricingContext } from "~/services/modelCatalog/loader"
import {
  createModelIdentityIndex,
  resolveComparableModelIdentity,
} from "~/services/models/modelMetadata/modelIdentityIndex"
import type { ModelMetadata } from "~/services/models/modelMetadata/types"
import { MODEL_VENDOR_FILTER_VALUES } from "~/services/models/modelVendor"

import { MODEL_LIST_SORT_MODES } from "../filtering/sortModes"
import { MODEL_LIST_BILLING_MODES } from "../pricing/billingModes"

/** Public and runtime-key catalogs have identities separate from their account. */
export function pricingContextSourceId(context: AccountPricingContext) {
  return context.sourceIdentity?.id ?? context.account.id
}

/** Replace only the refreshed models within each source, keeping its other rows intact. */
export function mergeFavoritePricingContexts(
  catalog: AccountPricingContext[],
  refreshed: AccountPricingContext[],
  modelMetadata: ModelMetadata[],
) {
  if (refreshed.length === 0) {
    return catalog
  }
  // A refreshed model and the rest of the same catalog can have different
  // group access, multipliers and source facts. Price them independently.
  const identityIndex = createModelIdentityIndex(modelMetadata)
  const identify = (name: string) =>
    resolveComparableModelIdentity(identityIndex, name).key
  const replaced = new Map<string, Set<string>>()
  for (const context of refreshed) {
    const id = pricingContextSourceId(context)
    const ids = replaced.get(id) ?? new Set<string>()
    for (const model of context.pricing.data)
      ids.add(identify(model.model_name))
    replaced.set(id, ids)
  }
  const untouched = catalog.flatMap((context) => {
    const ids = replaced.get(pricingContextSourceId(context))
    if (!ids) return [context]
    const data = context.pricing.data.filter(
      (model) => !ids.has(identify(model.model_name)),
    )
    return data.length
      ? [{ ...context, pricing: { ...context.pricing, data } }]
      : []
  })
  return [...untouched, ...refreshed]
}

/** Saved offers ignore search, vendor, billing and group filters from the directory. */
export const FAVORITE_MODEL_FILTERS = {
  expandGroups: true,
  showUnavailableModels: true,
  showFreeModelsOnly: false,
  isPriceComparisonActive: false,
  selectedBillingMode: MODEL_LIST_BILLING_MODES.ALL,
  selectedGroups: [],
  allAccountsExcludedGroupsByAccountId: {},
  searchTerm: "",
  selectedProvider: MODEL_VENDOR_FILTER_VALUES.All,
  selectedModelCapabilities: [],
  sortMode: MODEL_LIST_SORT_MODES.DEFAULT,
}

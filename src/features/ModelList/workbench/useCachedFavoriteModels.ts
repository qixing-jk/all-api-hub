import { useEffect, useMemo, useState } from "react"

import { hasValidCatalogFacts } from "~/services/modelCatalog/admission"
import {
  createAllAccountsModelLoadTargets,
  createModelPricingCacheKey,
  createProviderModelCatalogCacheKey,
  type AccountPricingContext,
  type AllAccountsModelLoadTarget,
} from "~/services/modelCatalog/loader"
import {
  createAccountModelListSourceIdentity,
  createProviderCatalogModelListSourceIdentity,
} from "~/services/modelCatalog/sourceIdentity"
import { MODEL_LIST_ACCOUNT_SOURCE_ROUTES } from "~/services/modelList/accountSources"
import { isValidProviderModelCatalogPricing } from "~/services/modelList/providerCatalogAdmission"
import {
  MODEL_PRICING_CACHE_TTL_MS,
  modelPricingCache,
} from "~/services/models/modelPricingCache"
import type { DisplaySiteData } from "~/types"

import { FAVORITE_MODEL_FILTERS } from "../catalog/favoritePricingContexts"
import { createAllAccountsSource } from "../catalog/modelManagementSources"
import type { useModelListData } from "../catalog/useModelListData"
import { useFilteredModels } from "../filtering/useFilteredModels"
import {
  getModelListSourceIdentityKey,
  type CalculatedModelItem,
} from "../presentation/modelListItems"

const allAccountsSource = createAllAccountsSource()
const noMetadata: ReturnType<
  typeof useModelListData
>["favoritePricing"]["modelMetadata"] = []

type Observation = AccountPricingContext & { refreshedAt: number }

/** Read only previously admitted, unexpired observations. Never run a loader on a miss. */
async function readCachedTarget({
  account,
  readiness,
}: AllAccountsModelLoadTarget): Promise<Observation | undefined> {
  if (readiness.route === MODEL_LIST_ACCOUNT_SOURCE_ROUTES.DirectPricing) {
    const entry = await modelPricingCache.getEntry(
      createModelPricingCacheKey(account),
    )
    if (entry && hasValidCatalogFacts(entry.pricing))
      return {
        account,
        pricing: entry.pricing,
        refreshedAt: entry.lastUpdated,
        sourceIdentity: createAccountModelListSourceIdentity(account.id),
      }
  }
  if (readiness.route === MODEL_LIST_ACCOUNT_SOURCE_ROUTES.ProviderCatalog) {
    const { source } = readiness.providerModelCatalog
    const entry = await modelPricingCache.getEntry(
      createProviderModelCatalogCacheKey(source.id),
      Math.min(source.cacheTtlMs, MODEL_PRICING_CACHE_TTL_MS),
    )
    if (
      entry &&
      isValidProviderModelCatalogPricing(entry.pricing, source.provider)
    )
      return {
        account,
        pricing: entry.pricing,
        refreshedAt: entry.lastUpdated,
        sourceIdentity: createProviderCatalogModelListSourceIdentity({
          sourceId: source.id,
          provider: source.provider,
          providerName: source.displayName,
        }),
      }
  }
}

/** Restrict cached rows to favorites and keep them out of the directory and its picker. */
export function useCachedFavoriteModels(
  enabled: boolean,
  accounts: DisplaySiteData[],
  ids: ReadonlySet<string>,
  identity: (id: string) => string,
  filters: ReturnType<typeof useModelListData>["favoritePricing"],
  live: CalculatedModelItem[],
) {
  const [cache, setCache] = useState<{
    accounts: DisplaySiteData[]
    rows: Observation[]
  }>()
  const active = enabled && ids.size > 0
  useEffect(() => {
    if (!active) {
      setCache(undefined)
      return
    }
    let current = true
    void Promise.all(
      createAllAccountsModelLoadTargets(accounts).map(readCachedTarget),
    ).then((results) => {
      if (current)
        setCache({ accounts, rows: results.filter((row) => row !== undefined) })
    })
    return () => {
      current = false
    }
  }, [active, accounts])
  const pricingContexts = useMemo(() => {
    if (!active || cache?.accounts !== accounts) return []
    const seen = new Set<string>()
    return cache.rows.flatMap((context) => {
      const key = context.sourceIdentity!.id
      if (seen.has(key)) return []
      seen.add(key)
      const data = context.pricing.data.filter(
        (row) =>
          typeof row.model_name === "string" &&
          ids.has(identity(row.model_name)),
      )
      return data.length
        ? [{ ...context, pricing: { ...context.pricing, data } }]
        : []
    })
  }, [accounts, active, cache, identity, ids])
  const { filteredModels } = useFilteredModels({
    ...FAVORITE_MODEL_FILTERS,
    ...filters,
    modelMetadata: active ? filters.modelMetadata : noMetadata,
    pricingContexts,
    pricingData: null,
    selectedSource: active ? allAccountsSource : null,
  })
  return useMemo(() => {
    if (!filteredModels.length) return live
    const sourceModel = (item: CalculatedModelItem) =>
      JSON.stringify([
        getModelListSourceIdentityKey(item),
        identity(item.model.model_name),
      ])
    const current = new Set(live.map(sourceModel))
    return [
      ...live,
      ...filteredModels.filter((item) => !current.has(sourceModel(item))),
    ]
  }, [filteredModels, live, identity])
}

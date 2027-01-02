import { useQueryClient } from "@tanstack/react-query"
import { useCallback, useMemo, useState } from "react"

import {
  loadAccountCatalogModelSource,
  type AccountPricingContext,
  type createAllAccountsModelLoadTargets,
  type loadAccountCatalogSource,
} from "~/services/modelCatalog/loader"
import { MODEL_LIST_ACCOUNT_SOURCE_ROUTES } from "~/services/modelList/accountSources"

import { pricingContextSourceId } from "./favoritePricingContexts"
import { createAllAccountsModelLoadTargetQueryKey } from "./modelDataQueryPolicy"
import type { UseModelDataReturn } from "./modelDataTypes"

type CatalogResult = Awaited<ReturnType<typeof loadAccountCatalogSource>>

/** Hold manual model observations separately from the full account query cache. */
export function useFavoriteRefreshes(
  loadTargets: ReturnType<typeof createAllAccountsModelLoadTargets>,
  queries: readonly { data: CatalogResult | undefined }[],
) {
  const queryClient = useQueryClient()
  const [favoriteRefreshes, setFavoriteRefreshes] = useState(
    () => new Map<string, UseModelDataReturn["refreshPricingContexts"]>(),
  )
  const refreshPricingContexts = useMemo(
    () => Array.from(favoriteRefreshes.values()).flat(),
    [favoriteRefreshes],
  )
  // Unsupported accounts still belong in the directory's diagnostics. Keep
  // the original query index when skipping them for a manual comparison.
  const refreshTargets = useMemo(
    () =>
      loadTargets.flatMap((target, index) =>
        target.availability.canLoadCatalog ? [{ target, index }] : [],
      ),
    [loadTargets],
  )

  const refreshModelPricingData = useCallback(
    async (modelId: string, identity: (modelId: string) => string) => {
      const outcomes = await Promise.all(
        refreshTargets.map(async ({ target, index }) => {
          const query = queries[index]
          const queryKey = createAllAccountsModelLoadTargetQueryKey(target)
          const previous =
            queryClient.getQueryData<CatalogResult>(queryKey) ?? query?.data
          const previousSourceIds = (previous?.contexts ?? [])
            .filter((context) =>
              context.pricing.data.some(
                (model) => identity(model.model_name) === identity(modelId),
              ),
            )
            .map((context) => context.sourceIdentity?.id ?? target.account.id)

          try {
            const refreshed = await loadAccountCatalogModelSource({
              account: target.account,
              modelId,
              identity,
            })
            if (
              !refreshed.contexts.length &&
              !refreshed.failedSourceIds?.length &&
              !refreshed.notFoundSourceIds?.length
            ) {
              throw new Error("Model-scoped pricing response was empty")
            }

            return {
              successfulContexts: refreshed.contexts,
              failedSourceIds: refreshed.failedSourceIds ?? [],
              notFoundSourceIds: refreshed.notFoundSourceIds ?? [],
              // Only a key inventory can drop individual sources. A successful
              // personalized load never attempted its public fallback.
              previousKeyIds:
                target.readiness.route ===
                MODEL_LIST_ACCOUNT_SOURCE_ROUTES.TokenScopedRuntimeCatalog
                  ? previousSourceIds
                  : [],
            }
          } catch {
            // A shared public catalog has no account ID on its recovered rows.
            const sourceId =
              target.readiness.route ===
                MODEL_LIST_ACCOUNT_SOURCE_ROUTES.ProviderCatalog &&
              !target.readiness.providerModelCatalog.personalized
                ? target.id
                : target.account.id
            return {
              successfulContexts: [],
              failedSourceIds:
                previousSourceIds.length > 0 ? previousSourceIds : [sourceId],
              notFoundSourceIds: [],
              previousKeyIds: [],
            }
          }
        }),
      )

      // Several accounts can fall back to the same public provider catalog.
      const bySource = new Map<string, AccountPricingContext>()
      for (const outcome of outcomes) {
        for (const context of outcome.successfulContexts) {
          bySource.set(pricingContextSourceId(context), context)
        }
      }
      const successfulContexts = Array.from(bySource.values())
      const refreshedAt = Date.now()
      setFavoriteRefreshes((previous) => {
        const next = new Map(previous)
        for (const savedId of next.keys()) {
          if (identity(savedId) === identity(modelId)) next.delete(savedId)
        }
        next.set(
          modelId,
          successfulContexts.map((context) => ({ ...context, refreshedAt })),
        )
        return next
      })
      const failedSourceIds = new Set(
        outcomes.flatMap((outcome) => outcome.failedSourceIds),
      )
      const notFoundSourceIds = new Set(
        outcomes.flatMap((outcome) => outcome.notFoundSourceIds),
      )
      // Two accounts may attempt the same public quote with different results.
      for (const id of bySource.keys()) failedSourceIds.delete(id)
      for (const id of bySource.keys()) notFoundSourceIds.delete(id)
      for (const outcome of outcomes) {
        const confirmedMissing = new Set(outcome.notFoundSourceIds)
        for (const sourceId of outcome.previousKeyIds) {
          if (!bySource.has(sourceId) && !confirmedMissing.has(sourceId))
            failedSourceIds.add(sourceId)
        }
      }

      return {
        refreshedAt,
        successfulSourceIds: Array.from(bySource.keys()),
        failedSourceIds: Array.from(failedSourceIds),
        notFoundSourceIds: Array.from(notFoundSourceIds),
        successfulContexts,
      }
    },
    [refreshTargets, queries, queryClient],
  )

  return {
    refreshPricingContexts,
    refreshModelPricingData: refreshTargets.length
      ? refreshModelPricingData
      : undefined,
  }
}

import { useCallback, useEffect, useRef, useState } from "react"

import type { UseModelDataReturn } from "~/features/ModelList/catalog/modelDataTypes"
import { MODEL_MANAGEMENT_SOURCE_KINDS } from "~/features/ModelList/catalog/modelManagementSources"
import {
  getModelListSourceIdentityKey,
  type CalculatedModelItem,
} from "~/features/ModelList/presentation/modelListItems"
import type { useModelListWorkbench } from "~/features/ModelList/useModelListWorkbench"
import {
  catalogQuote,
  groupWorkbenchModels,
  toWorkbenchSourceSnapshot,
} from "~/features/ModelList/workbench/workbenchPrice"
import { workbenchSourceKey } from "~/services/modelList/workbench"

/** Coordinate passive captures and confirmed refreshes without replacing a newer manual quote. */
export function useFavoriteSnapshots({
  workbench,
  favoriteRefreshModels,
  catalogTimes,
  refreshModelPricingData,
  isLoading,
  isOnline,
}: Pick<
  UseModelDataReturn,
  "catalogTimes" | "refreshModelPricingData" | "isLoading"
> & {
  workbench: ReturnType<typeof useModelListWorkbench>
  favoriteRefreshModels: CalculatedModelItem[]
  isOnline: boolean
}) {
  const {
    favorites,
    snapshotsById,
    identity,
    applyRefresh,
    saveSnapshot,
    sharedCatalogs,
    hasError,
  } = workbench
  const savedSnapshotSignatures = useRef(new Map<string, string>())
  const inFlightSnapshotSignatures = useRef(new Map<string, string>())
  const [pendingRefreshModelId, setPendingRefreshModelId] = useState<
    string | null
  >(null)
  const [completedRefresh, setCompletedRefresh] = useState<{
    modelId: string
    refreshedAt: number
    successfulSourceIds: Set<string>
    failedSourceIds: string[]
    notFoundSourceIds: string[]
  } | null>(null)

  useEffect(() => {
    if (pendingRefreshModelId || completedRefresh) return
    if (!isOnline || isLoading || hasError || favorites.length === 0) return

    // A manual row can still be repriced after leaving its account catalog.
    const modelsByIdentity = groupWorkbenchModels(
      favoriteRefreshModels.filter(
        (item) =>
          item.refreshedAt !== undefined ||
          catalogTimes?.has(getModelListSourceIdentityKey(item)),
      ),
      identity,
    )
    for (const favorite of favorites) {
      const matchingItems = modelsByIdentity.get(identity(favorite.id))
      if (!matchingItems) continue

      const sources = matchingItems.map((item) =>
        catalogQuote(item, catalogTimes),
      )
      const signature = JSON.stringify(sources)
      if (
        savedSnapshotSignatures.current.get(favorite.id) === signature ||
        inFlightSnapshotSignatures.current.get(favorite.id) === signature
      )
        continue
      inFlightSnapshotSignatures.current.set(favorite.id, signature)
      void saveSnapshot({ modelId: favorite.id, sources })
        .then((saved) => {
          if (
            saved &&
            inFlightSnapshotSignatures.current.get(favorite.id) === signature
          )
            savedSnapshotSignatures.current.set(favorite.id, signature)
        })
        .catch(() => undefined)
        .finally(() => {
          if (inFlightSnapshotSignatures.current.get(favorite.id) === signature)
            inFlightSnapshotSignatures.current.delete(favorite.id)
        })
    }
  }, [
    favoriteRefreshModels,
    catalogTimes,
    isOnline,
    identity,
    isLoading,
    hasError,
    favorites,
    pendingRefreshModelId,
    completedRefresh,
    saveSnapshot,
  ])

  const handleRefreshFavorite = useCallback(
    async (modelId: string) => {
      if (!refreshModelPricingData) return
      setPendingRefreshModelId(modelId)
      const outcome = await refreshModelPricingData(modelId, identity)
      if (
        !outcome.successfulSourceIds.length &&
        !outcome.failedSourceIds.length &&
        !outcome.notFoundSourceIds?.length
      ) {
        setPendingRefreshModelId(null)
        return
      }
      setCompletedRefresh({
        modelId,
        refreshedAt: outcome.refreshedAt ?? Date.now(),
        successfulSourceIds: new Set(outcome.successfulSourceIds),
        failedSourceIds: outcome.failedSourceIds,
        notFoundSourceIds: outcome.notFoundSourceIds ?? [],
      })
    },
    [identity, refreshModelPricingData],
  )

  useEffect(() => {
    if (!completedRefresh) return

    const favorite = favorites.find(
      (item) => item.id === completedRefresh.modelId,
    )
    if (!favorite) {
      setCompletedRefresh(null)
      setPendingRefreshModelId(null)
      return
    }

    const previous = snapshotsById.get(favorite.id)
    // The catalog also contains cached rows that did not participate in this refresh.
    const successfulSources = favoriteRefreshModels
      .filter(
        (item) =>
          item.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT &&
          completedRefresh.successfulSourceIds.has(
            getModelListSourceIdentityKey(item),
          ) &&
          identity(item.model.model_name) === identity(favorite.id),
      )
      .map(toWorkbenchSourceSnapshot)
    // A second account can observe the very same public quote successfully.
    const failed = new Set<string>()
    for (const id of completedRefresh.failedSourceIds) {
      failed.add(sharedCatalogs.get(id)?.id ?? id)
    }
    for (const id of completedRefresh.successfulSourceIds) {
      const catalog = sharedCatalogs.get(id)
      if (catalog) failed.delete(catalog.id)
    }
    // Expand only the failed source's groups. A plaza and its keys share an account.
    const failedSourceIds = Array.from(failed).flatMap((id) => {
      const matches = previous?.sources.filter(
        (source) => workbenchSourceKey(source) === id,
      )
      return matches?.length ? matches.map((source) => source.id) : [id]
    })
    const notFound = new Set<string>()
    for (const id of completedRefresh.notFoundSourceIds) {
      notFound.add(sharedCatalogs.get(id)?.id ?? id)
    }
    const notFoundSourceIds = Array.from(notFound).flatMap((id) => {
      const matches = previous?.sources.filter(
        (source) => workbenchSourceKey(source) === id,
      )
      return matches?.length ? matches.map((source) => source.id) : [id]
    })

    void applyRefresh(favorite.id, {
      capturedAt: completedRefresh.refreshedAt,
      successfulSources,
      failedSourceIds,
      notFoundSourceIds,
    }).finally(() => {
      setCompletedRefresh(null)
      setPendingRefreshModelId(null)
    })
  }, [
    applyRefresh,
    completedRefresh,
    favoriteRefreshModels,
    favorites,
    identity,
    snapshotsById,
    sharedCatalogs,
  ])

  return {
    isRefreshing: pendingRefreshModelId !== null,
    handleRefreshFavorite: refreshModelPricingData
      ? handleRefreshFavorite
      : undefined,
  }
}

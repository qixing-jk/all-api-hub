import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { sharedFavoriteCatalogs } from "~/features/ModelList/workbench/workbenchPrice"
import {
  modelListWorkbench,
  type FavoriteModelIndexEntry,
  type FavoriteModelSnapshot,
  type ModelListWorkbenchData,
  type WorkbenchRefreshResult,
} from "~/services/modelList/workbench"
import { resolveSharedCatalogs } from "~/services/modelList/workbenchQuotes"
import {
  createModelIdentityIndex,
  resolveComparableModelIdentity,
} from "~/services/models/modelMetadata/modelIdentityIndex"
import type { ModelMetadata } from "~/services/models/modelMetadata/types"
import type { DisplaySiteData } from "~/types"

const EMPTY_WORKBENCH: ModelListWorkbenchData = {
  favorites: [],
  snapshots: [],
}
const EMPTY_MODEL_METADATA: ModelMetadata[] = []

/** Reads local favorites immediately and keeps them current across extension contexts. */
export function useModelListWorkbench(
  metadata?: ModelMetadata[],
  accounts?: DisplaySiteData[],
) {
  const sharedCatalogs = useMemo(
    () => sharedFavoriteCatalogs(accounts),
    [accounts],
  )
  const [data, setData] = useState(EMPTY_WORKBENCH)
  const [hasError, setHasError] = useState(false)
  const dataRef = useRef(data)
  const requestId = useRef(0)
  const mounted = useRef(false)
  const identityIndex = useMemo(
    () => createModelIdentityIndex(metadata ?? EMPTY_MODEL_METADATA),
    [metadata],
  )
  const identity = useCallback(
    (modelId: string) =>
      resolveComparableModelIdentity(identityIndex, modelId).key,
    [identityIndex],
  )
  const withFavoriteNames = useCallback(
    (data: ModelListWorkbenchData) => ({
      ...data,
      favorites: data.favorites.map((favorite) => {
        if (favorite.name !== favorite.id) return favorite
        const metadataEntry = (metadata ?? EMPTY_MODEL_METADATA).find(
          (model) => identity(model.id) === identity(favorite.id),
        )
        return metadataEntry
          ? {
              ...favorite,
              name: metadataEntry.name,
              ...(metadataEntry.type ? { type: metadataEntry.type } : {}),
            }
          : favorite
      }),
    }),
    [identity, metadata],
  )

  const refresh = useCallback(async () => {
    const request = ++requestId.current
    try {
      const next = withFavoriteNames(await modelListWorkbench.read())
      if (!mounted.current || request !== requestId.current) return
      if (JSON.stringify(next) !== JSON.stringify(dataRef.current)) {
        dataRef.current = next
        setData(next)
      }
      setHasError(false)
    } catch {
      if (mounted.current && request === requestId.current) setHasError(true)
    }
  }, [withFavoriteNames])

  useEffect(() => {
    mounted.current = true
    const unsubscribe = modelListWorkbench.subscribe(() => void refresh())
    void refresh()
    return () => {
      mounted.current = false
      unsubscribe()
    }
  }, [refresh])

  const mutate = useCallback(
    async (update: () => Promise<ModelListWorkbenchData>): Promise<boolean> => {
      try {
        const next = withFavoriteNames(await update())
        dataRef.current = next
        setData(next)
        setHasError(false)
        return true
      } catch {
        setHasError(true)
        return false
      }
    },
    [withFavoriteNames],
  )
  const saveFavorite = useCallback(
    (favorite: FavoriteModelIndexEntry) =>
      mutate(() => modelListWorkbench.saveFavorite(favorite, identity)),
    [identity, mutate],
  )
  const removeFavorite = useCallback(
    (modelId: string) =>
      mutate(() => modelListWorkbench.removeFavorite(modelId, identity)),
    [identity, mutate],
  )
  const saveSnapshot = useCallback(
    (snapshot: FavoriteModelSnapshot) =>
      mutate(() =>
        modelListWorkbench.saveSnapshot({ ...snapshot, sharedCatalogs }),
      ),
    [mutate, sharedCatalogs],
  )
  const saveTestSummary = useCallback(
    (modelId: string, summary: string, capturedAt: number) =>
      mutate(() =>
        modelListWorkbench.saveTestSummary(modelId, summary, capturedAt),
      ),
    [mutate],
  )
  const applyRefresh = useCallback(
    (modelId: string, refresh: WorkbenchRefreshResult) =>
      mutate(() =>
        modelListWorkbench.applyRefresh(modelId, {
          ...refresh,
          sharedCatalogs,
        }),
      ),
    [mutate, sharedCatalogs],
  )

  const favoriteIds = useMemo(
    () => new Set(data.favorites.map((favorite) => identity(favorite.id))),
    [data.favorites, identity],
  )
  const snapshotsById = useMemo(
    () =>
      new Map(
        data.snapshots.map((snapshot) => [
          snapshot.modelId,
          resolveSharedCatalogs(snapshot, sharedCatalogs),
        ]),
      ),
    [data.snapshots, sharedCatalogs],
  )

  return {
    ...data,
    favoriteIds,
    identity,
    snapshotsById,
    sharedCatalogs,
    hasError,
    retry: refresh,
    saveFavorite,
    correctFavoriteId: (from: string, to: string) =>
      mutate(() => modelListWorkbench.correctFavoriteId(from, to, identity)),
    renameFavorite: (id: string, name: string) =>
      mutate(() => modelListWorkbench.renameFavorite(id, name)),
    addFavorites: (entries: FavoriteModelIndexEntry[]) =>
      mutate(() => modelListWorkbench.addFavorites(entries, identity)),
    removeFavorite,
    saveSnapshot,
    saveTestSummary,
    applyRefresh,
  }
}

/** Follows browser connectivity so cached model data stays read-only offline. */
export function useModelListOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    () => typeof navigator === "undefined" || navigator.onLine,
  )

  useEffect(() => {
    const updateStatus = () => setIsOnline(navigator.onLine)
    window.addEventListener("online", updateStatus)
    window.addEventListener("offline", updateStatus)
    return () => {
      window.removeEventListener("online", updateStatus)
      window.removeEventListener("offline", updateStatus)
    }
  }, [])

  return isOnline
}

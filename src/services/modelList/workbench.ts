import { Storage } from "@plasmohq/storage"

import {
  MODEL_LIST_PREFERENCES_STORAGE_KEY,
  MODEL_LIST_WORKBENCH_STORAGE_KEY,
  STORAGE_LOCKS,
} from "~/services/core/storageKeys"
import { withExtensionStorageWriteLock } from "~/services/core/storageWriteLock"
import {
  readFavoriteModelIds,
  subscribeFavoriteModelIds,
  withFavoriteIdReplacement,
  withFavoriteIdsUpdate,
} from "~/services/modelList/preferences"
import { onStorageChanged } from "~/utils/browser/storage"

import {
  mergeCatalogQuotes,
  mergeRefreshedQuotes,
  resolveSharedCatalogs,
  WORKBENCH_STALE_REASONS,
  type FavoriteModelSnapshot,
  type SharedCatalogs,
  type WorkbenchPrice,
  type WorkbenchRefreshResult,
  type WorkbenchScenario,
  type WorkbenchSourceSnapshot,
} from "./workbenchQuotes"

export {
  getLowestComparablePrice,
  matchesScenario,
  mergeCatalogQuotes,
  samePriceDomain,
  workbenchSourceKey,
  WORKBENCH_STALE_REASONS,
  type SharedCatalogs,
  type FavoriteModelSnapshot,
  type WorkbenchPrice,
  type WorkbenchRefreshResult,
  type WorkbenchSourceSnapshot,
} from "./workbenchQuotes"

export interface FavoriteModelIndexEntry {
  id: string
  name: string
  vendor?: string
  type?: string
}

export interface ModelListWorkbenchData {
  favorites: FavoriteModelIndexEntry[]
  snapshots: FavoriteModelSnapshot[]
}

const WORKBENCH_SCHEMA_VERSION = 1

interface WorkbenchStorage extends ModelListWorkbenchData {
  schemaVersion: typeof WORKBENCH_SCHEMA_VERSION
}

const storage = new Storage({ area: "local" })

/** Accepts only finite, currency-and-unit-qualified comparison values. */
function normalizePrice(value: unknown): WorkbenchPrice | undefined {
  if (!value || typeof value !== "object") return undefined
  const price = value as Partial<WorkbenchPrice>
  if (
    typeof price.amount !== "number" ||
    !Number.isFinite(price.amount) ||
    typeof price.currency !== "string" ||
    typeof price.unit !== "string"
  ) {
    return undefined
  }
  return {
    amount: price.amount,
    currency: price.currency,
    unit: price.unit,
    ...(typeof price.comparisonPriceDomain === "string"
      ? { comparisonPriceDomain: price.comparisonPriceDomain }
      : {}),
  }
}

/** Keep older snapshots readable without inferring the workload from their price. */
function normalizeScenario(value?: WorkbenchScenario) {
  return typeof value?.key === "string"
    ? {
        scenario: {
          key: value.key,
          ...(typeof value.at === "string" ? { at: value.at } : {}),
          ...(value.timeDependent === true ? { timeDependent: true } : {}),
        },
      }
    : {}
}

/** Validates and trims the offline-friendly favorite model index. */
function normalizeFavorite(
  value: unknown,
): FavoriteModelIndexEntry | undefined {
  if (!value || typeof value !== "object") return undefined
  const favorite = value as Partial<FavoriteModelIndexEntry>
  if (
    typeof favorite.id !== "string" ||
    !favorite.id.trim() ||
    typeof favorite.name !== "string" ||
    !favorite.name.trim()
  ) {
    return undefined
  }
  return {
    id: favorite.id.trim(),
    name: favorite.name.trim(),
    ...(typeof favorite.vendor === "string" && favorite.vendor.trim()
      ? { vendor: favorite.vendor.trim() }
      : {}),
    ...(typeof favorite.type === "string" && favorite.type.trim()
      ? { type: favorite.type.trim() }
      : {}),
  }
}

/** A stale reason is meaningful only for a retained quote with a known outcome. */
function normalizeSource(value: unknown): WorkbenchSourceSnapshot | undefined {
  if (!value || typeof value !== "object") return undefined
  const source = value as Partial<WorkbenchSourceSnapshot>
  if (typeof source.id !== "string" || typeof source.name !== "string")
    return undefined
  const price = normalizePrice(source.price)
  return {
    id: source.id,
    name: source.name,
    ...(typeof source.accountId === "string"
      ? { accountId: source.accountId }
      : {}),
    ...(typeof source.group === "string" ? { group: source.group } : {}),
    ...(price ? { price } : {}),
    ...(source.planRestricted === true ? { planRestricted: true } : {}),
    ...normalizeScenario(source.scenario),
    ...(typeof source.catalogUpdatedAt === "number" &&
    Number.isFinite(source.catalogUpdatedAt)
      ? { catalogUpdatedAt: source.catalogUpdatedAt }
      : {}),
    stale: source.stale === true,
    ...(source.stale === true &&
    (source.staleReason === WORKBENCH_STALE_REASONS.FAILED ||
      source.staleReason === WORKBENCH_STALE_REASONS.SKIPPED)
      ? { staleReason: source.staleReason }
      : {}),
    ...(typeof source.error === "string" ? { error: source.error } : {}),
  }
}

/** Validates persisted snapshots and discards malformed source records. */
function normalizeSnapshot(value: unknown): FavoriteModelSnapshot | undefined {
  if (!value || typeof value !== "object") return undefined
  const snapshot = value as Partial<FavoriteModelSnapshot>
  if (
    typeof snapshot.modelId !== "string" ||
    !snapshot.modelId.trim() ||
    (snapshot.capturedAt !== undefined &&
      (typeof snapshot.capturedAt !== "number" ||
        !Number.isFinite(snapshot.capturedAt))) ||
    !Array.isArray(snapshot.sources)
  ) {
    return undefined
  }
  const lowestPrice = normalizePrice(snapshot.lowestPrice)
  return {
    modelId: snapshot.modelId.trim(),
    ...(snapshot.capturedAt !== undefined
      ? { capturedAt: snapshot.capturedAt }
      : {}),
    ...(lowestPrice ? { lowestPrice } : {}),
    ...normalizeScenario(snapshot.scenario),
    sources: snapshot.sources.flatMap((value) => {
      const source = normalizeSource(value)
      return source ? [source] : []
    }),
    ...(typeof snapshot.testSummary === "string"
      ? { testSummary: snapshot.testSummary }
      : {}),
    ...(typeof snapshot.testCapturedAt === "number"
      ? { testCapturedAt: snapshot.testCapturedAt }
      : {}),
    ...(Array.isArray(snapshot.missingSourceIds)
      ? {
          missingSourceIds: snapshot.missingSourceIds.filter(
            (id) => typeof id === "string",
          ),
        }
      : {}),
    ...(typeof snapshot.notFoundAt === "number" &&
    Number.isFinite(snapshot.notFoundAt)
      ? { notFoundAt: snapshot.notFoundAt }
      : {}),
    ...(snapshot.notFoundSourceTimestamps &&
    typeof snapshot.notFoundSourceTimestamps === "object"
      ? {
          notFoundSourceTimestamps: Object.fromEntries(
            Object.entries(snapshot.notFoundSourceTimestamps).filter(
              ([key, time]) =>
                key.length > 0 &&
                typeof time === "number" &&
                Number.isFinite(time),
            ),
          ),
        }
      : {}),
    ...(typeof snapshot.refreshFailedAt === "number"
      ? { refreshFailedAt: snapshot.refreshFailedAt }
      : {}),
  }
}

/** Reads the versioned snapshot plus ids from the existing favorites contract. */
async function readStored(): Promise<WorkbenchStorage> {
  const value = await storage.get<Partial<WorkbenchStorage>>(
    MODEL_LIST_WORKBENCH_STORAGE_KEY,
  )
  if (
    value?.schemaVersion !== undefined &&
    value.schemaVersion !== WORKBENCH_SCHEMA_VERSION
  )
    throw new Error("Unsupported model-list workbench storage version")
  const savedFavorites = Array.isArray(value?.favorites)
    ? value.favorites.flatMap((favorite) => {
        const normalized = normalizeFavorite(favorite)
        return normalized ? [normalized] : []
      })
    : []
  const favoriteDetailsById = new Map(
    savedFavorites.map((favorite) => [favorite.id, favorite]),
  )
  const favoriteIds = await readFavoriteModelIds()
  return {
    schemaVersion: WORKBENCH_SCHEMA_VERSION,
    favorites: favoriteIds.map(
      (id) => favoriteDetailsById.get(id) ?? { id, name: id },
    ),
    snapshots: Array.isArray(value?.snapshots)
      ? value.snapshots.flatMap((snapshot) => {
          const normalized = normalizeSnapshot(snapshot)
          return normalized ? [normalized] : []
        })
      : [],
  }
}

/** Performs a locked read-modify-write and never writes after a failed read. */
function mutate(
  update: (
    current: WorkbenchStorage,
  ) => WorkbenchStorage | Promise<WorkbenchStorage>,
): Promise<WorkbenchStorage> {
  return withExtensionStorageWriteLock(
    STORAGE_LOCKS.MODEL_LIST_WORKBENCH,
    async () => {
      const current = await readStored()
      const next = await update(current)
      if (next === current) return current
      await storage.set(MODEL_LIST_WORKBENCH_STORAGE_KEY, next)
      return next
    },
  )
}

/** Commit preference IDs and their metadata in a single storage operation. */
function mutateFavorites(
  update: (
    ids: string[],
    current: WorkbenchStorage,
  ) => {
    favoriteModelIds: string[]
    details: Map<string, FavoriteModelIndexEntry>
  },
) {
  return withExtensionStorageWriteLock(STORAGE_LOCKS.MODEL_LIST_WORKBENCH, () =>
    withFavoriteIdsUpdate(
      (ids) => ids,
      async (preferences) => {
        const current = await readStored()
        const { favoriteModelIds, details } = update(
          preferences.favoriteModelIds,
          current,
        )
        const next = {
          ...current,
          favorites: [...new Set(favoriteModelIds.map((id) => id.trim()))].map(
            (id) => details.get(id) ?? { id, name: id },
          ),
        }
        await storage.setMany({
          [MODEL_LIST_PREFERENCES_STORAGE_KEY]: {
            ...preferences,
            favoriteModelIds,
          },
          [MODEL_LIST_WORKBENCH_STORAGE_KEY]: next,
        })
        return next
      },
    ),
  )
}

/** Replaces one model snapshot while retaining every other favorite model. */
function replaceSnapshot(
  snapshots: FavoriteModelSnapshot[],
  next: FavoriteModelSnapshot,
) {
  return [
    ...snapshots.filter((snapshot) => snapshot.modelId !== next.modelId),
    next,
  ]
}

export const modelListWorkbench = {
  async read(): Promise<ModelListWorkbenchData> {
    const { favorites, snapshots } = await readStored()
    return { favorites, snapshots }
  },

  async saveFavorite(
    entry: FavoriteModelIndexEntry,
    identity: (id: string) => string = (id) => id,
  ): Promise<ModelListWorkbenchData> {
    const favorite = normalizeFavorite(entry)
    if (!favorite) return this.read()
    return mutateFavorites((ids, current) => {
      const savedId =
        current.favorites.find(
          (item) => identity(item.id) === identity(favorite.id),
        )?.id ?? favorite.id
      const favoriteModelIds = [
        ...ids.filter((id) => identity(id) !== identity(savedId)),
        savedId,
      ]
      const details = new Map(current.favorites.map((item) => [item.id, item]))
      details.set(savedId, { ...favorite, id: savedId })
      return { favoriteModelIds, details }
    })
  },

  /** Add a selection without renaming favorites already saved in another view. */
  async addFavorites(
    entries: FavoriteModelIndexEntry[],
    identity: (id: string) => string,
  ) {
    const incoming = new Map<string, FavoriteModelIndexEntry>()
    for (const entry of entries) {
      const favorite = normalizeFavorite(entry)
      if (favorite) incoming.set(favorite.id, favorite)
    }
    return mutateFavorites((ids, current) => {
      const existing = new Set(ids.map((id) => identity(id.trim())))
      const favoriteModelIds = [...ids]
      const details = new Map(current.favorites.map((item) => [item.id, item]))
      for (const [id, favorite] of incoming) {
        const key = identity(id)
        if (existing.has(key)) continue
        existing.add(key)
        favoriteModelIds.push(id)
        details.set(id, favorite)
      }
      return { favoriteModelIds, details }
    })
  },

  /** Keep labels and order, but never transfer quotes or tests to another request ID. */
  correctFavoriteId(
    from: string,
    input: string,
    identity: (id: string) => string,
  ) {
    const id = input.trim()
    return withExtensionStorageWriteLock(
      STORAGE_LOCKS.MODEL_LIST_WORKBENCH,
      () =>
        withFavoriteIdReplacement(from, id, identity, async (preferences) => {
          const current = await readStored()
          const favorites = current.favorites.map((item) =>
            item.id === from
              ? { ...item, id, name: item.name === from ? id : item.name }
              : item,
          )
          const next = { ...current, favorites }
          await storage.setMany({
            [MODEL_LIST_PREFERENCES_STORAGE_KEY]: preferences,
            [MODEL_LIST_WORKBENCH_STORAGE_KEY]: next,
          })
          return next
        }),
    )
  },

  /** A label edit must not re-add or reorder a favorite in preferences. */
  renameFavorite(id: string, name: string) {
    return mutate((current) => ({
      ...current,
      favorites: current.favorites.map((item) =>
        item.id === id ? { ...item, name: name.trim() || id } : item,
      ),
    }))
  },

  async removeFavorite(
    modelId: string,
    identity: (id: string) => string = (id) => id,
  ): Promise<ModelListWorkbenchData> {
    const id = modelId.trim()
    return mutateFavorites((ids, current) => ({
      favoriteModelIds: ids.filter(
        (savedId) => identity(savedId.trim()) !== identity(id),
      ),
      details: new Map(
        current.favorites.map((favorite) => [favorite.id.trim(), favorite]),
      ),
    }))
  },

  saveSnapshot(
    snapshot: FavoriteModelSnapshot & { sharedCatalogs?: SharedCatalogs },
  ): Promise<ModelListWorkbenchData> {
    const normalized = normalizeSnapshot(snapshot)
    if (!normalized) return this.read()
    return mutate((current) => {
      const previous = current.snapshots.find(
        (item) => item.modelId === normalized.modelId,
      )
      const next = mergeCatalogQuotes(
        previous && resolveSharedCatalogs(previous, snapshot.sharedCatalogs),
        normalized,
      )
      if (next === previous) return current
      if (
        previous &&
        JSON.stringify(previous.sources) === JSON.stringify(next.sources) &&
        JSON.stringify(previous.lowestPrice) ===
          JSON.stringify(next.lowestPrice) &&
        JSON.stringify(previous.scenario) === JSON.stringify(next.scenario) &&
        previous.capturedAt === next.capturedAt &&
        previous.refreshFailedAt === next.refreshFailedAt &&
        previous.notFoundAt === next.notFoundAt &&
        JSON.stringify(previous.notFoundSourceTimestamps) ===
          JSON.stringify(next.notFoundSourceTimestamps)
      )
        return current
      return {
        ...current,
        snapshots: replaceSnapshot(current.snapshots, next),
      }
    })
  },

  saveTestSummary(
    modelId: string,
    testSummary: string,
    testCapturedAt: number,
  ): Promise<ModelListWorkbenchData> {
    const summary = testSummary.trim()
    if (!modelId.trim() || !summary || !Number.isFinite(testCapturedAt))
      return this.read()

    return mutate((current) => {
      const previous = current.snapshots.find(
        (snapshot) => snapshot.modelId === modelId,
      )
      const next: FavoriteModelSnapshot = {
        ...(previous ?? { modelId, sources: [] }),
        testSummary: summary,
        testCapturedAt,
      }
      return {
        ...current,
        snapshots: replaceSnapshot(current.snapshots, next),
      }
    })
  },

  applyRefresh(
    modelId: string,
    refresh: WorkbenchRefreshResult & { sharedCatalogs?: SharedCatalogs },
  ): Promise<ModelListWorkbenchData> {
    return mutate((current) => {
      const previous = current.snapshots.find(
        (snapshot) => snapshot.modelId === modelId,
      ) ?? { modelId, sources: [] }
      const next = mergeRefreshedQuotes(
        resolveSharedCatalogs(previous, refresh.sharedCatalogs),
        refresh,
      )
      return {
        ...current,
        snapshots: replaceSnapshot(current.snapshots, next),
      }
    })
  },

  subscribe(callback: () => void) {
    const unsubscribeWorkbench = onStorageChanged((changes, area) => {
      if (area === "local" && changes[MODEL_LIST_WORKBENCH_STORAGE_KEY])
        callback()
    })
    const unsubscribeFavorites = subscribeFavoriteModelIds(callback)
    return () => {
      unsubscribeWorkbench()
      unsubscribeFavorites()
    }
  },
}

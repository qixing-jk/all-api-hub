import { Storage } from "@plasmohq/storage"

import {
  MODEL_LIST_PREFERENCES_STORAGE_KEY,
  STORAGE_LOCKS,
} from "~/services/core/storageKeys"
import { withExtensionStorageWriteLock } from "~/services/core/storageWriteLock"
import { onStorageChanged } from "~/utils/browser/storage"

/** Keep raw saved IDs for writes. The read path also trims and deduplicates. */
function validFavoriteIds(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((id): id is string => typeof id === "string" && !!id.trim())
    : []
}

/** Reads local model-list presentation preferences; storage errors are preserved. */
export async function readFavoriteModelIds(): Promise<string[]> {
  const storage = new Storage({ area: "local" })
  const raw = await storage.get<{ favoriteModelIds?: unknown }>(
    MODEL_LIST_PREFERENCES_STORAGE_KEY,
  )
  return [
    ...new Set(validFavoriteIds(raw?.favoriteModelIds).map((id) => id.trim())),
  ]
}

/** Persists request ids using the existing model-list favorite contract. */
export async function setFavoriteModelId(
  modelId: string,
  favorite: boolean,
  identity: (id: string) => string = (id) => id,
): Promise<void> {
  const id = modelId.trim()
  if (!id) return
  await updateFavoriteIds((current) => {
    const others = current.filter((saved) => identity(saved) !== identity(id))
    return favorite ? [...others, id] : others
  })
}

/** Append only new identities and return the IDs inserted by this operation. */
export async function appendFavoriteIds(
  ids: string[],
  identity: (id: string) => string,
) {
  const added = new Set<string>()
  await updateFavoriteIds((current) => {
    const existing = new Set(current.map((id) => identity(id.trim())))
    for (const id of ids) {
      const key = identity(id)
      if (existing.has(key)) continue
      existing.add(key)
      added.add(id)
    }
    return [...current, ...added]
  })
  return added
}

/**
 * Prepare the replacement under the same preferences lock as every other ID write.
 * The workbench commits both records together so observers never see a half-renamed item.
 */
export function withFavoriteIdReplacement<T>(
  from: string,
  to: string,
  identity: (id: string) => string,
  commit: (preferences: Record<string, unknown>) => Promise<T>,
) {
  return withUpdatedFavoriteIds((current) => {
    if (
      !to ||
      !current.some((id) => id.trim() === from) ||
      current.some(
        (id) => id.trim() !== from && identity(id.trim()) === identity(to),
      )
    )
      throw new Error("Favorite changed or already exists")
    return current.map((id) => (id.trim() === from ? to : id))
  }, commit)
}

/** All changes retain unrelated presentation preferences under the same lock. */
async function updateFavoriteIds(update: (ids: string[]) => string[]) {
  const storage = new Storage({ area: "local" })
  await withUpdatedFavoriteIds(update, (next) =>
    storage.set(MODEL_LIST_PREFERENCES_STORAGE_KEY, next),
  )
}

/** Hold the lock through the caller's single or combined write. */
function withUpdatedFavoriteIds<T>(
  update: (ids: string[]) => string[],
  commit: (preferences: Record<string, unknown>) => Promise<T>,
) {
  const storage = new Storage({ area: "local" })
  return withExtensionStorageWriteLock(
    STORAGE_LOCKS.MODEL_LIST_PREFERENCES,
    async () => {
      const raw = await storage.get<Record<string, unknown>>(
        MODEL_LIST_PREFERENCES_STORAGE_KEY,
      )
      const preferences =
        raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}
      const next = {
        ...preferences,
        favoriteModelIds: update(
          validFavoriteIds(preferences.favoriteModelIds),
        ),
      }
      return commit(next)
    },
  )
}

/** Listens for favorites changed by another extension context. */
export function subscribeFavoriteModelIds(callback: () => void) {
  return onStorageChanged((changes, area) => {
    if (area === "local" && changes[MODEL_LIST_PREFERENCES_STORAGE_KEY])
      callback()
  })
}

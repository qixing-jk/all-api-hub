import type { Locator, Worker } from "@playwright/test"

import {
  MODEL_LIST_PREFERENCES_STORAGE_KEY,
  MODEL_LIST_WORKBENCH_STORAGE_KEY,
  STORAGE_LOCKS,
} from "~/services/core/storageKeys"
import type {
  FavoriteModelIndexEntry,
  FavoriteModelSnapshot,
  WorkbenchSourceSnapshot,
} from "~/services/modelList/workbench"
import { setPlasmoStorageValue } from "~~/e2e/utils/extensionState"

/** Earlier snapshots can omit the stale flag. Preserve that input on disk. */
type SavedSource = Omit<WorkbenchSourceSnapshot, "stale"> & { stale?: boolean }

export async function seedFavorites(
  worker: Worker,
  data: {
    favorites: FavoriteModelIndexEntry[]
    snapshots: (Omit<FavoriteModelSnapshot, "sources"> & {
      sources: SavedSource[]
    })[]
  },
) {
  await setPlasmoStorageValue(
    worker,
    MODEL_LIST_PREFERENCES_STORAGE_KEY,
    { favoriteModelIds: data.favorites.map(({ id }) => id) },
    { lock: STORAGE_LOCKS.MODEL_LIST_PREFERENCES },
  )
  await setPlasmoStorageValue(
    worker,
    MODEL_LIST_WORKBENCH_STORAGE_KEY,
    { schemaVersion: 1, ...data },
    { lock: STORAGE_LOCKS.MODEL_LIST_WORKBENCH },
  )
}

/** Reveal the in-place catalog only in workflows that actually choose a source. */
export async function openFavoriteSources(workbench: Locator) {
  await workbench.getByRole("button", { name: /^More$|^更多$/ }).click()
  await workbench
    .page()
    .getByRole("menuitem", { name: /View by source|按指定来源查看/ })
    .click()
}

/** Hide the source controls again so callers can verify the on-demand entry point. */
export async function closeFavoriteSources(workbench: Locator) {
  await workbench.getByRole("button", { name: /^Close$|^关闭$/ }).click()
}

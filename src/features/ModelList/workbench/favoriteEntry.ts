import type { FavoriteModelIndexEntry } from "~/services/modelList/workbench"
import type { ResolvedModelVendor } from "~/services/models/modelMetadata/types"

import {
  modelDisplayName,
  type CalculatedModelItem,
} from "../presentation/modelListItems"

/** Only a resolved vendor has a display label suitable for a favorite. */
export function hasFavoriteVendor(vendor?: ResolvedModelVendor) {
  return vendor?.state === "resolved"
}

/** Preserve the request ID even when a catalog presents a display alias. */
export function favoriteFromModel(
  item: CalculatedModelItem,
): FavoriteModelIndexEntry {
  return {
    id: item.model.model_name,
    name: modelDisplayName(item.model),
    ...(hasFavoriteVendor(item.resolvedVendor)
      ? { vendor: item.resolvedVendor.label }
      : {}),
    ...(item.modelMetadata?.type ? { type: item.modelMetadata.type } : {}),
  }
}

/** Search saved names, vendors and the IDs users copy from a provider. */
export function matchesFavorite(entry: FavoriteModelIndexEntry, query: string) {
  const term = query.trim().toLowerCase()
  return [entry.id, entry.name, entry.vendor].some((value) =>
    value?.toLowerCase().includes(term),
  )
}

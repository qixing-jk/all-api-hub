import { useEffect, useMemo, useState } from "react"

import type { ModelMetadata } from "~/services/models/modelMetadata/types"

import {
  mergeFavoritePricingContexts,
  pricingContextSourceId,
} from "./favoritePricingContexts"
import type { UseModelDataReturn } from "./modelDataTypes"

/** Keep newer catalog observations authoritative across source changes. */
export function useFavoritePricingContexts(
  modelData: Pick<
    UseModelDataReturn,
    "pricingContexts" | "catalogTimes" | "refreshPricingContexts"
  >,
  modelMetadata: ModelMetadata[],
) {
  // Switching catalogs removes the previous source from catalogTimes.
  // Remember only observations that retired manual rows in this view.
  const [supersededAt, setSupersededAt] = useState(
    () => new Map<string, number>(),
  )
  useEffect(() => {
    let next: Map<string, number> | undefined
    for (const context of modelData.refreshPricingContexts) {
      const key = pricingContextSourceId(context)
      const time = modelData.catalogTimes?.get(key)
      if (
        time &&
        time > context.refreshedAt &&
        time > (supersededAt.get(key) ?? 0)
      ) {
        next ??= new Map(supersededAt)
        next.set(key, time)
      }
    }
    if (next) setSupersededAt(next)
  }, [modelData.refreshPricingContexts, modelData.catalogTimes, supersededAt])
  return useMemo(() => {
    const currentRefreshes = modelData.refreshPricingContexts.filter(
      (context) => {
        const key = pricingContextSourceId(context)
        const observedAt = Math.max(
          modelData.catalogTimes?.get(key) ?? 0,
          supersededAt.get(key) ?? 0,
        )
        return !observedAt || observedAt <= context.refreshedAt
      },
    )
    return mergeFavoritePricingContexts(
      modelData.pricingContexts,
      currentRefreshes,
      modelMetadata,
    )
  }, [
    modelData.pricingContexts,
    modelData.refreshPricingContexts,
    modelData.catalogTimes,
    supersededAt,
    modelMetadata,
  ])
}

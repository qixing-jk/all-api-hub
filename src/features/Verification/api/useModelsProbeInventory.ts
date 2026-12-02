import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

import { MODEL_VENDOR_EVIDENCE_KINDS } from "~/services/models/modelDescriptor"
import { modelMetadataService } from "~/services/models/modelMetadata"
import {
  aggregateModelVendors,
  resolveModelVendorCandidate,
} from "~/services/models/modelVendor"
import {
  MODEL_TEST_MODALITIES,
  resolveModelTestModality,
  type ModelTestModality,
} from "~/services/verification/aiApiVerification/modelModality"
import type { DiscoveredVerificationModel } from "~/services/verification/aiApiVerification/modelsProbeOutput"

export const MODELS_PER_PAGE = 50
const FIRST_GROUP_PREVIEW = 5

export const GROUPING_OPTIONS = ["modality", "vendor", "source"] as const

const MODALITIES: ModelTestModality[] = [
  MODEL_TEST_MODALITIES.Text,
  MODEL_TEST_MODALITIES.Image,
  MODEL_TEST_MODALITIES.Embedding,
  MODEL_TEST_MODALITIES.Rerank,
  MODEL_TEST_MODALITIES.Video,
  MODEL_TEST_MODALITIES.Decision,
]

export const MODALITY_COLOR_VARS: Record<ModelTestModality, string> = {
  text: "--chart-1",
  image: "--chart-2",
  embedding: "--chart-3",
  video: "--chart-4",
  rerank: "--chart-5",
  decision: "--neutral-indicator",
}

type Grouping = (typeof GROUPING_OPTIONS)[number]
type GroupViews = Record<string, { open: boolean; limit: number }>

/** Derives searchable, grouped model inventory data for the results panel. */
export function useModelsProbeInventory({
  models,
  query,
  rawQuery,
  modality,
  grouping,
  groupViews,
}: {
  models: DiscoveredVerificationModel[]
  query: string
  rawQuery: string
  modality: ModelTestModality | "all"
  grouping: Grouping
  groupViews: GroupViews
}) {
  const { t } = useTranslation("aiApiVerification")
  const [, refreshInventory] = useState(0)
  useEffect(() => {
    let active = true
    void modelMetadataService.initialize().then(() => {
      if (active) refreshInventory((revision) => revision + 1)
    })
    return () => {
      active = false
    }
  }, [])
  const enriched = (() => {
    const candidates = models.map((model) => {
      const identity = modelMetadataService.resolveModelIdentity(model.id)
      const metadata =
        identity.state === "resolved" ? identity.metadata : undefined
      const resolvedModality = resolveModelTestModality({
        modelId: model.id,
        modalities: metadata?.modalities,
        presentationKind: metadata?.type,
        supportedEndpointTypes: model.supportedMethods,
      })
      return {
        model,
        metadata,
        modality: resolvedModality,
        vendorCandidate: resolveModelVendorCandidate(
          {
            id: model.id,
            ...(model.ownedBy
              ? {
                  vendorEvidence: {
                    kind: MODEL_VENDOR_EVIDENCE_KINDS.RoutingProvider,
                    name: model.ownedBy,
                  },
                }
              : {}),
          },
          identity,
        ),
        vendor:
          model.ownedBy || metadata?.provider_id || t("modelsResult.other"),
      }
    })
    const { resolved } = aggregateModelVendors(
      candidates.map(({ vendorCandidate }) => vendorCandidate),
    )
    return candidates.map((entry, index) => {
      const resolvedVendor = resolved[index] ?? { state: "unknown" as const }
      return {
        ...entry,
        resolvedVendor,
        vendor:
          resolvedVendor.state === "resolved"
            ? resolvedVendor.label
            : entry.vendor,
      }
    })
  })()

  const deferredQuery = query.trim().toLocaleLowerCase()
  const filtered = enriched.filter(
    ({ model, modality: itemModality, vendor }) => {
      const matchesQuery =
        !deferredQuery ||
        [model.id, model.displayName, model.ownedBy, vendor].some((value) =>
          value?.toLocaleLowerCase().includes(deferredQuery),
        )
      return matchesQuery && (modality === "all" || modality === itemModality)
    },
  )
  const grouped = (() => {
    if (grouping === "source")
      return [{ label: t("modelsResult.sourceOrder"), entries: filtered }]
    const groups = new Map<string, typeof filtered>()
    for (const entry of filtered) {
      const key = grouping === "modality" ? entry.modality : entry.vendor
      const entries = groups.get(key)
      if (entries) entries.push(entry)
      else groups.set(key, [entry])
    }
    return [...groups.entries()]
      .sort((left, right) => {
        const leftOther = left[0] === t("modelsResult.other")
        const rightOther = right[0] === t("modelsResult.other")
        return leftOther !== rightOther
          ? leftOther
            ? 1
            : -1
          : right[1].length - left[1].length
      })
      .map(([label, entries]) => ({ label, entries }))
  })()
  const isFiltering = Boolean(rawQuery.trim()) || modality !== "all"
  const groupHasHeading = grouping !== "source" && grouped.length > 1
  const visibleGroups = grouped.map((group, index) => {
    const view = groupViews[group.label]
    return {
      ...group,
      open:
        !groupHasHeading ||
        (view?.open ??
          (isFiltering || enriched.length <= MODELS_PER_PAGE || index === 0)),
      limit:
        view?.limit ??
        (groupHasHeading &&
        !isFiltering &&
        enriched.length > MODELS_PER_PAGE &&
        index === 0
          ? FIRST_GROUP_PREVIEW
          : MODELS_PER_PAGE),
    }
  })
  const visibleEntries = visibleGroups.flatMap(({ open, entries, limit }) =>
    open ? entries.slice(0, limit) : [],
  )
  const counts = MODALITIES.map((value) => ({
    value,
    count: enriched.filter((entry) => entry.modality === value).length,
  })).filter(({ count }) => count > 0)

  return {
    enriched,
    filtered,
    visibleGroups,
    visibleEntries,
    counts,
    isFiltering,
    groupHasHeading,
  }
}

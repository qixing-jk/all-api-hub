import { useEffect, useMemo, useState } from "react"

import { isAccountSiteType, type SiteType } from "~/constants/siteType"
import { getModelItemKey } from "~/features/ModelList/presentation/modelListItems"
import {
  resolveModelListAccountSourceReadiness,
  MODEL_LIST_ACCOUNT_SOURCE_ROUTES as routes,
} from "~/services/modelList/accountSources/readiness"

import { modelCardChecks } from "./modelCardChecks"
import {
  loadModelCardSample,
  type LoadedModelCardSample,
} from "./modelCardLoaders"
import {
  mixedSamples,
  MODEL_CARD_SCENARIO_IDS,
  modelCardFixtures,
  modelCardPresets,
  modelCardShapes,
  type ModelCardSample,
} from "./modelCardScenarios"

const sourceLabels = {
  [routes.DirectPricing]: "Direct",
  [routes.ProviderCatalog]: "Catalog",
  [routes.TokenScopedRuntimeCatalog]: "Runtime key",
  [routes.Unsupported]: "No cards",
} as const

/** Use the account resolver for source counts, including unsupported types. */
function siteEntry(site: SiteType) {
  const account = isAccountSiteType(site)
  const source = account
    ? resolveModelListAccountSourceReadiness({ siteType: site }).route
    : routes.Unsupported
  const reason = !account
    ? "Management only"
    : source === routes.Unsupported
      ? "No account model source"
      : undefined
  const samples = mixedSamples.filter(
    (id) => modelCardFixtures[id].site === site,
  )
  return { site, source: sourceLabels[source], reason, samples }
}

export const shapes = Object.entries(modelCardShapes)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([id, { label, sites }]) => ({
    id,
    label,
    sites: sites.map(siteEntry),
  }))
export const directory = shapes.flatMap((shape) => shape.sites)
export const ALL_SOURCES = "All"
export const sources = [ALL_SOURCES, ...Object.values(sourceLabels)] as const
type Source = (typeof sources)[number]

export const CARD_SCOPE_KINDS = {
  SAMPLES: "samples",
  SITE: "site",
  SHAPE: "shape",
  SOURCE: "source",
} as const

export type CardScope =
  | {
      kind: typeof CARD_SCOPE_KINDS.SAMPLES
      samples: readonly ModelCardSample[]
    }
  | { kind: typeof CARD_SCOPE_KINDS.SITE; value: SiteType; source: Source }
  | { kind: typeof CARD_SCOPE_KINDS.SHAPE; value: string; source: Source }
  | { kind: typeof CARD_SCOPE_KINDS.SOURCE; source: Source }

/** Match protocol labels and developer terminology independently of the model ID. */
function matchesSample(
  sample: LoadedModelCardSample,
  status: string,
  query: string,
) {
  const check = modelCardChecks[sample.id]
  return [
    sample.id,
    check.action,
    sample.title,
    sample.variant,
    sample.scope,
    status,
    check.keywords,
    check.expect,
  ]
    .join(" ")
    .toLowerCase()
    .includes(query)
}

/** Parse each protocol packet once per visit. Searching uses actual model IDs. */
export function useSamples() {
  const [responses, setResponses] = useState(() =>
    mixedSamples.map((id) => loadModelCardSample(id)),
  )
  useEffect(() => {
    if (responses.some((result) => result instanceof Promise))
      void Promise.all(responses).then(setResponses)
  }, [responses])
  return useMemo(() => {
    const packets = new Map<ModelCardSample, LoadedModelCardSample>()
    const counts = new Map<SiteType, number>()
    for (const result of responses) {
      if (result instanceof Promise) continue
      packets.set(result.id, result)
      counts.set(
        result.site,
        (counts.get(result.site) ?? 0) + result.items.length,
      )
    }
    return { packets, counts }
  }, [responses])
}

/** Include unsupported sites in the complete directory and the edge-case preset. */
function matchesScope(
  entry: (typeof directory)[number],
  id: string,
  scope: CardScope,
) {
  if (
    scope.kind !== CARD_SCOPE_KINDS.SAMPLES &&
    scope.source !== ALL_SOURCES &&
    entry.source !== scope.source
  )
    return false
  switch (scope.kind) {
    case CARD_SCOPE_KINDS.SITE:
      return entry.site === scope.value
    case CARD_SCOPE_KINDS.SHAPE:
      return id === scope.value
    case CARD_SCOPE_KINDS.SOURCE:
      return true
    case CARD_SCOPE_KINDS.SAMPLES:
      return (
        scope.samples === mixedSamples ||
        (entry.reason &&
          modelCardPresets.some(
            (preset) =>
              preset.id === MODEL_CARD_SCENARIO_IDS.BOUNDARIES &&
              preset.samples === scope.samples,
          )) ||
        entry.samples.some((sample) => scope.samples.includes(sample))
      )
  }
}

/** Match one packet by its scenario or narrow it to the matching model names. */
function matchingCards(result: LoadedModelCardSample, query: string) {
  const status = result.failed
    ? `Parse failed (${result.id})`
    : result.items.length === 0
      ? "Expected empty catalog"
      : ""
  const match = !query || matchesSample(result, status, query)
  const items = match
    ? result.items
    : result.items.filter(
        ({ model }) =>
          model.model_name.toLowerCase().includes(query) ||
          model.display_name?.toLowerCase().includes(query),
      )
  if (!items.length && !match) return []
  const cards = items.map((raw) => ({
    raw,
    key: result.id + ":" + getModelItemKey(raw),
  }))
  return [{ ...result, status, cards }]
}

/** Search spans all shapes. Clearing it restores the previous directory scope. */
export function selectSamples(
  packets: Map<ModelCardSample, LoadedModelCardSample>,
  scope: CardScope,
  query: string,
) {
  const sections = shapes
    .map(({ id, label, sites }) => {
      const entries = sites.filter(
        (entry) => query || matchesScope(entry, id, scope),
      )
      const expected = entries.flatMap((entry) => {
        const all =
          !query ||
          [entry.site, entry.source, entry.reason, label]
            .join(" ")
            .toLowerCase()
            .includes(query)
        const ids =
          scope.kind === CARD_SCOPE_KINDS.SAMPLES && !query
            ? scope.samples.filter((sample) => entry.samples.includes(sample))
            : entry.samples
        const results = ids.flatMap((sample) => {
          const result = packets.get(sample)
          return result ? matchingCards(result, all ? "" : query) : []
        })
        return all || results.length ? [{ ...entry, results }] : []
      })
      return {
        id,
        label,
        expected,
        results: expected.flatMap((entry) => entry.results),
      }
    })
    .filter((section) => section.expected.length)
  const expected = sections.flatMap((section) => section.expected)
  const results = sections.flatMap((section) => section.results)
  const keys = results.flatMap((result) => result.cards.map((card) => card.key))
  const failed = results.filter((result) => result.failed).length
  const covered = new Set(
    results
      .filter((result) => result.cards.length)
      .map((result) => result.site),
  ).size
  const missing = expected.filter(
    (entry) => !entry.reason && !entry.samples.length,
  ).length
  const skipped = expected.filter((entry) => entry.reason).length
  const loading = query
    ? packets.size < mixedSamples.length
    : expected.some((entry) =>
        entry.samples.some(
          (id) =>
            (scope.kind !== CARD_SCOPE_KINDS.SAMPLES ||
              scope.samples.includes(id)) &&
            !packets.has(id),
        ),
      )
  return {
    sections,
    keys,
    failed,
    covered,
    missing,
    skipped,
    applicable: expected.length - skipped,
    total: results.length,
    loading,
  }
}

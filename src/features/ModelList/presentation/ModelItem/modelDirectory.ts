import {
  MODEL_OFFER_DETAIL_KINDS as DETAIL,
  readOfferDetails,
  PUBLISHED_MODEL_OFFER_SCOPE_KINDS as SCOPE,
  type PublishedModelOffer,
} from "~/services/modelList/pricingModel"

import { formatDuration, formatPercent } from "./modelFactFormatting"
import type { LedgerRow } from "./ModelRouteLedger"

export const DIRECTORY_ESCAPE = "Escape"
export const QUICK_SWITCH_LIMIT = 4
export const DIRECTORY_INLINE = { LIST: "list", SEARCH: "search" } as const

export type DirectoryMode = {
  inline: (typeof DIRECTORY_INLINE)[keyof typeof DIRECTORY_INLINE] | null
  panel: boolean
}

/** Use the same published metrics for priced rows and off-screen coverage. */
function routeMetrics(raw: PublishedModelOffer["scope"]["details"]) {
  const details = readOfferDetails(raw)
  return {
    details,
    ttft: details.find((detail) => detail.kind === DETAIL.MEDIAN_TTFT),
    hit: details.find((detail) => detail.kind === DETAIL.CACHE_HIT_RATE),
  }
}

/** Keep absence separate from a published zero. No inference from prices or verification. */
export function directoryRow(route: LedgerRow, language: string) {
  const { ttft, hit, details } = routeMetrics(route.scope.details)
  return {
    ...route,
    latency: ttft && formatDuration(ttft.milliseconds, language),
    hit: hit && formatPercent(hit.percent, language),
    hitDetails: hit,
    otherDetails: details.filter(
      ({ kind }) =>
        kind !== DETAIL.MEDIAN_TTFT && kind !== DETAIL.CACHE_HIT_RATE,
    ),
  }
}

export type DirectoryRow = ReturnType<typeof directoryRow>

/** Keep a late selection visible without displacing the leading three choices. */
export function quickSwitchPreview<T>(rows: T[], selected?: T) {
  const preview = rows.slice(0, QUICK_SWITCH_LIMIT)
  if (selected && !preview.includes(selected))
    preview[QUICK_SWITCH_LIMIT - 1] = selected
  return preview
}

/** Size the shared quote slot with at most one extra row, even for large catalogs. */
export function directoryPriceRows<T extends LedgerRow>(
  routes: T[],
  current: T,
) {
  const largest = routes.reduce(
    (best, route) =>
      route.entries.length > best.entries.length ? route : best,
    current,
  )
  return largest === current ? [current] : [current, largest]
}

export const ALL_OFFERS = "all"
/** Insertion order defines the filter strip. */
export const directoryFilters = {
  [ALL_OFFERS]: () => true,
  has: ({ latency, hit }: DirectoryRow) => !!(latency || hit),
  both: ({ latency, hit }: DirectoryRow) => !!(latency && hit),
  latency: ({ latency }: DirectoryRow) => !!latency,
  hit: ({ hit }: DirectoryRow) => !!hit,
  none: ({ latency, hit }: DirectoryRow) => !latency && !hit,
}
export type DirectoryFilter = keyof typeof directoryFilters

export const ROUTE_FILTERS = Object.keys(directoryFilters) as DirectoryFilter[]

/** Filter badges and channel coverage use the same eligible set, before search. */
export function directoryCounts(
  routes: DirectoryRow[],
  eligible: string[],
  offers?: readonly PublishedModelOffer[],
) {
  let latency = 0,
    hit = 0,
    both = 0
  /** A route with both metrics contributes once to total coverage. */
  function count(hasLatency: boolean, hasHit: boolean) {
    if (hasLatency) latency++
    if (hasHit) hit++
    if (hasLatency && hasHit) both++
  }
  for (const route of routes) count(!!route.latency, !!route.hit)
  // Folded cards price only the preview. Count the other eligible scopes
  // from their published facts without projecting their prices.
  if (offers && routes.length < eligible.length) {
    const remaining = new Set(eligible)
    for (const route of routes) remaining.delete(route.scope.id)
    for (const { scope } of offers) {
      if (scope.kind !== SCOPE.ROUTE || !remaining.delete(scope.id)) continue
      const metrics = routeMetrics(scope.details)
      count(!!metrics.ttft, !!metrics.hit)
    }
  }
  const all = eligible.length
  const has = latency + hit - both
  return { all, latency, hit, both, has, none: all - has }
}

/** Prefer a whole name or stable ID, then a prefix, then a literal fragment in source order. */
export function searchDirectory<T extends Pick<DirectoryRow, "scope">>(
  matching: T[],
  query: string,
) {
  const term = query.trim().toLowerCase()
  if (!term) return matching
  const exact: T[] = [],
    prefix: T[] = [],
    partial: T[] = []
  for (const route of matching) {
    const fields = [
      route.scope.id.toLowerCase(),
      route.scope.label.toLowerCase(),
    ]
    if (fields.includes(term)) exact.push(route)
    else if (fields.some((field) => field.startsWith(term))) prefix.push(route)
    else if (fields.some((field) => field.includes(term))) partial.push(route)
  }
  return [...exact, ...prefix, ...partial]
}

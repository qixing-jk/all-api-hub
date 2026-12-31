import type { SiteAnnouncementStatusView } from "~/types/siteAnnouncements"

import {
  announcementFailureReason,
  classifyAnnouncementCheckFailure,
} from "./checkResultClassification"

export const checkGroupOrder = [
  "healthy",
  "failed",
  "unsupported",
  "never",
] as const
export const failureReasons = ["auth", "retry", "unknown"] as const

export type CheckGroup = (typeof checkGroupOrder)[number]
type FailureReason = (typeof failureReasons)[number]

export const checkGroupForStatus = {
  success: "healthy",
  error: "failed",
  unsupported: "unsupported",
  never: "never",
} as const satisfies Record<SiteAnnouncementStatusView["status"], CheckGroup>

export type CheckResultFilters = {
  query: string
  statuses: CheckGroup[]
  failureReason: "" | FailureReason
  siteType: string
  cached: boolean
  stale: boolean
  unavailable: boolean
  sort: "" | "recent" | "cached" | "name"
}

export const defaultCheckResultFilters: CheckResultFilters = {
  query: "",
  statuses: [],
  failureReason: "",
  siteType: "",
  cached: false,
  stale: false,
  unavailable: false,
  sort: "",
}

const staleAfterMs = 7 * 24 * 60 * 60 * 1000

/** Apply combined source filters before grouping, so sorting never changes group order. */
export function filterCheckResults(
  sites: SiteAnnouncementStatusView[],
  filters: CheckResultFilters,
  cachedCount: (site: SiteAnnouncementStatusView) => number,
  failureText: (reason: ReturnType<typeof announcementFailureReason>) => string,
  compare: (a: string, b: string) => number,
  now = Date.now(),
) {
  const query = filters.query.trim().toLowerCase()
  const matching = sites.filter((site) => {
    if (
      filters.statuses.length &&
      !filters.statuses.includes(checkGroupForStatus[site.status])
    )
      return false
    if (
      filters.failureReason &&
      (site.status !== "error" ||
        classifyAnnouncementCheckFailure(site.lastError) !==
          filters.failureReason)
    )
      return false
    if (filters.siteType && site.siteType !== filters.siteType) return false
    if (filters.cached && cachedCount(site) === 0) return false
    if (
      filters.stale &&
      (!site.lastCheckedAt || now - site.lastCheckedAt <= staleAfterMs)
    )
      return false
    if (filters.unavailable && !site.unavailable) return false
    return (
      !query ||
      [
        site.siteName,
        site.baseUrl,
        site.siteType,
        site.lastError,
        site.status === "error"
          ? failureText(announcementFailureReason(site.lastError))
          : "",
      ].some((value) => value?.toLowerCase().includes(query))
    )
  })
  const compareName = (
    a: SiteAnnouncementStatusView,
    b: SiteAnnouncementStatusView,
  ) => compare(a.siteName, b.siteName) || compare(a.baseUrl, b.baseUrl)
  if (filters.sort === "name") matching.sort(compareName)
  if (filters.sort === "recent")
    matching.sort((a, b) => (b.lastCheckedAt ?? 0) - (a.lastCheckedAt ?? 0))
  if (filters.sort === "cached")
    matching.sort(
      (a, b) => cachedCount(b) - cachedCount(a) || compareName(a, b),
    )
  return matching
}

/** Count each active control once, regardless of how many values it selects. */
export function countCheckResultFilters(filters: CheckResultFilters) {
  return [
    filters.query.trim(),
    filters.statuses.length,
    filters.failureReason,
    filters.siteType,
    filters.cached,
    filters.stale,
    filters.unavailable,
    filters.sort,
  ].filter(Boolean).length
}

/** Group source results and preserve their order within each group. */
export function groupCheckResults(sites: SiteAnnouncementStatusView[]) {
  const groups: Record<CheckGroup, SiteAnnouncementStatusView[]> = {
    healthy: [],
    failed: [],
    unsupported: [],
    never: [],
  }
  for (const site of sites) groups[checkGroupForStatus[site.status]].push(site)
  return groups
}

/** Split matching failed sources by their user-facing recovery category. */
export function groupCheckFailures(sites: SiteAnnouncementStatusView[]) {
  const groups: Record<FailureReason, SiteAnnouncementStatusView[]> = {
    auth: [],
    retry: [],
    unknown: [],
  }
  for (const site of sites)
    groups[classifyAnnouncementCheckFailure(site.lastError)].push(site)
  return groups
}

/** Summarize group types with common types first. */
export function countCheckSiteTypes(sites: SiteAnnouncementStatusView[]) {
  const counts = new Map<string, number>()
  for (const site of sites)
    counts.set(site.siteType, (counts.get(site.siteType) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
}

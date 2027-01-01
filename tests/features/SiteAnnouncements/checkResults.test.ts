import { describe, expect, it } from "vitest"

import {
  countCheckResultFilters,
  countCheckSiteTypes,
  defaultCheckResultFilters,
  filterCheckResults,
  groupCheckFailures,
  groupCheckResults,
} from "~/features/SiteAnnouncements/checkResults"
import type { CheckResultFilters } from "~/features/SiteAnnouncements/checkResults"
import type { SiteAnnouncementStatusView } from "~/types/siteAnnouncements"

function source(
  overrides: Partial<SiteAnnouncementStatusView> = {},
): SiteAnnouncementStatusView {
  return {
    siteKey: "source",
    siteName: "Source",
    siteType: "sub2api",
    baseUrl: "https://source.example",
    accountId: "account",
    sourceScope: "account",
    status: "error",
    lastError: "not logged in",
    lastCheckedAt: 1,
    records: [],
    ...overrides,
  } as SiteAnnouncementStatusView
}

const failureText = (reason: string) => `reason:${reason}`
const compare = (a: string, b: string) => a.localeCompare(b)
const filters = (overrides: Partial<CheckResultFilters> = {}) => ({
  ...defaultCheckResultFilters,
  ...overrides,
})

describe("site announcement check results", () => {
  it("groups every status and failure category while preserving source order", () => {
    const auth = source({ siteKey: "auth" })
    const retry = source({ siteKey: "retry", lastError: "HTTP 522" })
    const unknown = source({ siteKey: "unknown", lastError: "odd response" })
    const healthy = source({
      siteKey: "healthy",
      siteType: "new-api",
      status: "success",
    })
    const unsupported = source({
      siteKey: "unsupported",
      status: "unsupported",
    })
    const never = source({ siteKey: "never", status: "never" })

    expect(
      groupCheckResults([healthy, auth, unsupported, never]).failed,
    ).toEqual([auth])
    expect(groupCheckFailures([auth, retry, unknown])).toEqual({
      auth: [auth],
      retry: [retry],
      unknown: [unknown],
    })
    expect(countCheckSiteTypes([auth, retry, healthy])).toEqual([
      ["sub2api", 2],
      ["new-api", 1],
    ])
  })

  it("combines status, failure, cache, age, availability, and query filters", () => {
    const now = 8 * 24 * 60 * 60 * 1000
    const recent = source({
      siteKey: "recent",
      lastCheckedAt: now - 2 * 24 * 60 * 60 * 1000,
    })
    const stale = source({
      siteKey: "stale",
      siteName: "Stale auth source",
      lastCheckedAt: 1,
      unavailable: true,
    })
    const healthy = source({
      siteKey: "healthy",
      status: "success",
      siteType: "new-api",
      siteName: "Healthy source",
    })
    const candidates = [recent, stale, healthy]
    const cachedCount = (site: SiteAnnouncementStatusView) =>
      site.siteKey === "stale" ? 2 : 0
    expect(
      filterCheckResults(
        candidates,
        filters({
          statuses: ["failed"],
          failureReason: "auth",
          siteType: "sub2api",
          cached: true,
          stale: true,
          unavailable: true,
          query: "reason:login",
        }),
        cachedCount,
        failureText,
        compare,
        now,
      ),
    ).toEqual([stale])
    expect(
      filterCheckResults(
        candidates,
        filters({ failureReason: "auth" }),
        cachedCount,
        failureText,
        compare,
        now,
      ),
    ).toEqual([recent, stale])
  })

  it("includes only sources older than the seven-day stale threshold", () => {
    const now = 20 * 24 * 60 * 60 * 1000
    const recent = source({
      siteKey: "recent",
      lastCheckedAt: now - 6 * 24 * 60 * 60 * 1000,
    })
    const boundary = source({
      siteKey: "boundary",
      lastCheckedAt: now - 7 * 24 * 60 * 60 * 1000,
    })
    const stale = source({
      siteKey: "stale",
      lastCheckedAt: now - 8 * 24 * 60 * 60 * 1000,
    })

    expect(
      filterCheckResults(
        [recent, boundary, stale],
        filters({ stale: true }),
        () => 0,
        failureText,
        compare,
        now,
      ),
    ).toEqual([stale])
  })

  it("sorts by name, recent time, or cached count with stable name ties", () => {
    const zeta = source({
      siteKey: "zeta",
      siteName: "Same",
      baseUrl: "https://z.example",
      lastCheckedAt: 3,
    })
    const alpha = source({
      siteKey: "alpha",
      siteName: "Same",
      baseUrl: "https://a.example",
      lastCheckedAt: 1,
    })
    const newest = source({
      siteKey: "newest",
      siteName: "Newest",
      lastCheckedAt: 9,
    })
    const candidates = [zeta, alpha, newest]
    const cachedCount = (site: SiteAnnouncementStatusView) =>
      site.siteKey === "newest" ? 4 : 1

    expect(
      filterCheckResults(
        candidates,
        filters({ sort: "name" }),
        cachedCount,
        failureText,
        compare,
      ).map((site) => site.siteKey),
    ).toEqual(["newest", "alpha", "zeta"])
    expect(
      filterCheckResults(
        candidates,
        filters({ sort: "recent" }),
        cachedCount,
        failureText,
        compare,
      ).map((site) => site.siteKey),
    ).toEqual(["newest", "zeta", "alpha"])
    expect(
      filterCheckResults(
        candidates,
        filters({ sort: "cached" }),
        cachedCount,
        failureText,
        compare,
      ).map((site) => site.siteKey),
    ).toEqual(["newest", "alpha", "zeta"])
  })

  it("places never-checked sources after checked sources in recent order", () => {
    const checked = source({ siteKey: "checked", lastCheckedAt: 2 })
    const neverChecked = source({ siteKey: "never", lastCheckedAt: undefined })
    expect(
      filterCheckResults(
        [neverChecked, checked],
        filters({ sort: "recent" }),
        () => 0,
        failureText,
        compare,
      ).map((site) => site.siteKey),
    ).toEqual(["checked", "never"])
  })

  it("counts each active control once and ignores blank search text", () => {
    expect(countCheckResultFilters(defaultCheckResultFilters)).toBe(0)
    expect(
      countCheckResultFilters(
        filters({
          query: "  source  ",
          statuses: ["failed", "healthy"],
          failureReason: "auth",
          siteType: "sub2api",
          cached: true,
          stale: true,
          unavailable: true,
          sort: "recent",
        }),
      ),
    ).toBe(8)
  })
})

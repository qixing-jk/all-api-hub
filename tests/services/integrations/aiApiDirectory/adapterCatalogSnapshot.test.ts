import { describe, expect, it } from "vitest"

import { getAdapterCatalogSnapshot } from "~/services/integrations/aiApiDirectory/adapterCatalogSnapshot"

const allowedStatuses = new Set([
  "full_account",
  "bookmark_only",
  "managed_site",
])

describe("adapter catalog snapshot", () => {
  it("exports only public site adapter metadata in the directory support vocabulary", () => {
    const snapshot = getAdapterCatalogSnapshot()
    expect(snapshot.length).toBeGreaterThan(0)
    for (const site of snapshot) {
      expect(Object.keys(site).sort()).toEqual([
        "defaultAuthType",
        "displayName",
        "siteType",
        "supportStatus",
      ])
      expect(allowedStatuses.has(site.supportStatus)).toBe(true)
      expect(site.siteType).toBeTruthy()
      expect(site.displayName).toBeTruthy()
      expect(["access_token", "cookie", "none"]).toContain(site.defaultAuthType)
    }
    expect(snapshot.every((site) => Object.keys(site).length === 4)).toBe(true)
  })
})

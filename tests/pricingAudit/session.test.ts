import { expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { aggregateAudit } from "~/services/modelPricing/audit/report"
import {
  notePricingCacheHit,
  observePricingWire,
  readPricingAudit,
  subscribePricingAudit,
} from "~/services/modelPricing/audit/session"

it("reuses unrelated pricing rows on cache hits while keeping previous subscriber snapshots immutable", () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
  const listener = vi.fn(readPricingAudit)
  const unsubscribe = subscribePricingAudit(listener)
  try {
    observePricingWire(
      SITE_TYPES.BANANAROUTER,
      "https://example.org/api/models",
      [{ priceCacheWrite24hTokens: 0 }],
    )
    const original = readPricingAudit()
    expect(original).toHaveLength(2)
    expect(warn).toHaveBeenCalledTimes(1)
    notePricingCacheHit(SITE_TYPES.NEW_API)
    const first = readPricingAudit()
    notePricingCacheHit(SITE_TYPES.NEW_API)
    const second = readPricingAudit()
    expect(listener).toHaveBeenCalledTimes(3)
    expect(listener.mock.results[2]?.value).toBe(second)
    expect(first.find((row) => row.code === "cache-only")?.count).toBe(1)
    expect(second.find((row) => row.code === "cache-only")?.count).toBe(2)
    expect(second).toEqual(aggregateAudit(second))
    for (const row of original) {
      expect(
        second.find((item) => item.path === row.path && item.site === row.site),
      ).toBe(row)
    }
    expect(warn).toHaveBeenCalledTimes(1)
  } finally {
    unsubscribe()
    warn.mockRestore()
  }
})

import { afterEach, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { getSiteCooldown } from "~/services/apiTransport/siteRequestLimiter"
import { createManagedChannelResourceRef } from "~/services/managedSites/managedResourceIdentity"
import { ModelSyncService } from "~/services/models/modelSync/modelSyncService"

vi.mock("~/utils/core/environment", async (load) => ({
  ...(await load()),
  isTestMode: () => false,
}))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it.each([429, 403])(
  "classifies the final Magpie channel read (HTTP %i) without retries",
  async (status) => {
    vi.useFakeTimers()
    const baseUrl = `https://magpie-${status}.example`
    const siteType = SITE_TYPES.MAGPIE
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response("ok"))
      .mockResolvedValueOnce(
        new Response(null, { status, headers: { "Retry-After": "180" } }),
      )
    vi.stubGlobal("fetch", fetch)
    const service = new ModelSyncService({
      siteType,
      config: { baseUrl, webKey: "fixture" },
    })
    const result = await service.runBatch(
      [
        {
          ref: createManagedChannelResourceRef(siteType, baseUrl, "relay"),
          name: "Relay",
          type: "chat",
          baseUrl: "https://relay.example",
          models: ["old"],
          disabled: false,
          modelMapping: "",
        },
      ],
      { concurrency: 1, maxRetries: 0 },
    )
    expect(fetch).toHaveBeenCalledTimes(2)
    const retryAt = status === 429 ? Date.now() + 180000 : undefined
    expect(getSiteCooldown(baseUrl)).toBe(retryAt)
    expect(result.items).toMatchObject([
      { ok: false, attempts: 1, httpStatus: status },
    ])
    expect(result.items[0]?.retryAt).toBe(retryAt)
    expect(result.statistics.failureCount).toBe(1)
    expect(result.statistics.limitedCount ?? 0).toBe(status === 429 ? 1 : 0)
  },
)

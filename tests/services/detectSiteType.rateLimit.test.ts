import { afterEach, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { getSiteCooldown } from "~/services/apiTransport/siteRequestLimiter"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import {
  fetchSiteOriginalTitle,
  getAccountSiteType,
} from "~/services/siteDetection/detectSiteType"
import { tempWindowFetch } from "~/utils/browser/tempWindowFetch"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"

vi.mock("~/utils/core/environment", async (original) => ({
  ...(await original<typeof import("~/utils/core/environment")>()),
  isTestMode: () => false,
}))
vi.mock("~/utils/browser/tempWindowFetch", async (original) => ({
  ...(await original<typeof import("~/utils/browser/tempWindowFetch")>()),
  canUseTempWindowFetch: async () => true,
  tempWindowFetch: vi.fn(),
}))
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it("stops optional probes when health returns an unreadable 429 and keeps the completed VoAPI signal", async () => {
  vi.useFakeTimers()
  const url = "https://probe.example"
  const paths: string[] = []
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(String(input)).pathname
      paths.push(path)
      if (path === "/api/user/info")
        return Response.json({ code: 0, data: { basicBalance: 1 } })
      return new Response("broken", {
        status: 429,
        headers: { "retry-after": "60" },
      })
    }),
  )
  const result = await getAccountSiteType(url)
  expect(paths.sort()).toEqual(["/api/health", "/api/user/info"])
  expect(result).toBe(SITE_TYPES.VO_API_V2)
  expect(getSiteCooldown(url)).toBe(Date.now() + 60000)
})
it("never falls through to direct fetch after a confirmed tab 429", async () => {
  vi.useFakeTimers()
  const url = "https://title.example"
  const direct = vi.fn()
  vi.stubGlobal("fetch", direct)
  vi.mocked(tempWindowFetch).mockResolvedValueOnce({
    success: false,
    status: 429,
    headers: { "retry-after": "60" },
    transportLifecycle: {
      upstreamRequestDispatched: true,
      upstreamResponseReceived: true,
    },
  })
  await expect(
    fetchSiteOriginalTitle(
      url,
      userCommandExecution(PROTECTION_BYPASS_USER_COMMANDS.DetectAccount),
    ),
  ).rejects.toMatchObject({ retryAt: Date.now() + 60000 })
  expect(direct).not.toHaveBeenCalled()
})

it.each([true, false])(
  "ignores the status display name when the title is throttled (signed %s)",
  async (signed) => {
    vi.useFakeTimers()
    const url = "https://signed-" + signed + ".example"
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const path = new URL(String(input)).pathname
        if (path === "/api/status")
          return Response.json(
            { success: true, data: { system_name: "One API" } },
            { headers: signed ? { "x-new-api-version": "1" } : {} },
          )
        if (path === "/")
          return new Response("limited", {
            status: 429,
            headers: { "retry-after": "60" },
          })
        return new Response("", { status: 404 })
      }),
    )
    const result = getAccountSiteType(url).catch((error) => error)
    await vi.advanceTimersByTimeAsync(10000)
    if (signed) expect(await result).toBe(SITE_TYPES.NEW_API)
    else
      expect(await result).toMatchObject({
        dispatched: false,
        retryAt: expect.any(Number),
      })
  },
)

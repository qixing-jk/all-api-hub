import { webcrypto } from "node:crypto"
import { afterEach, expect, it, onTestFinished, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import {
  reportSiteRateLimitResponse,
  withSiteApiRequestTask,
} from "~/services/apiTransport/siteRequestLimiter"
import {
  deleteWithLinkedChannelCleanup,
  getLinkedChannelCleanupTasks,
} from "~/services/managedSites/linkedChannelCleanup"

// Keep the actual production limiter and advance its clock instead of waiting minutes.
vi.mock("~/utils/core/environment", async (original) => ({
  ...(await original<typeof import("~/utils/core/environment")>()),
  isTestMode: () => false,
}))

let root: string
const upstream = "https://source.example.invalid"
vi.mock("~/services/preferences/userPreferences", async (original) => {
  const getPreferences = async () => ({
    managedSiteType: "gpt-load",
    gptLoad: { baseUrl: root, managementKey: "admin-test" },
  })
  return {
    ...(await original<
      typeof import("~/services/preferences/userPreferences")
    >()),
    userPreferences: { getPreferences, getPreferencesStrict: getPreferences },
  }
})

afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const input = {
  source: { accountId: "test", tokenId: 7 },
  baseUrl: upstream,
  key: "target",
}

it.each([
  [55, 0],
  [55, 4],
  [60, 0],
  [60, 4],
])(
  "completes both scans of %i credentials after spending %i tokens",
  async (size, spent) => {
    root = "https://pool-" + size + "-" + spent + ".example.invalid"
    vi.useFakeTimers()
    vi.stubGlobal("crypto", webcrypto)
    const digest = vi.spyOn(webcrypto.subtle, "digest")
    onTestFinished(() => digest.mockRestore())
    const group = {
      id: 1,
      name: "Relay",
      params: { base_url: upstream },
      channel_id: "openai_compatible",
    }
    const rows = Array.from({ length: size }, (_, i) => ({
      credential_id: i + 1,
      mask: "sk-***",
    }))
    const writes: string[] = []
    const times: number[] = []
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      const path = new URL(url).pathname
      const reply = (data: unknown) => Response.json({ code: 0, data })
      if (init.method === "DELETE") {
        writes.push(path)
        times.push(Date.now())
        return reply({})
      }
      if (path.endsWith("/groups")) return reply({ items: [group] })
      if (path.endsWith("/settings")) return reply(group)
      if (path.endsWith("/models")) return reply({ items: [] })
      if (path.endsWith("/credentials")) return reply({ items: rows })
      if (path.endsWith("/reveal"))
        return reply({
          credential: {
            api_key: path.endsWith("/" + size + "/reveal") ? "target" : "keep",
          },
        })
      throw Error(path)
    })
    for (let i = 0; i < spent; i++)
      await withSiteApiRequestTask(
        root,
        async () => {},
        undefined,
        undefined,
        SITE_TYPES.GPT_LOAD,
      )
    const start = Date.now()
    const result = deleteWithLinkedChannelCleanup(input, async () => {
      writes.push("source")
      times.push(Date.now())
    })
    let done = false
    const outcome = result
      .then(
        () => undefined,
        (error) => error,
      )
      .finally(() => {
        done = true
      })
    for (let i = 0; i < 300 && !done; i++) {
      // Flush continuations and await real WebCrypto work before moving the
      // synthetic clock. Worker latency is outside the request budget fixture.
      await vi.advanceTimersByTimeAsync(0)
      if (digest.mock.results.length) {
        const batch = digest.mock.results.map(({ value }) => value)
        digest.mockClear()
        await Promise.allSettled(batch)
      } else if (!done) {
        // A full refill interval avoids fractional-token rounding drift.
        await vi.advanceTimersByTimeAsync(2000)
      }
    }
    expect(done).toBe(true)
    expect(await outcome).toBeUndefined()
    expect(writes).toEqual(["source", "/api/groups/1/credentials/" + size])
    // The first scan lists groups, then each scan reads two three-part details.
    // The last request is the row DELETE. Four tokens are initially available.
    expect(times[0]! - start).toBeGreaterThanOrEqual(
      (size + 7 + spent - 4) * 2000,
    )
    expect(times[1]! - start).toBeGreaterThanOrEqual(
      (2 * (size + 7) + spent - 4) * 2000,
    )
    expect(await getLinkedChannelCleanupTasks()).toEqual([])
  },
)

it("does not dispatch a cleanup request past its queue budget", async () => {
  root = "https://cooldown.example.invalid"
  vi.useFakeTimers()
  vi.stubGlobal("crypto", webcrypto)
  const fetchMock = vi.fn()
  vi.stubGlobal("fetch", fetchMock)
  reportSiteRateLimitResponse(
    root,
    new Response(null, { status: 429, headers: { "retry-after": "90" } }),
  )
  const source = vi.fn()
  const check = expect(
    deleteWithLinkedChannelCleanup(input, source),
  ).rejects.toBeDefined()
  for (let i = 0; i < 40; i++) await vi.advanceTimersByTimeAsync(1000)
  await check
  expect(fetchMock).not.toHaveBeenCalled()
  expect(source).not.toHaveBeenCalled()
})

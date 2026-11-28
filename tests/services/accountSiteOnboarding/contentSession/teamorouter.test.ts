import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { teamRouterContentSessionExtractor as extractor } from "~/services/accountSiteOnboarding/contentSession/teamorouter"

const context = {
  url: "https://teamorouter.com/dashboard",
  siteTypeHint: SITE_TYPES.TEAMO_ROUTER,
}
const body = {
  user_id: "u-477d1cd53a414a6090fd55271559e4c1",
  username: "a@b.c",
}
let token: string | null
beforeEach(() => {
  token = " session "
  vi.stubGlobal("localStorage", { getItem: () => token })
  vi.stubGlobal("location", {
    origin: "https://teamorouter.com",
    href: "https://teamorouter.com/dashboard",
  })
})
afterEach(() => vi.unstubAllGlobals())
const respond = (value: unknown, status = 200) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(value), { status })),
  )

describe("TeamoRouter console session extraction", () => {
  it.each([
    undefined,
    "invalid",
    "https://unrelated.test",
    "http://teamorouter.com/dashboard",
  ])("rejects unregistered origins: %s", (url) => {
    expect(extractor.canExtract({ ...context, url })).toBe(false)
  })

  it("accepts the .cn alias console", () => {
    expect(
      extractor.canExtract({
        ...context,
        url: "https://teamorouter.cn/dashboard?tab=api-keys",
      }),
    ).toBe(true)
  })

  it("rejects stale extraction requests after navigation away from the console", async () => {
    vi.stubGlobal("location", {
      origin: "https://unrelated.test",
      href: "https://unrelated.test/dashboard",
    })
    respond(body)
    await expect(extractor.extract(context)).rejects.toThrow(
      "TeamoRouter console identity is unavailable",
    )
    expect(fetch).not.toHaveBeenCalled()
  })

  it("requires both the protocol hint and a stored token", async () => {
    expect(extractor.canExtract(context)).toBe(true)
    expect(
      extractor.canExtract({ ...context, siteTypeHint: SITE_TYPES.NEW_API }),
    ).toBe(false)
    token = " "
    expect(extractor.canExtract(context)).toBe(false)
    expect(await extractor.extract(context)).toBeNull()
  })

  it("verifies the live identity before returning the credential", async () => {
    respond(body)
    expect(await extractor.extract(context)).toEqual({
      userId: "u-477d1cd53a414a6090fd55271559e4c1",
      user: { id: "u-477d1cd53a414a6090fd55271559e4c1", username: "a@b.c" },
      accessToken: "teamorouter-console:session",
      siteTypeHint: SITE_TYPES.TEAMO_ROUTER,
    })
    expect(fetch).toHaveBeenCalledWith(
      new URL("https://teamorouter.com/api/user/me"),
      expect.objectContaining({
        cache: "no-store",
        credentials: "omit",
        headers: { Authorization: "Bearer session" },
      }),
    )
  })

  it.each([null, {}, { user_id: "" }, { username: "a@b.c" }])(
    "rejects invalid identity evidence: %j",
    async (value) => {
      respond(value)
      expect(await extractor.extract(context)).toBeNull()
    },
  )

  it("rejects an expired session", async () => {
    respond({ error: { code: 401 } }, 401)
    expect(await extractor.extract(context)).toBeNull()
  })

  it.each([429, 503])(
    "keeps a temporary probe failure distinct from a different protocol: %s",
    async (status) => {
      respond({}, status)
      await expect(extractor.extract(context)).rejects.toThrow(
        "session probe request failed",
      )
    },
  )

  it("rejects an account switch while identity is being verified", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        token = "other-session"
        return new Response(JSON.stringify(body))
      }),
    )
    expect(await extractor.extract(context)).toBeNull()
  })

  it("retains the cause of a failed console identity request", async () => {
    const failure = new TypeError("Failed to fetch")
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(failure))
    await expect(extractor.extract(context)).rejects.toMatchObject({
      message: "TeamoRouter session probe request failed",
      cause: failure,
    })
  })
})

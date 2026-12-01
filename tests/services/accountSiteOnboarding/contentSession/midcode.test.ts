import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { extractContentSession } from "~/services/accountSiteOnboarding/contentSession/extraction"
import { midcodeContentSessionExtractor as extractor } from "~/services/accountSiteOnboarding/contentSession/midcode"

const context = {
  url: "https://midcode.cc/keys",
  siteTypeHint: SITE_TYPES.MIDCODE,
}
const body = {
  id: 404,
  username: "limb",
  email: "user@example.invalid",
  role: "user",
  group: "",
}
let token: string | null
beforeEach(() => {
  token = " jwt.session.value "
  vi.stubGlobal("localStorage", { getItem: () => token })
  vi.stubGlobal("location", { origin: "https://midcode.cc" })
})
afterEach(() => vi.unstubAllGlobals())
const respond = (value: unknown, status = 200) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(value), { status })),
  )

describe("MidCode console session extraction", () => {
  it.each([
    undefined,
    "invalid",
    "https://unrelated.test/keys",
    // Listed as a backup in the site notice but not a verified console origin.
    "https://ai.midaccs.com/keys",
  ])("rejects unregistered origins: %s", (url) => {
    expect(extractor.canExtract({ ...context, url })).toBe(false)
  })

  it.each(["https://www.midcode.cc/keys", "https://ai.midcode.cc/keys"])(
    "accepts the verified console alias %s",
    (url) => {
      expect(extractor.canExtract({ ...context, url })).toBe(true)
    },
  )

  it("requires both the protocol hint and a stored token", async () => {
    expect(extractor.canExtract(context)).toBe(true)
    expect(
      extractor.canExtract({ ...context, siteTypeHint: SITE_TYPES.NOVITA }),
    ).toBe(false)
    token = " "
    expect(extractor.canExtract(context)).toBe(false)
    expect(await extractor.extract(context)).toBeNull()
  })

  it("verifies the current origin before returning a trimmed credential", async () => {
    respond(body)
    expect(await extractor.extract(context)).toEqual({
      userId: "404",
      user: { id: "404", username: "limb" },
      accessToken: "jwt.session.value",
      siteTypeHint: SITE_TYPES.MIDCODE,
    })
    expect(fetch).toHaveBeenCalledWith(
      new URL("https://midcode.cc/api/user/profile"),
      expect.objectContaining({
        cache: "no-store",
        credentials: "omit",
        headers: { Authorization: "Bearer jwt.session.value" },
      }),
    )
  })

  it("discards an identity that changed while the probe was in flight", async () => {
    respond(body)
    const original = globalThis.fetch
    vi.stubGlobal(
      "fetch",
      vi.fn(async (...args: Parameters<typeof fetch>) => {
        token = "another-account-session"
        return await original(...args)
      }),
    )
    expect(await extractor.extract(context)).toBeNull()
  })

  it.each([null, {}, { id: "bad", username: "x" }, { id: 0, username: "x" }])(
    "rejects invalid identity evidence: %j",
    async (value) => {
      respond(value)
      expect(await extractor.extract(context)).toBeNull()
    },
  )

  it("rejects a session the console no longer accepts", async () => {
    respond({ error: "请先登录" }, 401)
    expect(await extractor.extract(context)).toBeNull()
  })

  it("does not turn an expired console session into a cached account identity", async () => {
    vi.stubGlobal("localStorage", {
      getItem: (key: string) =>
        ({
          token: "expired.session.value",
          user: JSON.stringify({ id: 405, username: "previous-account" }),
        })[key] ?? null,
    })
    respond({ error: "请先登录" }, 401)
    await expect(extractContentSession(context, () => {})).resolves.toBeNull()
  })

  it.each([429, 503])(
    "keeps temporary probe failure distinct from a different protocol: %s",
    async (status) => {
      respond({}, status)
      await expect(extractor.extract(context)).rejects.toThrow(
        "session probe request failed",
      )
    },
  )

  it("rejects unreadable response bodies", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("invalid json")),
    )
    await expect(extractor.extract(context)).rejects.toThrow(
      "session probe request failed",
    )
  })
})

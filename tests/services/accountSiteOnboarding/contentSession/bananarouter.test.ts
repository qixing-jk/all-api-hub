import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { bananaRouterContentSessionExtractor as extractor } from "~/services/accountSiteOnboarding/contentSession/bananarouter"
import { bananaRouterBrowserIdentity } from "~/services/apiAdapters/bananarouter/browserIdentity"
import { BANANAROUTER_ACCESS_TOKEN_COOKIE } from "~/services/apiService/bananarouter/constants"

const CONSOLE_ORIGIN = "https://bananarouter.com"
const TOKEN = "console-jwt"

const profile = {
  id: 2651,
  username: "probe-user",
  email: "probe@example.invalid",
  balance: 333,
  creditLimit: 0,
}

let cookieJar: Record<string, string>

/** Mirrors the console's JS-readable cookie store for `document.cookie`. */
function installCookieStore() {
  cookieJar = {}
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: {
      get cookie() {
        return Object.entries(cookieJar)
          .map(([name, value]) => `${name}=${value}`)
          .join("; ")
      },
    },
  })
}

const fetchMock = vi.fn()

beforeEach(() => {
  installCookieStore()
  vi.stubGlobal("location", { origin: CONSOLE_ORIGIN })
  vi.stubGlobal("fetch", fetchMock)
  cookieJar[BANANAROUTER_ACCESS_TOKEN_COOKIE] = TOKEN
  fetchMock.mockResolvedValue(new Response(JSON.stringify(profile)))
})

afterEach(() => {
  delete (globalThis as { document?: unknown }).document
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

const context = (url = `${CONSOLE_ORIGIN}/console/tokens`) =>
  ({ url, siteTypeHint: SITE_TYPES.BANANAROUTER }) as never

describe("bananaRouterContentSessionExtractor", () => {
  it("returns the console token only after the profile route confirms it", async () => {
    expect(extractor.canExtract(context())).toBe(true)
    await expect(extractor.extract(context())).resolves.toMatchObject({
      userId: "2651",
      user: { id: "2651", username: "probe-user" },
      accessToken: TOKEN,
      siteTypeHint: SITE_TYPES.BANANAROUTER,
    })
    const [requestUrl, options] = fetchMock.mock.calls[0]!
    // The extractor builds the profile URL against the page origin so the
    // bearer is only ever sent to the console host.
    expect(String(requestUrl)).toBe(`${CONSOLE_ORIGIN}/api/user/profile`)
    expect(options).toMatchObject({
      credentials: "omit",
      headers: { Authorization: `Bearer ${TOKEN}` },
    })
  })

  it("refuses a page that is not the console's own origin", () => {
    expect(
      extractor.canExtract(context("https://api.bananarouter.com/console")),
    ).toBe(false)
    expect(
      extractor.canExtract(context("https://bananarouter.com.evil.invalid/")),
    ).toBe(false)
  })

  it("does not offer extraction without a console cookie", () => {
    delete cookieJar[BANANAROUTER_ACCESS_TOKEN_COOKIE]
    expect(extractor.canExtract(context())).toBe(false)
  })

  it.each(["http://bananarouter.com", "https://bananarouter.com:8443"])(
    "keeps the console session scoped to the registered origin on %s",
    async (origin) => {
      vi.stubGlobal("location", { origin })
      expect.soft(extractor.canExtract(context(origin))).toBe(false)
      await expect(extractor.extract(context(origin))).resolves.toBeNull()
      expect(fetchMock).not.toHaveBeenCalled()
    },
  )

  it("returns null when the token is rejected even though the cookie exists", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 401 }))
    await expect(extractor.extract(context())).resolves.toBeNull()
  })

  it.each([500, 429])(
    "returns null on a transient %s so the caller can retry",
    async (status) => {
      fetchMock.mockResolvedValue(new Response("{}", { status }))
      await expect(extractor.extract(context())).resolves.toBeNull()
    },
  )

  it("returns null when the console answers a malformed profile", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ id: "2651" })))
    await expect(extractor.extract(context())).resolves.toBeNull()
  })

  it("discards the token if the account switched mid-flight", async () => {
    fetchMock.mockImplementation(async () => {
      cookieJar[BANANAROUTER_ACCESS_TOKEN_COOKIE] = "another-account-jwt"
      return new Response(JSON.stringify(profile))
    })
    await expect(extractor.extract(context())).resolves.toBeNull()
  })
})

it.each(["fetch", "body"])(
  "bounds a stalled %s and releases its timeout",
  async (stage) => {
    vi.useFakeTimers()
    try {
      fetchMock.mockImplementation(async (_url, { signal }) => {
        const stall = () =>
          new Promise((_, reject) =>
            signal?.addEventListener("abort", () => reject(signal.reason)),
          )
        return stage === "fetch"
          ? stall()
          : { ok: true, status: 200, json: stall }
      })
      const result = extractor.extract(context())
      await vi.advanceTimersByTimeAsync(10_000)
      expect(fetchMock.mock.calls[0]?.[1].signal?.aborted).toBe(true)
      await expect(result).resolves.toBeNull()
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  },
)

it("only observes the console and verifies a positive identity without caching the cookie", async () => {
  const target = {
    origin: CONSOLE_ORIGIN,
    siteType: SITE_TYPES.BANANAROUTER,
    candidateUserIds: [],
  }
  expect(bananaRouterBrowserIdentity.canObserve(target)).toBe(true)
  expect(
    bananaRouterBrowserIdentity.canObserve({
      ...target,
      origin: "https://example.invalid",
    }),
  ).toBe(false)
  const observation = bananaRouterBrowserIdentity.observe(target)!
  expect(observation.cacheResult).toBe(false)
  const read = vi
    .fn()
    .mockResolvedValueOnce({ id: 7 })
    .mockResolvedValueOnce({ id: 0 })
    .mockRejectedValueOnce(new Error("offline"))
  await expect(observation.verify(read)).resolves.toBe(7)
  expect(read).toHaveBeenCalledWith({
    url: CONSOLE_ORIGIN + "/api/user/profile",
    headers: { Authorization: "Bearer " + TOKEN },
  })
  await expect(observation.verify(read)).resolves.toBeNull()
  await expect(observation.verify(read)).resolves.toBeNull()
  cookieJar[BANANAROUTER_ACCESS_TOKEN_COOKIE] = "%ZZ"
  expect(bananaRouterBrowserIdentity.observe(target)).toBeNull()
})

it("does not start an already cancelled profile request or trust a non-object response", async () => {
  await expect(
    extractor.extract({
      url: CONSOLE_ORIGIN,
      siteTypeHint: SITE_TYPES.BANANAROUTER,
      abortSignal: AbortSignal.abort(),
    }),
  ).resolves.toBeNull()
  expect(fetchMock).not.toHaveBeenCalled()
  fetchMock.mockResolvedValueOnce(new Response("null"))
  await expect(extractor.extract(context())).resolves.toBeNull()
})

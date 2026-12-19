import { http, HttpResponse } from "msw"
import { beforeAll, expect, it, vi } from "vitest"

import { completeAutoDetectedAccount } from "~/services/accounts/autoDetectCompletion/completion"
import { WEIWAN_ORIGINS } from "~/services/accountSiteDefinitions/identifiers"
import { weiwanContentSessionExtractor as extractor } from "~/services/accountSiteOnboarding/contentSession/weiwan"
import { weiwanBrowserIdentity as identity } from "~/services/apiAdapters/weiwan/browserIdentity"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"
import { installCookieTransport } from "~~/tests/test-utils/cookieTransport"

const origin = "https://weiwan.me"
const context = { url: origin + "/dashboard", siteTypeHint: "weiwan" as const }
const session = {
  success: true,
  data: {
    authenticated: true,
    user: { id: "42", username: "Member", access_token: "ignored" },
  },
}

beforeAll(() => {
  installCookieTransport("storefront_qiyu_customer", "weiwan.me")
})

it.each(WEIWAN_ORIGINS)(
  "revalidates the signed-in identity on %s without caching or exposing secrets",
  async (url) => {
    const endpoint = url + "/api/storefront/session"
    server.use(http.get(endpoint, () => HttpResponse.json(session)))
    expect(extractor.canExtract({ ...context, url })).toBe(true)
    expect(await extractor.extract({ ...context, url })).toEqual({
      userId: "42",
      user: { id: "42", username: "Member" },
      siteTypeHint: "weiwan",
    })
    const input = {
      origin: url,
      siteType: "weiwan" as const,
      candidateUserIds: ["42"],
    }
    expect(identity.canObserve(input)).toBe(true)
    expect(identity.canObserve({ ...input, siteType: "new-api" })).toBe(false)
    expect(
      identity.canObserve({ ...input, origin: "https://other.example" }),
    ).toBe(false)
    const observed = identity.observe(input)!
    expect(observed.cacheResult).toBe(false)
    const read = vi
      .fn()
      .mockResolvedValueOnce(session)
      .mockResolvedValueOnce(null)
    expect(await observed.verify(read)).toBe("42")
    expect(read).toHaveBeenCalledWith({ url: endpoint })
    expect(await observed.verify(read)).toBeNull()
  },
)

it("completes the detected account with the verified Cookie identity and no token", async () => {
  server.use(
    http.get(origin + "/api/storefront/session", () =>
      HttpResponse.json(session),
    ),
    http.get(origin + "/api/storefront/checkin", () =>
      HttpResponse.json({
        success: true,
        data: { checked_in: false, reward: 20, calls: 20, unit: "点" },
      }),
    ),
  )
  const recovery = vi.fn()
  const account = await completeAutoDetectedAccount({
    url: origin,
    requestedAuthType: AuthTypeEnum.Cookie,
    detected: { userId: "42", siteType: "weiwan" },
    onRecoveryData: recovery,
  })
  expect(account).toMatchObject({
    userId: "42",
    username: "Member",
    authType: AuthTypeEnum.Cookie,
    siteName: "Weiwan storefront",
    accessToken: "",
  })
  expect(recovery).toHaveBeenCalledWith(
    expect.objectContaining({
      userId: "42",
      username: "Member",
      authType: AuthTypeEnum.Cookie,
    }),
  )
})

it("rejects invalid locations before sending a session request", async () => {
  expect(extractor.canExtract({ ...context, siteTypeHint: "new-api" })).toBe(
    false,
  )
  for (const url of ["", "malformed", "https://other.example/"]) {
    expect(extractor.canExtract({ ...context, url })).toBe(false)
    expect(await extractor.extract({ ...context, url })).toBeNull()
  }
})

it.each([
  new HttpResponse(null, { status: 401 }),
  HttpResponse.json({ success: true, data: { authenticated: false } }),
  HttpResponse.error(),
])(
  "does not expose an identity after failed session verification",
  async (response) => {
    server.use(http.get(origin + "/api/storefront/session", () => response))
    expect(await extractor.extract(context)).toBeNull()
  },
)

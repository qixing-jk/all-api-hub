import { http, HttpResponse } from "msw"
import { expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { getAccountSiteDefinition } from "~/services/accountSiteDefinitions/registry"
import { xiaoenContentSessionExtractor as extractor } from "~/services/accountSiteOnboarding/contentSession/xiaoen"
import { xiaoenBrowserIdentity } from "~/services/apiAdapters/xiaoen/browserIdentity"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"

const origin = "https://free.supxh.xin"
const context = { url: `${origin}/dashboard`, siteTypeHint: SITE_TYPES.XIAOEN }

it("rejects malformed URLs and unrelated site types before extraction", () => {
  expect(extractor.canExtract({ ...context, url: "invalid-url" })).toBe(false)
  expect(extractor.canExtract({ ...context, url: "" })).toBe(false)
  expect(
    extractor.canExtract({ ...context, siteTypeHint: SITE_TYPES.NEW_API }),
  ).toBe(false)
  expect(
    xiaoenBrowserIdentity.canObserve({
      origin: "file:///not-a-console",
      siteType: SITE_TYPES.XIAOEN,
      candidateUserIds: [],
    }),
  ).toBe(false)
  expect(
    xiaoenBrowserIdentity.canObserve({
      origin,
      siteType: SITE_TYPES.NEW_API,
      candidateUserIds: [],
    }),
  ).toBe(false)
})

it.each([
  "file:///not-a-console",
  "https://user@go.toter.me",
  "https://user:pass@another.example",
])(
  "skips identity requests outside the console boundary at %s",
  async (url) => {
    const input = { ...context, url }
    expect(extractor.canExtract(input)).toBe(false)
    const fetch = vi.spyOn(globalThis, "fetch")
    try {
      expect(await extractor.extract(input)).toBeNull()
      expect(fetch).not.toHaveBeenCalled()
    } finally {
      fetch.mockRestore()
    }
  },
)

it.each([origin, "https://go.toter.me", "http://another.example:8443"])(
  "detects only the Cookie identity at %s",
  async (origin) => {
    const context = {
      url: `${origin}/dashboard`,
      siteTypeHint: SITE_TYPES.XIAOEN,
    }
    expect(
      xiaoenBrowserIdentity.canObserve({
        origin,
        siteType: SITE_TYPES.XIAOEN,
        candidateUserIds: [],
      }),
    ).toBe(true)
    expect(
      getAccountSiteDefinition(SITE_TYPES.XIAOEN)?.productProfile?.auth,
    ).toMatchObject({
      defaultAuthType: AuthTypeEnum.Cookie,
      allowedAuthTypes: [AuthTypeEnum.Cookie],
    })
    server.use(
      http.get(`${origin}/api/auth/me`, () =>
        HttpResponse.json({
          success: true,
          data: { id: "opaque-user", username: "Member", apiKey: "sk-private" },
        }),
      ),
    )
    expect(extractor.canExtract(context)).toBe(true)
    expect(await extractor.extract(context)).toEqual({
      userId: "opaque-user",
      user: { id: "opaque-user", username: "Member" },
      siteTypeHint: "xiaoen",
    })
  },
)

it("does not follow a console redirect to another signed-in account", async () => {
  const other = vi.fn(() =>
    HttpResponse.json({
      success: true,
      data: { id: "other", username: "Other" },
    }),
  )
  const target = "https://go.toter.me/api/auth/me"
  server.use(
    http.get(`${origin}/api/auth/me`, () => HttpResponse.redirect(target)),
    http.get(target, other),
  )
  expect(await extractor.extract(context)).toBeNull()
  expect(other).not.toHaveBeenCalled()
})

it.each([
  HttpResponse.json({ success: false, message: "未登录" }),
  HttpResponse.json({ success: true, data: { id: 123, username: "Member" } }),
  HttpResponse.error(),
  new HttpResponse(null, { status: 401 }),
])("does not onboard without a valid live identity", async (response) => {
  server.use(http.get(`${origin}/api/auth/me`, () => response))
  expect(await extractor.extract(context)).toBeNull()
})

it("revalidates the current Cookie identity without cached results", async () => {
  const observation = xiaoenBrowserIdentity.observe({
    origin,
    siteType: SITE_TYPES.XIAOEN,
    candidateUserIds: ["opaque-user"],
  })!
  const read = vi
    .fn()
    .mockResolvedValueOnce({
      success: true,
      data: { id: "opaque-user", username: "Member" },
    })
    .mockResolvedValueOnce({ success: false })
  expect(observation.cacheResult).toBe(false)
  expect(await observation.verify(read)).toBe("opaque-user")
  expect(await observation.verify(read)).toBeNull()
  expect(read).toHaveBeenCalledWith({ url: `${origin}/api/auth/me` })
})

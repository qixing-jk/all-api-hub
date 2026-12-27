import { http, HttpResponse } from "msw"
import { afterEach, beforeAll, expect, it, vi } from "vitest"

import { SITE_TYPES, type AccountSiteType } from "~/constants/siteType"
import enAccount from "~/locales/en/account.json"
import enMessages from "~/locales/en/messages.json"
import type { RefreshAccountResult } from "~/services/accounts/accountDataModel"
import { bindSavedAccountRequest } from "~/services/accounts/accountSiteProfile/authSession"
import { ACCOUNT_REFRESH_FAILURE_MODES } from "~/services/accounts/refresh/constants"
import {
  DAHL_WEB_ORIGIN,
  FOXCODE_WEB_ORIGIN,
  ROUTERPARK_SESSION_COOKIE_NAME,
  ROUTERPARK_WEB_ORIGIN,
  WEIWAN_ORIGINS,
  XIAOEN_HOSTNAMES,
} from "~/services/accountSiteDefinitions/identifiers"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import i18n from "~/utils/i18n/core"
import { server } from "~~/tests/msw/server"
import { installCookieTransport } from "~~/tests/test-utils/cookieTransport"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

const XIAOEN_WEB_ORIGIN = `https://${XIAOEN_HOSTNAMES[0]}`

beforeAll(() => {
  i18n.addResourceBundle("en", "account", enAccount)
  i18n.addResourceBundle("en", "messages", enMessages)
})

afterEach(() => {
  vi.restoreAllMocks()
})

type Read = { endpoint: string; cookie: string | null }

type SiteCase = {
  siteType: AccountSiteType
  origin: string
  cookieName: string
  userId: string
  otherUserId: string
  savedCookie: string
  /** Register the site's console handlers; the browser cookie is always valid. */
  serve: (reads: Read[], browserUserId: string) => void
  expectSuccess: (result: RefreshAccountResult) => void
}

const dahlUserId = "00000000-0000-4000-8000-000000000001"
const routerParkUserId = "0f9f4d1e-6a3b-4c58-9d27-2b8e5a7c1f30"

const cases: {
  dahl: SiteCase
  xiaoen: SiteCase
  foxcode: SiteCase
  weiwan: SiteCase
  routerpark: SiteCase
  pmplan: SiteCase
} = {
  dahl: {
    siteType: SITE_TYPES.DAHL,
    origin: DAHL_WEB_ORIGIN,
    cookieName: "dahl_session",
    userId: dahlUserId,
    otherUserId: "00000000-0000-4000-8000-000000000002",
    savedCookie: "dahl_session=expired",
    serve(reads, browserUserId) {
      server.use(
        http.get(DAHL_WEB_ORIGIN + "/v1/account", ({ request }) => {
          const cookie = request.headers.get("cookie")
          reads.push({ endpoint: "/v1/account", cookie })
          if (cookie === "dahl_session=expired")
            return HttpResponse.json(
              {
                error: {
                  code: "invalid_api_key",
                  message: "not signed in",
                  type: "authentication_error",
                },
              },
              { status: 401 },
            )
          return HttpResponse.json({
            user: { user_id: browserUserId, username: "member" },
            token_balance: 100,
            tokens_on_keys: 50,
          })
        }),
      )
    },
    expectSuccess(result) {
      expect(result.success).toBe(true)
      if (!result.success) return
      expect(result.data.balance?.positions).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: "total",
            amount: expect.objectContaining({ status: "known", value: "150" }),
          }),
        ]),
      )
    },
  },
  xiaoen: {
    siteType: SITE_TYPES.XIAOEN,
    origin: XIAOEN_WEB_ORIGIN,
    cookieName: "auth_token",
    userId: "sample-account",
    otherUserId: "other-valid-account",
    savedCookie: "auth_token=expired",
    serve(reads, browserUserId) {
      server.use(
        http.get(XIAOEN_WEB_ORIGIN + "/api/auth/me", ({ request }) => {
          const cookie = request.headers.get("cookie")
          reads.push({ endpoint: "/api/auth/me", cookie })
          if (cookie === "auth_token=expired")
            return HttpResponse.json(
              { success: false, message: "未登录" },
              { status: 401 },
            )
          return HttpResponse.json({
            success: true,
            data: {
              id: browserUserId,
              username: "member",
              quota: 30,
              permanentQuota: 20,
              dailyQuota: 10,
            },
          })
        }),
      )
    },
    expectSuccess(result) {
      expect(result.success).toBe(true)
      if (!result.success) return
      expect(result.data.balance?.positions).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: "available",
            amount: expect.objectContaining({ status: "known", value: "30" }),
          }),
        ]),
      )
    },
  },
  foxcode: {
    siteType: SITE_TYPES.FOXCODE,
    origin: FOXCODE_WEB_ORIGIN,
    cookieName: "auth_token",
    userId: "sample-cuid-account",
    otherUserId: "other-valid-cuid",
    savedCookie: "auth_token=expired",
    serve(reads, browserUserId) {
      const user = { id: browserUserId, name: "member" }
      server.use(
        http.get(FOXCODE_WEB_ORIGIN + "/api/auth/me", ({ request }) => {
          const cookie = request.headers.get("cookie")
          reads.push({ endpoint: "/api/auth/me", cookie })
          if (cookie === "auth_token=expired")
            return HttpResponse.json(
              {
                error: true,
                url: FOXCODE_WEB_ORIGIN + "/api/auth/me",
                statusCode: 401,
                statusMessage: "未提供授权令牌",
                message: "未提供授权令牌",
              },
              { status: 401 },
            )
          return HttpResponse.json({ success: true, data: { user } })
        }),
        http.get(FOXCODE_WEB_ORIGIN + "/api/user/dashboard", ({ request }) => {
          reads.push({
            endpoint: "/api/user/dashboard",
            cookie: request.headers.get("cookie"),
          })
          return HttpResponse.json({
            success: true,
            data: { user, subscription: { active: [] } },
          })
        }),
      )
    },
    expectSuccess(result) {
      expect(result.success).toBe(true)
      if (!result.success) return
      expect(result.data.allowances?.entries).toEqual([])
    },
  },
  weiwan: {
    siteType: SITE_TYPES.WEIWAN,
    origin: WEIWAN_ORIGINS[0],
    cookieName: "storefront_qiyu_customer",
    userId: "3956",
    otherUserId: "9999",
    savedCookie: "storefront_qiyu_customer=expired",
    serve(reads, browserUserId) {
      server.use(
        http.get(
          WEIWAN_ORIGINS[0] + "/api/storefront/session",
          ({ request }) => {
            const cookie = request.headers.get("cookie")
            reads.push({ endpoint: "/api/storefront/session", cookie })
            if (cookie === "storefront_qiyu_customer=expired")
              return HttpResponse.json({
                success: true,
                message: "",
                data: { authenticated: false },
              })
            return HttpResponse.json({
              success: true,
              message: "",
              data: {
                authenticated: true,
                user: {
                  id: Number(browserUserId),
                  username: `sf_user_${browserUserId}`,
                },
              },
            })
          },
        ),
        http.get(
          WEIWAN_ORIGINS[0] + "/api/storefront/account",
          ({ request }) => {
            reads.push({
              endpoint: "/api/storefront/account",
              cookie: request.headers.get("cookie"),
            })
            return HttpResponse.json({
              success: true,
              message: "",
              data: {
                site_id: "qiyu",
                unit: "points",
                remaining_count: 40,
                paid_count: 0,
                gift_count: 40,
                usage_count: 0,
              },
            })
          },
        ),
      )
    },
    expectSuccess(result) {
      expect(result.success).toBe(true)
      if (!result.success) return
      expect(result.data.balance?.positions).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: "available",
            amount: expect.objectContaining({ status: "known", value: "40" }),
          }),
        ]),
      )
    },
  },
  routerpark: {
    siteType: SITE_TYPES.ROUTERPARK,
    origin: ROUTERPARK_WEB_ORIGIN,
    cookieName: ROUTERPARK_SESSION_COOKIE_NAME,
    userId: routerParkUserId,
    otherUserId: "00000000-0000-4000-8000-000000000002",
    savedCookie: `${ROUTERPARK_SESSION_COOKIE_NAME}=expired`,
    serve(reads, browserUserId) {
      const session = {
        user: {
          id: browserUserId,
          name: "member",
          email: "member@example.com",
          createdAt: 1783582668000,
        },
        expires: "2027-11-27T12:01:13.061Z",
      }
      const stats = {
        success: true,
        data: {
          balance: { amount: 3000, amount_usd: "30.00" },
          usage: {
            daily_spend: 0,
            daily_spend_usd: "0.00",
            daily_requests: 0,
            daily_tokens: 0,
            total_spend: 1250,
            total_spend_usd: "12.50",
            total_requests: 12,
            total_tokens: 4096,
          },
        },
      }
      server.use(
        http.get(ROUTERPARK_WEB_ORIGIN + "/api/auth/session", ({ request }) => {
          const cookie = request.headers.get("cookie")
          reads.push({ endpoint: "/api/auth/session", cookie })
          if (cookie === `${ROUTERPARK_SESSION_COOKIE_NAME}=expired`)
            return HttpResponse.json(null)
          return HttpResponse.json(session)
        }),
        http.get(ROUTERPARK_WEB_ORIGIN + "/api/user/stats", ({ request }) => {
          reads.push({
            endpoint: "/api/user/stats",
            cookie: request.headers.get("cookie"),
          })
          return HttpResponse.json(stats)
        }),
      )
    },
    expectSuccess(result) {
      expect(result.success).toBe(true)
      if (!result.success) return
      expect(result.data.balance?.positions).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: "balance",
            amount: expect.objectContaining({ status: "known", value: "30" }),
          }),
        ]),
      )
    },
  },
  pmplan: {
    siteType: SITE_TYPES.PMPLAN,
    origin: "https://plan.pmcat.top",
    cookieName: "pmplan_session",
    userId: "661",
    otherUserId: "999",
    savedCookie: "pmplan_session=expired",
    serve(reads, browserUserId) {
      server.use(
        http.get("https://plan.pmcat.top/api/me", ({ request }) => {
          const cookie = request.headers.get("cookie")
          reads.push({ endpoint: "/api/me", cookie })
          if (cookie === "pmplan_session=expired")
            return HttpResponse.json({ error: "unauthorized" }, { status: 401 })
          return HttpResponse.json({
            user: { id: Number(browserUserId), username: "member" },
            plan: { name: "Lite" },
            usage: {
              h5_used: 250000,
              h5_limit: 1000000,
              weekly_used: 500000,
              weekly_limit: 2000000,
              monthly_used: 1000000,
              monthly_limit: 5000000,
              requests_30d: 12,
              tokens_30d: 450,
            },
          })
        }),
      )
    },
    expectSuccess(result) {
      expect(result.success).toBe(true)
      if (!result.success) return
      expect(result.data.allowances?.entries).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: "h5" })]),
      )
    },
  },
}

function savedRequest(site: SiteCase) {
  return bindSavedAccountRequest(
    {
      baseUrl: site.origin,
      accountId: "saved",
      siteType: site.siteType,
      auth: {
        authType: AuthTypeEnum.Cookie,
        userId: site.userId,
        cookie: site.savedCookie,
      },
      cookieAuthSessionCookie: site.savedCookie,
      checkIn: buildSiteAccount().checkIn,
      includeTodayCashflow: false,
    },
    API_DIRECT_REQUEST_REASONS.CallerManaged,
  )
}

const refreshFor = (siteType: AccountSiteType) =>
  getSiteTypeCapabilities(siteType).account!.refresh!.refreshAccount

it.each(Object.entries(cases))(
  "borrows the verified browser Cookie once on a rejected %s saved read",
  async (_, site) => {
    const { cookies } = installCookieTransport(
      site.cookieName,
      new URL(site.origin).hostname,
    )
    const reads: Read[] = []
    site.serve(reads, site.userId)
    const request = savedRequest(site)
    const result = await refreshFor(site.siteType)(request)
    site.expectSuccess(result)
    expect(cookies).toHaveBeenCalled()
    expect(
      vi
        .mocked(cookies)
        .mock.calls.every(([query]) => query.domain && !query.url),
    ).toBe(true)
    expect(result).not.toHaveProperty("authUpdate")
    expect(result).toHaveProperty("checkInRequest")
    expect(request.auth.cookie).toBe(site.savedCookie)
    expect(reads[0]).toMatchObject({ cookie: site.savedCookie })
    expect(
      reads.slice(1).every((read) => read.cookie?.includes("browser-account")),
    ).toBe(true)
  },
)

it.each(Object.entries(cases))(
  "rejects another user's browser Cookie on a %s saved read without publishing or saving data",
  async (_, site) => {
    installCookieTransport(site.cookieName, new URL(site.origin).hostname)
    const reads: Read[] = []
    site.serve(reads, site.otherUserId)
    const result = await refreshFor(site.siteType)(savedRequest(site))
    expect(result).toMatchObject({
      success: false,
      failureMode: ACCOUNT_REFRESH_FAILURE_MODES.UnverifiedAccount,
    })
    expect(result).not.toHaveProperty("data")
    expect(result).not.toHaveProperty("authUpdate")
    expect(result).not.toHaveProperty("checkInRequest")
    expect(reads.length).toBe(2)
    expect(
      reads.slice(1).every((read) => read.cookie?.includes("browser-account")),
    ).toBe(true)
  },
)

it.each(Object.entries(cases))(
  "does not dispatch or borrow a cancelled %s saved read",
  async (_, site) => {
    const { cookies } = installCookieTransport(
      site.cookieName,
      new URL(site.origin).hostname,
    )
    const reads: Read[] = []
    site.serve(reads, site.userId)
    const result = await refreshFor(site.siteType)({
      ...savedRequest(site),
      abortSignal: AbortSignal.abort(),
    })
    expect(result.success).toBe(false)
    expect(reads).toEqual([])
    expect(cookies).not.toHaveBeenCalled()
  },
)

it.each([
  ["empty object", {}],
  ["missing user", { user: {} }],
  ["missing name", { user: { id: routerParkUserId } }],
])(
  "does not borrow browser Cookies for a malformed Routerpark identity (%s)",
  async (_, body) => {
    const { cookies } = installCookieTransport(
      ROUTERPARK_SESSION_COOKIE_NAME,
      "routerpark.com",
    )
    const reads: Read[] = []
    server.use(
      http.get(ROUTERPARK_WEB_ORIGIN + "/api/auth/session", ({ request }) => {
        reads.push({
          endpoint: "/api/auth/session",
          cookie: request.headers.get("cookie"),
        })
        return HttpResponse.json(body)
      }),
    )
    const result = await refreshFor(SITE_TYPES.ROUTERPARK)(
      savedRequest(cases.routerpark),
    )
    expect(result.success).toBe(false)
    expect(reads).toEqual([
      {
        endpoint: "/api/auth/session",
        cookie: cases.routerpark.savedCookie,
      },
    ])
    expect(cookies).not.toHaveBeenCalled()
  },
)

it("does not borrow browser Cookies for a generic Routerpark identity JSON 401", async () => {
  const { cookies } = installCookieTransport(
    ROUTERPARK_SESSION_COOKIE_NAME,
    "routerpark.com",
  )
  const reads: Read[] = []
  server.use(
    http.get(ROUTERPARK_WEB_ORIGIN + "/api/auth/session", ({ request }) => {
      reads.push({
        endpoint: "/api/auth/session",
        cookie: request.headers.get("cookie"),
      })
      return HttpResponse.json({ error: "Unauthorized" }, { status: 401 })
    }),
  )
  const result = await refreshFor(SITE_TYPES.ROUTERPARK)(
    savedRequest(cases.routerpark),
  )
  expect(result.success).toBe(false)
  expect(result.healthStatus.message).toContain("Unauthorized")
  expect(reads).toHaveLength(1)
  expect(cookies).not.toHaveBeenCalled()
})

it("does not borrow browser Cookies when Routerpark stats reject after a valid identity", async () => {
  const { cookies } = installCookieTransport(
    ROUTERPARK_SESSION_COOKIE_NAME,
    "routerpark.com",
  )
  const reads: Read[] = []
  server.use(
    http.get(ROUTERPARK_WEB_ORIGIN + "/api/auth/session", ({ request }) => {
      reads.push({
        endpoint: "/api/auth/session",
        cookie: request.headers.get("cookie"),
      })
      return HttpResponse.json({
        user: {
          id: routerParkUserId,
          name: "member",
          email: "member@example.com",
          createdAt: 1783582668000,
        },
        expires: "2027-11-27T12:01:13.061Z",
      })
    }),
    http.get(ROUTERPARK_WEB_ORIGIN + "/api/user/stats", ({ request }) => {
      reads.push({
        endpoint: "/api/user/stats",
        cookie: request.headers.get("cookie"),
      })
      return HttpResponse.json({ error: "请先登录" }, { status: 401 })
    }),
  )
  const result = await refreshFor(SITE_TYPES.ROUTERPARK)(
    savedRequest(cases.routerpark),
  )
  expect(result.success).toBe(false)
  expect(result.healthStatus.message).toContain("请先登录")
  expect(reads.map((read) => read.endpoint)).toEqual([
    "/api/auth/session",
    "/api/user/stats",
  ])
  expect(cookies).not.toHaveBeenCalled()
})

it("does not borrow browser Cookies for a PM-Plan proxy 401 carrying only a message", async () => {
  const { cookies } = installCookieTransport("pmplan_session", "plan.pmcat.top")
  const reads: Read[] = []
  server.use(
    http.get("https://plan.pmcat.top/api/me", ({ request }) => {
      reads.push({ endpoint: "/api/me", cookie: request.headers.get("cookie") })
      return HttpResponse.json({ message: "proxy" }, { status: 401 })
    }),
  )
  const result = await refreshFor(SITE_TYPES.PMPLAN)(savedRequest(cases.pmplan))
  expect(result.success).toBe(false)
  expect(result.healthStatus).toMatchObject({ status: "warning" })
  expect(result.healthStatus.message).toContain("proxy")
  expect(result.healthStatus.code).toBeUndefined()
  expect(reads).toHaveLength(1)
  expect(cookies).not.toHaveBeenCalled()
})

it("borrows for a PM-Plan structured error at a dashboard URL", async () => {
  installCookieTransport("pmplan_session", "plan.pmcat.top")
  const reads: Read[] = []
  server.use(
    http.get("https://plan.pmcat.top/api/me", ({ request }) => {
      const cookie = request.headers.get("cookie")
      reads.push({ endpoint: "/api/me", cookie })
      if (cookie === "pmplan_session=expired")
        return HttpResponse.json(
          { error: { message: "Expired session" } },
          { status: 401 },
        )
      return HttpResponse.json({
        user: { id: 661, username: "member" },
        plan: { name: "Lite" },
        usage: {
          h5_used: 250000,
          h5_limit: 1000000,
          weekly_used: 500000,
          weekly_limit: 2000000,
          monthly_used: 1000000,
          monthly_limit: 5000000,
          requests_30d: 12,
          tokens_30d: 450,
        },
      })
    }),
  )
  const result = await refreshFor(SITE_TYPES.PMPLAN)({
    ...savedRequest(cases.pmplan),
    baseUrl: cases.pmplan.origin + "/dashboard",
  })
  cases.pmplan.expectSuccess(result)
  expect(result).toHaveProperty("checkInRequest")
  expect(reads).toHaveLength(2)
})

it.each([
  [
    "dahl",
    "/v1/account",
    { error: { type: "authentication_error", message: "signed out" } },
    true,
  ],
  [
    "dahl",
    "/v1/account",
    { error: { type: "authentication_error", code: "invalid_api_key" } },
    false,
  ],
  [
    "dahl",
    "/v1/account",
    { error: { type: "authentication_error", message: " ", code: "?" } },
    false,
  ],
  [
    "foxcode",
    "/api/auth/me",
    { error: true, statusCode: 401, message: "signed out" },
    true,
  ],
  ["foxcode", "/api/auth/me", { error: true, statusCode: 401 }, false],
] as const)(
  "only retries an attributable rejection on %s %s %j",
  async (name, path, body, shouldRecover) => {
    const site = cases[name]
    const { cookies } = installCookieTransport(
      site.cookieName,
      new URL(site.origin).hostname,
    )
    site.serve([], site.userId)
    server.use(
      http.get(
        site.origin + path,
        () => HttpResponse.json(body, { status: 401 }),
        { once: true },
      ),
    )
    const result = await refreshFor(site.siteType)(savedRequest(site))
    expect(result.success).toBe(shouldRecover)
    expect(cookies.mock.calls.length > 0).toBe(shouldRecover)
  },
)

it.each([null, "other-valid-cuid", "sample-cuid-account"])(
  "accepts FoxCode plans only when the dashboard confirms the profile (%s)",
  async (id) => {
    const site = cases.foxcode
    const { cookies } = installCookieTransport(
      site.cookieName,
      new URL(site.origin).hostname,
    )
    server.use(
      http.get(site.origin + "/api/auth/me", () =>
        HttpResponse.json({
          success: true,
          data: { user: { id: site.userId, name: "member" } },
        }),
      ),
      http.get(site.origin + "/api/user/dashboard", () =>
        HttpResponse.json({
          success: true,
          data: {
            user: id ? { id, name: "member" } : null,
            subscription: { active: [null] },
          },
        }),
      ),
    )
    const result = await refreshFor(site.siteType)(savedRequest(site))
    expect(cookies).not.toHaveBeenCalled()
    if (id === site.userId) {
      expect(result.success).toBe(true)
      expect(
        result.data?.allowances?.entries[0]?.constraint.remaining.status,
      ).toBe("unknown")
    } else {
      expect(result.success).toBe(false)
      expect(result).not.toHaveProperty("data")
      if (id)
        expect(result).toMatchObject({
          failureMode: ACCOUNT_REFRESH_FAILURE_MODES.UnverifiedAccount,
        })
    }
  },
)

it("does not borrow for a malformed authenticated Weiwan profile", async () => {
  const site = cases.weiwan
  const { cookies } = installCookieTransport(
    site.cookieName,
    new URL(site.origin).hostname,
  )
  server.use(
    http.get(site.origin + "/api/storefront/session", () =>
      HttpResponse.json({
        success: true,
        data: { authenticated: true, user: null },
      }),
    ),
  )
  expect((await refreshFor(site.siteType)(savedRequest(site))).success).toBe(
    false,
  )
  expect(cookies).not.toHaveBeenCalled()
})

it.each(Object.entries(cases))(
  "does not read browser Cookies for a challenge or forbidden answer on %s",
  async (_, site) => {
    const { cookies } = installCookieTransport(
      site.cookieName,
      new URL(site.origin).hostname,
    )
    for (const reply of [
      () =>
        new HttpResponse(null, {
          status: 401,
          headers: { "cf-mitigated": "challenge" },
        }),
      () => HttpResponse.json({ error: "denied" }, { status: 403 }),
    ]) {
      server.use(
        http.get(
          site.origin +
            (site.siteType === SITE_TYPES.DAHL
              ? "/v1/account"
              : site.siteType === SITE_TYPES.XIAOEN ||
                  site.siteType === SITE_TYPES.FOXCODE
                ? "/api/auth/me"
                : site.siteType === SITE_TYPES.WEIWAN
                  ? "/api/storefront/session"
                  : site.siteType === SITE_TYPES.ROUTERPARK
                    ? "/api/auth/session"
                    : "/api/me"),
          () => reply(),
        ),
      )
      expect(
        (await refreshFor(site.siteType)(savedRequest(site))).success,
      ).toBe(false)
    }
    expect(cookies).not.toHaveBeenCalled()
  },
)

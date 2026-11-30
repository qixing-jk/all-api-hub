import { http, HttpResponse } from "msw"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { QUOTA_PER_USD } from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import type { ApiServiceAccountRequest } from "~/services/accounts/accountDataModel"
import { ROUTERPARK_SESSION_COOKIE_NAME } from "~/services/accountSiteDefinitions/identifiers"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import {
  createKey,
  deleteKey,
  fetchAccountData,
  fetchCheckInState,
  fetchInviteLink,
  fetchKeys,
  updateKey,
} from "~/services/apiService/routerpark"
import { fetchAnnouncements } from "~/services/apiService/routerpark/announcements"
import {
  readRouterPark,
  withRouterParkSession,
} from "~/services/apiService/routerpark/transport"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum, SiteHealthStatus } from "~/types"
import { server } from "~~/tests/msw/server"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import { installCookieTransport } from "~~/tests/test-utils/cookieTransport"

const origin = "https://routerpark.com"
const userId = "0f9f4d1e-6a3b-4c58-9d27-2b8e5a7c1f30"
const request = {
  baseUrl: origin,
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  accountId: "acc-routerpark",
  auth: { authType: AuthTypeEnum.Cookie, userId },
}
const session = {
  user: {
    id: userId,
    name: "hang qi",
    email: "user@example.com",
    image: "https://example.invalid/avatar.png",
    createdAt: 1783582668000,
  },
  expires: "2026-11-27T12:01:13.061Z",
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
      daily_cache_hits: 0,
      monthly_spend: 0,
      monthly_spend_usd: "0.00",
      monthly_requests: 0,
      monthly_tokens: 0,
      monthly_cache_hits: 0,
      total_spend: 1250,
      total_spend_usd: "12.50",
      total_requests: 12,
      total_tokens: 4096,
    },
    limits: {
      daily_spend_limit: 10000,
      daily_spend_limit_usd: "100.00",
      daily_request_limit: 500,
      monthly_spend_limit: 50000,
      monthly_spend_limit_usd: "500.00",
      monthly_request_limit: 10000,
    },
    remaining: {
      daily_spend_remaining: 10000,
      daily_spend_remaining_usd: "100.00",
      monthly_spend_remaining: 50000,
      monthly_spend_remaining_usd: "500.00",
    },
  },
}
const keyRow = {
  id: "5acd8e70-3957-4869-9de2-6c92aa3894a6",
  key: "sk-abcdefghijklmnopqrstuvwx0123456789ABCDEFGHIJKLMN",
  name: "probe",
  userId,
  group: null,
  status: "active",
  expiresAt: null,
  quota: 2500,
  usedQuota: 300,
  unlimitedQuota: false,
  requestCount: 7,
  allowedModels: null,
  ipWhitelist: null,
  rateLimit: null,
  isPublic: false,
  description: null,
  lastUsedAt: null,
  createdAt: "2026-10-28T12:39:09.112Z",
  updatedAt: "2026-10-28T12:39:09.112Z",
}

const useAccountApi = () =>
  server.use(
    http.get(`${origin}/api/auth/session`, () => HttpResponse.json(session)),
    http.get(`${origin}/api/user/stats`, () => HttpResponse.json(stats)),
  )

describe("Router Park account console", () => {
  let boundary: ReturnType<typeof installCookieTransport>

  beforeEach(() => {
    boundary = installCookieTransport(
      ROUTERPARK_SESSION_COOKIE_NAME,
      "routerpark.com",
    )
    boundary.cookies.mockResolvedValue([
      {
        name: ROUTERPARK_SESSION_COOKIE_NAME,
        value: "console-session",
        domain: "routerpark.com",
        path: "/",
        secure: true,
        httpOnly: true,
        hostOnly: true,
        session: false,
        sameSite: "lax",
        storeId: "0",
        firstPartyDomain: "",
        expirationDate: Date.now() / 1000 + 3600,
      },
    ])
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it("preserves the console USD balance and lifetime cost with their reported source", async () => {
    useAccountApi()
    const data = await fetchAccountData({
      ...request,
      checkIn: buildCheckInConfig(),
    } as ApiServiceAccountRequest)

    expect(data.quota).toBeUndefined()
    expect(data.balance?.positions).toEqual([
      expect.objectContaining({
        asset: { kind: "currency", code: "USD" },
        amount: expect.objectContaining({
          status: "known",
          value: "30",
          source: expect.objectContaining({
            adapter: "routerpark",
            operation: "/api/user/stats",
            inputs: ["balance.amount_usd"],
          }),
        }),
      }),
    ])
    expect(data.usage).toMatchObject({
      scope: "lifetime",
      totalRequests: 12,
      totalTokens: 4096,
      cost: {
        asset: { kind: "currency", code: "USD" },
        amount: { status: "known", value: "12.5" },
      },
    })
  })

  it("preserves site-today usage without attributing it to the local calendar", async () => {
    server.use(
      http.get(`${origin}/api/auth/session`, () => HttpResponse.json(session)),
      http.get(`${origin}/api/user/stats`, () =>
        HttpResponse.json({
          ...stats,
          data: {
            ...stats.data,
            usage: {
              ...stats.data.usage,
              daily_spend: 125,
              daily_spend_usd: "1.25",
              daily_requests: 3,
              daily_tokens: 1024,
            },
          },
        }),
      ),
    )
    const data = await fetchAccountData({
      ...request,
      checkIn: buildCheckInConfig(),
    } as ApiServiceAccountRequest)

    expect(data.today_quota_consumption).toBeCloseTo(1.25 * QUOTA_PER_USD)
    expect(data.today_requests_count).toBe(3)
    expect(
      data.today_prompt_tokens + data.today_completion_tokens,
    ).toBeGreaterThan(0)
    expect(data.todayStatsAvailability).toMatchObject({
      consumption: { status: "unavailable", reason: "wrong_period" },
      requests: { status: "unavailable", reason: "wrong_period" },
      tokens: { status: "unavailable", reason: "wrong_period" },
      income: { status: "unavailable" },
    })
    // The site publishes no per-day award total, so income stays unavailable
    // rather than being reported as a zero.
    expect(data.today_income).toBe(0)
    expect(data.usageObservations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          scope: "site_today",
          totalRequests: 3,
          totalTokens: 1024,
          cost: expect.objectContaining({
            asset: { kind: "currency", code: "USD" },
            amount: expect.objectContaining({ status: "known", value: "1.25" }),
          }),
        }),
        expect.objectContaining({
          scope: "lifetime",
          cost: expect.objectContaining({
            amount: expect.objectContaining({ value: "12.5" }),
          }),
        }),
      ]),
    )
    expect(data.settledConsumption).toBeUndefined()
  })

  it("rejects a balance whose cents and dollar representations disagree", async () => {
    server.use(
      http.get(`${origin}/api/auth/session`, () => HttpResponse.json(session)),
      http.get(`${origin}/api/user/stats`, () =>
        HttpResponse.json({
          ...stats,
          data: {
            ...stats.data,
            balance: { amount: 3000, amount_usd: "99.00" },
          },
        }),
      ),
    )
    await expect(
      fetchAccountData({
        ...request,
        checkIn: buildCheckInConfig(),
      } as ApiServiceAccountRequest),
    ).rejects.toBeInstanceOf(ApiError)
  })

  it("rejects incoherent usage instead of reading a missing value as zero", async () => {
    server.use(
      http.get(`${origin}/api/auth/session`, () => HttpResponse.json(session)),
      http.get(`${origin}/api/user/stats`, () =>
        HttpResponse.json({
          ...stats,
          data: {
            ...stats.data,
            usage: { ...stats.data.usage, total_tokens: "4096" },
          },
        }),
      ),
    )
    await expect(
      fetchAccountData({
        ...request,
        checkIn: buildCheckInConfig(),
      } as ApiServiceAccountRequest),
    ).rejects.toBeInstanceOf(ApiError)
  })

  it("refuses an anonymous session instead of reporting another identity", async () => {
    server.use(
      http.get(`${origin}/api/auth/session`, () => HttpResponse.json(null)),
    )
    await expect(fetchKeys(request)).rejects.toMatchObject({
      statusCode: 401,
    })
  })

  it("refuses a console session belonging to a different account", async () => {
    useAccountApi()
    await expect(
      fetchKeys({
        ...request,
        auth: {
          authType: AuthTypeEnum.Cookie,
          userId: "00000000-0000-4000-8000-000000000001",
        },
      }),
    ).rejects.toMatchObject({ code: API_ERROR_CODES.ACCOUNT_IDENTITY_MISMATCH })
  })

  it("keeps the inventory secret so runtime-key export needs no reveal route", async () => {
    server.use(
      http.get(`${origin}/api/auth/session`, () => HttpResponse.json(session)),
      http.get(`${origin}/api/user/api-keys`, () =>
        HttpResponse.json([keyRow]),
      ),
    )
    await expect(fetchKeys(request)).resolves.toEqual([
      expect.objectContaining({
        id: keyRow.id,
        secret: keyRow.key,
        quota: 2500,
        usedQuota: 300,
        unlimitedQuota: false,
        requestCount: 7,
        createdAt: Date.parse(keyRow.createdAt),
      }),
    ])
  })

  it("sends cents and the unlimited sentinel the console expects", async () => {
    let body: unknown
    server.use(
      http.get(`${origin}/api/auth/session`, () => HttpResponse.json(session)),
      http.post(`${origin}/api/user/api-keys`, async ({ request: req }) => {
        body = await req.json()
        return HttpResponse.json({ ...keyRow, quota: 5000 })
      }),
    )
    await createKey(request, {
      name: "  created  ",
      quota: 5000,
      unlimitedQuota: false,
    })
    expect(body).toEqual({
      name: "created",
      quota: 5000,
      unlimitedQuota: false,
    })
  })

  it("writes only the fields the console actually persists", async () => {
    let method: string | undefined
    let body: unknown
    let url: string | undefined
    server.use(
      http.get(`${origin}/api/auth/session`, () => HttpResponse.json(session)),
      http.patch(
        `${origin}/api/user/api-keys/:id`,
        async ({ request: req }) => {
          method = req.method
          url = new URL(req.url).pathname
          body = await req.json()
          return HttpResponse.json({
            ...keyRow,
            name: "renamed",
            status: "inactive",
            quota: 0,
            unlimitedQuota: true,
          })
        },
      ),
    )
    const updated = await updateKey(request, keyRow.id, {
      name: "renamed",
      quota: 0,
      unlimitedQuota: true,
      status: "inactive",
    })
    expect(method).toBe("PATCH")
    expect(url).toBe(`/api/user/api-keys/${keyRow.id}`)
    expect(body).toEqual({
      name: "renamed",
      quota: 0,
      unlimitedQuota: true,
      status: "inactive",
    })
    expect(updated).toMatchObject({
      name: "renamed",
      status: "inactive",
      quota: null,
      unlimitedQuota: true,
    })
  })

  it("removes a key through the console's own delete route", async () => {
    let method: string | undefined
    server.use(
      http.get(`${origin}/api/auth/session`, () => HttpResponse.json(session)),
      http.delete(`${origin}/api/user/api-keys/:id`, ({ request: req }) => {
        method = req.method
        return HttpResponse.json({ success: true })
      }),
    )
    await expect(deleteKey(request, keyRow.id)).resolves.toBeUndefined()
    expect(method).toBe("DELETE")
  })

  it("builds the invite link from the account's own code", async () => {
    server.use(
      http.get(`${origin}/api/auth/session`, () => HttpResponse.json(session)),
      http.get(`${origin}/api/user/invite-stats`, ({ request: req }) => {
        expect(new URL(req.url).searchParams.get("userId")).toBe(userId)
        return HttpResponse.json({
          inviteCode: "abcd1234",
          inviteCount: 0,
          totalEarned: 0,
          balance: 3000,
          invitees: [],
        })
      }),
    )
    await expect(fetchInviteLink(request)).resolves.toBe(
      "https://routerpark.com/login?aff=abcd1234",
    )
  })

  it("reads check-in status without performing the claim", async () => {
    const methods: string[] = []
    server.use(
      http.get(`${origin}/api/auth/session`, () => HttpResponse.json(session)),
      http.all(`${origin}/api/user/check-in`, ({ request: req }) => {
        methods.push(req.method)
        return HttpResponse.json({
          success: true,
          data: { totalCheckIns: 2, hasCheckedInToday: true },
        })
      }),
    )
    await expect(fetchCheckInState(request)).resolves.toEqual({
      totalCheckIns: 2,
      hasCheckedInToday: true,
    })
    expect(methods).toEqual(["GET"])
  })

  it("rejects a check-in status whose fields are missing", async () => {
    server.use(
      http.get(`${origin}/api/auth/session`, () => HttpResponse.json(session)),
      http.get(`${origin}/api/user/check-in`, () =>
        HttpResponse.json({ success: true, data: { totalCheckIns: 2 } }),
      ),
    )
    await expect(fetchCheckInState(request)).rejects.toBeInstanceOf(ApiError)
  })

  it("maps the public announcement feed without inventing timestamps", async () => {
    server.use(
      http.get(`${origin}/api/posts`, () =>
        HttpResponse.json({
          success: true,
          data: [
            {
              id: "de13db7f",
              name: "RSS 投稿指南",
              content: "# 指南",
              createdAt: "2026-07-13T08:19:57.000Z",
            },
            { id: "missing-content", name: "Skipped" },
            { id: "no-date", name: "No date", content: "body" },
          ],
        }),
      ),
    )
    await expect(fetchAnnouncements(request)).resolves.toEqual([
      expect.objectContaining({
        id: "de13db7f",
        title: "RSS 投稿指南",
        content: "# 指南",
        createdAt: Date.parse("2026-07-13T08:19:57.000Z"),
      }),
      { id: "no-date", title: "No date", content: "body" },
    ])
  })

  it("reports an HTTP failure with the console's own message", async () => {
    server.use(
      http.get(`${origin}/api/auth/session`, () => HttpResponse.json(session)),
      http.get(`${origin}/api/user/stats`, () =>
        HttpResponse.json({ error: "请先登录" }, { status: 401 }),
      ),
    )
    await expect(
      fetchAccountData({
        ...request,
        checkIn: buildCheckInConfig(),
      } as ApiServiceAccountRequest),
    ).rejects.toMatchObject({ message: "请先登录", statusCode: 401 })
  })

  it("surfaces the console's structured error envelope code", async () => {
    server.use(
      http.get(`${origin}/api/auth/session`, () => HttpResponse.json(session)),
      http.get(`${origin}/api/user/stats`, () =>
        HttpResponse.json(
          { error: { message: "Unauthorized", code: "missing_api_key" } },
          { status: 403 },
        ),
      ),
    )
    await expect(
      fetchAccountData({
        ...request,
        checkIn: buildCheckInConfig(),
      } as ApiServiceAccountRequest),
    ).rejects.toMatchObject({
      statusCode: 403,
      upstreamCode: "missing_api_key",
      message: "Unauthorized",
    })
  })

  it("rejects a request bound to another origin", async () => {
    await expect(
      fetchKeys({ ...request, baseUrl: "https://other.example.invalid" }),
    ).rejects.toMatchObject({ code: API_ERROR_CODES.FEATURE_UNSUPPORTED })
  })

  it("refuses to send a console route without the session cookie", async () => {
    boundary.cookies.mockResolvedValue([])
    await expect(fetchKeys(request)).rejects.toMatchObject({
      statusCode: 401,
    })
  })

  it("keeps every account route on the console origin", async () => {
    const capabilities = getSiteTypeCapabilities(SITE_TYPES.ROUTERPARK)
    expect(capabilities.family).toBe("routerpark")
    expect(capabilities.account?.keyResourceManagement).toBeDefined()
    expect(capabilities.account?.inviteLink).toBeDefined()
    expect(capabilities.site?.announcements).toBeDefined()
  })

  it("resolves public routes and only builds account routes for a saved identity", async () => {
    const bootstrap = getSiteTypeCapabilities(SITE_TYPES.ROUTERPARK).account!
      .bootstrap!
    const target = { baseUrl: origin, siteType: SITE_TYPES.ROUTERPARK } as const
    await expect(bootstrap.resolveRoutePath(target, "login")).resolves.toBe(
      "/login",
    )
    await expect(
      bootstrap.resolveRoutePath(target, "siteAnnouncements"),
    ).resolves.toBe("/bbs?type=announcement")
    await expect(
      bootstrap.resolveRoutePath(target, "accessToken"),
    ).resolves.toBeNull()
    await expect(
      bootstrap.resolveRoutePath(target, "checkIn"),
    ).resolves.toBeNull()
    await expect(
      bootstrap.resolveRoutePath({ ...target, userId: ` ${userId} ` }, "usage"),
    ).resolves.toBe(`/user/${userId}/console`)
    await expect(
      bootstrap.getOrCreateAccessToken(request),
    ).rejects.toMatchObject({ code: API_ERROR_CODES.FEATURE_UNSUPPORTED })
  })

  it("keeps check-in support unknown for unsupported credentials or unusable status", async () => {
    const bootstrap = getSiteTypeCapabilities(SITE_TYPES.ROUTERPARK).account!
      .bootstrap!
    const endpoint = `${origin}/api/user/check-in`
    const checkIn = vi.fn(() =>
      HttpResponse.json({
        success: true,
        data: { totalCheckIns: 2, hasCheckedInToday: false },
      }),
    )
    server.use(
      http.get(`${origin}/api/auth/session`, () => HttpResponse.json(session)),
      http.get(endpoint, checkIn),
    )
    await expect(
      bootstrap.fetchCheckInSupport(
        {
          ...request,
          auth: { authType: AuthTypeEnum.AccessToken, accessToken: "fixture" },
        },
        {},
      ),
    ).resolves.toBeUndefined()
    expect(checkIn).not.toHaveBeenCalled()
    await expect(bootstrap.fetchCheckInSupport(request, {})).resolves.toBe(true)
    server.use(http.get(endpoint, () => HttpResponse.json({ success: false })))
    await expect(
      bootstrap.fetchCheckInSupport(request, {}),
    ).resolves.toBeUndefined()
  })

  it.each([
    null,
    { balance: null, usage: stats.data.usage },
    { balance: stats.data.balance, usage: null },
    { ...stats.data, balance: { amount: 3000, amount_usd: "30 dollars" } },
  ])(
    "reports malformed account balances as unhealthy instead of zero (%j)",
    async (data) => {
      server.use(
        http.get(`${origin}/api/auth/session`, () =>
          HttpResponse.json(session),
        ),
        http.get(`${origin}/api/user/stats`, () =>
          HttpResponse.json({ success: true, data }),
        ),
      )
      const refresh = getSiteTypeCapabilities(SITE_TYPES.ROUTERPARK).account!
        .refresh!
      await expect(
        refresh.refreshAccount({ ...request, checkIn: buildCheckInConfig() }),
      ).resolves.toMatchObject({
        success: false,
        healthStatus: { status: SiteHealthStatus.Unknown },
      })
    },
  )

  it.each([
    {},
    [{ ...keyRow, key: " " }],
    [{ ...keyRow, status: "unsupported" }],
    [{ ...keyRow, createdAt: "not-a-date" }],
    [keyRow, { ...keyRow, id: ` ${keyRow.id} ` }],
  ])("rejects ambiguous or incomplete key inventories (%j)", async (data) => {
    server.use(
      http.get(`${origin}/api/auth/session`, () => HttpResponse.json(session)),
      http.get(`${origin}/api/user/api-keys`, () => HttpResponse.json(data)),
    )
    await expect(fetchKeys(request)).rejects.toMatchObject({
      code: API_ERROR_CODES.JSON_PARSE_ERROR,
    })
  })

  it("rejects a missing invite code and non-list announcements through registered capabilities", async () => {
    const capabilities = getSiteTypeCapabilities(SITE_TYPES.ROUTERPARK)
    server.use(
      http.get(`${origin}/api/auth/session`, () => HttpResponse.json(session)),
      http.get(`${origin}/api/user/invite-stats`, () =>
        HttpResponse.json({ inviteCode: " " }),
      ),
      http.get(`${origin}/api/posts`, () =>
        HttpResponse.json({ success: true, data: {} }),
      ),
    )
    await expect(
      capabilities.account!.inviteLink!.fetchInviteLink({ request }),
    ).rejects.toMatchObject({ code: API_ERROR_CODES.JSON_PARSE_ERROR })
    await expect(
      capabilities.site!.announcements!.fetch(request),
    ).rejects.toMatchObject({ code: API_ERROR_CODES.JSON_PARSE_ERROR })
  })

  it.each([
    [429, { error: { message: " ", code: " " } }, API_ERROR_CODES.HTTP_429],
    [503, null, API_ERROR_CODES.HTTP_OTHER],
    [408, { error: null }, API_ERROR_CODES.HTTP_OTHER],
    [499, { error: null }, API_ERROR_CODES.HTTP_OTHER],
  ] as const)(
    "preserves the HTTP status when error details are absent (%s)",
    async (status, data, code) => {
      server.use(
        http.get(`${origin}/api/auth/session`, () =>
          HttpResponse.json(session),
        ),
        http.get(`${origin}/api/user/api-keys`, () =>
          HttpResponse.json(data, { status }),
        ),
      )
      await expect(fetchKeys(request)).rejects.toMatchObject({
        code,
        statusCode: status,
        upstreamCode: undefined,
      })
    },
  )

  it("shares a successful identity read only inside the same Cookie operation", async () => {
    const identity = vi.fn(() => HttpResponse.json(session))
    server.use(http.get(`${origin}/api/auth/session`, identity))
    const read = (scoped: typeof request) =>
      readRouterPark(scoped, "/api/auth/session")
    await withRouterParkSession(request, async (scoped) => {
      await expect(Promise.all([read(scoped), read(scoped)])).resolves.toEqual([
        session,
        session,
      ])
      expect(identity).toHaveBeenCalledOnce()
    })
    await expect(read(request)).resolves.toEqual(session)
    expect(identity).toHaveBeenCalledTimes(2)
  })

  it("rejects malformed JSON on a successful identity read and allows the next read", async () => {
    const identity = vi
      .fn()
      .mockImplementationOnce(() =>
        HttpResponse.text("<html>unexpected</html>"),
      )
      .mockImplementationOnce(() => HttpResponse.json(session))
    server.use(http.get(`${origin}/api/auth/session`, identity))
    await withRouterParkSession(request, async (scoped) => {
      await expect(
        readRouterPark(scoped, "/api/auth/session"),
      ).rejects.toMatchObject({ code: API_ERROR_CODES.JSON_PARSE_ERROR })
      await expect(
        readRouterPark(scoped, "/api/auth/session"),
      ).resolves.toEqual(session)
    })
    expect(identity).toHaveBeenCalledTimes(2)
  })
})

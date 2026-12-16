// Initialize provider registrations before exercising shared account flows.
import "~/services/checkin/autoCheckin/providers"

import { http, HttpResponse } from "msw"
import type { HttpHandler } from "msw"
import { afterEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import type { ApiServiceAccountRequest } from "~/services/accounts/accountDataModel"
import { bananaRouterCapabilities } from "~/services/apiAdapters/bananarouter"
import { fetchAccountData } from "~/services/apiService/bananarouter"
import { fetchBananaRouterAnnouncements } from "~/services/apiService/bananarouter/announcements"
import {
  BANANAROUTER_ENDPOINTS,
  BANANAROUTER_KEY_STATUSES,
} from "~/services/apiService/bananarouter/constants"
import { fetchBananaRouterIdentity } from "~/services/apiService/bananarouter/identity"
import {
  createBananaRouterKey,
  deleteBananaRouterKey,
  fetchBananaRouterKeys,
  fetchBananaRouterKeySecret,
  findBananaRouterKey,
  updateBananaRouterKey,
} from "~/services/apiService/bananarouter/keys"
import {
  fetchBananaRouterGroups,
  parseBananaRouterGroups,
  parseBananaRouterModels,
} from "~/services/apiService/bananarouter/models"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { ACCOUNT_TODAY_METRIC_REASONS } from "~/types/accountTodayStats"
import { server } from "~~/tests/msw/server"

import { createAccountCompletionHelpersMock } from "../../apiAdapters/checkInFixtures"

const origin = "https://bananarouter.com"
const token = "probe-console-token"
const userId = "2651"

const profile = {
  groupViewEnabled: false,
  id: 2651,
  email: "probe@example.com",
  username: "Probe User",
  avatar: "https://bananarouter.com/static/avatars/27.png",
  role: "user",
  status: 1,
  gatewayAccessEnabled: true,
  paymentEnabled: false,
  balance: 333,
  creditLimit: 0,
  preferredLocale: "en",
  createdAt: "2026-10-28T22:01:28+08:00",
  lastLoginAt: "2026-10-28T22:21:58+08:00",
}

const overview = {
  balance: 333,
  creditLimit: 0,
  totalHistoryCost: 900,
  requestCount: 12,
  successRate: 0.75,
  avgLatencySec: 16,
  totalCost: 120,
}

const requestLogs = {
  items: [],
  page: 1,
  pageSize: 1,
  total: 12,
  totalPages: 12,
  summary: {
    totalUserAmount: 0,
    requestCount: 12,
    todayRequestCount: 4,
    lastMinuteRequestCount: 0,
  },
}

const wireKey = {
  id: 6386,
  name: "probe key",
  keyPrefix: "sk-9591e",
  keyMasked: "sk-9591e*******************************************",
  status: BANANAROUTER_KEY_STATUSES.Active,
  maxRetries: 3,
  quotaMode: "count",
  quotaLimit: 0,
  quotaUsed: 0,
  quotaAmountLimit: 0,
  quotaAmountUsed: 0,
  remark: "",
  createdAt: "2026-10-28T23:57:20+08:00",
}

const wireGroups = [
  {
    id: 122598,
    tokenId: 6386,
    groupId: 4,
    groupName: "default",
    groupCode: "gemini-3-1-flash-image-preview",
    groupType: "public",
    modelId: 1,
    modelName: "gemini-3.1-flash-image",
    modelDisplayName: "gemini-3.1-flash-image",
    modelCode: "gemini-3.1-flash-image-preview",
    priority: 0,
    createdAt: "2026-10-28T23:57:20+08:00",
  },
]

const accountRequest = (): ApiServiceAccountRequest => ({
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  baseUrl: origin,
  auth: {
    authType: AuthTypeEnum.AccessToken,
    userId,
    accessToken: token,
  },
  exchangeRate: 7,
  includeTodayCashflow: true,
  checkIn: {
    automaticExecutionEnabled: false,
    selection: { mode: "automatic" },
    methodKnowledge: { methods: {} },
  },
})

const request = () => ({
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  baseUrl: origin,
  auth: {
    authType: AuthTypeEnum.AccessToken,
    userId,
    accessToken: token,
  },
})

const unauthorized = () =>
  HttpResponse.json({ error: { code: "UNAUTHORIZED" } }, { status: 401 })

/** Mocks the console's own profile route, which every read verifies first. */
function mockAccount(extra: HttpHandler[] = []) {
  server.use(
    http.get(`${origin}${BANANAROUTER_ENDPOINTS.Profile}`, (info) =>
      info.request.headers.get("Authorization") === `Bearer ${token}`
        ? HttpResponse.json(profile)
        : unauthorized(),
    ),
    ...extra,
  )
}

const mockTodayStats = (extra: HttpHandler[] = []) => [
  http.get(`${origin}${BANANAROUTER_ENDPOINTS.StatsOverview}`, () =>
    HttpResponse.json(overview),
  ),
  http.get(`${origin}${BANANAROUTER_ENDPOINTS.RequestLogs}`, () =>
    HttpResponse.json(requestLogs),
  ),
  ...extra,
]

const mockInventory = (handlers: HttpHandler[] = []) => [
  http.get(`${origin}${BANANAROUTER_ENDPOINTS.Tokens}`, () =>
    HttpResponse.json({
      items: [wireKey],
      page: 1,
      pageSize: 100,
      total: 1,
      totalPages: 1,
    }),
  ),
  http.get(`${origin}${BANANAROUTER_ENDPOINTS.Tokens}/6386/groups`, () =>
    HttpResponse.json(wireGroups),
  ),
  ...handlers,
]

afterEach(() => vi.restoreAllMocks())

describe("BananaRouter account contract", () => {
  it("retains optional group promotion fields from the group-options response", async () => {
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {})
    mockAccount([
      http.get(`${origin}${BANANAROUTER_ENDPOINTS.TokenGroups}`, () =>
        HttpResponse.json({
          groups: [
            {
              id: 12,
              code: "image-default",
              name: "Image default",
              modelCode: "image-model",
              pricingShape: "token",
              billingType: "per_token",
              priceInputTokens: 1,
              priceCacheWrite24hTokens: 2,
              priceBadgeType: "discount",
              priceBadgeDiscount: 75,
              priceBadgeText: "",
              inputImageFreeCount: 5,
            },
          ],
        }),
      ),
    ])

    const groups = await fetchBananaRouterGroups(request())
    expect(groups[0]?.prices).toEqual({ priceInputTokens: 1 })
    expect(warning).toHaveBeenCalledWith(
      expect.stringMatching(
        /^\[pricing-audit\] .*groups\[\].priceCacheWrite24hTokens/,
      ),
    )
    expect(groups).toMatchObject([
      {
        priceBadgeType: "discount",
        priceBadgeDiscount: 75,
        inputImageFreeCount: 5,
      },
    ])
  })

  it("reads the console identity with the saved bearer token", async () => {
    mockAccount()
    const identity = await fetchBananaRouterIdentity(request())
    expect(identity).toMatchObject({
      id: 2651,
      username: "Probe User",
      balance: 333,
    })
  })

  it("rejects a saved identity that no longer matches the live console account", async () => {
    mockAccount()
    await expect(
      fetchBananaRouterIdentity({
        ...request(),
        auth: {
          authType: AuthTypeEnum.AccessToken,
          userId: "9999",
          accessToken: token,
        },
      }),
    ).rejects.toMatchObject({ code: "ACCOUNT_IDENTITY_MISMATCH" })
  })

  it("retains native CNY balance and site-day usage without converting them into USD", async () => {
    mockAccount(mockTodayStats())
    const data = await fetchAccountData(accountRequest())
    expect(data.quota).toBeUndefined()
    expect(data.balance?.positions).toEqual([
      expect.objectContaining({
        asset: { kind: "currency", code: "CNY" },
        amount: expect.objectContaining({ status: "known", value: "333" }),
      }),
    ])
    expect(data.balanceRefreshParts).toHaveLength(1)
    expect(data.usage).toMatchObject({
      scope: "site_today",
      totalRequests: 4,
      cost: {
        asset: { kind: "currency", code: "CNY" },
        amount: { status: "known", value: "120" },
      },
    })
    expect(data.today_requests_count).toBe(4)
    expect(data.todayStatsAvailability).toMatchObject({
      consumption: { status: "unavailable", reason: "wrong_period" },
      requests: { status: "unavailable", reason: "wrong_period" },
      tokens: {
        status: "unavailable",
        reason: ACCOUNT_TODAY_METRIC_REASONS.Unsupported,
      },
      income: {
        status: "unavailable",
        reason: ACCOUNT_TODAY_METRIC_REASONS.Unsupported,
      },
    })
  })

  it("keeps the balance readable when the statistics routes fail", async () => {
    mockAccount([
      http.get(`${origin}${BANANAROUTER_ENDPOINTS.StatsOverview}`, () =>
        HttpResponse.json(
          { error: { code: "INTERNAL", message: "boom" } },
          { status: 500 },
        ),
      ),
      http.get(`${origin}${BANANAROUTER_ENDPOINTS.RequestLogs}`, () =>
        HttpResponse.json(
          { error: { code: "INTERNAL", message: "boom" } },
          { status: 500 },
        ),
      ),
    ])
    const data = await fetchAccountData(accountRequest())
    expect(data.balance?.positions[0]?.amount).toMatchObject({
      status: "known",
      value: "333",
    })
    expect(data.today_quota_consumption).toBe(0)
    expect(data.todayStatsAvailability).toMatchObject({
      consumption: {
        status: "unavailable",
        reason: ACCOUNT_TODAY_METRIC_REASONS.RequestFailed,
      },
      requests: {
        status: "unavailable",
        reason: ACCOUNT_TODAY_METRIC_REASONS.RequestFailed,
      },
    })
  })

  it.each(["overview", "request logs"] as const)(
    "retains the successful %s statistic when its peer fails",
    async (failedRoute) => {
      mockAccount([
        ...(failedRoute === "overview"
          ? [
              http.get(`${origin}${BANANAROUTER_ENDPOINTS.StatsOverview}`, () =>
                HttpResponse.json({ error: "failed" }, { status: 500 }),
              ),
            ]
          : [
              http.get(`${origin}${BANANAROUTER_ENDPOINTS.RequestLogs}`, () =>
                HttpResponse.json({ error: "failed" }, { status: 500 }),
              ),
            ]),
        ...mockTodayStats(),
      ])
      const data = await fetchAccountData(accountRequest())
      if (failedRoute === "overview") {
        expect(data.usage).toMatchObject({
          reportedDay: expect.any(String),
          totalRequests: 4,
        })
        expect(data.usage?.cost).toBeUndefined()
        expect(data.todayStatsAvailability?.consumption.reason).toBe(
          ACCOUNT_TODAY_METRIC_REASONS.RequestFailed,
        )
      } else {
        expect(data.usage?.cost?.amount).toMatchObject({
          status: "known",
          value: "120",
        })
        expect(data.usage?.reportedDay).toBeTruthy()
        expect(data.usage?.totalRequests).toBeUndefined()
        expect(data.todayStatsAvailability?.requests.reason).toBe(
          ACCOUNT_TODAY_METRIC_REASONS.RequestFailed,
        )
      }
    },
  )

  it("propagates an expired console session instead of zeroing the balance", async () => {
    server.use(
      http.get(`${origin}${BANANAROUTER_ENDPOINTS.Profile}`, unauthorized),
    )
    await expect(fetchAccountData(accountRequest())).rejects.toMatchObject({
      statusCode: 401,
      code: "HTTP_401",
    })
  })

  it("advertises the access-token credential and no check-in", async () => {
    const capabilities = bananaRouterCapabilities
    expect(capabilities.family).toBe("bananarouter")
    await expect(
      capabilities.account!.bootstrap!.resolveRoutePath(
        { baseUrl: origin, siteType: SITE_TYPES.BANANAROUTER },
        "login",
      ),
    ).resolves.toBe("/sign-in")
    expect(capabilities.account!.keyResourceManagement).toBeDefined()
    expect(capabilities.account!.modelPricing).toBeDefined()
    const bootstrap = capabilities.account!.bootstrap!
    expect(await bootstrap.fetchCheckInSupport(accountRequest(), {})).toBe(
      false,
    )
    await expect(
      bootstrap.getOrCreateAccessToken(accountRequest()),
    ).rejects.toMatchObject({ code: "FEATURE_UNSUPPORTED" })
  })

  it("verifies onboarding with the detected console token instead of the browser session", async () => {
    mockAccount(mockTodayStats())
    const { helpers, createServiceRequest } =
      createAccountCompletionHelpersMock(SITE_TYPES.BANANAROUTER, {
        automaticExecutionEnabled: false,
      })
    const result = await bananaRouterCapabilities.account!.completion!.complete(
      {
        url: origin,
        requestedAuthType: AuthTypeEnum.AccessToken,
        detected: {
          userId,
          user: {},
          siteType: SITE_TYPES.BANANAROUTER,
          accessToken: token,
        },
        context: {},
      },
      helpers,
    )
    // The live account route answers 401 to a cookie-only caller, so the
    // verification request must carry the console token itself.
    expect(createServiceRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        auth: expect.objectContaining({
          authType: AuthTypeEnum.AccessToken,
          accessToken: token,
        }),
      }),
    )
    expect(result).toMatchObject({
      userId,
      username: "Probe User",
      accessToken: token,
      authType: AuthTypeEnum.AccessToken,
    })
  })

  it("refuses onboarding when no console token was detected", async () => {
    const { helpers } = createAccountCompletionHelpersMock(
      SITE_TYPES.BANANAROUTER,
      { automaticExecutionEnabled: false },
    )
    await expect(
      bananaRouterCapabilities.account!.completion!.complete(
        {
          url: origin,
          requestedAuthType: AuthTypeEnum.AccessToken,
          detected: {
            userId,
            user: {},
            siteType: SITE_TYPES.BANANAROUTER,
          },
          context: {},
        },
        helpers,
      ),
    ).rejects.toMatchObject({ reason: "access_token_missing" })
  })
})

describe("BananaRouter native keys", () => {
  it("reads every page of the token inventory with its group bindings", async () => {
    // The console's own table asks for 100 rows per page; the deployment
    // honours it, so a 150-token inventory spans two pages.
    const firstPage = Array.from({ length: 100 }, (_, index) => ({
      ...wireKey,
      id: 6000 + index,
    }))
    const secondPage = Array.from({ length: 50 }, (_, index) => ({
      ...wireKey,
      id: 7000 + index,
    }))
    server.use(
      http.get(`${origin}${BANANAROUTER_ENDPOINTS.Profile}`, () =>
        HttpResponse.json(profile),
      ),
      http.get(`${origin}${BANANAROUTER_ENDPOINTS.Tokens}`, (info) => {
        const url = new URL(info.request.url)
        const page = url.searchParams.get("page")
        expect(url.searchParams.get("pageSize")).toBe("100")
        return HttpResponse.json({
          items: page === "2" ? secondPage : firstPage,
          page: Number(page),
          pageSize: 100,
          total: 150,
          totalPages: 2,
        })
      }),
      http.get(
        `${origin}${BANANAROUTER_ENDPOINTS.Tokens}/:id/groups`,
        (info) =>
          new URL(info.request.url).pathname.endsWith("/6000/groups")
            ? HttpResponse.json(wireGroups)
            : HttpResponse.json([]),
      ),
    )
    const keys = await fetchBananaRouterKeys(request())
    expect(keys).toHaveLength(150)
    expect([keys[0]!.id, keys.at(-1)!.id]).toEqual([6000, 7049])
    expect(keys[0]!.groups).toEqual([
      expect.objectContaining({
        groupId: 4,
        groupCode: wireGroups[0]!.groupCode,
      }),
    ])
    expect(keys[100]!.groups).toEqual([])
  })

  it("creates a token with ordered group bindings and returns the response-only plaintext", async () => {
    const written: unknown[] = []
    mockAccount(
      mockInventory([
        http.post(`${origin}${BANANAROUTER_ENDPOINTS.Tokens}`, async (info) => {
          written.push(await info.request.json())
          return HttpResponse.json({
            id: 6386,
            name: "created",
            key: "sk-created-secret",
            keyPrefix: "sk-crea",
            maxRetries: 3,
            quotaMode: "count",
            quotaLimit: 0,
            quotaAmountLimit: 0,
          })
        }),
      ]),
    )
    const created = await createBananaRouterKey(request(), {
      name: "created",
      groups: ["4", "9"],
      expiredAt: null,
      maxRetries: 3,
      quotaMode: "count",
      quotaLimit: 0,
      quotaAmountLimit: 0,
      remark: "",
    })
    expect(created.secret).toBe("sk-created-secret")
    expect(created.item.id).toBe(6386)
    expect(written[0]).toMatchObject({
      name: "created",
      // The console requires RFC3339 or an empty string for "never expires".
      expiredAt: "",
      groupBindings: [
        { groupId: 4, priority: 0 },
        { groupId: 9, priority: 1 },
      ],
    })
  })

  it("sends an RFC3339 expiry and the amount quota mode on update", async () => {
    const written: unknown[] = []
    mockAccount(
      mockInventory([
        http.put(
          `${origin}${BANANAROUTER_ENDPOINTS.Tokens}/6386`,
          async (info) => {
            written.push(await info.request.json())
            return HttpResponse.json(wireKey)
          },
        ),
      ]),
    )
    await updateBananaRouterKey(request(), "6386", {
      name: "renamed",
      groups: ["4"],
      expiredAt: "2026-11-05T04:03:00+08:00",
      maxRetries: 5,
      quotaMode: "amount",
      quotaLimit: 0,
      quotaAmountLimit: 12.5,
      remark: "note",
      status: BANANAROUTER_KEY_STATUSES.Active,
    })
    expect(written[0]).toMatchObject({
      name: "renamed",
      expiredAt: "2026-11-05T04:03:00+08:00",
      maxRetries: 5,
      quotaMode: "amount",
      quotaAmountLimit: 12.5,
      quotaLimit: 0,
      status: 1,
      groupBindings: [{ groupId: 4, priority: 0 }],
    })
  })

  it("rejects a status value the console does not accept", async () => {
    mockAccount(
      mockInventory([
        http.put(
          `${origin}${BANANAROUTER_ENDPOINTS.Tokens}/6386`,
          async (info) => {
            const body = (await info.request.json()) as { status?: number }
            return body.status === 0 || body.status === 1
              ? HttpResponse.json(wireKey)
              : HttpResponse.json(
                  {
                    error: {
                      code: "BAD_REQUEST",
                      message: "Status must be one of: 0 1",
                    },
                  },
                  { status: 400 },
                )
          },
        ),
      ]),
    )
    await expect(
      updateBananaRouterKey(request(), "6386", {
        name: "renamed",
        groups: ["4"],
        expiredAt: null,
        maxRetries: 3,
        quotaMode: "count",
        quotaLimit: 0,
        quotaAmountLimit: 0,
        remark: "",
        status: 2,
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
      upstreamCode: "BAD_REQUEST",
      message: "Status must be one of: 0 1",
    })
  })

  it("reveals a stored plaintext secret through the dedicated route", async () => {
    server.use(
      http.get(`${origin}${BANANAROUTER_ENDPOINTS.Tokens}/6386/secret`, () =>
        HttpResponse.json({ key: "sk-revealed" }),
      ),
    )
    await expect(fetchBananaRouterKeySecret(request(), "6386")).resolves.toBe(
      "sk-revealed",
    )
  })

  it("deletes a token through its own record route", async () => {
    const deleted: string[] = []
    mockAccount([
      http.delete(`${origin}${BANANAROUTER_ENDPOINTS.Tokens}/6386`, (info) => {
        deleted.push(new URL(info.request.url).pathname)
        return HttpResponse.json({})
      }),
    ])
    await deleteBananaRouterKey(request(), "6386")
    expect(deleted).toEqual(["/api/tokens/6386"])
  })

  it("keeps the console's own read state out of announcement read flags", async () => {
    mockAccount()
    // Live rows carry `effectiveStatus` (active/scheduled), which says nothing
    // about whether this account read the announcement. Reporting it as read
    // would force the extension's unread counter to zero forever.
    server.use(
      http.get(`${origin}${BANANAROUTER_ENDPOINTS.UserAnnouncements}`, () =>
        HttpResponse.json({
          items: [
            {
              id: 11,
              title: "Scheduled maintenance",
              summary: "Short summary",
              contentRaw: "Full body",
              effectiveStatus: "active",
              publishedAt: "2026-11-01T00:00:00+08:00",
            },
          ],
          page: 1,
          pageSize: 50,
          total: 1,
          totalPages: 1,
        }),
      ),
    )
    const [announcement] = await fetchBananaRouterAnnouncements(request())
    expect(announcement).toMatchObject({
      id: "11",
      title: "Scheduled maintenance",
      content: "Full body",
    })
    expect(announcement).not.toHaveProperty("read")
  })

  it("rejects announcements for a different live identity before reading the feed", async () => {
    const feed = vi.fn(() =>
      HttpResponse.json({ items: [{ id: 1, title: "wrong account" }] }),
    )
    server.use(
      http.get(`${origin}${BANANAROUTER_ENDPOINTS.Profile}`, () =>
        HttpResponse.json({ ...profile, id: 2 }),
      ),
      http.get(`${origin}${BANANAROUTER_ENDPOINTS.UserAnnouncements}*`, feed),
    )
    await expect(
      fetchBananaRouterAnnouncements(request()),
    ).rejects.toMatchObject({ code: "ACCOUNT_IDENTITY_MISMATCH" })
    expect(feed).not.toHaveBeenCalled()
  })

  it("registers the console site type under its own adapter family", () => {
    expect(SITE_TYPES.BANANAROUTER).toBe("bananarouter")
    expect(
      bananaRouterCapabilities.account!.keyResourceManagement!
        .inventorySecretAvailability,
    ).toBe("recoverable")
  })
})

it("distinguishes a missing key after scanning all pages from a malformed inventory", async () => {
  const pages: string[] = []
  mockAccount([
    http.get(origin + BANANAROUTER_ENDPOINTS.Tokens, ({ request }) => {
      pages.push(new URL(request.url).searchParams.get("page")!)
      return HttpResponse.json({ items: [wireKey], total: 101 })
    }),
  ])
  await expect(findBananaRouterKey(request(), "99")).rejects.toMatchObject({
    failure: { code: "not_found" },
  })
  expect(pages).toEqual(["1", "2"])
})

describe("BananaRouter partial and invalid responses", () => {
  it("rejects invalid identities and returns a failed refresh without inventing a zero balance", async () => {
    server.use(
      http.get(origin + BANANAROUTER_ENDPOINTS.Profile, () =>
        HttpResponse.json(null),
      ),
    )
    await expect(
      bananaRouterCapabilities.account!.refresh!.refreshAccount(
        accountRequest(),
      ),
    ).resolves.toMatchObject({ success: false })
  })
  it("allows a balance-only refresh without fetching optional statistics", async () => {
    server.use(
      http.get(origin + BANANAROUTER_ENDPOINTS.Profile, () =>
        HttpResponse.json({ ...profile, creditLimit: undefined }),
      ),
    )
    const result = await fetchAccountData({
      ...accountRequest(),
      includeTodayCashflow: false,
    })
    expect(result.usage).toBeUndefined()
    expect(result.todayStatsAvailability?.requests.reason).toBe(
      ACCOUNT_TODAY_METRIC_REASONS.NotCollected,
    )
  })
  it.each([
    [null, {}],
    [{ ...overview, totalCost: -1 }, { summary: { todayRequestCount: -1 } }],
  ])(
    "preserves the balance when statistics are malformed %#",
    async (cost, logs) => {
      mockAccount([
        http.get(origin + BANANAROUTER_ENDPOINTS.StatsOverview, () =>
          HttpResponse.json(cost),
        ),
        http.get(origin + BANANAROUTER_ENDPOINTS.RequestLogs, () =>
          HttpResponse.json(logs),
        ),
      ])
      const result = await fetchAccountData(accountRequest())
      expect(result.todayStatsAvailability).toMatchObject({
        requests: { reason: ACCOUNT_TODAY_METRIC_REASONS.InvalidPayload },
        consumption: { reason: ACCOUNT_TODAY_METRIC_REASONS.InvalidPayload },
      })
      expect(result.usage).toBeUndefined()
    },
  )
  it("does not downgrade expired statistics credentials to unavailable values", async () => {
    mockAccount([
      http.get(origin + BANANAROUTER_ENDPOINTS.StatsOverview, unauthorized),
      http.get(origin + BANANAROUTER_ENDPOINTS.RequestLogs, () =>
        HttpResponse.json(requestLogs),
      ),
    ])
    await expect(fetchAccountData(accountRequest())).rejects.toMatchObject({
      statusCode: 401,
    })
  })
  it("filters malformed notices and keeps summary text with the creation timestamp", async () => {
    const createdAt = "2026-12-01T12:00:00Z"
    mockAccount([
      http.get(origin + BANANAROUTER_ENDPOINTS.UserAnnouncements, () =>
        HttpResponse.json({
          items: [
            null,
            { id: 1, title: " " },
            { id: 2, title: "  Notice ", summary: "Fallback", createdAt },
            { id: 3, title: "Empty" },
          ],
        }),
      ),
    ])
    await expect(
      bananaRouterCapabilities.account!.announcements!.fetch(request()),
    ).resolves.toEqual([
      {
        id: "2",
        title: "Notice",
        content: "Fallback",
        createdAt: Date.parse(createdAt),
      },
      { id: "3", title: "Empty", content: "", createdAt: undefined },
    ])
  })
  it.each(["", "<html>", "{}"])(
    "rejects a malformed announcement envelope %#",
    async (text) => {
      mockAccount([
        http.get(origin + BANANAROUTER_ENDPOINTS.UserAnnouncements, () =>
          HttpResponse.text(text),
        ),
      ])
      await expect(
        fetchBananaRouterAnnouncements(request()),
      ).rejects.toMatchObject({ code: "JSON_PARSE_ERROR" })
    },
  )
  it.each([null, { items: [] }, { total: 1, items: [{}] }])(
    "does not report a malformed inventory as a missing token %#",
    async (body) => {
      mockAccount([
        http.get(origin + BANANAROUTER_ENDPOINTS.Tokens, () =>
          HttpResponse.json(body),
        ),
      ])
      await expect(findBananaRouterKey(request(), "1")).rejects.toMatchObject({
        code: "JSON_PARSE_ERROR",
      })
    },
  )
  it("rejects bad IDs before using a token path", async () => {
    mockAccount()
    await expect(findBananaRouterKey(request(), "0")).rejects.toMatchObject({
      code: "JSON_PARSE_ERROR",
    })
    await expect(
      fetchBananaRouterKeySecret(request(), "../secret"),
    ).rejects.toMatchObject({ code: "JSON_PARSE_ERROR" })
  })
  it.each([{}, [{}]])(
    "rejects invalid token binding evidence %#",
    async (body) => {
      mockAccount([
        http.get(origin + BANANAROUTER_ENDPOINTS.Tokens, () =>
          HttpResponse.json({ total: 1, items: [wireKey] }),
        ),
        http.get(origin + BANANAROUTER_ENDPOINTS.Tokens + "/6386/groups", () =>
          HttpResponse.json(body),
        ),
      ])
      await expect(fetchBananaRouterKeys(request())).rejects.toMatchObject({
        code: "JSON_PARSE_ERROR",
      })
    },
  )
  it("orders bindings by priority for both inventory and detail", async () => {
    const groups = [
      { ...wireGroups[0], priority: 2 },
      { ...wireGroups[0], groupId: 5, modelName: undefined, priority: 1 },
    ]
    mockAccount([
      http.get(origin + BANANAROUTER_ENDPOINTS.Tokens, () =>
        HttpResponse.json({ total: 1, items: [wireKey] }),
      ),
      http.get(origin + BANANAROUTER_ENDPOINTS.Tokens + "/6386/groups", () =>
        HttpResponse.json(groups),
      ),
    ])
    for (const key of [
      (await fetchBananaRouterKeys(request()))[0]!,
      await findBananaRouterKey(request(), "6386"),
    ])
      expect(key.groups.map((g) => g.groupId)).toEqual([5, 4])
  })
  it("rejects empty creation and reveal secrets", async () => {
    mockAccount([
      http.post(origin + BANANAROUTER_ENDPOINTS.Tokens, () =>
        HttpResponse.json({ id: 1, key: " " }),
      ),
      http.get(origin + BANANAROUTER_ENDPOINTS.Tokens + "/1/secret", () =>
        HttpResponse.json({ key: " " }),
      ),
    ])
    await expect(
      createBananaRouterKey(request(), {
        name: "key",
        groups: ["4"],
        expiredAt: null,
        maxRetries: 1,
        quotaMode: "count",
        quotaLimit: 0,
        quotaAmountLimit: 0,
        remark: "",
      }),
    ).rejects.toMatchObject({ code: "JSON_PARSE_ERROR" })
    await expect(
      fetchBananaRouterKeySecret(request(), "1"),
    ).rejects.toMatchObject({ code: "JSON_PARSE_ERROR" })
  })
  it("rejects missing catalog identities and malformed official pricing", () => {
    for (const body of [null, [{}]])
      expect(() => parseBananaRouterModels(body)).toThrow()
    for (const body of [null, { groups: [{}] }])
      expect(() => parseBananaRouterGroups(body)).toThrow()
    for (const officialTokenPrices of [false, { input: -1 }])
      expect(() =>
        parseBananaRouterModels([
          {
            id: 1,
            name: "m",
            modelCode: "m",
            type: "llm",
            vendor: "V",
            adapterType: "openai",
            aliases: [],
            allowedPricingShapes: [],
            officialTokenPrices,
          },
        ]),
      ).toThrow()
  })
})

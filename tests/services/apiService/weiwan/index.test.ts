import { http, HttpResponse } from "msw"
import { beforeAll, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import {
  WEIWAN_HOSTNAMES,
  WEIWAN_ORIGINS,
} from "~/services/accountSiteDefinitions/identifiers"
import { getAccountSiteDefinition } from "~/services/accountSiteDefinitions/registry"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import {
  fetchAccountData,
  fetchCheckInStatus,
  performCheckIn,
} from "~/services/apiService/weiwan"
import {
  parseWeiwanAccount,
  parseWeiwanCheckIn,
  parseWeiwanSession,
} from "~/services/apiService/weiwan/parsers"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { weiwanProvider } from "~/services/checkin/autoCheckin/providers/weiwan"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import { installCookieTransport } from "~~/tests/test-utils/cookieTransport"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

const sessionBody = (id = 3956) => ({
  success: true,
  message: "",
  data: {
    authenticated: true,
    user: { id, username: `sf_user_${id}`, display_name: "用户" },
  },
})

const accountBody = {
  success: true,
  message: "",
  data: {
    site_id: "qiyu",
    unit: "点",
    remaining_count: 40,
    paid_count: 0,
    gift_count: 40,
    usage_count: 0,
  },
}

const statusBody = (overrides: Record<string, unknown> = {}) => ({
  success: true,
  message: "",
  data: {
    checked_in: false,
    reward: 20,
    calls: 20,
    unit: "点",
    ...overrides,
  },
})

const origin = "https://weiwan.me"
const requestForStorefront = {
  baseUrl: origin,
  auth: {
    authType: AuthTypeEnum.Cookie,
    userId: "3956",
    cookie: "session=account",
  },
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  checkIn: buildCheckInConfig(),
}
const cookieAccount = (site_url = origin) =>
  buildSiteAccount({
    site_type: SITE_TYPES.WEIWAN,
    site_url,
    authType: AuthTypeEnum.Cookie,
    account_info: { ...buildSiteAccount().account_info, id: "3956" },
  })
const execution = {
  tempWindowRequestSource: {} as never,
  protectionBypassExecution: {} as never,
}

describe("Weiwan storefront contract", () => {
  beforeAll(() => {
    installCookieTransport("storefront_qiyu_customer", "weiwan.me")
  })
  it("recognizes the three storefront deployments as one account site type", () => {
    expect(WEIWAN_HOSTNAMES).toEqual([
      "weiwan.me",
      "mujian.online",
      "manliao.cyou",
    ])
    expect(WEIWAN_ORIGINS).toEqual([
      "https://weiwan.me",
      "https://mujian.online",
      "https://manliao.cyou",
    ])
    expect(getAccountSiteDefinition(SITE_TYPES.WEIWAN)?.adapterFamily).toBe(
      "weiwan",
    )
  })

  it("parses authenticated session and rejects unauthenticated or malformed data", () => {
    expect(
      parseWeiwanSession({
        success: true,
        message: "",
        data: {
          authenticated: true,
          user: { id: 3956, username: "sf_user", display_name: "用户" },
        },
      }),
    ).toEqual({ id: "3956", username: "sf_user", displayName: "用户" })
    expect(
      parseWeiwanSession({
        success: true,
        message: "",
        data: { authenticated: false },
      }),
    ).toBeNull()
    expect(parseWeiwanSession({ success: true, data: {} })).toBeNull()
  })

  it("keeps native count balance and check-in reward units", () => {
    expect(
      parseWeiwanAccount({
        success: true,
        data: {
          site_id: "qiyu",
          unit: "点",
          remaining_count: 40,
          paid_count: 0,
          gift_count: 40,
          usage_count: 0,
        },
      }),
    ).toEqual({
      siteId: "qiyu",
      unit: "点",
      remaining: "40",
      paid: "0",
      gift: "40",
      usage: "0",
    })
    expect(
      parseWeiwanCheckIn({
        success: true,
        data: {
          already: false,
          checked_in: false,
          reward: 20,
          calls: 20,
          unit: "点",
        },
      }),
    ).toEqual({
      already: false,
      checkedIn: false,
      reward: "20",
      calls: "20",
      unit: "点",
    })
  })

  it("accepts string counts but rejects invalid identities, balances and reward fields", () => {
    expect(
      parseWeiwanSession({
        success: true,
        data: { authenticated: true, user: { id: " 42 ", username: "test" } },
      }),
    ).toEqual({ id: "42", username: "test", displayName: "" })
    for (const parse of [
      parseWeiwanSession,
      parseWeiwanAccount,
      parseWeiwanCheckIn,
    ]) {
      for (const body of [
        null,
        { success: false },
        { success: true, data: null },
      ])
        expect(parse(body)).toBeNull()
    }
    for (const patch of [{ id: -1 }, { username: null }, { username: " " }]) {
      const session = sessionBody()
      expect(
        parseWeiwanSession({
          ...session,
          data: { ...session.data, user: { ...session.data.user, ...patch } },
        }),
      ).toBeNull()
    }
    for (const patch of [
      { site_id: null },
      { site_id: " " },
      { unit: null },
      { unit: " " },
      { remaining_count: -1 },
      { paid_count: 1.5 },
      { gift_count: "?" },
      { usage_count: null },
    ]) {
      expect(
        parseWeiwanAccount({
          ...accountBody,
          data: { ...accountBody.data, ...patch },
        }),
      ).toBeNull()
    }
    for (const patch of [
      { checked_in: null },
      { reward: -1 },
      { calls: "?" },
      { unit: null },
      { unit: "" },
    ])
      expect(parseWeiwanCheckIn(statusBody(patch))).toBeNull()
    for (const expires_at of [0, -1, 1.5, Number.MAX_SAFE_INTEGER, "soon"])
      expect(parseWeiwanCheckIn(statusBody({ expires_at }))).not.toHaveProperty(
        "expiresAt",
      )
  })

  it("reports Cookie-only bootstrap, login and check-in routes without issuing a token", async () => {
    const bootstrap = getSiteTypeCapabilities(SITE_TYPES.WEIWAN).account!
      .bootstrap!
    const facts = await bootstrap.loadBootstrapFacts(requestForStorefront)
    expect(facts.displayName).toBe("Weiwan storefront")
    expect(
      await bootstrap.fetchCheckInSupport(requestForStorefront, facts),
    ).toBe(true)
    await expect(
      bootstrap.getOrCreateAccessToken(requestForStorefront),
    ).rejects.toMatchObject({ code: "FEATURE_UNSUPPORTED" })
    for (const route of ["login", "checkIn"] as const)
      expect(
        await bootstrap.resolveRoutePath(
          { baseUrl: origin, siteType: SITE_TYPES.WEIWAN },
          route,
        ),
      ).toBe("/")
  })

  it.each([
    [null, "JSON_PARSE_ERROR"],
    [{ data: {} }, "JSON_PARSE_ERROR"],
    [{ success: true, data: { authenticated: false } }, "JSON_PARSE_ERROR"],
    [{ success: false, message: "expired" }, "BUSINESS_ERROR"],
    [{ success: false }, "BUSINESS_ERROR"],
  ] as const)(
    "rejects invalid or rejected session envelopes %j",
    async (body, code) => {
      server.use(
        http.get(origin + "/api/storefront/session", () =>
          HttpResponse.json(body),
        ),
      )
      await expect(
        fetchCheckInStatus(requestForStorefront),
      ).rejects.toMatchObject({ code })
    },
  )

  it("surfaces invalid account data as a failed refresh", async () => {
    server.use(
      http.get(origin + "/api/storefront/session", () =>
        HttpResponse.json(sessionBody()),
      ),
      http.get(origin + "/api/storefront/account", () =>
        HttpResponse.json({ success: true, data: {} }),
      ),
    )
    const refresh = getSiteTypeCapabilities(SITE_TYPES.WEIWAN).account!.refresh!
    expect(await refresh.refreshAccount(requestForStorefront)).toMatchObject({
      success: false,
    })
  })

  it("discovers an eligible account, reads today's status and avoids a repeat claim", async () => {
    const account = cookieAccount()
    expect(weiwanProvider.getReadiness(account)).toEqual({ ready: true })
    expect(
      weiwanProvider.getReadiness({
        ...account,
        authType: AuthTypeEnum.AccessToken,
      }),
    ).toMatchObject({ ready: false })
    expect(await weiwanProvider.getStatus!({ observedAt: 1 })).toBeUndefined()
    const post = vi.fn()
    server.use(
      http.get(origin + "/api/storefront/session", () =>
        HttpResponse.json(sessionBody()),
      ),
      http.get(
        origin + "/api/storefront/checkin",
        () => HttpResponse.json(statusBody()),
        { once: true },
      ),
      http.get(origin + "/api/storefront/checkin", () =>
        HttpResponse.json(statusBody({ checked_in: true })),
      ),
      http.post(origin + "/api/storefront/checkin", post),
    )
    expect(
      await weiwanProvider.detect!({ account, observedAt: 10 }),
    ).toMatchObject({
      detection: { outcome: "matched" },
      status: { today: "not_checked" },
    })
    expect(
      await weiwanProvider.getStatus!({
        request: requestForStorefront,
        observedAt: 20,
        signal: new AbortController().signal,
      }),
    ).toMatchObject({
      outcome: "known",
      today: "checked",
      evidence: { observedAt: 20 },
    })
    const outcome = await weiwanProvider.checkIn(account, execution)
    expect(outcome.status).toBe("already_checked")
    expect(outcome.awards).toBeUndefined()
    expect(post).not.toHaveBeenCalled()
  })

  it("keeps malformed status unknown without authorizing submission", async () => {
    const post = vi.fn()
    server.use(
      http.get(origin + "/api/storefront/session", () =>
        HttpResponse.json(sessionBody()),
      ),
      http.get(origin + "/api/storefront/checkin", () =>
        HttpResponse.json(statusBody({ reward: null })),
      ),
      http.post(origin + "/api/storefront/checkin", post),
    )
    expect(
      await weiwanProvider.getStatus!({
        account: cookieAccount(),
        observedAt: 123,
      }),
    ).toMatchObject({ outcome: "unknown", attemptedAt: 123 })
    await expect(performCheckIn(requestForStorefront)).rejects.toMatchObject({
      code: "JSON_PARSE_ERROR",
    })
    expect(post).not.toHaveBeenCalled()
  })

  it("registers account and check-in capabilities", () => {
    const capabilities = getSiteTypeCapabilities(SITE_TYPES.WEIWAN)
    expect(capabilities.family).toBe("weiwan")
    expect(capabilities.account?.bootstrap).toBeDefined()
    expect(capabilities.account?.data).toBeDefined()
    expect(capabilities.account?.refresh).toBeDefined()
  })

  it("sends the account identity header and publishes the native check-in reward", async () => {
    const account = cookieAccount()

    server.use(
      http.get("https://weiwan.me/api/storefront/session", () =>
        HttpResponse.json(sessionBody()),
      ),
      http.get("https://weiwan.me/api/storefront/account", ({ request }) => {
        expect(request.headers.get("New-Api-User")).toBe("3956")
        return HttpResponse.json({
          success: true,
          message: "",
          data: {
            site_id: "qiyu",
            unit: "点",
            remaining_count: 40,
            paid_count: 0,
            gift_count: 40,
            usage_count: 0,
          },
        })
      }),
      http.get("https://weiwan.me/api/storefront/checkin", ({ request }) => {
        expect(request.headers.get("New-Api-User")).toBe("3956")
        return HttpResponse.json({
          success: true,
          message: "",
          data: {
            already: false,
            checked_in: false,
            reward: 20,
            calls: 20,
            unit: "点",
          },
        })
      }),
      http.post("https://weiwan.me/api/storefront/checkin", ({ request }) => {
        expect(request.headers.get("New-Api-User")).toBe("3956")
        return HttpResponse.json({
          success: true,
          message: "",
          data: {
            already: false,
            checked_in: true,
            expires_at: 1800000000,
            reward: 20,
            calls: 20,
            unit: "点",
          },
        })
      }),
    )
    const data = await fetchAccountData({
      baseUrl: account.site_url,
      auth: {
        authType: AuthTypeEnum.Cookie,
        userId: "3956",
        cookie: "session=browser-account",
      },
      directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
      checkIn: account.checkIn,
    })
    expect(data.balance?.positions[0]?.asset).toEqual({
      kind: "quota",
      id: "weiwan:qiyu:点",
      label: "点",
      displayLabel: "点",
      displayScale: 1,
    })
    await expect(
      weiwanProvider.checkIn(account, execution),
    ).resolves.toMatchObject({
      status: "success",
      awards: [
        expect.objectContaining({
          asset: data.balance?.positions[0]?.asset,
          amount: expect.objectContaining({ value: "20" }),
          validity: { kind: "expires", at: 1800000000000 },
        }),
      ],
    })
    expect(
      parseWeiwanCheckIn({
        success: true,
        data: {
          checked_in: true,
          reward: 20,
          calls: 20,
          unit: "点",
          expires_at: 123,
        },
      }),
    ).toEqual({
      already: true,
      checkedIn: true,
      reward: "20",
      calls: "20",
      unit: "点",
      expiresAt: 123,
    })
  })

  it.each([false, undefined])(
    "does not credit a pending POST with already=%s",
    async (already) => {
      const account = cookieAccount()

      const post = vi.fn(() => HttpResponse.json(statusBody({ already })))
      server.use(
        http.get("https://weiwan.me/api/storefront/session", () =>
          HttpResponse.json(sessionBody()),
        ),
        http.get("https://weiwan.me/api/storefront/checkin", () =>
          HttpResponse.json(statusBody()),
        ),
        http.post("https://weiwan.me/api/storefront/checkin", post),
      )
      const result = await weiwanProvider.checkIn(account, {
        ...execution,
        mutationLifecycle: {
          dispatched: false,
          responseReceived: false,
          onDispatch() {
            this.dispatched = true
          },
          onResponse() {
            this.responseReceived = true
          },
        },
      })
      expect(post).toHaveBeenCalledOnce()
      expect(result.status).toBe("uncertain")
      expect(result).not.toHaveProperty("awards")
      expect(result).not.toHaveProperty("confirmation")
    },
  )

  it("uses the verified origin for a restored account with a page path", async () => {
    server.use(
      http.get("https://weiwan.me/api/storefront/session", () =>
        HttpResponse.json(sessionBody()),
      ),
      http.get("https://weiwan.me/api/storefront/checkin", () =>
        HttpResponse.json(statusBody()),
      ),
    )
    await expect(
      fetchCheckInStatus({
        ...requestForStorefront,
        baseUrl: "https://weiwan.me/store",
      }),
    ).resolves.toMatchObject({ checkedIn: false })
  })

  it.each([
    ["https://weiwan.me", "qiyu", "点"],
    ["https://mujian.online", "mujian", "幕票"],
    ["https://manliao.cyou", "manliao", "聊豆"],
  ] as const)(
    "uses the saved Cookie session and shared routes on %s",
    async (origin, siteId, unit) => {
      const request = {
        baseUrl: origin,
        auth: {
          authType: AuthTypeEnum.Cookie,
          userId: "3956",
          cookie: "session=browser-account",
        },
        directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
        checkIn: buildCheckInConfig(),
      } as const
      const post = vi.fn(() =>
        HttpResponse.json(
          statusBody({ checked_in: true, already: false, unit }),
        ),
      )
      server.use(
        http.get(`${origin}/api/storefront/session`, () =>
          HttpResponse.json(sessionBody()),
        ),
        http.get(`${origin}/api/storefront/account`, ({ request: native }) => {
          expect(native.headers.get("New-Api-User")).toBe("3956")
          return HttpResponse.json({
            ...accountBody,
            data: { ...accountBody.data, site_id: siteId, unit },
          })
        }),
        http.get(`${origin}/api/storefront/checkin`, () =>
          HttpResponse.json(statusBody({ already: false })),
        ),
        http.post(`${origin}/api/storefront/checkin`, post),
      )
      const balance = (await fetchAccountData(request)).balance!
      const account = {
        ...cookieAccount(origin),
        cookieAuth: { sessionCookie: request.auth.cookie },
      }
      const result = await weiwanProvider.checkIn(account, execution)
      expect(result.status).toBe("success")
      expect(result.awards?.[0]).toMatchObject({
        asset: balance.positions[0]!.asset,
        validity: { kind: "unknown" },
      })
      expect(post).toHaveBeenCalledOnce()
    },
  )

  it("rejects an unknown origin before reading or mutating storefront data", async () => {
    const request = {
      baseUrl: "https://evil.example",
      auth: {
        authType: AuthTypeEnum.Cookie,
        userId: "3956",
        cookie: "session=browser-account",
      },
      directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
      checkIn: buildCheckInConfig(),
    } as const
    const account = vi.fn()
    server.use(http.get("https://evil.example/api/storefront/account", account))
    await expect(fetchAccountData(request)).rejects.toMatchObject({
      code: "FEATURE_UNSUPPORTED",
    })
    expect(account).not.toHaveBeenCalled()
  })

  it.each([
    "invalid",
    "http://weiwan.me",
    "https://weiwan.me:443",
    "https://weiwan.me:8443",
    "https://user:pass@weiwan.me",
    "https://evil.example",
  ])("rejects an unsupported storefront URL: %s", async (baseUrl) => {
    const request = {
      baseUrl,
      auth: {
        authType: AuthTypeEnum.Cookie,
        userId: "3956",
        cookie: "session=browser-account",
      },
      directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
      checkIn: buildCheckInConfig(),
    } as const
    await expect(fetchAccountData(request)).rejects.toMatchObject({
      code: "FEATURE_UNSUPPORTED",
    })
  })

  it("rejects a session identity mismatch before balance or check-in requests", async () => {
    const request = {
      baseUrl: "https://weiwan.me",
      auth: {
        authType: AuthTypeEnum.Cookie,
        userId: "3956",
        cookie: "session=browser-account",
      },
      directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
      checkIn: buildCheckInConfig(),
    } as const
    const account = vi.fn(() => HttpResponse.json(accountBody))
    const status = vi.fn(() => HttpResponse.json(statusBody()))
    const post = vi.fn(() =>
      HttpResponse.json(statusBody({ checked_in: true })),
    )
    server.use(
      http.get("https://weiwan.me/api/storefront/session", () =>
        HttpResponse.json(sessionBody(999)),
      ),
      http.get("https://weiwan.me/api/storefront/account", account),
      http.get("https://weiwan.me/api/storefront/checkin", status),
      http.post("https://weiwan.me/api/storefront/checkin", post),
    )
    await expect(fetchAccountData(request)).rejects.toMatchObject({
      code: "ACCOUNT_IDENTITY_MISMATCH",
    })
    await expect(fetchCheckInStatus(request)).rejects.toMatchObject({
      code: "ACCOUNT_IDENTITY_MISMATCH",
    })
    await expect(performCheckIn(request)).rejects.toMatchObject({
      code: "ACCOUNT_IDENTITY_MISMATCH",
    })
    expect(account).not.toHaveBeenCalled()
    expect(status).not.toHaveBeenCalled()
    expect(post).not.toHaveBeenCalled()
  })

  it("keeps status-first check-in idempotent for native checked-in responses", async () => {
    const request = {
      baseUrl: "https://weiwan.me",
      auth: {
        authType: AuthTypeEnum.Cookie,
        userId: "3956",
        cookie: "session=browser-account",
      },
      directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
      checkIn: buildCheckInConfig(),
    } as const
    const post = vi.fn(() =>
      HttpResponse.json(statusBody({ checked_in: true })),
    )
    server.use(
      http.get("https://weiwan.me/api/storefront/session", () =>
        HttpResponse.json(sessionBody()),
      ),
      http.get("https://weiwan.me/api/storefront/checkin", () =>
        HttpResponse.json(statusBody({ checked_in: true })),
      ),
      http.post("https://weiwan.me/api/storefront/checkin", post),
    )
    await expect(performCheckIn(request)).resolves.toMatchObject({
      alreadyChecked: true,
    })
    expect(post).not.toHaveBeenCalled()
  })

  it.each(["GET", "POST"])(
    "dates an already-checked result from the %s that observed it, even across midnight",
    async (method) => {
      const midnight = new Date(2026, 11, 20).getTime()
      const clock = vi.spyOn(Date, "now").mockReturnValue(midnight - 2000)
      const checked = () => {
        clock.mockReturnValue(midnight + 100)
        return HttpResponse.json(
          statusBody({ checked_in: true, already: true }),
        )
      }
      const post = vi.fn(checked)
      server.use(
        http.get(origin + "/api/storefront/session", () =>
          HttpResponse.json(sessionBody()),
        ),
        http.get(origin + "/api/storefront/checkin", () => {
          if (method === "GET") return checked()
          clock.mockReturnValue(midnight - 1000)
          return HttpResponse.json(statusBody())
        }),
        http.post(origin + "/api/storefront/checkin", post),
      )
      try {
        const result = await weiwanProvider.checkIn(cookieAccount(), execution)
        expect(result).toMatchObject({
          status: "already_checked",
          confirmation: {
            observedAt: midnight - (method === "GET" ? 2000 : 1000),
          },
        })
        expect(result.awards).toBeUndefined()
        expect(post).toHaveBeenCalledTimes(method === "GET" ? 0 : 1)
      } finally {
        clock.mockRestore()
      }
    },
  )

  it("preserves the new reward when a completed POST omits the already flag", async () => {
    server.use(
      http.get(origin + "/api/storefront/session", () =>
        HttpResponse.json(sessionBody()),
      ),
      http.get(origin + "/api/storefront/checkin", () =>
        HttpResponse.json(statusBody()),
      ),
      http.post(origin + "/api/storefront/checkin", () =>
        HttpResponse.json(statusBody({ checked_in: true })),
      ),
    )
    await expect(
      weiwanProvider.checkIn(cookieAccount(), execution),
    ).resolves.toMatchObject({
      status: "success",
      awards: [{ amount: { value: "20" } }],
    })
  })

  it("publishes a provider-declared already result after the POST", async () => {
    const request = {
      baseUrl: "https://weiwan.me",
      auth: {
        authType: AuthTypeEnum.Cookie,
        userId: "3956",
        cookie: "session=browser-account",
      },
      directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
    } as const
    const post = vi.fn(() =>
      HttpResponse.json(statusBody({ checked_in: true, already: true })),
    )
    server.use(
      http.get("https://weiwan.me/api/storefront/session", () =>
        HttpResponse.json(sessionBody()),
      ),
      http.get("https://weiwan.me/api/storefront/checkin", () =>
        HttpResponse.json(statusBody({ already: false })),
      ),
      http.post("https://weiwan.me/api/storefront/checkin", post),
    )
    await expect(performCheckIn(request)).resolves.toMatchObject({
      alreadyChecked: true,
      status: { already: true },
    })
    expect(post).toHaveBeenCalledOnce()
  })
})

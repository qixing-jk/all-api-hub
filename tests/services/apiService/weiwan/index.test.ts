import { http, HttpResponse } from "msw"
import { describe, expect, it, vi } from "vitest"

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

describe("Weiwan storefront contract", () => {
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

  it("registers account and check-in capabilities", () => {
    const capabilities = getSiteTypeCapabilities(SITE_TYPES.WEIWAN)
    expect(capabilities.family).toBe("weiwan")
    expect(capabilities.account?.bootstrap).toBeDefined()
    expect(capabilities.account?.data).toBeDefined()
    expect(capabilities.account?.refresh).toBeDefined()
  })

  it("sends the account identity header and publishes the native check-in reward", async () => {
    const account = buildSiteAccount({
      site_type: SITE_TYPES.WEIWAN,
      site_url: "https://weiwan.me",
      authType: AuthTypeEnum.Cookie,
      account_info: {
        ...buildSiteAccount().account_info,
        id: "3956",
      },
    })
    installCookieTransport("storefront_qiyu_customer", "weiwan.me")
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
      weiwanProvider.checkIn(account, {
        tempWindowRequestSource: {} as never,
        protectionBypassExecution: {} as never,
      }),
    ).resolves.toMatchObject({
      status: "success",
      awards: [
        expect.objectContaining({
          asset: expect.objectContaining({
            kind: "quota",
            id: "weiwan:weiwan.me:点",
          }),
          amount: expect.objectContaining({ value: "20" }),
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

  it.each(WEIWAN_ORIGINS)(
    "uses the saved Cookie session and shared routes on %s",
    async (origin) => {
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
        HttpResponse.json(statusBody({ checked_in: true, already: false })),
      )
      server.use(
        http.get(`${origin}/api/storefront/session`, () =>
          HttpResponse.json(sessionBody()),
        ),
        http.get(`${origin}/api/storefront/account`, ({ request: native }) => {
          expect(native.headers.get("New-Api-User")).toBe("3956")
          return HttpResponse.json(accountBody)
        }),
        http.get(`${origin}/api/storefront/checkin`, () =>
          HttpResponse.json(statusBody({ already: false })),
        ),
        http.post(`${origin}/api/storefront/checkin`, post),
      )
      await expect(fetchAccountData(request)).resolves.toMatchObject({
        balance: { positions: expect.any(Array) },
      })
      await expect(performCheckIn(request)).resolves.toMatchObject({
        alreadyChecked: false,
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

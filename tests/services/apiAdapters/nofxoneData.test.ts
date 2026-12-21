import { http, HttpResponse } from "msw"
import { afterEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import {
  ACCOUNT_AUTH_HEALTH_STATUS_CODES,
  AuthTypeEnum,
  SiteHealthStatus,
} from "~/types"
import { server } from "~~/tests/msw/server"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import { installCookieTransport } from "~~/tests/test-utils/cookieTransport"

const origin = "https://nofxone.com"
const request = {
  baseUrl: origin,
  accountId: "account-1",
  auth: {
    authType: AuthTypeEnum.Cookie,
    userId: "user-1",
  },
  checkIn: buildCheckInConfig(),
  directRequestReason: API_DIRECT_REQUEST_REASONS.CallerManaged,
}

describe("NofxOne account refresh", () => {
  afterEach(() => vi.restoreAllMocks())

  it("keeps native points and site-day usage separate from money and local totals", async () => {
    installCookieTransport("__Secure-better-auth.session_token", "nofxone.com")
    server.use(
      http.get(origin + "/api/auth/get-session", () =>
        HttpResponse.json({
          session: { userId: "user-1" },
          user: { id: "user-1", name: "User" },
        }),
      ),
      http.get(origin + "/en/dashboard", () =>
        HttpResponse.html(
          '<div data-slot="card"><div data-slot="card-description">Remaining points</div><div data-slot="card-content"><p>$12.34 points</p><p>Points available now</p></div></div>' +
            '<div data-slot="card"><div data-slot="card-description">Requests today</div><div data-slot="card-content"><p>32</p><p>1,234 tokens</p></div></div>' +
            '<div data-slot="card"><div data-slot="card-description">Points used today</div><div data-slot="card-content"><p>$0.45 points</p></div></div>',
        ),
      ),
    )
    const result = await getSiteTypeCapabilities(
      SITE_TYPES.NOFXONE,
    ).account?.refresh?.refreshAccount(request)
    expect(result).toMatchObject({
      success: true,
      data: {
        balance: {
          positions: [
            {
              asset: { id: "nofxone-points" },
              amount: { status: "known", value: "12.34" },
            },
          ],
        },
        usage: {
          scope: "site_today",
          totalRequests: 32,
          totalTokens: 1234,
          cost: { asset: { id: "nofxone-points" }, amount: { value: "0.45" } },
        },
        todayStatsAvailability: {
          requests: { reason: "wrong_period" },
          income: { reason: "unsupported" },
        },
      },
    })
  })

  it("retains zero points without collecting disabled usage or unrelated amounts", async () => {
    installCookieTransport("__Secure-better-auth.session_token", "nofxone.com")
    server.use(
      http.get(origin + "/api/auth/get-session", () =>
        HttpResponse.json({
          session: { userId: "user-1" },
          user: { id: "user-1", name: "User" },
        }),
      ),
      http.get(origin + "/en/dashboard", () =>
        HttpResponse.html(
          '<span>Remaining points</span><p>$900 points</p><div data-slot="card"><div data-slot="card-description">Remaining points</div><div data-slot="card-content"><p>$0 points</p></div></div><div data-slot="card"><div data-slot="card-description">Requests today</div><div data-slot="card-content"><p>90</p></div></div>',
        ),
      ),
    )
    const data = await getSiteTypeCapabilities(
      SITE_TYPES.NOFXONE,
    ).account?.data?.fetchData({ ...request, includeTodayCashflow: false })
    expect(data?.balance?.positions[0]?.amount).toMatchObject({
      status: "known",
      value: "0",
    })
    expect(data?.usage).toBeUndefined()
  })

  it("confirms the console session while reporting balance and usage as unavailable", async () => {
    installCookieTransport("__Secure-better-auth.session_token", "nofxone.com")
    server.use(
      http.get(origin + "/en/dashboard", () =>
        HttpResponse.html("<p>Changed page</p>"),
      ),
      http.get(`${origin}/api/auth/get-session`, () =>
        HttpResponse.json({
          session: { userId: "user-1" },
          user: { id: "user-1", name: "Nofx User" },
        }),
      ),
    )
    const account = getSiteTypeCapabilities(SITE_TYPES.NOFXONE).account

    await expect(account?.data?.fetchData(request)).resolves.toMatchObject({
      balance: {
        coverage: "partial",
        positions: [
          {
            asset: { id: "nofxone-points" },
            amount: { status: "unavailable" },
          },
        ],
      },
      checkIn: buildCheckInConfig(),
      todayStatsAvailability: {
        consumption: { status: "unavailable", reason: "unsupported" },
        requests: { status: "unavailable", reason: "unsupported" },
        tokens: { status: "unavailable", reason: "unsupported" },
        income: { status: "unavailable", reason: "unsupported" },
      },
    })
    await expect(
      account?.refresh?.refreshAccount(request),
    ).resolves.toMatchObject({
      success: true,
      data: { balance: { coverage: "partial" }, checkIn: buildCheckInConfig() },
      healthStatus: { status: "healthy" },
    })
  })

  it("keeps valid site-day data when points markup is incomplete and a count exceeds safe precision", async () => {
    installCookieTransport("__Secure-better-auth.session_token", "nofxone.com")
    server.use(
      http.get(origin + "/api/auth/get-session", () =>
        HttpResponse.json({
          session: { userId: "user-1" },
          user: { id: "user-1", name: "User" },
        }),
      ),
      http.get(origin + "/en/dashboard", () =>
        HttpResponse.html(
          '<div data-slot="card"><div data-slot="card-description">Remaining points</div></div>' +
            '<div data-slot="card"><div data-slot="card-description">Requests today</div><div data-slot="card-content"><p>9007199254740992</p><p>0 tokens</p></div></div>',
        ),
      ),
    )
    const result = await getSiteTypeCapabilities(
      SITE_TYPES.NOFXONE,
    ).account!.refresh!.refreshAccount(request)
    expect(result).toMatchObject({
      success: true,
      canReEnable: true,
      data: {
        balance: { coverage: "partial" },
        usage: { totalRequests: undefined, totalTokens: 0 },
      },
    })
  })

  it("propagates dashboard cancellation instead of saving an unavailable balance", async () => {
    installCookieTransport("__Secure-better-auth.session_token", "nofxone.com")
    const controller = new AbortController()
    server.use(
      http.get(origin + "/api/auth/get-session", () =>
        HttpResponse.json({
          session: { userId: "user-1" },
          user: { id: "user-1", name: "User" },
        }),
      ),
      http.get(origin + "/en/dashboard", () => {
        controller.abort()
        return HttpResponse.error()
      }),
    )
    await expect(
      getSiteTypeCapabilities(SITE_TYPES.NOFXONE).account!.data!.fetchData({
        ...request,
        abortSignal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" })
  })

  it("surfaces an expired console session as an unsuccessful refresh", async () => {
    installCookieTransport("__Secure-better-auth.session_token", "nofxone.com")
    server.use(
      http.get(`${origin}/api/auth/get-session`, () => HttpResponse.json(null)),
    )
    const result = await getSiteTypeCapabilities(
      SITE_TYPES.NOFXONE,
    ).account?.refresh?.refreshAccount(request)

    expect(result).toMatchObject({
      success: false,
      healthStatus: {
        status: SiteHealthStatus.Warning,
        code: ACCOUNT_AUTH_HEALTH_STATUS_CODES.AUTHENTICATION_REQUIRED,
      },
    })
  })

  it("distinguishes an expired console session from an unreachable console", async () => {
    installCookieTransport("__Secure-better-auth.session_token", "nofxone.com")
    const account = getSiteTypeCapabilities(SITE_TYPES.NOFXONE).account

    server.use(
      http.get(`${origin}/api/auth/get-session`, () => HttpResponse.json(null)),
    )
    const expiredSession = await account?.refresh?.refreshAccount(request)

    server.use(
      http.get(`${origin}/api/auth/get-session`, () => HttpResponse.error()),
    )
    const unreachable = await account?.refresh?.refreshAccount(request)

    expect(expiredSession?.healthStatus).toMatchObject({
      status: SiteHealthStatus.Warning,
      code: ACCOUNT_AUTH_HEALTH_STATUS_CODES.AUTHENTICATION_REQUIRED,
    })
    expect(unreachable?.healthStatus).toMatchObject({
      status: SiteHealthStatus.Error,
    })
    expect(unreachable?.healthStatus).not.toHaveProperty("code")
    expect(unreachable?.healthStatus.message).not.toBe(
      expiredSession?.healthStatus.message,
    )
  })
})

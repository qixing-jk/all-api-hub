import { http, HttpResponse } from "msw"
import { afterEach, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { bindSavedAccountRequest } from "~/services/accounts/accountSiteProfile/authSession"
import { ACCOUNT_REFRESH_FAILURE_MODES } from "~/services/accounts/refresh/constants"
import { DAYA_WEB_ORIGIN } from "~/services/accountSiteDefinitions/identifiers"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { DAYA_ENDPOINTS } from "~/services/apiService/daya/constants"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"
import { installCookieTransport } from "~~/tests/test-utils/cookieTransport"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const request = bindSavedAccountRequest(
  {
    baseUrl: DAYA_WEB_ORIGIN,
    accountId: "saved",
    siteType: SITE_TYPES.DAYA,
    auth: {
      authType: AuthTypeEnum.Cookie,
      userId: "7",
      cookie: "daya_sid=expired",
    },
    checkIn: buildSiteAccount().checkIn,
    includeTodayCashflow: false,
  },
  API_DIRECT_REQUEST_REASONS.CallerManaged,
)

const refresh = getSiteTypeCapabilities(SITE_TYPES.DAYA).account!.refresh!
  .refreshAccount

it.each(["midnight", "invalid", "aborted", "forbidden"] as const)(
  "handles a Daya statistics response at %s without misreporting today's usage",
  async (scenario) => {
    const { cookies } = installCookieTransport(
      "daya_sid",
      new URL(DAYA_WEB_ORIGIN).hostname,
    )
    const controller = new AbortController()
    const midnight = Date.parse("2026-12-31T16:00:00Z")
    vi.useFakeTimers({ toFake: ["Date"], now: midnight - 1 })
    server.use(
      http.get(DAYA_WEB_ORIGIN + DAYA_ENDPOINTS.Identity, () =>
        HttpResponse.json({
          code: 0,
          data: { id: 7, username: "member", balance: "2.5" },
        }),
      ),
      http.get(DAYA_WEB_ORIGIN + DAYA_ENDPOINTS.TodayStats, () => {
        if (scenario === "forbidden")
          return HttpResponse.json({}, { status: 403 })
        if (scenario === "aborted") controller.abort()
        if (scenario === "midnight") vi.setSystemTime(midnight + 1)
        return HttpResponse.json({
          code: 0,
          data:
            scenario === "invalid"
              ? null
              : { today_cost: "1", today_requests: 3 },
        })
      }),
    )
    const result = await refresh({
      ...request,
      includeTodayCashflow: true,
      abortSignal: controller.signal,
    })
    expect(cookies).not.toHaveBeenCalled()
    if (scenario === "aborted" || scenario === "forbidden") {
      expect(result.success).toBe(false)
      expect(result).not.toHaveProperty("data")
      return
    }
    expect(result).toMatchObject({
      success: true,
      data: {
        todayStatsAvailability: {
          consumption: {
            status: "unavailable",
            reason:
              scenario === "midnight" ? "wrong_period" : "invalid_payload",
          },
        },
      },
    })
    expect(result.data?.settledConsumption).toBeUndefined()
    if (scenario === "midnight")
      expect(result.data?.usage?.scope).toBe("current_period")
  },
)

it.each([
  { code: 401, message: "Unauthorized" },
  { code: "UNAUTHORIZED", message: "Authorization header is required" },
])(
  "reuses the verified Daya profile on $code without a third request or credential update",
  async (body) => {
    installCookieTransport("daya_sid", new URL(DAYA_WEB_ORIGIN).hostname)
    let reads = 0
    server.use(
      http.get(DAYA_WEB_ORIGIN + DAYA_ENDPOINTS.Identity, ({ request }) => {
        reads++
        if (request.headers.get("cookie") === "daya_sid=expired")
          return HttpResponse.json(body, { status: 401 })
        return HttpResponse.json({
          code: 0,
          data: { id: 7, username: "member", balance: "2.5" },
        })
      }),
    )
    const result = await refresh(request)
    expect(result).toMatchObject({
      success: true,
      data: { balance: { positions: [{ scope: { walletId: "7" } }] } },
    })
    expect(reads).toBe(2)
    expect(result).not.toHaveProperty("authUpdate")
    expect(result).toHaveProperty("checkInRequest")
  },
)

it.each([
  [
    "HTML sign-in",
    () => HttpResponse.html("<html>login</html>", { status: 401 }),
  ],
  [
    "challenge",
    () =>
      new HttpResponse(null, {
        status: 401,
        headers: { "cf-mitigated": "challenge" },
      }),
  ],
  ["proxy", () => HttpResponse.json({ message: "proxy" }, { status: 401 })],
  [
    "rate limit",
    () => HttpResponse.json({ code: 401, message: "wait" }, { status: 429 }),
  ],
  [
    "forbidden",
    () => HttpResponse.json({ code: 401, message: "denied" }, { status: 403 }),
  ],
] as const)("does not start recovery on a %s response", async (_, reply) => {
  const { cookies } = installCookieTransport(
    "daya_sid",
    new URL(DAYA_WEB_ORIGIN).hostname,
  )
  server.use(http.get(DAYA_WEB_ORIGIN + DAYA_ENDPOINTS.Identity, () => reply()))
  expect((await refresh(request)).success).toBe(false)
  expect(cookies).not.toHaveBeenCalled()
})

it("stops before optional statistics when the second profile belongs to another user", async () => {
  installCookieTransport("daya_sid", new URL(DAYA_WEB_ORIGIN).hostname)
  let reads = 0
  const stats = vi.fn(() => HttpResponse.json({ code: 0, data: {} }))
  server.use(
    http.get(DAYA_WEB_ORIGIN + DAYA_ENDPOINTS.Identity, () =>
      ++reads === 1
        ? HttpResponse.json(
            { code: 401, message: "Unauthorized" },
            { status: 401 },
          )
        : HttpResponse.json({
            code: 0,
            data: { id: 8, username: "different", balance: "9" },
          }),
    ),
    http.get(DAYA_WEB_ORIGIN + DAYA_ENDPOINTS.TodayStats, stats),
  )
  const result = await refresh({ ...request, includeTodayCashflow: true })
  expect(result).toMatchObject({
    success: false,
    failureMode: ACCOUNT_REFRESH_FAILURE_MODES.UnverifiedAccount,
  })
  expect(reads).toBe(2)
  expect(stats).not.toHaveBeenCalled()
  expect(result).not.toHaveProperty("checkInRequest")
})

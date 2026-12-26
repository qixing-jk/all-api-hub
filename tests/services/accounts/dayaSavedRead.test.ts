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

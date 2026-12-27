import { http, HttpResponse } from "msw"
import { afterEach, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { bindSavedAccountRequest } from "~/services/accounts/accountSiteProfile/authSession"
import { ACCOUNT_REFRESH_FAILURE_MODES } from "~/services/accounts/refresh/constants"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"
import { installCookieTransport } from "~~/tests/test-utils/cookieTransport"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

afterEach(() => {
  vi.restoreAllMocks()
})

const baseUrl = "https://new-api.example"
const request = bindSavedAccountRequest(
  {
    baseUrl,
    accountId: "saved",
    siteType: SITE_TYPES.NEW_API,
    auth: { authType: AuthTypeEnum.Cookie, userId: "7" },
    includeTodayCashflow: false,
    checkIn: buildSiteAccount().checkIn,
  },
  API_DIRECT_REQUEST_REASONS.CallerManaged,
)

it("does not accept another New API user's self quota during a saved Cookie refresh", async () => {
  installCookieTransport("session", new URL(baseUrl).hostname)
  server.use(
    http.get(baseUrl + "/api/user/self", () =>
      HttpResponse.json({ success: true, data: { id: 8, quota: 999 } }),
    ),
  )
  const result = await getSiteTypeCapabilities(
    SITE_TYPES.NEW_API,
  ).account!.refresh!.refreshAccount(request)
  expect(result).toMatchObject({
    success: false,
    failureMode: ACCOUNT_REFRESH_FAILURE_MODES.UnverifiedAccount,
  })
})

it.each([7, "7", undefined])(
  "keeps compatible New API self responses with id %s",
  async (id) => {
    installCookieTransport("session", new URL(baseUrl).hostname)
    server.use(
      http.get(baseUrl + "/api/user/self", () =>
        HttpResponse.json({ success: true, data: { id, quota: 42 } }),
      ),
    )
    const result = await getSiteTypeCapabilities(
      SITE_TYPES.NEW_API,
    ).account!.refresh!.refreshAccount(request)
    expect(result.success).toBe(true)
  },
)

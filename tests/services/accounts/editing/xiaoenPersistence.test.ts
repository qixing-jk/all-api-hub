import { http, HttpResponse } from "msw"
import { expect, it } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { validateAndSaveAccount } from "~/services/accounts/editing/accountCreation"
import { validateAndUpdateAccount } from "~/services/accounts/editing/accountUpdate"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"
import { accountStorageTestSurface as accounts } from "~~/tests/test-utils/accountStorageTestSurface"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import { installCookieTransport } from "~~/tests/test-utils/cookieTransport"

it("refreshes from the Xiaoen root when adding and editing a dashboard path", async () => {
  const origin = "https://go.toter.me"
  const paths: string[] = []
  installCookieTransport("auth_token", "go.toter.me")
  server.use(
    http.get(origin + "/*", ({ request }) => {
      paths.push(new URL(request.url).pathname)
      return HttpResponse.json({
        success: true,
        data: {
          id: "1",
          username: "sample",
          quota: 5000,
          hasSignedInToday: false,
        },
      })
    }),
  )
  const input = {
    url: origin + "/dashboard",
    siteName: "Xiaoen",
    username: "sample",
    userId: "1",
    accessToken: "",
    exchangeRate: "7.2",
    notes: "",
    tagIds: [],
    checkInConfig: buildCheckInConfig(),
    siteType: SITE_TYPES.XIAOEN,
    authType: AuthTypeEnum.Cookie,
    cookieAuthSessionCookie: "auth_token=fixture",
  }
  const created = await validateAndSaveAccount({
    ...input,
    options: { skipAutoProvisionKeyOnAccountAdd: true },
  })
  expect(created.success).toBe(true)
  expect.soft(new Set(paths)).toEqual(new Set(["/api/auth/me"]))
  paths.length = 0
  const accountId = created.accountId!
  const edited = await validateAndUpdateAccount({ ...input, accountId })
  expect(edited.success).toBe(true)
  expect(new Set(paths)).toEqual(new Set(["/api/auth/me"]))
  expect((await accounts.getAccountById(accountId))?.site_url).toBe(origin)
})

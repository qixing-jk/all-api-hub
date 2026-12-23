import { http, HttpResponse } from "msw"
import { beforeEach, describe, expect, it } from "vitest"

import { validateAndSaveAccount } from "~/services/accounts/editing/accountCreation"
import { validateAndUpdateAccount } from "~/services/accounts/editing/accountUpdate"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"
import { accountStorageTestSurface as accountStorage } from "~~/tests/test-utils/accountStorageTestSurface"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"

const origin = "https://www.workbuddy.cn"
const input = {
  siteType: "workbuddy",
  siteName: "WorkBuddy",
  username: "Sky",
  userId: "009",
  accessToken: "",
  authType: AuthTypeEnum.Cookie,
  cookieAuthSessionCookie: "session=foreign",
  exchangeRate: "7",
  notes: "",
  tagIds: [],
  checkInConfig: buildCheckInConfig(),
  options: { deferDataRefresh: true },
}

describe("WorkBuddy Cookie persistence before deferred refresh", () => {
  beforeEach(async () => {
    await accountStorage.clearAllData()
  })

  it("preserves the personal account type and its Cookie through backup and restore", async () => {
    const saved = await validateAndSaveAccount({ ...input, url: origin })
    expect(saved.success).toBe(true)
    const backup = await accountStorage.exportData()
    await accountStorage.clearAllData()
    await accountStorage.importData(backup)
    expect(await accountStorage.getAccountById(saved.accountId!)).toMatchObject(
      {
        site_type: input.siteType,
        site_url: origin,
        authType: input.authType,
        cookieAuth: { sessionCookie: input.cookieAuthSessionCookie },
      },
    )
  })

  it("cannot reuse a WorkBuddy Cookie after a token edit moves the account to New API", async () => {
    const saved = await validateAndSaveAccount({ ...input, url: origin })
    expect(saved.success).toBe(true)
    const gateway = {
      ...input,
      accountId: saved.accountId!,
      siteType: "new-api",
      url: "https://gateway.example",
      accessToken: "gateway-token",
      cookieAuthSessionCookie: "",
      authType: AuthTypeEnum.AccessToken,
    }
    expect((await validateAndUpdateAccount(gateway)).success).toBe(true)
    const reopened = await accountStorage.getAccountById(gateway.accountId)
    expect(reopened).toMatchObject({
      site_url: gateway.url,
      authType: AuthTypeEnum.AccessToken,
    })
    expect.soft(reopened?.cookieAuth).toBeUndefined()

    const switched = await validateAndUpdateAccount({
      ...gateway,
      authType: AuthTypeEnum.Cookie,
      cookieAuthSessionCookie: reopened?.cookieAuth?.sessionCookie || "",
    })
    expect.soft(switched.success).toBe(false)

    const requests: Request[] = []
    server.use(
      http.all(`${gateway.url}/*`, ({ request }) => {
        requests.push(request)
        return HttpResponse.json({ success: false }, { status: 401 })
      }),
    )
    await accountStorage.refreshAccount(gateway.accountId, true)
    expect(requests.map((request) => request.url)).toContain(
      `${gateway.url}/api/user/self`,
    )
    for (const request of requests)
      expect(request.headers.get("cookie")).toBeNull()
  })

  it("rejects a WorkBuddy Cookie when NofxOne would rewrite the origin on create or edit", async () => {
    const switched = {
      ...input,
      siteType: "nofxone",
      url: origin,
      cookieAuthSessionCookie: "session=workbuddy",
    }
    const created = await validateAndSaveAccount(switched)
    expect(created.success).toBe(false)
    expect(await accountStorage.getAllAccounts()).toEqual([])

    const saved = await validateAndSaveAccount({
      ...switched,
      siteType: "workbuddy",
    })
    expect(saved.success).toBe(true)
    const updated = await validateAndUpdateAccount({
      ...switched,
      accountId: saved.accountId!,
    })
    expect(updated.success).toBe(false)
    expect(await accountStorage.getAccountById(saved.accountId!)).toMatchObject(
      {
        site_type: "workbuddy",
        site_url: origin,
        cookieAuth: { sessionCookie: "session=workbuddy" },
      },
    )
  })

  it("allows a browser-only switch without carrying the old header and accepts a fresh NofxOne Cookie", async () => {
    const saved = await validateAndSaveAccount({
      ...input,
      url: origin,
      cookieAuthSessionCookie: "session=workbuddy",
    })
    expect(saved.success).toBe(true)
    const switched = {
      ...input,
      siteType: "nofxone",
      accountId: saved.accountId!,
      url: origin,
      cookieAuthSessionCookie: "",
    }
    expect((await validateAndUpdateAccount(switched)).success).toBe(true)
    expect(await accountStorage.getAccountById(saved.accountId!)).toMatchObject(
      {
        site_url: "https://nofxone.com",
        cookieAuth: { sessionCookie: "" },
      },
    )
    const refreshed = await validateAndUpdateAccount({
      ...switched,
      url: "https://nofxone.com/en/dashboard",
      cookieAuthSessionCookie: "session=nofxone",
    })
    expect(refreshed.success).toBe(true)
    expect(await accountStorage.getAccountById(saved.accountId!)).toMatchObject(
      {
        site_url: "https://nofxone.com",
        cookieAuth: { sessionCookie: "session=nofxone" },
      },
    )
  })

  it.each([
    "https://other.example",
    "http://www.workbuddy.cn",
    origin + ":8443",
  ])(
    "does not rewrite %s and store its Cookie on the domestic console",
    async (url) => {
      const result = await validateAndSaveAccount({ ...input, url })
      expect(result.success).toBe(false)
      expect(await accountStorage.getAllAccounts()).toEqual([])
    },
  )

  it("retains the same-origin Cookie after a rejected cross-origin edit", async () => {
    const saved = await validateAndSaveAccount({
      ...input,
      url: origin + "/profile/plans-usage",
      cookieAuthSessionCookie: "session=domestic",
    })
    expect(saved.success).toBe(true)
    const updated = await validateAndUpdateAccount({
      ...input,
      accountId: saved.accountId!,
      url: "https://other.example",
    })
    expect(updated.success).toBe(false)
    expect(await accountStorage.getAccountById(saved.accountId!)).toMatchObject(
      {
        site_url: origin,
        cookieAuth: { sessionCookie: "session=domestic" },
      },
    )
  })
})

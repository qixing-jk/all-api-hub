import { afterEach, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import {
  defineCookieAccountRefresh,
  resolveSavedReadPlan,
} from "~/services/accountCredentialRecovery/savedRead"
import * as login from "~/services/accountLogin"
import { bindSavedAccountRequest } from "~/services/accounts/accountSiteProfile/authSession"
import { createCookieOperationSession } from "~/services/apiTransport/cookieOperationSession"
import {
  API_DIRECT_REQUEST_REASONS,
  type ApiServiceRequest,
} from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { installCookieTransport } from "~~/tests/test-utils/cookieTransport"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

const origin = "https://new-console.example"
const saved = "sid=expired"
const current = "sid=browser-account"
const request = bindSavedAccountRequest(
  {
    baseUrl: origin,
    accountId: "saved",
    siteType: SITE_TYPES.UNKNOWN,
    auth: { authType: AuthTypeEnum.Cookie, userId: "7", cookie: saved },
    checkIn: buildSiteAccount().checkIn,
  },
  API_DIRECT_REQUEST_REASONS.CallerManaged,
)

class SignedOut extends Error {}

// A new console supplies only its protocol. Even the identity reader just
// reports what it saw, without comparing users or selecting credentials.
function consoleSite(browserId = "7") {
  const { cookies } = installCookieTransport("sid", new URL(origin).hostname)
  const session = createCookieOperationSession({
    siteType: SITE_TYPES.UNKNOWN,
    origin,
    loginCookieName: "sid",
  })
  const reads: string[] = []
  const read = (scoped: ApiServiceRequest, path: string) => {
    expect(scoped.allowAccountCredentialRecovery).toBe(false)
    const cookie = session.getSession(
      scoped,
      new URL(path, origin),
    ).cookieHeader
    reads.push(path + " " + cookie)
    if (cookie === saved) throw new SignedOut("Console signed out")
    return cookie
  }
  const refreshAccount = defineCookieAccountRefresh({
    session,
    isRejected: (error) => error instanceof SignedOut,
    identity: async (scoped) => {
      read(scoped, "/self")
      return { id: browserId }
    },
    readBalance: async (scoped) => {
      read(scoped, "/balance")
      return {
        quota: 123,
        checkIn: scoped.checkIn,
        today_requests_count: 0,
        today_prompt_tokens: 0,
        today_completion_tokens: 0,
        today_income: 0,
      }
    },
  })
  return {
    cookies,
    reads,
    refreshAccount,
    readStatus: (followUp: ApiServiceRequest) =>
      session.withSession({ ...followUp }, async (scoped) =>
        read(scoped, "/status"),
      ),
  }
}

afterEach(() => vi.restoreAllMocks())

it("recovers a newly defined saved read and shares its verified snapshot only with this status read", async () => {
  const loginAccount = vi.spyOn(login, "loginAccount")
  const { cookies, reads, refreshAccount, readStatus } = consoleSite()
  const result = await refreshAccount(request)
  expect(result).toMatchObject({ success: true, data: { quota: 123 } })
  if (!result.success || !result.checkInRequest)
    throw new Error("Missing status session")
  cookies.mockResolvedValue([])
  await expect(readStatus(result.checkInRequest)).resolves.toBe(current)
  expect(reads).toEqual([
    "/self " + saved,
    "/self " + current,
    "/balance " + current,
    "/status " + current,
  ])
  expect(cookies).toHaveBeenCalledOnce()
  expect(loginAccount).not.toHaveBeenCalled()
  expect(JSON.stringify(result)).not.toContain(current)
  expect(result.authUpdate).toBeUndefined()
  expect(request.auth.cookie).toBe(saved)
})

it.each(["8", ""])(
  "never reads or publishes another account or an unverified candidate (%s)",
  async (id) => {
    const { reads, refreshAccount } = consoleSite(id)
    const result = await refreshAccount(request)
    expect(result).toMatchObject({
      success: false,
      failureMode: "unverifiedAccount",
    })
    expect(result).not.toHaveProperty("authUpdate")
    expect(result).not.toHaveProperty("checkInRequest")
    expect(result).not.toHaveProperty("data")
    expect(reads).toEqual(["/self " + saved, "/self " + current])
  },
)

it("does not dispatch a second request when the browser returns the rejected Cookie", async () => {
  const { cookies, reads, refreshAccount } = consoleSite()
  const [browserCookie] = await cookies({})
  cookies
    .mockClear()
    .mockResolvedValue([{ ...browserCookie!, value: "expired" }])
  expect(await refreshAccount(request)).toMatchObject({
    success: false,
    healthStatus: { message: "Console signed out" },
    failureMode: "unverifiedAccount",
  })
  expect(reads).toEqual(["/self " + saved])
  expect(cookies).toHaveBeenCalledOnce()
})

it("keeps the provider sign-out reason without permission to inspect browser Cookies", async () => {
  const { cookies, reads, refreshAccount } = consoleSite()
  vi.mocked(browser.permissions.contains).mockResolvedValue(false)
  expect(await refreshAccount(request)).toMatchObject({
    success: false,
    healthStatus: { message: "Console signed out" },
    failureMode: "unverifiedAccount",
  })
  expect(cookies).not.toHaveBeenCalled()
  expect(reads).toEqual(["/self " + saved])
})

it("accepts a changed session chunk but ignores unrelated cookies and header order", async () => {
  const { cookies } = installCookieTransport(
    "session",
    new URL(origin).hostname,
  )
  const [login] = await cookies({})
  cookies.mockResolvedValue([
    login!,
    { ...login!, name: "session_2", value: "new" },
    { ...login!, name: "cf_clearance", value: "waf" },
  ])
  const session = createCookieOperationSession({
    siteType: SITE_TYPES.UNKNOWN,
    origin,
    loginCookieName: "session",
  })
  const retry = (part: string) =>
    session.withSession(
      { ...request, auth: { ...request.auth, cookie: undefined } },
      async (scoped) =>
        session.getSession(scoped, new URL(origin)).cookieHeader,
      `Cookie: session_2=${part};session=browser-account`,
    )
  await expect(retry("old")).resolves.toBe(
    "session=browser-account; session_2=new; cf_clearance=waf",
  )
  await expect(retry("new")).rejects.toMatchObject({ statusCode: 401 })
})

it("does not reuse a borrowed snapshot on the next refresh", async () => {
  const { cookies, reads, refreshAccount } = consoleSite()
  expect(await refreshAccount(request)).toMatchObject({ success: true })
  cookies.mockResolvedValue([])
  expect(await refreshAccount(request)).toMatchObject({ success: false })
  expect(cookies).toHaveBeenCalledTimes(2)
  expect(reads).toEqual([
    "/self " + saved,
    "/self " + current,
    "/balance " + current,
    "/self " + saved,
  ])
})

it("does not start recovery on a cancelled request", async () => {
  const { cookies, reads, refreshAccount } = consoleSite()
  expect(
    await refreshAccount({ ...request, abortSignal: AbortSignal.abort() }),
  ).toMatchObject({ success: false })
  expect(reads).toEqual([])
  expect(cookies).not.toHaveBeenCalled()
})

it("requires the saved account, expected ID, explicit admission and matching origin", async () => {
  const { cookies, refreshAccount } = consoleSite()
  for (const overrides of [
    { accountId: undefined },
    { auth: { ...request.auth, userId: " " } },
    { allowAccountCredentialRecovery: false },
    { baseUrl: "https://other.example" },
    { fetchContext: { kind: "browser-context" as const, incognito: true } },
  ]) {
    expect(await refreshAccount({ ...request, ...overrides })).toMatchObject({
      success: false,
    })
  }
  expect(cookies).not.toHaveBeenCalled()
})

it("explains eligibility without touching the browser or starting a read", () => {
  const { cookies, reads, refreshAccount } = consoleSite()
  const plan = refreshAccount.savedRead
  expect(resolveSavedReadPlan(plan, request)).toMatchObject({
    owner: "shared",
    source: "browser",
    lifetime: "operation",
    followUp: "checkInStatus",
  })
  expect(resolveSavedReadPlan(undefined, request)).toEqual({
    owner: "native",
    reason: "adapterManaged",
  })
  expect(
    resolveSavedReadPlan(plan, {
      ...request,
      allowAccountCredentialRecovery: false,
    }),
  ).toEqual({
    owner: "manual",
    reason: "notAdmitted",
  })
  expect(
    resolveSavedReadPlan(plan, {
      ...request,
      auth: { authType: AuthTypeEnum.AccessToken, userId: "7" },
    }),
  ).toEqual({
    owner: "manual",
    reason: "unsupportedAuth",
  })
  expect(
    resolveSavedReadPlan(plan, {
      ...request,
      auth: { ...request.auth, userId: "" },
    }),
  ).toEqual({
    owner: "manual",
    reason: "missingIdentity",
  })
  expect(
    resolveSavedReadPlan(plan, {
      ...request,
      auth: { ...request.auth, cookie: "" },
    }),
  ).toEqual({
    owner: "manual",
    reason: "alreadyUsingBrowser",
  })
  expect(cookies).not.toHaveBeenCalled()
  expect(reads).toEqual([])
})

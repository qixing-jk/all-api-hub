import { http, HttpResponse } from "msw"
import { afterEach, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { SupersededSavedReadError } from "~/services/accountCredentialRecovery/savedRead"
import { bindSavedAccountRequest } from "~/services/accounts/accountSiteProfile/authSession"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { ACCOUNT_REFRESH_FAILURE_MODES } from "~/services/accounts/refresh/constants"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"
import {
  consoles,
  dashboard,
  type ConsoleCase,
} from "~~/tests/test-utils/consoleSavedRead"
import { installCookieTransport } from "~~/tests/test-utils/cookieTransport"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

vi.mock("~/utils/i18n/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/utils/i18n/core")>()),
  t: (key: string, options?: { message?: string }) => options?.message ?? key,
}))

afterEach(() => {
  vi.restoreAllMocks()
})

function saved(site: ConsoleCase) {
  const cookie = site.cookie
    ? site.cookie +
      "=saved" +
      (site.site === SITE_TYPES.GPTGOD ? "; EGG_SESS.sig=test" : "")
    : undefined
  return bindSavedAccountRequest(
    {
      baseUrl: site.origin,
      accountId: "stored",
      siteType: site.site,
      auth: { authType: AuthTypeEnum.Cookie, userId: "41", cookie },
      cookieAuthSessionCookie: cookie,
      checkIn: buildSiteAccount().checkIn,
      includeTodayCashflow: false,
    },
    API_DIRECT_REQUEST_REASONS.CallerManaged,
  )
}

function refresh(site: ConsoleCase) {
  return getSiteTypeCapabilities(site.site).account!.refresh!.refreshAccount
}

it.each(consoles)(
  "rejects a different $site user before accepting balance or history",
  async (site) => {
    installCookieTransport(site.cookie, new URL(site.origin).hostname)
    const paths: string[] = []
    server.use(
      http.all(site.origin + "/*", ({ request }) => {
        const path = new URL(request.url).pathname
        paths.push(path)
        if (path === "/api/auth/refresh")
          return HttpResponse.json({
            code: 1,
            data: { access_token: "fixture" },
          })
        if (path === site.path) return HttpResponse.json(site.profile(42))
        return HttpResponse.json({ code: 1, data: { codex: {} } })
      }),
    )
    const result = await refresh(site)(saved(site))
    expect(result).toMatchObject({
      success: false,
      failureMode: ACCOUNT_REFRESH_FAILURE_MODES.UnverifiedAccount,
    })
    expect(paths).toEqual(
      site.site === SITE_TYPES.REFABLE
        ? ["/api/auth/refresh", site.path]
        : [site.path],
    )
  },
)

it.each(consoles)(
  "checks $site once and publishes only the matching profile",
  async (site) => {
    installCookieTransport(site.cookie, new URL(site.origin).hostname)
    const paths: string[] = []
    server.use(
      http.all(site.origin + "/*", ({ request }) => {
        const path = new URL(request.url).pathname
        paths.push(path)
        if (path === site.path) return HttpResponse.json(site.profile(41))
        const body = dashboard(path)
        return typeof body === "string"
          ? HttpResponse.html(body)
          : HttpResponse.json(body)
      }),
    )
    const result = await refresh(site)(saved(site))
    expect(result).toMatchObject({ success: true })
    expect(paths.filter((path) => path === site.path)).toHaveLength(1)
    if (site.site === SITE_TYPES.REFABLE)
      expect(paths).toEqual(["/api/auth/refresh", site.path])
    expect(result).not.toHaveProperty("authUpdate")
  },
)

it.each(consoles)(
  "cancels $site without starting the console operation",
  async (site) => {
    const { fetch } = installCookieTransport(
      site.cookie,
      new URL(site.origin).hostname,
    )
    const result = await refresh(site)({
      ...saved(site),
      abortSignal: AbortSignal.abort(),
    })
    expect(result.success).toBe(false)
    expect(fetch).not.toHaveBeenCalled()
  },
)

it.each(consoles)(
  "does not replace $site credentials for a proxy error",
  async (site) => {
    const { cookies } = installCookieTransport(
      site.cookie,
      new URL(site.origin).hostname,
    )
    let calls = 0
    server.use(
      http.all(site.origin + "/*", () => {
        calls++
        return HttpResponse.json({ message: "proxy" }, { status: 401 })
      }),
    )
    expect((await refresh(site)(saved(site))).success).toBe(false)
    expect(calls).toBe(1)
    if (
      site.site !== SITE_TYPES.FREEMODEL &&
      site.site !== SITE_TYPES.SHAREDCHAT
    )
      expect(cookies).not.toHaveBeenCalled()
  },
)

it.each(consoles)(
  "stops a superseded $site read before publishing an observation",
  async (site) => {
    installCookieTransport(site.cookie, new URL(site.origin).hostname)
    server.use(
      http.all(site.origin + "/*", ({ request }) => {
        const path = new URL(request.url).pathname
        return HttpResponse.json(
          path === site.path ? site.profile(41) : dashboard(path),
        )
      }),
    )
    await expect(refresh(site)(saved(site), async () => false)).rejects.toThrow(
      SupersededSavedReadError,
    )
  },
)

const signedOut = [
  [
    SITE_TYPES.CUBENCE,
    () => HttpResponse.json({ error: "Unauthorized" }, { status: 401 }),
  ],
  [SITE_TYPES.KRILL, () => HttpResponse.json({ success: false, code: 401 })],
  [
    SITE_TYPES.WORKBUDDY,
    () =>
      new HttpResponse(null, { status: 302, headers: { Location: "/login" } }),
  ],
  [
    SITE_TYPES.GPTGOD,
    () => HttpResponse.json({ code: 0, data: { feature: {}, settings: {} } }),
  ],
  [SITE_TYPES.NOFXONE, () => HttpResponse.json(null)],
] as const

it("recovers a Krill HTTP 401 even without a provider message", async () => {
  const site = consoles.find((s) => s.site === SITE_TYPES.KRILL)!
  const { cookies } = installCookieTransport(
    site.cookie,
    new URL(site.origin).hostname,
  )
  const identity = vi
    .fn()
    .mockImplementationOnce(() =>
      HttpResponse.json({ success: false, code: 401 }, { status: 401 }),
    )
    .mockImplementation(() => HttpResponse.json(site.profile(41)))
  server.use(
    http.get(site.origin + site.path, identity),
    http.get(site.origin + "/*", ({ request }) =>
      HttpResponse.json(dashboard(new URL(request.url).pathname)),
    ),
  )
  expect((await refresh(site)(saved(site))).success).toBe(true)
  expect(identity).toHaveBeenCalledTimes(2)
  expect(cookies).toHaveBeenCalled()
})

async function gptGodLogin(change: "session" | "companion" | "unrelated") {
  const site = consoles.find((s) => s.site === SITE_TYPES.GPTGOD)!
  const { cookies } = installCookieTransport(
    site.cookie,
    new URL(site.origin).hostname,
  )
  const [login] = await cookies({})
  cookies.mockResolvedValue([
    { ...login!, name: "theme", value: "dark" },
    {
      ...login!,
      name: "EGG_SESS.sig",
      value: change === "companion" ? "updated" : "test",
    },
    change === "session" ? login! : { ...login!, value: "saved" },
  ])
  cookies.mockClear()
  return { site, cookies }
}

it("retains GPT-GOD's sign-out reason when the browser login is unchanged", async () => {
  const { site, cookies } = await gptGodLogin("unrelated")
  vi.spyOn(accountQueries, "getAccountById").mockResolvedValue(null)
  const identity = vi.fn(() =>
    HttpResponse.json({ code: -4, msg: "Please log in again" }),
  )
  server.use(http.get(site.origin + site.path, identity))
  const result = await refresh(site)(saved(site))
  expect(result.success).toBe(false)
  expect(cookies).toHaveBeenCalled()
  expect(identity).toHaveBeenCalledOnce()
  expect(result.healthStatus.message).toContain("Please log in again")
})

it.each([
  { code: -4, backup: false, recover: true, change: "session" },
  { code: -4, backup: true, recover: true, change: "session" },
  { code: 401, backup: true, recover: false, change: "session" },
  { code: -4, backup: true, recover: false, change: "unrelated" },
  { code: -4, backup: true, recover: true, change: "companion" },
] as const)(
  "checks GPT-GOD browser recovery after HTTP 401 code $code (rejected backup: $backup, changed: $change)",
  async ({ code, backup, recover, change }) => {
    const { site, cookies } = await gptGodLogin(change)
    vi.spyOn(accountQueries, "getAccountById").mockResolvedValue(
      buildSiteAccount({
        site_type: site.site,
        site_url: site.origin,
        authType: AuthTypeEnum.Cookie,
        account_info: { ...buildSiteAccount().account_info, id: "41" },
        gptGodBackupKey: backup ? "sk-fixture" : undefined,
      }),
    )
    const calls: string[] = []
    server.use(
      http.get(site.origin + site.path, ({ request }) => {
        const header = request.headers.get("cookie")
        const browser =
          header?.includes("EGG_SESS=browser-account") ||
          header?.includes("EGG_SESS.sig=updated")
        calls.push(browser ? "browser" : "saved")
        return browser
          ? HttpResponse.json(site.profile(41))
          : HttpResponse.json({ code }, { status: 401 })
      }),
      http.get("https://api.gptgod.online/v1/mine", () => {
        calls.push("backup")
        return HttpResponse.json({ code: -37 }, { status: 403 })
      }),
    )
    const result = await refresh(site)(saved(site))
    expect(calls).toEqual([
      "saved",
      ...(backup ? ["backup"] : []),
      ...(recover ? ["browser"] : []),
    ])
    expect(result.success).toBe(recover)
    expect(result).not.toHaveProperty("authUpdate")
    if (code !== -4) expect(cookies).not.toHaveBeenCalled()
    else expect(cookies).toHaveBeenCalled()
  },
)

for (const userId of [41, 42])
  it.each(signedOut)(
    "checks the replacement after %s sign-out against the saved identity (returned " +
      userId +
      ")",
    async (type, rejection) => {
      const site = consoles.find((s) => s.site === type)!
      const { cookies } = installCookieTransport(
        site.cookie,
        new URL(site.origin).hostname,
      )
      if (type === SITE_TYPES.GPTGOD) {
        const [login] = await cookies({})
        cookies.mockResolvedValue([
          login!,
          { ...login!, name: "EGG_SESS.sig", value: "fixture" },
        ])
        cookies.mockClear()
      }
      let identities = 0
      server.use(
        http.all(site.origin + "/*", ({ request }) => {
          const path = new URL(request.url).pathname
          if (path === site.path) {
            identities++
            if (identities === 1) return rejection()
            return HttpResponse.json(site.profile(userId))
          }
          const body = dashboard(path)
          return typeof body === "string"
            ? HttpResponse.html(body)
            : HttpResponse.json(body)
        }),
      )
      const request = saved(site)
      const result = await refresh(site)(request)
      if (userId === 42)
        expect(result).toMatchObject({
          success: false,
          failureMode: ACCOUNT_REFRESH_FAILURE_MODES.UnverifiedAccount,
        })
      else
        expect(result).toMatchObject({
          success: true,
          checkInRequest: { accountId: "stored" },
        })
      expect(result).not.toHaveProperty("authUpdate")
      expect(identities).toBe(2)
      expect(cookies).toHaveBeenCalled()
      expect(
        new Set(cookies.mock.calls.map(([query]) => query.domain)).size,
      ).toBe(cookies.mock.calls.length)
    },
  )

it.each(consoles)(
  "does not reinterpret a $site protection page as a provider rejection",
  async (site) => {
    installCookieTransport(site.cookie, new URL(site.origin).hostname)
    let calls = 0
    server.use(
      http.all(site.origin + "/*", () => {
        calls++
        return HttpResponse.html("<html>Verify</html>", { status: 403 })
      }),
    )
    const result = await refresh(site)(saved(site))
    expect(result.success).toBe(false)
    expect(calls).toBe(1)
  },
)

import { http, HttpResponse } from "msw"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { Storage } from "@plasmohq/storage"

import { SITE_TYPES } from "~/constants/siteType"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { accountRefresh } from "~/services/accounts/accountStorage/accountRefresh"
import { createDefaultAccountStorageConfig } from "~/services/accounts/editing/accountDefaults"
import { CURRENT_CONFIG_VERSION } from "~/services/accounts/migrations/accountDataMigration"
import { NOFXONE_WEB_ORIGIN as origin } from "~/services/accountSiteDefinitions/identifiers"
import {
  FINANCIAL_COVERAGE,
  OBSERVATION_STATUSES,
} from "~/services/amounts/financialConstants"
import { NATIVE_RESOURCE_MUTATION_CERTAINTIES } from "~/services/apiAdapters/contracts/resourceNative"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { fetchNofxoneApiKeys } from "~/services/apiService/nofxone"
import {
  NOFXONE_ENDPOINTS,
  NOFXONE_SESSION_COOKIE_NAME,
} from "~/services/apiService/nofxone/constants"
import {
  API_DIRECT_REQUEST_REASONS,
  API_TRANSPORT_FETCH_CONTEXT_KINDS,
} from "~/services/apiTransport/type"
import { ACCOUNT_STORAGE_KEYS } from "~/services/core/storageKeys"
import { usageHistoryScheduler } from "~/services/history/usageHistory/scheduler"
import { OPTIONAL_PERMISSION_IDS } from "~/services/permissions/permissionManager"
import { AuthTypeEnum, SiteHealthStatus } from "~/types"
import { server } from "~~/tests/msw/server"
import { installCookieTransport } from "~~/tests/test-utils/cookieTransport"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

const identityUrl = origin + NOFXONE_ENDPOINTS.Identity
const domain = new URL(origin).hostname
const dashboardUrl = origin + NOFXONE_ENDPOINTS.Dashboard
const saved = `${NOFXONE_SESSION_COOKIE_NAME}=expired`
const current = `${NOFXONE_SESSION_COOKIE_NAME}=browser-account`
const userId = "saved-user"
const identity = {
  session: { userId },
  user: { id: userId, name: "Member" },
}
const otherIdentity = {
  session: { userId: "other" },
  user: { id: "other", name: "Member" },
}
const inconsistent = { ...identity, session: otherIdentity.session }
const dashboard = () =>
  HttpResponse.html(
    '<div data-slot="card"><div data-slot="card-description">Remaining points</div><div data-slot="card-content"><p>$19.37 points</p></div></div>',
  )
const account = buildSiteAccount({
  configVersion: CURRENT_CONFIG_VERSION,
  account_info: {
    ...buildSiteAccount().account_info,
    id: userId,
    access_token: "",
  },
  site_url: origin,
  site_type: SITE_TYPES.NOFXONE,
  authType: AuthTypeEnum.Cookie,
  cookieAuth: { sessionCookie: saved },
})

beforeEach(async () => {
  installCookieTransport(NOFXONE_SESSION_COOKIE_NAME, domain)
  vi.spyOn(usageHistoryScheduler, "runAfterRefreshSync").mockResolvedValue(null)
  const config = createDefaultAccountStorageConfig()
  config.accounts = [account]
  await new Storage({ area: "local" }).set(
    ACCOUNT_STORAGE_KEYS.ACCOUNTS,
    config,
  )
})

afterEach(() => vi.restoreAllMocks())

it("does not treat conflicting saved logins as permission to recover a browser session", async () => {
  const config = createDefaultAccountStorageConfig()
  config.accounts = [
    { ...account, cookieAuth: { sessionCookie: `${saved}; ${current}` } },
  ]
  await new Storage({ area: "local" }).set(
    ACCOUNT_STORAGE_KEYS.ACCOUNTS,
    config,
  )
  const sessions = vi.fn(() => HttpResponse.json(null))
  server.use(http.get(identityUrl, sessions))
  expect(await accountRefresh.refreshAccount(account.id, true)).toBeNull()
  expect(sessions).not.toHaveBeenCalled()
  expect(browser.cookies.getAll).not.toHaveBeenCalled()
})

it.each([
  ["empty object", () => HttpResponse.json({})],
  ["absent session", () => HttpResponse.json({ user: identity.user })],
  ["null fields", () => HttpResponse.json({ session: null, user: null })],
  [
    "missing username",
    () => HttpResponse.json({ ...identity, user: { id: userId } }),
  ],
  ["inconsistent IDs", () => HttpResponse.json(inconsistent)],
  ["another user", () => HttpResponse.json(otherIdentity)],
  ["string", () => HttpResponse.json("null")],
  ["invalid JSON", () => new HttpResponse("{")],
  ["unexpected success status", () => HttpResponse.json(null, { status: 202 })],
  [
    "challenge",
    () => HttpResponse.json(null, { headers: { "cf-mitigated": "challenge" } }),
  ],
  ["HTML 401", () => HttpResponse.html("<html>Login</html>", { status: 401 })],
  ["HTTP 401", () => HttpResponse.json(null, { status: 401 })],
  ["HTTP 403", () => HttpResponse.json({}, { status: 403 })],
  ["rate limit", () => HttpResponse.json({}, { status: 429 })],
  ["network error", () => HttpResponse.error()],
] as const)("does not borrow a browser session for %s", async (_, response) => {
  const sessions = vi.fn(response)
  const overview = vi.fn(dashboard)
  server.use(http.get(identityUrl, sessions), http.get(dashboardUrl, overview))
  expect(await accountRefresh.refreshAccount(account.id, true)).toBeNull()
  expect(sessions).toHaveBeenCalledOnce()
  expect(browser.cookies.getAll).not.toHaveBeenCalled()
  expect(overview).not.toHaveBeenCalled()
})

it.each([true, false])(
  "uses one verified session for stored refresh (signed out: %s) without replacing the saved Cookie",
  async (signedOut) => {
    const reads: [string, string | null][] = []
    server.use(
      http.get(identityUrl, ({ request }) => {
        const cookie = request.headers.get("cookie")
        reads.push(["identity", cookie])
        return HttpResponse.json(
          signedOut && cookie === saved ? null : identity,
        )
      }),
      http.get(dashboardUrl, ({ request }) => {
        reads.push(["dashboard", request.headers.get("cookie")])
        return dashboard()
      }),
    )
    const result = await accountRefresh.refreshAccount(account.id, true)
    expect(reads).toEqual([
      ["identity", saved],
      ...(signedOut ? [["identity", current]] : []),
      ["dashboard", signedOut ? current : saved],
    ])
    expect(browser.cookies.getAll).toHaveBeenCalledTimes(signedOut ? 1 : 0)
    expect(result?.refreshed).toBe(true)
    const stored = await accountQueries.getAccountById(account.id)
    expect(stored).toMatchObject({
      health: { status: SiteHealthStatus.Healthy },
      cookieAuth: { sessionCookie: saved },
      account_info: { id: userId },
    })
    expect(
      stored?.account_info.balance?.positions.find(
        (position) => position.id === "points",
      )?.amount,
    ).toMatchObject({ status: OBSERVATION_STATUSES.Known, value: "19.37" })
  },
)

it.each([
  {
    reason: "different user",
    candidate: otherIdentity,
    health: SiteHealthStatus.Unknown,
  },
  {
    reason: "inconsistent identity",
    candidate: inconsistent,
    health: SiteHealthStatus.Warning,
  },
  {
    reason: "still signed out",
    candidate: null,
    health: SiteHealthStatus.Warning,
  },
  {
    reason: "missing login",
    candidate: null,
    missing: true,
    health: SiteHealthStatus.Warning,
  },
  {
    reason: "permission denied",
    candidate: null,
    denied: true,
    health: SiteHealthStatus.Unknown,
  },
])(
  "stops before the dashboard and preserves saved data on $reason",
  async ({ candidate, missing, denied, health }) => {
    if (denied)
      vi.mocked(browser.permissions.contains).mockImplementation(
        async ({ permissions }) =>
          !permissions?.includes(OPTIONAL_PERMISSION_IDS.Cookies),
      )
    if (missing) vi.mocked(browser.cookies.getAll).mockResolvedValue([])
    const sessions = vi.fn(({ request }: { request: Request }) =>
      HttpResponse.json(
        request.headers.get("cookie") === current ? candidate : null,
      ),
    )
    const overview = vi.fn(dashboard)
    server.use(
      http.get(identityUrl, sessions),
      http.get(dashboardUrl, overview),
    )
    const before = await accountQueries.getAccountById(account.id)
    expect(before?.account_info.balance?.positions.length).toBeGreaterThan(0)
    expect(await accountRefresh.refreshAccount(account.id, true)).toBeNull()
    expect(browser.cookies.getAll).toHaveBeenCalledTimes(denied ? 0 : 1)
    expect(sessions).toHaveBeenCalledTimes(missing || denied ? 1 : 2)
    expect(overview).not.toHaveBeenCalled()
    const stored = await accountQueries.getAccountById(account.id)
    expect(stored?.account_info.id).toBe(userId)
    expect(stored?.cookieAuth).toEqual({ sessionCookie: saved })
    expect(stored?.account_info.balance?.positions).toEqual(
      before?.account_info.balance?.positions,
    )
    expect(stored?.health.status).toBe(health)
  },
)

const request = {
  baseUrl: origin,
  directRequestReason: API_DIRECT_REQUEST_REASONS.CallerManaged,
  accountId: account.id,
  allowAccountCredentialRecovery: true,
  auth: { authType: AuthTypeEnum.Cookie, userId, cookie: saved },
  cookieAuthSessionCookie: saved,
  checkIn: account.checkIn,
}
const adapter = getSiteTypeCapabilities(SITE_TYPES.NOFXONE).account!
const refresh = adapter.refresh!.refreshAccount

it.each([
  ["foreign origin", { baseUrl: "https://other.example" }],
  ["missing account ID", { accountId: undefined }],
  ["blank account ID", { accountId: " " }],
  ["missing user ID", { auth: { ...request.auth, userId: undefined } }],
  ["blank user ID", { auth: { ...request.auth, userId: " " } }],
  ["denied recovery", { allowAccountCredentialRecovery: false }],
  ["missing recovery flag", { allowAccountCredentialRecovery: undefined }],
  [
    "private window without a store",
    {
      fetchContext: {
        kind: API_TRANSPORT_FETCH_CONTEXT_KINDS.BROWSER_CONTEXT,
        incognito: true,
      },
    },
  ],
] as const)("does not read browser cookies for %s", async (_, changes) => {
  server.use(http.get(identityUrl, () => HttpResponse.json(null)))
  expect(await refresh({ ...request, ...changes })).toMatchObject({
    success: false,
  })
  expect(browser.cookies.getAll).not.toHaveBeenCalled()
})

it("drops both saved Cookie fields only on retry and keeps the selected store", async () => {
  const cookies: (string | null)[] = []
  server.use(
    http.get(identityUrl, ({ request }) => {
      const cookie = request.headers.get("cookie")
      cookies.push(cookie)
      return HttpResponse.json(cookie === current ? identity : null)
    }),
    http.get(dashboardUrl, ({ request }) => {
      cookies.push(request.headers.get("cookie"))
      return dashboard()
    }),
  )
  expect(
    await refresh({
      ...request,
      fetchContext: {
        kind: API_TRANSPORT_FETCH_CONTEXT_KINDS.BROWSER_CONTEXT,
        cookieStoreId: "0",
      },
    }),
  ).toMatchObject({ success: true, canReEnable: true })
  expect(cookies).toEqual([saved, current, current])
  expect(browser.cookies.getAll).toHaveBeenCalledWith({
    domain,
    storeId: "0",
  })
  expect(request.auth.cookie).toBe(saved)
  expect(request.cookieAuthSessionCookie).toBe(saved)
})

it("does not reacquire an already borrowed browser session", async () => {
  const sessions = vi.fn(() => HttpResponse.json(null))
  server.use(http.get(identityUrl, sessions))
  expect(
    await refresh({
      ...request,
      auth: { ...request.auth, cookie: undefined },
      cookieAuthSessionCookie: undefined,
    }),
  ).toMatchObject({ success: false })
  expect(sessions).toHaveBeenCalledOnce()
  expect(browser.cookies.getAll).toHaveBeenCalledOnce()
})

it("stops if the caller cancels while verifying the browser identity", async () => {
  const controller = new AbortController()
  const overview = vi.fn(dashboard)
  server.use(
    http.get(identityUrl, ({ request }) => {
      if (request.headers.get("cookie") === saved)
        return HttpResponse.json(null)
      controller.abort()
      return HttpResponse.json(identity)
    }),
    http.get(dashboardUrl, overview),
  )
  expect(
    await refresh({ ...request, abortSignal: controller.signal }),
  ).toMatchObject({
    success: false,
  })
  expect(controller.signal.aborted).toBe(true)
  expect(browser.cookies.getAll).toHaveBeenCalledOnce()
  expect(overview).not.toHaveBeenCalled()
})

it("does not substitute a login from another browser store", async () => {
  const sessions = vi.fn(() => HttpResponse.json(null))
  server.use(http.get(identityUrl, sessions))
  expect(
    await refresh({
      ...request,
      fetchContext: {
        kind: API_TRANSPORT_FETCH_CONTEXT_KINDS.BROWSER_CONTEXT,
        cookieStoreId: "other-store",
      },
    }),
  ).toMatchObject({ success: false })
  expect(browser.cookies.getAll).toHaveBeenCalledWith({
    domain,
    storeId: "other-store",
  })
  expect(sessions).toHaveBeenCalledOnce()
})

it("keeps dashboard failures partial without a session retry or re-enabling", async () => {
  const overview = vi.fn(() => HttpResponse.json(null, { status: 401 }))
  server.use(
    http.get(identityUrl, () => HttpResponse.json(identity)),
    http.get(dashboardUrl, overview),
  )
  expect(await refresh(request)).toMatchObject({
    success: true,
    canReEnable: false,
    data: { balance: { coverage: FINANCIAL_COVERAGE.Partial } },
  })
  expect(overview).toHaveBeenCalledOnce()
  expect(browser.cookies.getAll).not.toHaveBeenCalled()
})

it("never borrows a session for ordinary reads or dispatches unsupported key writes", async () => {
  const sessions = vi.fn(() => HttpResponse.json(null))
  server.use(http.get(identityUrl, sessions))
  await expect(adapter.data!.fetchData(request)).rejects.toMatchObject({
    statusCode: 401,
  })
  await expect(fetchNofxoneApiKeys(request)).rejects.toMatchObject({
    statusCode: 401,
  })
  expect(sessions).toHaveBeenCalledTimes(2)
  const keys = await adapter.keyResourceManagement!.open({
    account: { id: account.id, name: "Member", siteType: SITE_TYPES.NOFXONE },
    request,
  })
  const { scopeKey } = await keys.resolveDefaultScope()
  const collection = await keys.openCollection(scopeKey)
  vi.mocked(fetch).mockClear()
  await expect(
    collection.delete({
      accountId: account.id,
      siteType: SITE_TYPES.NOFXONE,
      scopeKey,
      resourceId: "5",
    }),
  ).rejects.toMatchObject({
    mutationCertainty: NATIVE_RESOURCE_MUTATION_CERTAINTIES.NotApplied,
  })
  expect(fetch).not.toHaveBeenCalled()
  expect(browser.cookies.getAll).not.toHaveBeenCalled()
})

import { http, HttpResponse } from "msw"
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest"

import { Storage } from "@plasmohq/storage"

import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import enAccount from "~/locales/en/account.json"
import enMessages from "~/locales/en/messages.json"
import { accountMutations } from "~/services/accounts/accountStorage/accountMutations"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { accountRefresh } from "~/services/accounts/accountStorage/accountRefresh"
import { createDefaultAccountStorageConfig } from "~/services/accounts/editing/accountDefaults"
import { CURRENT_CONFIG_VERSION } from "~/services/accounts/migrations/accountDataMigration"
import { EMRANK_WEB_ORIGIN } from "~/services/accountSiteDefinitions/identifiers"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { fetchAccountData } from "~/services/apiService/emrank/accountData"
import {
  EMRANK_ENDPOINTS,
  EMRANK_SESSION_COOKIE_NAME,
} from "~/services/apiService/emrank/constants"
import { redeemCode } from "~/services/apiService/emrank/surfaces"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { ACCOUNT_STORAGE_KEYS } from "~/services/core/storageKeys"
import { dailyBalanceHistoryStorage } from "~/services/history/dailyBalanceHistory/storage"
import { usageHistoryScheduler } from "~/services/history/usageHistory/scheduler"
import { AuthTypeEnum, SiteHealthStatus, type SiteAccount } from "~/types"
import i18n from "~/utils/i18n/core"
import { server } from "~~/tests/msw/server"
import { installCookieTransport } from "~~/tests/test-utils/cookieTransport"
import { buildSiteAccount } from "~~/tests/test-utils/factories"
import { pauseSiteRequests } from "~~/tests/test-utils/siteRequestLease"

const origin = EMRANK_WEB_ORIGIN
const identityUrl = origin + EMRANK_ENDPOINTS.Identity
const balanceUrl = origin + EMRANK_ENDPOINTS.Account
const statusUrl = origin + EMRANK_ENDPOINTS.CheckIn
const redeemUrl = origin + EMRANK_ENDPOINTS.Redeem
const saved = `${EMRANK_SESSION_COOKIE_NAME}=expired`
const current = `${EMRANK_SESSION_COOKIE_NAME}=browser-account`
const identity = { authenticated: true, user: { id: 1, username: "member" } }
const differentUser = {
  authenticated: true,
  user: { id: 2, username: "member" },
}
const account = buildSiteAccount({
  configVersion: CURRENT_CONFIG_VERSION,
  account_info: {
    ...buildSiteAccount().account_info,
    access_token: "",
  },
  site_url: origin,
  site_type: SITE_TYPES.EMRANK,
  authType: AuthTypeEnum.Cookie,
  cookieAuth: { sessionCookie: saved },
  checkIn: {
    automaticExecutionEnabled: false,
    selection: {
      mode: "automatic",
      methodId: AUTO_CHECKIN_METHOD_IDS.EmrankDailyCheckIn,
    },
    methodKnowledge: {
      methods: {
        [AUTO_CHECKIN_METHOD_IDS.EmrankDailyCheckIn]: {
          detection: {
            outcome: "matched",
            evidence: { source: "probe", observedAt: Date.now() },
          },
        },
      },
    },
  },
})

beforeAll(() => {
  i18n.addResourceBundle("en", "account", enAccount)
  i18n.addResourceBundle("en", "messages", enMessages)
})

beforeEach(async () => {
  installCookieTransport(EMRANK_SESSION_COOKIE_NAME, new URL(origin).hostname)
  // History sync is a separate job with its own requests after persistence.
  vi.spyOn(usageHistoryScheduler, "runAfterRefreshSync").mockResolvedValue(null)
  const config = createDefaultAccountStorageConfig()
  config.accounts = [account]
  await new Storage({ area: "local" }).set(
    ACCOUNT_STORAGE_KEYS.ACCOUNTS,
    config,
  )
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

it.each([
  ["malformed identity", 200, { authenticated: true, user: {} }],
  ["empty response", 200, {}],
  ["identity mismatch", 200, differentUser],
  ["forbidden", 403, {}],
  ["rate limited", 429, {}],
  ["gateway failure", 502, {}],
] as const)("does not read browser cookies for %s", async (_, status, body) => {
  server.use(http.get(identityUrl, () => HttpResponse.json(body, { status })))
  expect(await accountRefresh.refreshAccount(account.id, true)).toBeNull()
  expect(browser.cookies.getAll).not.toHaveBeenCalled()
})

const challenges = [
  {
    signal: "Cloudflare",
    challenge: (status: number) =>
      new HttpResponse(null, {
        status,
        headers: { "cf-mitigated": "challenge" },
      }),
  },
  {
    signal: "Aliyun WAF",
    challenge: (status: number) =>
      HttpResponse.html('<meta name="aliyun_waf_bb">', { status }),
  },
]

it.each(
  [200, 401, 403].flatMap((status) =>
    challenges.flatMap((challenge) => [
      { ...challenge, status, endpoint: "identity", atBalance: false },
      { ...challenge, status, endpoint: "balance", atBalance: true },
    ]),
  ),
)(
  "stops at the $signal $status challenge on $endpoint without reading browser cookies",
  async ({ atBalance, challenge, status }) => {
    const sessions = vi.fn(() =>
      atBalance ? HttpResponse.json(identity) : challenge(status),
    )
    const balance = vi.fn(() => challenge(status))
    server.use(http.get(identityUrl, sessions), http.get(balanceUrl, balance))

    const before = await accountQueries.getAccountById(account.id)
    expect(before?.account_info.balance?.positions).toHaveLength(1)
    expect(await accountRefresh.refreshAccount(account.id, true)).toBeNull()
    expect(browser.cookies.getAll).not.toHaveBeenCalled()
    expect(sessions).toHaveBeenCalledOnce()
    expect(balance).toHaveBeenCalledTimes(atBalance ? 1 : 0)
    const stored = await accountQueries.getAccountById(account.id)
    expect(stored?.cookieAuth).toEqual({ sessionCookie: saved })
    expect(stored?.account_info.balance?.positions[0]?.amount).toEqual(
      before?.account_info.balance?.positions[0]?.amount,
    )
    expect(stored?.health.status).toBe(SiteHealthStatus.Warning)
    expect(stored?.health.reason).toContain(
      enMessages.errors.api.verificationRequired,
    )
    expect(stored?.health.code).toBeUndefined()
  },
)

it.each(challenges)(
  "keeps HTTP 429 ahead of a $signal challenge",
  async ({ challenge }) => {
    server.use(http.get(identityUrl, () => challenge(429)))
    expect(await accountRefresh.refreshAccount(account.id, true)).toBeNull()
    const stored = await accountQueries.getAccountById(account.id)
    expect(stored?.health.reason).toContain("HTTP 429")
    expect(stored?.health.reason).not.toContain(
      enMessages.errors.api.verificationRequired,
    )
    expect(browser.cookies.getAll).not.toHaveBeenCalled()
  },
)

it.each(["<html>Login</html>", "invalid json"])(
  "does not infer session expiry from an unrecognized 401 body (%s)",
  async (body) => {
    server.use(
      http.get(identityUrl, () => HttpResponse.html(body, { status: 401 })),
    )
    expect(await accountRefresh.refreshAccount(account.id, true)).toBeNull()
    expect(browser.cookies.getAll).not.toHaveBeenCalled()
  },
)

const unauthorized = () => new HttpResponse(null, { status: 401 })

it.each([
  { scenario: "valid" },
  {
    scenario: "signed out",
    rejectIdentity: () => HttpResponse.json({ authenticated: false }),
  },
  { scenario: "HTTP 401", rejectIdentity: unauthorized },
  { scenario: "balance 401", rejectBalance: true },
  { scenario: "Firefox 401", rejectIdentity: unauthorized, firefox: true },
])(
  "uses one verified session for balance and selected status with a $scenario saved session",
  async ({ rejectIdentity, rejectBalance, firefox }) => {
    if (firefox) vi.stubEnv("BROWSER", "firefox")
    const login = (await browser.cookies.getAll({}))[0]!
    vi.mocked(browser.cookies.getAll)
      .mockClear()
      .mockResolvedValue([
        login,
        {
          ...login,
          name: "status",
          value: "only",
          path: EMRANK_ENDPOINTS.CheckIn,
        },
      ])
    const reads: [string, string | null][] = []
    server.use(
      http.get(identityUrl, ({ request }) => {
        const cookie = request.headers.get("cookie")
        reads.push(["identity", cookie])
        if (cookie === saved && rejectIdentity) return rejectIdentity()
        return HttpResponse.json(identity)
      }),
      http.get(balanceUrl, ({ request }) => {
        const cookie = request.headers.get("cookie")
        reads.push(["balance", cookie])
        if (cookie === saved && rejectBalance) return unauthorized()
        return HttpResponse.json({ quota: "22334" })
      }),
      http.get(statusUrl, ({ request }) => {
        reads.push(["status", request.headers.get("cookie")])
        return HttpResponse.json({
          available: true,
          today: "2026-12-23",
          state: { status: "ready", can_claim: true },
        })
      }),
    )

    const result = await accountRefresh.refreshAccount(account.id, true)
    const valid = !rejectIdentity && !rejectBalance
    const accepted = valid ? saved : current
    expect(reads).toEqual([
      ["identity", saved],
      ...(rejectBalance ? [["balance", saved]] : []),
      ...(valid ? [] : [["identity", current]]),
      ["balance", accepted],
      ["identity", accepted],
      ["status", valid ? saved : `status=only; ${current}`],
    ])
    // Firefox reads non-login supplements for each URL, separate from the single
    // domain capture that can establish a replacement login after a real 401.
    const lookups = vi.mocked(browser.cookies.getAll).mock.calls
    expect(lookups.filter(([query]) => query.domain)).toHaveLength(
      valid ? 0 : 1,
    )
    expect(lookups.filter(([query]) => query.url)).toHaveLength(
      firefox ? reads.length : 0,
    )
    expect(result).toMatchObject({
      refreshed: true,
      checkInStatusRefreshOutcome: "read",
    })
    const stored = await accountQueries.getAccountById(account.id)
    expect(stored).toMatchObject({
      health: { status: SiteHealthStatus.Healthy },
      cookieAuth: { sessionCookie: saved },
      account_info: { id: "1" },
    })
    expect(
      stored?.account_info.balance?.positions.find(
        (position) => position.id === "balance",
      )?.amount,
    ).toMatchObject({ status: "known", value: "22334" })
  },
)

it.each([
  { reason: "different user", reads: 1, attempts: 2 },
  { reason: "still expired", reads: 1, attempts: 2 },
  { reason: "same rejected login with new WAF cookies", reads: 1, attempts: 1 },
  { reason: "missing login", reads: 1, attempts: 1 },
  { reason: "permission denied", reads: 0, attempts: 1 },
])(
  "stops before reading another balance and preserves credentials on $reason",
  async ({ reason, reads, attempts }) => {
    if (reason === "permission denied")
      vi.mocked(browser.permissions.contains).mockImplementation(
        async ({ permissions }) => !permissions?.includes("cookies"),
      )
    if (reason === "missing login")
      vi.mocked(browser.cookies.getAll).mockResolvedValue([])
    if (reason === "same rejected login with new WAF cookies") {
      const login = (await browser.cookies.getAll({}))[0]!
      vi.mocked(browser.cookies.getAll)
        .mockClear()
        .mockResolvedValue([
          { ...login, name: "cf_clearance", value: "waf" },
          { ...login, value: "expired" },
        ])
    }
    const sessions = vi.fn(({ request }: { request: Request }) =>
      HttpResponse.json(
        request.headers.get("cookie") === current && reason === "different user"
          ? differentUser
          : { authenticated: false },
      ),
    )
    const history = await dailyBalanceHistoryStorage.getStore()
    const balance = vi.fn(() => HttpResponse.json({ quota: "9876" }))
    server.use(http.get(identityUrl, sessions), http.get(balanceUrl, balance))
    const before = await accountQueries.getAccountById(account.id)
    expect(before?.account_info.balance?.positions).toHaveLength(1)
    expect(await accountRefresh.refreshAccount(account.id, true)).toBeNull()
    expect(browser.cookies.getAll).toHaveBeenCalledTimes(reads)
    expect(sessions).toHaveBeenCalledTimes(attempts)
    expect(balance).not.toHaveBeenCalled()
    const after = await accountQueries.getAccountById(account.id)
    expect(after?.cookieAuth).toEqual({ sessionCookie: saved })
    expect(after?.account_info.id).toBe("1")
    expect(after?.checkIn).toEqual(before?.checkIn)
    expect(await dailyBalanceHistoryStorage.getStore()).toEqual(history)
    expect(usageHistoryScheduler.runAfterRefreshSync).not.toHaveBeenCalled()
    // Failure may update freshness metadata, but never the saved amount.
    expect(after?.account_info.balance?.positions[0]?.amount).toEqual(
      before?.account_info.balance?.positions[0]?.amount,
    )
    expect(after?.health.status).not.toBe(SiteHealthStatus.Healthy)
  },
)

const request = {
  directRequestReason: API_DIRECT_REQUEST_REASONS.CallerManaged,
  baseUrl: origin,
  accountId: account.id,
  allowAccountCredentialRecovery: true,
  auth: { authType: AuthTypeEnum.Cookie, userId: "1", cookie: saved },
  cookieAuthSessionCookie: saved,
  checkIn: account.checkIn,
}
const refresh = getSiteTypeCapabilities(SITE_TYPES.EMRANK).account!.refresh!
  .refreshAccount

it("drops both saved Cookie sources only for the retry", async () => {
  const cookies: (string | null)[] = []
  server.use(
    http.get(identityUrl, ({ request }) => {
      const cookie = request.headers.get("cookie")
      cookies.push(cookie)
      return HttpResponse.json(
        cookie === saved ? { authenticated: false } : identity,
      )
    }),
    http.get(balanceUrl, ({ request }) => {
      cookies.push(request.headers.get("cookie"))
      return HttpResponse.json({ quota: "100" })
    }),
  )
  expect(await refresh(request)).toMatchObject({ success: true })
  expect(cookies).toEqual([saved, current, current])
  expect(browser.cookies.getAll).toHaveBeenCalledOnce()
  expect(request.auth.cookie).toBe(saved)
  expect(request.cookieAuthSessionCookie).toBe(saved)
})

it("does not retry a browser snapshot that was already the first attempt", async () => {
  server.use(
    http.get(identityUrl, () => HttpResponse.json({ authenticated: false })),
  )
  expect(
    await refresh({
      ...request,
      auth: { ...request.auth, cookie: " " },
      cookieAuthSessionCookie: undefined,
    }),
  ).toMatchObject({ success: false })
  expect(browser.cookies.getAll).toHaveBeenCalledOnce()
})

it.each(["first attempt", "retry"])(
  "reports a script challenge on the browser session (%s) without further recovery",
  async (attempt) => {
    const cookies: (string | null)[] = []
    server.use(
      http.get(identityUrl, ({ request }) => {
        const cookie = request.headers.get("cookie")
        cookies.push(cookie)
        return cookie === saved
          ? unauthorized()
          : HttpResponse.html(
              '<html><script>const marker = "acw_sc__v2";</script></html>',
              { status: 401 },
            )
      }),
    )
    const result = await refresh(
      attempt === "retry"
        ? request
        : {
            ...request,
            auth: { ...request.auth, cookie: undefined },
            cookieAuthSessionCookie: undefined,
          },
    )
    expect(result.success).toBe(false)
    expect(result.healthStatus.message).toContain(
      enMessages.errors.api.verificationRequired,
    )
    expect(result.healthStatus.code).toBeUndefined()
    expect(cookies).toEqual(attempt === "retry" ? [saved, current] : [current])
    expect(browser.cookies.getAll).toHaveBeenCalledOnce()
  },
)

it("never changes session for ordinary reads or redemption writes", async () => {
  const write = vi.fn(unauthorized)
  server.use(
    http.get(identityUrl, () => HttpResponse.json(identity)),
    http.post(redeemUrl, write),
  )
  await expect(redeemCode(request, "voucher")).rejects.toMatchObject({
    statusCode: 401,
  })
  expect(write).toHaveBeenCalledOnce()
  server.use(
    http.get(identityUrl, () => HttpResponse.json({ authenticated: false })),
  )
  await expect(fetchAccountData(request)).rejects.toMatchObject({
    statusCode: 401,
  })
  expect(browser.cookies.getAll).not.toHaveBeenCalled()
})

it("preserves the original HTTP error for challenges outside account refresh", async () => {
  const challenge = () =>
    HttpResponse.html('<meta name="aliyun_waf_aa">', { status: 401 })
  const write = vi.fn(challenge)
  server.use(
    http.get(identityUrl, () => HttpResponse.json(identity)),
    http.get(balanceUrl, challenge),
    http.post(redeemUrl, write),
  )
  const rejection = { statusCode: 401, code: "HTTP_401" }
  await expect(fetchAccountData(request)).rejects.toMatchObject(rejection)
  await expect(redeemCode(request, "voucher")).rejects.toMatchObject(rejection)
  expect(write).toHaveBeenCalledOnce()
  expect(browser.cookies.getAll).not.toHaveBeenCalled()
})

it("requires a saved account, user ID, console origin and recovery admission", async () => {
  server.use(
    http.get(identityUrl, () => HttpResponse.json({ authenticated: false })),
  )
  for (const changes of [
    { baseUrl: "https://other.example" },
    { accountId: undefined },
    { auth: { ...request.auth, userId: undefined } },
    { allowAccountCredentialRecovery: false },
  ])
    expect(await refresh({ ...request, ...changes })).toMatchObject({
      success: false,
    })
  expect(browser.cookies.getAll).not.toHaveBeenCalled()
})

/** Observe each request across the saved, borrowed and status operations. */
function recordRecoveryReads(
  onIdentity?: (step: "identity" | "status identity") => Promise<void>,
) {
  const reads: string[] = []
  server.use(
    http.get(identityUrl, async ({ request }) => {
      if (request.headers.get("cookie") === saved) {
        reads.push("saved identity")
        return HttpResponse.json({ authenticated: false })
      }
      const status = reads.includes("balance")
      reads.push(status ? "status identity" : "borrowed identity")
      await onIdentity?.(status ? "status identity" : "identity")
      return HttpResponse.json(identity)
    }),
    http.get(balanceUrl, () => {
      reads.push("balance")
      return HttpResponse.json({ quota: "100" })
    }),
    http.get(statusUrl, () => {
      reads.push("status")
      return HttpResponse.json({})
    }),
  )
  return reads
}

it.each([
  { step: "saved identity", first: 1, expected: [] },
  { step: "borrowed identity", first: 2, expected: ["saved identity"] },
  {
    step: "borrowed balance",
    first: 3,
    expected: ["saved identity", "borrowed identity"],
  },
  {
    step: "status identity",
    first: 4,
    expected: ["saved identity", "borrowed identity", "balance"],
  },
])(
  "stops queued $step after deleting the account",
  async ({ first, expected }) => {
    const reads = recordRecoveryReads()
    const queue = pauseSiteRequests(first)
    const running = accountRefresh.refreshAccount(account.id, true)
    await queue.queued
    await accountMutations.deleteAccount(account.id)
    const history = await dailyBalanceHistoryStorage.getStore()
    expect(await accountQueries.getAccountById(account.id)).toBeNull()
    queue.release()
    expect(await running).toBeNull()
    expect(await accountQueries.getAccountById(account.id)).toBeNull()
    expect(await dailyBalanceHistoryStorage.getStore()).toEqual(history)
    expect(usageHistoryScheduler.runAfterRefreshSync).not.toHaveBeenCalled()
    expect(reads).toEqual(expected)
  },
)

it.each([
  { phase: "capture", expected: ["saved identity"] },
  { phase: "identity", expected: ["saved identity", "borrowed identity"] },
  {
    phase: "status identity",
    expected: [
      "saved identity",
      "borrowed identity",
      "balance",
      "status identity",
    ],
  },
])(
  "stops before the next Cookie request when disabled during $phase",
  async ({ phase, expected }) => {
    const history = await dailyBalanceHistoryStorage.getStore()
    let disabled: SiteAccount | null | undefined
    const disable = async () => {
      await accountMutations.setAccountDisabled(account.id, true)
      disabled = await accountQueries.getAccountById(account.id)
    }
    if (phase === "capture") {
      const snapshot = await browser.cookies.getAll({})
      vi.mocked(browser.cookies.getAll)
        .mockClear()
        .mockImplementationOnce(async () => {
          await disable()
          return snapshot
        })
    }
    const reads = recordRecoveryReads(async (step) => {
      if (phase === step) await disable()
    })
    expect(await accountRefresh.refreshAccount(account.id, true)).toBeNull()
    expect(disabled?.disabled).toBe(true)
    expect(await accountQueries.getAccountById(account.id)).toEqual(disabled)
    expect(await dailyBalanceHistoryStorage.getStore()).toEqual(history)
    expect(usageHistoryScheduler.runAfterRefreshSync).not.toHaveBeenCalled()
    expect(reads).toEqual(expected)
  },
)

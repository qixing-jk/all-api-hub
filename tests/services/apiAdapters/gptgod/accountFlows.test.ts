import { http, HttpResponse } from "msw"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { accountMutations } from "~/services/accounts/accountStorage/accountMutations"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { validateAndSaveAccount } from "~/services/accounts/editing/accountCreation"
import { validateAndUpdateAccount } from "~/services/accounts/editing/accountUpdate"
import { acceptBalanceRefresh } from "~/services/accounts/refresh/balanceAcceptance"
import { ACCOUNT_BOOTSTRAP_ROUTE_KINDS } from "~/services/apiAdapters/contracts/accountBootstrap"
import { gptGodCapabilities } from "~/services/apiAdapters/gptgod"
import { GPTGOD_KEY_FIELD_IDS } from "~/services/apiAdapters/gptgod/keyResourceEditor"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { performCheckIn } from "~/services/apiService/gptgod/checkIn"
import type { GptGodApiKey } from "~/services/apiService/gptgod/type"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { gptGodProvider } from "~/services/checkin/autoCheckin/providers/gptgod"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types"
import { CHECKIN_RESULT_STATUS } from "~/types/autoCheckin"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import * as runtimeMessages from "~/utils/browser/runtimeMessages"
import { server } from "~~/tests/msw/server"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { installCookieTransport } from "~~/tests/test-utils/cookieTransport"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

const origin = "https://gptgod.online"
const userId = "66348"
const request = {
  directRequestReason: API_DIRECT_REQUEST_REASONS.CallerManaged,
  baseUrl: origin,
  auth: { authType: AuthTypeEnum.Cookie, userId },
}
const respond = (data: unknown, msg = "ok") =>
  HttpResponse.json({ code: 0, msg, data })

const userFacts = {
  uid: 66348,
  email: "owner@example.invalid",
  tokens: 10000,
  checkin: false,
  checkin_credits: { web: 2000, god_agent: 5000 },
  invite_code: "invite-code",
}

const keys: GptGodApiKey[] = [
  {
    id: 29735,
    title: "work",
    secret: "sk-sample-secret-value",
    state: "active",
    tokens: null,
    models: "",
    is_admin: 0,
    group_code: "default",
    create_time: "2026-10-28 20:25:29",
    ip_whitelist: "",
  },
]

const groups = [
  {
    code: "default",
    name: "默认分组",
    is_default: 1,
    model_count: 2,
    models: ["*"],
  },
  {
    code: "codex",
    name: "codex",
    is_default: 0,
    model_count: 1,
    models: ["gpt-sample"],
  },
]

const account = () =>
  buildSiteAccount({
    site_url: origin,
    site_type: SITE_TYPES.GPTGOD,
    authType: AuthTypeEnum.Cookie,
    account_info: {
      ...buildSiteAccount().account_info,
      id: userId,
      username: "owner@example.invalid",
    },
  })

const context = {
  tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
  protectionBypassExecution: userCommandExecution(
    PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
  ),
}

const providerRequest = {
  ...request,
  accountId: "saved",
}

describe("GPT-GOD account workflows", () => {
  beforeEach(async () => {
    const boundary = installCookieTransport("EGG_SESS", "gptgod.online")
    const cookie = (await browser.cookies.getAll({}))[0]!
    boundary.cookies.mockResolvedValue([
      { ...cookie, domain: "gptgod.online", name: "EGG_SESS" },
    ])
    server.use(
      http.get(`${origin}/api/user/info`, () => respond(userFacts)),
      http.get(`${origin}/api/user/groups`, () => respond(groups)),
      http.post(`${origin}/api/user/api/list`, () =>
        respond({ rows: keys, total: keys.length }),
      ),
    )
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  it.each(["gptgod.online", "gptgod.chat"])(
    "normalizes an HTTP %s URL to HTTPS even when the initial refresh fails",
    async (hostname) => {
      const origin = `https://${hostname}`
      const [cookie] = await browser.cookies.getAll({})
      vi.mocked(browser.cookies.getAll).mockResolvedValue([
        { ...cookie!, domain: hostname, name: "EGG_SESS" },
      ])
      server.use(
        http.get(`${origin}/api/user/info`, () =>
          HttpResponse.json(
            { code: -1, msg: "fixture unavailable" },
            { status: 503 },
          ),
        ),
      )

      const result = await validateAndSaveAccount({
        url: `http://${hostname}/profile/profile`,
        siteName: "GPT-GOD fixture",
        username: userFacts.email,
        accessToken: "",
        userId,
        exchangeRate: "7",
        notes: "",
        tagIds: [],
        checkInConfig: account().checkIn,
        siteType: SITE_TYPES.GPTGOD,
        authType: AuthTypeEnum.Cookie,
        cookieAuthSessionCookie: "",
        options: { skipAutoProvisionKeyOnAccountAdd: true },
      })

      expect(result).toMatchObject({
        success: true,
        message: "messages:warnings.accountSavedWithoutDataRefresh",
        feedbackLevel: "warning",
      })
      const saved = await accountQueries.getAccountById(result.accountId!)
      expect(saved?.site_url).toBe(origin)
    },
  )

  it("keeps the Firefox console login pair separate from browser and fallback credentials", async () => {
    vi.stubEnv("BROWSER", "firefox")
    const [cookie] = await browser.cookies.getAll({})
    vi.mocked(browser.cookies.getAll).mockResolvedValue([
      { ...cookie!, name: "EGG_SESS", value: "b" },
      { ...cookie!, name: "EGG_SESS.sig", value: "b" },
      { ...cookie!, name: "waf", value: "fresh" },
    ])
    const received: string[] = []
    server.use(
      http.get(`${origin}/api/user/info`, ({ request }) => {
        const header = request.headers.get("cookie") ?? ""
        received.push(header)
        if (header.includes("EGG_SESS=b"))
          return respond({ ...userFacts, uid: 987 })
        if (!header.includes("EGG_SESS.sig=a"))
          return new HttpResponse(null, { status: 401 })
        return respond(userFacts)
      }),
    )
    const read = (cookie: string) =>
      gptGodCapabilities.account!.bootstrap!.fetchUserInfo({
        ...request,
        auth: { ...request.auth, cookie },
        cookieAuthSessionCookie: "EGG_SESS=a; EGG_SESS.sig=a",
      })
    await expect(read("EGG_SESS=a")).rejects.toMatchObject({ statusCode: 401 })
    await expect(read(" ")).resolves.toMatchObject({ id: userId })
    expect(received).toEqual([
      "waf=fresh; EGG_SESS=a",
      "waf=fresh; EGG_SESS=a; EGG_SESS.sig=a",
    ])
  })

  it("verifies a GPT-GOD account through its saved .chat console origin", async () => {
    const chatOrigin = "https://gptgod.chat"
    const origins: string[] = []
    const [cookie] = await browser.cookies.getAll({})
    vi.mocked(browser.cookies.getAll).mockImplementation(
      async ({ url, domain }) => [
        {
          ...cookie!,
          domain:
            domain === "gptgod.chat" || url?.startsWith(chatOrigin)
              ? "gptgod.chat"
              : "gptgod.online",
          value:
            domain === "gptgod.chat" || url?.startsWith(chatOrigin)
              ? "browser-chat"
              : "browser-online",
        },
      ],
    )
    server.use(
      http.get(`${chatOrigin}/api/user/info`, ({ request }) => {
        origins.push(new URL(request.url).origin)
        expect(request.headers.get("cookie")).toContain("EGG_SESS=browser-chat")
        expect(request.headers.get("cookie")).not.toContain("browser-online")
        return respond(userFacts)
      }),
    )

    await expect(
      gptGodCapabilities.account!.bootstrap!.fetchUserInfo({
        ...request,
        baseUrl: chatOrigin,
      }),
    ).resolves.toMatchObject({ id: userId })
    expect(origins).toEqual([chatOrigin])
  })

  it("keeps the console deployment and private profile on a Firefox challenge retry", async () => {
    vi.stubEnv("BROWSER", "firefox")
    const direct: string[] = []
    server.use(
      http.get(`${origin}/api/user/info`, ({ request }) => {
        direct.push(request.headers.get("cookie") ?? "")
        return new HttpResponse("<html>Challenge</html>", {
          headers: { "content-type": "text/html", "cf-mitigated": "challenge" },
        })
      }),
    )
    const page = vi
      .spyOn(runtimeMessages, "sendRuntimeMessage")
      .mockResolvedValue({
        success: true,
        status: 200,
        data: { code: 0, data: userFacts },
      })
    const cookie = "EGG_SESS=a; EGG_SESS.sig=a"
    await expect(
      gptGodCapabilities.account!.bootstrap!.fetchUserInfo({
        baseUrl: origin,
        auth: { ...request.auth, cookie },
        fetchContext: {
          kind: "browser-context",
          incognito: true,
          cookieStoreId: "firefox-private",
        },
        protectionBypassExecution: userCommandExecution(
          PROTECTION_BYPASS_USER_COMMANDS.DetectAccount,
        ),
      }),
    ).resolves.toMatchObject({ id: userId })
    expect(direct).toEqual([cookie])
    expect(page).toHaveBeenCalledWith(
      expect.objectContaining({
        task: expect.objectContaining({
          kind: "api_fallback_fetch",
          params: expect.objectContaining({
            originUrl: origin,
            siteType: "gptgod",
            cookieAuthSessionCookie: cookie,
            cookieStoreId: "firefox-private",
            useIncognito: true,
          }),
        }),
      }),
    )
  })

  it("does not dispatch a cancelled Firefox read after browser supplements arrive", async () => {
    vi.stubEnv("BROWSER", "firefox")
    const abort = new AbortController()
    let release!: (cookies: browser.cookies.Cookie[]) => void
    const pending = new Promise<browser.cookies.Cookie[]>((resolve) => {
      release = resolve
    })
    const read = vi
      .mocked(browser.cookies.getAll)
      .mockClear()
      .mockReturnValue(pending)
    const result = gptGodCapabilities.account!.bootstrap!.fetchUserInfo({
      ...request,
      abortSignal: abort.signal,
      auth: { ...request.auth, cookie: "EGG_SESS=a" },
    })
    await vi.waitFor(() => expect(read).toHaveBeenCalled())
    abort.abort()
    release([])
    await expect(result).rejects.toMatchObject({ name: "AbortError" })
    expect(fetch).not.toHaveBeenCalled()
  })

  it("normalizes Cookie-only onboarding facts and routes", async () => {
    const bootstrap = gptGodCapabilities.account!.bootstrap!
    await expect(
      bootstrap.getOrCreateAccessToken(request),
    ).rejects.toMatchObject({ code: "FEATURE_UNSUPPORTED" })
    await expect(bootstrap.loadBootstrapFacts(request)).resolves.toEqual({
      displayName: "GPT-GOD",
      checkInSupported: true,
    })
    await expect(
      bootstrap.resolveRoutePath(
        { baseUrl: origin, siteType: SITE_TYPES.GPTGOD },
        ACCOUNT_BOOTSTRAP_ROUTE_KINDS.Login,
      ),
    ).resolves.toBe("/login")
  })

  it("completes detection with the console identity and carries check-in support into recovery", async () => {
    const { completion, bootstrap } = gptGodCapabilities.account!
    const captureRecoveryData = vi.fn()
    const checkIn = account().checkIn
    const result = await completion!.complete(
      {
        url: origin,
        context: {},
        requestedAuthType: AuthTypeEnum.Cookie,
        detected: { userId, siteType: SITE_TYPES.GPTGOD },
      },
      {
        createServiceRequest: ({ baseUrl, auth }) => ({
          ...request,
          baseUrl,
          auth,
        }),
        captureRecoveryData,
        createInitialCheckInConfig: () => checkIn,
        fetchSiteName: vi.fn(),
        createCompletionError: vi.fn(),
        trimString: vi.fn(),
        handleCheckInSupportFetchFailure: () => false,
      },
    )
    expect(result).toMatchObject({
      userId,
      username: userFacts.email,
      accessToken: "",
      siteName: "GPT-GOD",
      authType: AuthTypeEnum.Cookie,
      checkIn,
    })
    expect(captureRecoveryData).toHaveBeenCalledWith({
      userId,
      username: userFacts.email,
      authType: AuthTypeEnum.Cookie,
    })
    await expect(
      bootstrap!.fetchCheckInSupport(
        request,
        await bootstrap!.loadBootstrapFacts(request),
      ),
    ).resolves.toBe(true)
  })

  it.each(["https://gptgod.online", "https://gptgod.chat"])(
    "refreshes native credits with a bound backup key after the %s console session expires",
    async (origin) => {
      const providerRequest = {
        ...request,
        baseUrl: origin,
        accountId: "saved",
        auth: {
          ...request.auth,
          cookie: "EGG_SESS=fixture; EGG_SESS.sig=fixture",
        },
      }
      server.use(http.get(`${origin}/api/user/info`, () => respond(userFacts)))
      const gateway = vi.fn(({ request }: { request: Request }) => {
        expect(request.headers.get("authorization")).toBe(
          "Bearer sk-backup-fixture",
        )
        expect(request.headers.has("cookie")).toBe(false)
        expect(request.credentials).toBe("omit")
        return respond({
          uid: 66348,
          email: userFacts.email,
          tokens: 4200,
          invite_code: "mine-code",
        })
      })
      vi.spyOn(accountQueries, "getAccountById").mockResolvedValue({
        ...account(),
        site_url: origin,
        gptGodBackupKey: "sk-backup-fixture",
      })
      const refreshRequest = { ...providerRequest, checkIn: account().checkIn }
      server.use(http.get("https://api.gptgod.online/v1/mine", gateway))
      await expect(
        gptGodCapabilities.account!.data!.fetchData(refreshRequest),
      ).resolves.toMatchObject({
        balance: { positions: [{ amount: { value: "10000" } }] },
      })
      const consoleResult =
        await gptGodCapabilities.account!.refresh!.refreshAccount(
          refreshRequest,
        )
      expect(consoleResult).toMatchObject({
        success: true,
        healthStatus: { status: "healthy" },
      })
      expect(gateway).not.toHaveBeenCalled()
      server.use(
        http.get(`${origin}/api/user/info`, () =>
          HttpResponse.json({ code: -4 }, { status: 401 }),
        ),
      )
      const result =
        await gptGodCapabilities.account!.refresh!.refreshAccount(
          refreshRequest,
        )
      expect(result).toMatchObject({
        success: true,
        data: { balance: { positions: [{ amount: { value: "4200" } }] } },
        healthStatus: { status: "warning", code: "authentication_required" },
      })
      const balance = consoleResult.data?.balance
      expect(balance).toBeDefined()
      expect(
        acceptBalanceRefresh(
          balance,
          result.data!.balanceRefreshParts!,
          balance!.subject,
          Date.now(),
        ).positions,
      ).toMatchObject([{ amount: { status: "known", value: "4200" } }])
      await expect(
        gptGodCapabilities.account!.inviteLink!.fetchInviteLink({
          request: providerRequest,
        }),
      ).resolves.toBe(`https://gptgod.online/register/mine-code`)
      expect(gateway).toHaveBeenCalledTimes(2)

      gateway.mockImplementationOnce(() =>
        HttpResponse.json({ code: -37 }, { status: 403 }),
      )
      await expect(
        gptGodCapabilities.account!.refresh!.refreshAccount(refreshRequest),
      ).resolves.toMatchObject({
        success: false,
        healthStatus: { status: "warning", code: "authentication_required" },
      })
    },
  )

  it("keeps the signed login on edit and sends it without borrowing the browser account", async () => {
    const stored = account()
    const accountId = await accountMutations.addAccount(stored)
    const expected = "session=aux; EGG_SESS=A%3D; EGG_SESS.sig=B=="
    await expect(
      validateAndUpdateAccount({
        accountId,
        authType: AuthTypeEnum.Cookie,
        checkInConfig: stored.checkIn,
        siteType: SITE_TYPES.GPTGOD,
        cookieAuthSessionCookie: `Cookie: waf=temporary; ${expected}; uid=42`,
        url: origin,
        siteName: "GPT-GOD fixture",
        username: userFacts.email,
        userId,
        accessToken: "",
        exchangeRate: "7",
        notes: "",
        tagIds: [],
        options: { deferDataRefresh: true },
      }),
    ).resolves.toMatchObject({ success: true })
    const saved = (await accountQueries.getAccountById(accountId))?.cookieAuth
      ?.sessionCookie
    let received: string | null = null
    server.use(
      http.get(`${origin}/api/user/info`, ({ request }) => {
        received = request.headers.get("cookie")
        return respond(userFacts)
      }),
    )
    vi.mocked(browser.cookies.getAll).mockClear()
    await gptGodCapabilities.account!.bootstrap!.fetchUserInfo({
      ...request,
      cookieAuthSessionCookie: saved,
    })
    expect({ saved, received }).toEqual({ saved: expected, received: expected })
    expect(browser.cookies.getAll).not.toHaveBeenCalled()
  })

  it.each(["https://gptgod.online", "https://gptgod.chat"])(
    "validates, persists and clears a replacement backup key on %s",
    async (origin) => {
      const stored = { ...account(), site_url: origin }
      server.use(http.get(`${origin}/api/user/info`, () => respond(userFacts)))
      const accountId = await accountMutations.addAccount(stored)
      const save = (gptGodBackupKey: string) =>
        validateAndUpdateAccount({
          accountId,
          authType: AuthTypeEnum.Cookie,
          checkInConfig: stored.checkIn,
          siteType: SITE_TYPES.GPTGOD,
          cookieAuthSessionCookie: "",
          url: origin,
          siteName: "GPT-GOD fixture",
          username: userFacts.email,
          userId,
          accessToken: "",
          exchangeRate: "7",
          notes: "",
          tagIds: [],
          gptGodBackupKey,
          options: { deferDataRefresh: true },
        })
      const gateway = vi.fn(({ request }: { request: Request }) => {
        const header = request.headers.get("authorization")
        if (header === "Bearer sk-other-fixture")
          return respond({ ...userFacts, uid: 1 })
        if (header === "Bearer sk-regular-fixture")
          return HttpResponse.json({ code: -37 }, { status: 403 })
        return respond(userFacts)
      })
      server.use(http.get("https://api.gptgod.online/v1/mine", gateway))

      await expect(save("sk-owner-fixture")).resolves.toMatchObject({
        success: true,
      })
      expect(
        (await accountQueries.getAccountById(accountId))?.gptGodBackupKey,
      ).toBe("sk-owner-fixture")
      await expect(save("sk-other-fixture")).resolves.toMatchObject({
        success: false,
      })
      await expect(save("sk-regular-fixture")).resolves.toMatchObject({
        success: false,
      })
      expect(
        (await accountQueries.getAccountById(accountId))?.gptGodBackupKey,
      ).toBe("sk-owner-fixture")
      await expect(save("")).resolves.toMatchObject({ success: true })
      expect(
        (await accountQueries.getAccountById(accountId))?.gptGodBackupKey,
      ).toBeUndefined()
      expect(gateway).toHaveBeenCalledTimes(3)
    },
  )

  it("requires Firefox interception permission before reading the console", async () => {
    vi.stubEnv("BROWSER", "firefox")
    vi.mocked(browser.permissions.contains).mockResolvedValue(false)
    await expect(
      performCheckIn({
        ...request,
        cookieAuthSessionCookie: "EGG_SESS=saved-session",
      }),
    ).rejects.toMatchObject({ code: "COOKIE_PERMISSION_REQUIRED" })
  })

  it("discovers the daily grant from the authoritative status flag", async () => {
    await expect(
      gptGodProvider.detect!({ request, observedAt: 50 }),
    ).resolves.toMatchObject({
      detection: { outcome: "matched" },
      status: { today: "not_checked", availability: "enabled" },
    })
  })

  it("reports today's state as checked once the console flag flips", async () => {
    server.use(
      http.get(`${origin}/api/user/info`, () =>
        respond({ ...userFacts, checkin: true }),
      ),
    )
    await expect(
      gptGodProvider.getStatus!({ request, observedAt: 50 }),
    ).resolves.toMatchObject({
      outcome: "known",
      today: "checked",
    })
  })

  it("claims the daily grant once and keeps credits as a native reward", async () => {
    const claim = vi.fn(() => respond({ credits: 2000 }))
    server.use(http.post(`${origin}/api/user/checkin`, claim))

    const outcome = await gptGodProvider.checkIn(account(), context)
    expect(outcome).toMatchObject({
      status: CHECKIN_RESULT_STATUS.SUCCESS,
      awards: [
        {
          amount: { status: "known", value: "2000" },
          asset: { kind: "quota", id: "https://gptgod.online/credits" },
          target: "unknown",
          fulfillment: "unknown",
        },
      ],
      confirmation: { kind: "response", userId },
    })
    expect(outcome.reward).toBeUndefined()
    expect(claim).toHaveBeenCalledOnce()
  })

  it("does not send a second claim when the console already checked in today", async () => {
    const claim = vi.fn()
    server.use(
      http.get(`${origin}/api/user/info`, () =>
        respond({ ...userFacts, checkin: true }),
      ),
      http.post(`${origin}/api/user/checkin`, claim),
    )

    await expect(
      gptGodProvider.checkIn(account(), context),
    ).resolves.toMatchObject({ status: CHECKIN_RESULT_STATUS.ALREADY_CHECKED })
    expect(claim).not.toHaveBeenCalled()
  })

  it("does not claim or confirm a different account's browser session", async () => {
    const claim = vi.fn(() => respond({ credits: 2000 }))
    server.use(
      http.get(`${origin}/api/user/info`, () =>
        respond({ ...userFacts, uid: 99999 }),
      ),
      http.post(`${origin}/api/user/checkin`, claim),
    )
    const result = await gptGodProvider.checkIn(account(), context)
    expect(result.status).not.toBe(CHECKIN_RESULT_STATUS.SUCCESS)
    expect(result.confirmation).toBeUndefined()
    expect(claim).not.toHaveBeenCalled()
  })

  it("treats the deployment's duplicate rejection as already checked in", async () => {
    let checked = false
    server.use(
      http.get(`${origin}/api/user/info`, () =>
        respond({ ...userFacts, checkin: checked }),
      ),
      http.post(`${origin}/api/user/checkin`, () => {
        checked = true
        return HttpResponse.json(
          { code: -29, msg: "今天已经签到过了" },
          { status: 429 },
        )
      }),
    )

    await expect(
      gptGodProvider.checkIn(account(), context),
    ).resolves.toMatchObject({ status: CHECKIN_RESULT_STATUS.ALREADY_CHECKED })
  })

  it("lists native metadata without treating inventory hints as plaintext", async () => {
    const session = await getSiteTypeCapabilities(
      SITE_TYPES.GPTGOD,
    ).account!.keyResourceManagement!.open({
      account: { id: "saved", siteType: SITE_TYPES.GPTGOD },
      request: providerRequest,
    })
    const collection = await session.openCollection("account")
    const page = await collection.list()
    expect(page.items).toHaveLength(1)
    expect(page.items[0]).toMatchObject({
      displayName: "work",
      status: "enabled",
      runtimeSecret: undefined,
    })
    expect(page.items[0]!.displayFacts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          fieldId: GPTGOD_KEY_FIELD_IDS.Credits,
          kind: "budget-constraint",
          budget: expect.objectContaining({
            limitState: "unlimited",
            asset: expect.objectContaining({
              kind: "quota",
              id: "https://gptgod.online/credits",
            }),
          }),
        }),
        expect.objectContaining({
          fieldId: GPTGOD_KEY_FIELD_IDS.Admin,
          kind: "permission",
          granted: false,
        }),
      ]),
    )
  })

  it.each([0, 1250])(
    "preserves a remaining key budget of %s credits without inventing a total",
    async (tokens) => {
      server.use(
        http.post(`${origin}/api/user/api/list`, () =>
          respond({ rows: [{ ...keys[0], tokens }], total: 1 }),
        ),
      )
      const session =
        await gptGodCapabilities.account!.keyResourceManagement!.open({
          account: { id: "saved", siteType: SITE_TYPES.GPTGOD },
          request: providerRequest,
        })
      const page = await (await session.openCollection("account")).list()
      expect(page.items[0]!.displayFacts).toContainEqual(
        expect.objectContaining({
          fieldId: GPTGOD_KEY_FIELD_IDS.Credits,
          kind: "budget-constraint",
          metric: "remaining",
          budget: expect.objectContaining({
            limitState: "finite",
            remaining: expect.objectContaining({
              status: "known",
              value: String(tokens),
            }),
            limit: expect.objectContaining({ status: "unknown" }),
          }),
        }),
      )
    },
  )

  it("sends each edited field while preserving untouched native fields", async () => {
    let persisted = keys[0]!
    const write = vi.fn(
      async ({ request: httpRequest }: { request: Request }) => {
        const body = (await httpRequest.json()) as Record<string, unknown>
        expect(body).toEqual({
          id: 29735,
          title: "renamed",
          tokens: 5000,
          group_code: "codex",
          models: "gpt-sample",
          ip_whitelist: "1.2.3.4",
        })
        persisted = {
          ...keys[0]!,
          title: "renamed",
          tokens: 5000,
          group_code: "codex",
          models: "gpt-sample",
          ip_whitelist: "1.2.3.4",
        }
        return respond(undefined)
      },
    )
    server.use(
      http.post(`${origin}/api/user/api/update`, write),
      http.post(`${origin}/api/user/api/list`, () =>
        respond({ rows: [persisted], total: 1 }),
      ),
    )

    const session = await getSiteTypeCapabilities(
      SITE_TYPES.GPTGOD,
    ).account!.keyResourceManagement!.open({
      account: { id: "saved", siteType: SITE_TYPES.GPTGOD },
      request: providerRequest,
    })
    const collection = await session.openCollection("account")
    const row = (await collection.list()).items[0]!
    const editor = await collection.openEditEditor(row.ref, undefined, {
      snapshot: row,
    })

    await editor.submit({
      ...editor.initialValues,
      [GPTGOD_KEY_FIELD_IDS.Name]: "renamed",
      [GPTGOD_KEY_FIELD_IDS.Unlimited]: false,
      [GPTGOD_KEY_FIELD_IDS.Credits]: 5000,
      [GPTGOD_KEY_FIELD_IDS.Group]: "codex",
      [GPTGOD_KEY_FIELD_IDS.Models]: ["gpt-sample"],
      [GPTGOD_KEY_FIELD_IDS.IpWhitelist]: "1.2.3.4",
    })
    expect(write).toHaveBeenCalledOnce()
  })

  it("keeps a dispatched-but-unconfirmed update uncertain instead of replaying it", async () => {
    const write = vi.fn(() => HttpResponse.error())
    server.use(http.post(`${origin}/api/user/api/update`, write))

    const session = await getSiteTypeCapabilities(
      SITE_TYPES.GPTGOD,
    ).account!.keyResourceManagement!.open({
      account: { id: "saved", siteType: SITE_TYPES.GPTGOD },
      request: providerRequest,
    })
    const collection = await session.openCollection("account")
    const row = (await collection.list()).items[0]!
    const editor = await collection.openEditEditor(row.ref, undefined, {
      snapshot: row,
    })

    await expect(
      editor.submit({
        ...editor.initialValues,
        [GPTGOD_KEY_FIELD_IDS.Name]: "renamed",
      }),
    ).rejects.toMatchObject({ failure: { code: "mutation_state_uncertain" } })
    expect(write).toHaveBeenCalledOnce()
  })

  it("surfaces the deployment's own key-creation rejection", async () => {
    server.use(
      http.post(`${origin}/api/user/api/create`, () =>
        HttpResponse.json(
          {
            code: -26,
            msg: "创建过程不消耗任何积分, 但是您需要至少 10w 积分余额才能创建第 2 个apikey",
          },
          { status: 429 },
        ),
      ),
    )

    const session = await getSiteTypeCapabilities(
      SITE_TYPES.GPTGOD,
    ).account!.keyResourceManagement!.open({
      account: { id: "saved", siteType: SITE_TYPES.GPTGOD },
      request: providerRequest,
    })
    const editor = await session.openCreateEditor("account")
    await expect(
      editor.submit({
        ...editor.initialValues,
        [GPTGOD_KEY_FIELD_IDS.Name]: "second",
      }),
    ).rejects.toMatchObject({ failure: { code: expect.any(String) } })
  })

  it("offers the group's own model catalogue in the key editor", async () => {
    const session = await getSiteTypeCapabilities(
      SITE_TYPES.GPTGOD,
    ).account!.keyResourceManagement!.open({
      account: { id: "saved", siteType: SITE_TYPES.GPTGOD },
      request: providerRequest,
    })
    const editor = await session.openCreateEditor("account")

    // The default group reports `["*"]`, so the account-wide catalogue is used.
    server.use(
      http.get(`${origin}/api/user/models`, () =>
        respond([{ model: "gpt-sample" }, { model: "gpt-other" }]),
      ),
    )
    await expect(
      editor.loadOptions!(
        GPTGOD_KEY_FIELD_IDS.Models,
        { [GPTGOD_KEY_FIELD_IDS.Group]: "default" },
        undefined,
      ),
    ).resolves.toEqual([
      { value: "gpt-sample", displayLabel: "gpt-sample" },
      { value: "gpt-other", displayLabel: "gpt-other" },
    ])

    await expect(
      editor.loadOptions!(
        GPTGOD_KEY_FIELD_IDS.Models,
        { [GPTGOD_KEY_FIELD_IDS.Group]: "codex" },
        undefined,
      ),
    ).resolves.toEqual([{ value: "gpt-sample", displayLabel: "gpt-sample" }])
  })

  it("requires a saved matching identity and an expired session for backup reads", async () => {
    const get = vi.spyOn(accountQueries, "getAccountById").mockResolvedValue({
      ...account(),
      account_info: { ...account().account_info, id: "wrong" },
      gptGodBackupKey: "sk-fixture",
    })
    const gateway = vi.fn(() => respond(userFacts))
    server.use(
      http.get("https://api.gptgod.online/v1/mine", gateway),
      http.get(origin + "/api/user/info", () =>
        HttpResponse.json({ code: -4 }),
      ),
    )
    const invite = gptGodCapabilities.account!.inviteLink!
    await expect(invite.fetchInviteLink({ request })).rejects.toThrow()
    expect(get).not.toHaveBeenCalled()
    await expect(
      invite.fetchInviteLink({ request: providerRequest }),
    ).rejects.toThrow()
    expect(get).toHaveBeenCalledWith("saved")
    expect(gateway).not.toHaveBeenCalled()
    const persistence = gptGodCapabilities.account!.persistence!
    expect(
      persistence.getHealthFailureReason(new Error("offline")),
    ).toBeTruthy()
    await expect(
      persistence.validateBackupManagementKey!({
        baseUrl: "https://example.invalid",
        userId,
        key: "sk-test",
      }),
    ).rejects.toThrow()
    expect(gateway).not.toHaveBeenCalled()
  })
  it("requires Cookie identity for check-in and leaves status unknown when a read fails", async () => {
    const saved = account()
    expect(gptGodProvider.getReadiness(saved).ready).toBe(true)
    expect(
      gptGodProvider.getReadiness({
        ...saved,
        authType: AuthTypeEnum.AccessToken,
      }).ready,
    ).toBe(false)
    const status = gptGodProvider.getStatus!
    await expect(status({ observedAt: 1 })).resolves.toBeUndefined()
    await expect(
      status({
        observedAt: 2,
        account: saved,
        signal: new AbortController().signal,
      }),
    ).resolves.toMatchObject({ outcome: "known" })
    server.use(
      http.get(origin + "/api/user/info", () =>
        HttpResponse.json({ code: -4 }),
      ),
    )
    await expect(status({ observedAt: 3, request })).resolves.toMatchObject({
      outcome: "unknown",
      attemptedAt: 3,
    })
  })
  it.each([{ credits: 0 }, { credits: "42" }, { credits: -5 }])(
    "rejects malformed daily rewards %#",
    async (data) => {
      server.use(http.post(origin + "/api/user/checkin", () => respond(data)))
      await expect(performCheckIn(request)).rejects.toThrow(
        "Invalid GPT-GOD response",
      )
    },
  )
  it("distinguishes duplicate, throttled and unpriced claims", async () => {
    const claim = vi
      .fn()
      .mockReturnValueOnce(
        HttpResponse.json({ code: -29, msg: "already claimed" }),
      )
      .mockReturnValueOnce(
        HttpResponse.json({ code: -10, msg: "slow down" }, { status: 429 }),
      )
      .mockReturnValueOnce(HttpResponse.json({ code: 0 }))
    server.use(http.post(origin + "/api/user/checkin", claim))
    await expect(performCheckIn(request)).resolves.toMatchObject({
      alreadyChecked: true,
    })
    await expect(performCheckIn(request)).rejects.toThrow("slow down")
    await expect(performCheckIn(request)).resolves.toMatchObject({
      alreadyChecked: false,
      credits: undefined,
      message: undefined,
    })
    expect(claim).toHaveBeenCalledTimes(3)
  })
})

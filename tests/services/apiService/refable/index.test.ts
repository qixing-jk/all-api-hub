import { http, HttpResponse } from "msw"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { QUOTA_PER_USD } from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import type { ApiServiceAccountRequest } from "~/services/accounts/accountDataModel"
import { completeAutoDetectedAccount } from "~/services/accounts/autoDetectCompletion/completion"
import { refableCapabilities } from "~/services/apiAdapters/refable"
import { refableAccountBootstrap } from "~/services/apiAdapters/refable/accountBootstrap"
import { refableKeyResources } from "~/services/apiAdapters/refable/keyResources"
import { refableUsageHistory } from "~/services/apiAdapters/refable/usageHistory"
import { fetchAccountData } from "~/services/apiService/refable/accountData"
import {
  REFABLE_GROUP_BILLING_MODES,
  REFABLE_KEY_STATUSES,
  REFABLE_REFRESH_COOKIE_NAME,
} from "~/services/apiService/refable/constants"
import {
  fetchRefableIdentity,
  fetchRefableUserInfo,
  parseRefableIdentity,
} from "~/services/apiService/refable/identity"
import { fetchRefableInvite } from "~/services/apiService/refable/invite"
import {
  createRefableKey,
  deleteRefableKey,
  fetchRefableKeyOptions,
  fetchRefableKeys,
  setRefableKeyStatus,
  updateRefableKey,
} from "~/services/apiService/refable/keys"
import { fetchRefableAvailableModels } from "~/services/apiService/refable/models"
import { fetchRefableAnnouncements } from "~/services/apiService/refable/notices"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"
import { createDeferred } from "~~/tests/test-utils/deferred"

const origin = "https://refable.ai"

/** Sanitized wire fixtures captured live on 2026-10-28/29 against a disposable key. */
const identityBody = {
  code: 1,
  message: "ok",
  data: {
    id: 424242,
    uuid: "00000000-0000-4000-8000-000000424242",
    email: "refable-fixture@example.com",
    username: "refable fixture",
    avatar: "https://example.invalid/avatar.png",
    balance: "0.000000",
    used_amount: "0.000000",
    status: 1,
  },
  result_key: null,
}

const accountRequest = (accessToken?: string): ApiServiceAccountRequest => ({
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  baseUrl: origin,
  auth: {
    authType: AuthTypeEnum.Cookie,
    userId: "424242",
    ...(accessToken ? { accessToken } : {}),
  },
  includeTodayCashflow: true,
  checkIn: {
    automaticExecutionEnabled: false,
    selection: { mode: "automatic" },
    methodKnowledge: { methods: {} },
  },
})

const keyRow = {
  id: 5911,
  name: "refable-fixture-key",
  key_prefix: "sk-FIXTR",
  status: 1,
  group_id: 43,
  group_name: "Fixture group",
  group_multiplier: 1,
  group_billing_mode: REFABLE_GROUP_BILLING_MODES.PerRequest,
  models: [],
  quota_limit: null,
  used_amount: "0.000000",
  rpm_limit: 0,
  concurrency_limit: 0,
  ip_whitelist: [],
  expires_at: null,
  last_used_at: null,
  created_at: "2026-10-28T14:56:46.000Z",
}

const usageLogsSummary = {
  code: 1,
  message: "ok",
  data: {
    list: [],
    total: 0,
    page: 1,
    size: 1,
    summary: {
      requests: 7,
      success: 7,
      failed: 0,
      input_tokens: 700,
      output_tokens: 534,
      cache_read_tokens: 100,
      cache_write_tokens: 10,
      cache_tokens: 110,
      total_tokens: 1234,
      cost: 1.25,
      avg_ms: 820,
    },
  },
  result_key: null,
}

const envelope = (data: unknown) => ({ code: 1, message: "ok", data })

beforeEach(() => {
  server.use(
    http.get(`${origin}/api/auth/me`, () => HttpResponse.json(identityBody)),
    http.get(`${origin}/api/usage/logs`, () =>
      HttpResponse.json(usageLogsSummary),
    ),
    http.get(`${origin}/api/public/config`, () =>
      HttpResponse.json(
        envelope({ features: { checkin: false }, currency: { cnyRate: 6.7 } }),
      ),
    ),
  )
})

describe("Refable response envelope", () => {
  it.each([null, ""])(
    "keeps a 404 without a usable console message unattributed",
    async (message) => {
      server.use(
        http.get(`${origin}/api/auth/me`, () =>
          HttpResponse.json({ code: 0, message }, { status: 404 }),
        ),
      )
      await expect(
        fetchRefableIdentity(accountRequest("token")),
      ).rejects.toMatchObject({
        statusCode: 404,
        unattributedMessage: true,
      })
    },
  )

  it.each([
    [null, API_ERROR_CODES.JSON_PARSE_ERROR, "Invalid Refable response"],
    [
      { code: "1" },
      API_ERROR_CODES.JSON_PARSE_ERROR,
      "Invalid Refable response",
    ],
    [{ code: -1 }, API_ERROR_CODES.BUSINESS_ERROR, "Refable request failed"],
    [
      { code: -1, message: "Unexpected business refusal" },
      API_ERROR_CODES.BUSINESS_ERROR,
      "Unexpected business refusal",
    ],
  ])(
    "rejects an invalid or unsuccessful console envelope %j",
    async (body, code, message) => {
      server.use(
        http.get(`${origin}/api/auth/me`, () => HttpResponse.json(body)),
      )
      await expect(
        fetchRefableIdentity(accountRequest("token")),
      ).rejects.toMatchObject({ code, message })
    },
  )

  it("keeps the console's business failure and its own message", async () => {
    server.use(
      http.get(`${origin}/api/auth/me`, () =>
        HttpResponse.json(
          {
            code: 0,
            message: "未登录",
            data: null,
            error_key: "auth.sessionInvalid",
          },
          { status: 401 },
        ),
      ),
    )
    await expect(fetchRefableIdentity(accountRequest("token"))).rejects.toThrow(
      /未登录/,
    )
  })

  it("rejects a Cloudflare HTML block page instead of treating it as data", async () => {
    server.use(
      http.get(`${origin}/api/auth/me`, () =>
        HttpResponse.html("<!DOCTYPE html><title>Attention Required</title>", {
          status: 403,
        }),
      ),
    )
    const error = await fetchRefableIdentity(accountRequest("token")).catch(
      (reason: unknown) => reason,
    )
    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).statusCode).toBe(403)
  })
})

describe("Refable identity", () => {
  it("rejects a missing identity payload", () => {
    expect(() => parseRefableIdentity(null)).toThrow("Invalid Refable response")
  })

  it("initializes the detected account with the provider's current CNY rate", async () => {
    server.use(
      http.post(`${origin}/api/auth/refresh`, () =>
        HttpResponse.json(envelope({ access_token: "fixture" })),
      ),
    )
    const completed = await completeAutoDetectedAccount({
      url: origin,
      requestedAuthType: AuthTypeEnum.Cookie,
      detected: { siteType: SITE_TYPES.REFABLE, userId: "424242" },
    })
    expect(completed.exchangeRate).toBe(6.7)
  })
  it("parses the console identity and its decimal USD balance", () => {
    const identity = parseRefableIdentity(identityBody)
    expect(identity).toMatchObject({
      id: 424242,
      username: "refable fixture",
      balanceUsd: "0",
    })
  })

  it("rejects a payload without a positive numeric id", () => {
    expect(() =>
      parseRefableIdentity({ code: 1, data: { username: "x" } }),
    ).toThrow(ApiError)
  })

  it("verifies the saved identity and refuses a mismatched account", async () => {
    await expect(
      fetchRefableIdentity(accountRequest("token")),
    ).resolves.toMatchObject({ id: 424242 })
    const mismatched = {
      ...accountRequest("token"),
      auth: { ...accountRequest("token").auth, userId: "1" },
    }
    await expect(fetchRefableIdentity(mismatched)).rejects.toThrow(ApiError)
  })

  it("normalizes the live identity into the onboarding contract", async () => {
    await expect(
      fetchRefableUserInfo(accountRequest("token")),
    ).resolves.toEqual({
      id: "424242",
      username: "refable fixture",
      access_token: null,
    })
  })
})

describe("Refable access token acquisition", () => {
  it.each([null, {}, { access_token: 9 }, { access_token: " " }])(
    "does not retry or read identity when refresh returns malformed data %j",
    async (data) => {
      const mint = vi.fn(() => HttpResponse.json(envelope(data)))
      const read = vi.fn(() => HttpResponse.json(identityBody))
      server.use(
        http.post(`${origin}/api/auth/refresh`, mint),
        http.get(`${origin}/api/auth/me`, read),
      )
      await expect(
        fetchRefableIdentity(accountRequest()),
      ).rejects.toMatchObject({
        code: API_ERROR_CODES.JSON_PARSE_ERROR,
      })
      expect(mint).toHaveBeenCalledTimes(1)
      expect(read).not.toHaveBeenCalled()
    },
  )

  it.each([
    { auth: { cookie: "tg_refable_refresh=copied" } },
    { cookieAuthSessionCookie: "tg_refable_refresh=copied" },
    { cookieSession: { origin, cookieHeader: "tg_refable_refresh=copied" } },
    { requestHeaders: { Cookie: "tg_refable_refresh=copied" } },
  ])(
    "refuses copied Cookie overrides before consuming a rotating token: %j",
    async (override) => {
      let refreshCalls = 0
      server.use(
        http.post(`${origin}/api/auth/refresh`, () => {
          refreshCalls += 1
          return HttpResponse.json(envelope({ access_token: "fresh" }))
        }),
      )
      const request = accountRequest()
      await expect(
        fetchRefableIdentity({
          ...request,
          ...override,
          auth: {
            ...request.auth,
            ...("auth" in override ? override.auth : {}),
          },
        }),
      ).rejects.toMatchObject({ code: "FEATURE_UNSUPPORTED" })
      expect(refreshCalls).toBe(0)
    },
  )
  it("reuses the supplied access token without rotating the browser cookie", async () => {
    let refreshCalls = 0
    server.use(
      http.post(`${origin}/api/auth/refresh`, () => {
        refreshCalls += 1
        return HttpResponse.json(
          envelope({ access_token: "fresh", refresh_token: "next" }),
        )
      }),
    )
    await fetchRefableIdentity(accountRequest("bearer-from-session"))
    expect(refreshCalls).toBe(0)
  })

  it("mints an access token from the ambient console cookie when none is supplied", async () => {
    const bodies: Array<Record<string, unknown>> = []
    server.use(
      http.post(`${origin}/api/auth/refresh`, async ({ request }) => {
        bodies.push((await request.json()) as Record<string, unknown>)
        return HttpResponse.json(
          envelope({ access_token: "minted-access", refresh_token: "rotated" }),
        )
      }),
      http.get(`${origin}/api/auth/me`, ({ request }) =>
        HttpResponse.json(
          request.headers.get("authorization") === "Bearer minted-access"
            ? identityBody
            : { code: 0, message: "Token 无效", data: null },
        ),
      ),
    )
    await expect(fetchRefableIdentity(accountRequest())).resolves.toMatchObject(
      {
        id: 424242,
      },
    )
    // The refresh body stays empty so the request relies on the HttpOnly
    // cookie; the extension must never post a rotated token of its own.
    expect(bodies).toEqual([{}])
  })

  it("shares one refresh across concurrent operations on the same account", async () => {
    let refreshCalls = 0
    server.use(
      http.post(`${origin}/api/auth/refresh`, async () => {
        refreshCalls += 1
        await new Promise((resolve) => setTimeout(resolve, 5))
        return HttpResponse.json(
          envelope({ access_token: "shared-access", refresh_token: "rotated" }),
        )
      }),
      http.get(`${origin}/api/auth/me`, ({ request }) =>
        HttpResponse.json(
          request.headers.get("authorization") === "Bearer shared-access"
            ? identityBody
            : { code: 0, message: "Token 无效", data: null },
        ),
      ),
    )
    const results = await Promise.all([
      fetchRefableIdentity(accountRequest()),
      fetchRefableIdentity(accountRequest()),
      fetchRefableIdentity(accountRequest()),
    ])
    expect(results).toHaveLength(3)
    expect(refreshCalls).toBe(1)
  })

  it("cancels one caller without interrupting another caller's shared refresh", async () => {
    const cancellation = new AbortController()
    const started = createDeferred<void>()
    const release = createDeferred<void>()
    const mint = vi.fn(async () => {
      started.resolve()
      await release.promise
      return HttpResponse.json(envelope({ access_token: "session" }))
    })
    server.use(http.post(`${origin}/api/auth/refresh`, mint))
    const first = fetchRefableIdentity({
      ...accountRequest(),
      abortSignal: cancellation.signal,
    })
    await started.promise
    const second = fetchRefableIdentity(accountRequest())
    const results = Promise.allSettled([first, second])
    cancellation.abort()
    release.resolve()
    expect(await results).toMatchObject([
      { status: "rejected", reason: { name: "AbortError" } },
      { status: "fulfilled", value: { id: 424242 } },
    ])
    expect(mint).toHaveBeenCalledTimes(1)
  })

  it("does not retry when an unattributed 401 resembles a Refable rotation conflict", async () => {
    const mint = vi.fn(() =>
      HttpResponse.json(
        { message: "Proxy request already used" },
        { status: 401 },
      ),
    )
    server.use(http.post(`${origin}/api/auth/refresh`, mint))
    await expect(fetchRefableIdentity(accountRequest())).rejects.toMatchObject({
      statusCode: 401,
      unattributedMessage: true,
    })
    expect(mint).toHaveBeenCalledTimes(1)
  })

  it("coalesces one browser-cookie refresh across saved identities and validates each identity separately", async () => {
    const mint = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
      return HttpResponse.json(envelope({ access_token: "ambient-session" }))
    })
    server.use(http.post(`${origin}/api/auth/refresh`, mint))
    const saved = accountRequest()
    const otherSaved = { ...saved, auth: { ...saved.auth, userId: "123" } }
    const [first, second] = await Promise.allSettled([
      fetchRefableIdentity(saved),
      fetchRefableIdentity(otherSaved),
    ])
    expect(first).toMatchObject({ status: "fulfilled", value: { id: 424242 } })
    expect(second).toMatchObject({
      status: "rejected",
      reason: { code: API_ERROR_CODES.ACCOUNT_IDENTITY_MISMATCH },
    })
    expect(mint).toHaveBeenCalledTimes(1)
  })

  it("reports an expired console session instead of silently retrying", async () => {
    server.use(
      http.post(`${origin}/api/auth/refresh`, () =>
        HttpResponse.json(
          {
            code: 0,
            message: "Refresh token 已被使用或失效",
            data: null,
            error_key: "auth.sessionInvalid",
          },
          { status: 401 },
        ),
      ),
    )
    await expect(fetchRefableIdentity(accountRequest())).rejects.toThrow(
      /已被使用或失效/,
    )
  })
})

describe("Refable account data", () => {
  beforeEach(() => {
    // Fake Date alone so request scheduling and MSW still use real timers.
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date(2026, 0, 15, 12))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("keeps the balance but discards a summary that arrives after local midnight", async () => {
    vi.setSystemTime(new Date(2026, 10, 29, 23, 59, 59))
    server.use(
      http.get(`${origin}/api/usage/logs`, () => {
        vi.setSystemTime(new Date(2026, 10, 30, 0, 0, 1))
        return HttpResponse.json(usageLogsSummary)
      }),
    )
    const result = await fetchAccountData(accountRequest("token"))
    expect(result.balance?.positions).toHaveLength(1)
    expect(result.settledConsumption).toBeUndefined()
    expect(result).toMatchObject({
      today_quota_consumption: 0,
      today_requests_count: 0,
      today_prompt_tokens: 0,
      today_completion_tokens: 0,
      todayStatsAvailability: {
        consumption: { status: "unavailable", reason: "wrong_period" },
        requests: { status: "unavailable", reason: "wrong_period" },
        tokens: { status: "unavailable", reason: "wrong_period" },
      },
    })
  })

  it("discards a summary when the provider's fixed offset does not start at local midnight", async () => {
    const midnight = new Date(2026, 0, 15)
    const offset = vi
      .spyOn(Date.prototype, "getTimezoneOffset")
      .mockReturnValue(midnight.getTimezoneOffset() - 60)
    try {
      const result = await fetchAccountData(accountRequest("token"))
      expect(result.settledConsumption).toBeUndefined()
      expect(result.todayStatsAvailability?.consumption).toEqual({
        status: "unavailable",
        reason: "wrong_period",
      })
    } finally {
      offset.mockRestore()
    }
  })

  it.each([
    null,
    { summary: null },
    { summary: { ...usageLogsSummary.data.summary, cost: -1 } },
    { summary: { ...usageLogsSummary.data.summary, requests: -1 } },
    { summary: { ...usageLogsSummary.data.summary, input_tokens: "unknown" } },
    { summary: { ...usageLogsSummary.data.summary, output_tokens: -1 } },
  ])(
    "preserves the balance when today's usage is malformed: %j",
    async (data) => {
      server.use(
        http.get(`${origin}/api/usage/logs`, () =>
          HttpResponse.json(envelope(data)),
        ),
      )
      const result = await fetchAccountData(accountRequest("token"))
      expect(result.todayStatsAvailability).toMatchObject({
        consumption: { status: "unavailable", reason: "invalid_payload" },
        requests: { status: "unavailable" },
        tokens: { status: "unavailable" },
      })
      expect(result.settledConsumption).toBeUndefined()
    },
  )

  it.each([401, 403])(
    "surfaces a console refusal (%i) instead of reporting a healthy refresh",
    async (status) => {
      server.use(
        http.get(`${origin}/api/usage/logs`, () =>
          HttpResponse.json(
            { code: 0, message: "Session or feature unavailable", data: null },
            { status },
          ),
        ),
      )
      await expect(
        refableCapabilities.account?.refresh?.refreshAccount(
          accountRequest("token"),
        ),
      ).resolves.toMatchObject({
        success: false,
      })
    },
  )

  it("reads native consumption when Intl rejects numeric timezone identifiers", async () => {
    const DateTimeFormat = Intl.DateTimeFormat
    const formatter = vi
      .spyOn(Intl, "DateTimeFormat")
      .mockImplementation(function (locales, options) {
        if (
          options?.timeZone?.startsWith("+") ||
          options?.timeZone?.startsWith("-")
        )
          throw new RangeError("Unsupported numeric timezone")
        return new DateTimeFormat(locales, options)
      })
    try {
      const data = await fetchAccountData(accountRequest("token"))
      expect(data.settledConsumption?.[0]?.window.timeZone).toBe(
        new DateTimeFormat().resolvedOptions().timeZone,
      )
    } finally {
      formatter.mockRestore()
    }
  })

  it("reports the stored USD balance and today's usage window", async () => {
    server.use(
      http.get(`${origin}/api/auth/me`, () =>
        HttpResponse.json({
          ...identityBody,
          data: { ...identityBody.data, balance: "12.34567890123456789" },
        }),
      ),
    )
    const data = await fetchAccountData(accountRequest("token"))
    expect(data.quota).toBeUndefined()
    expect(data.balance?.positions).toEqual([
      expect.objectContaining({
        asset: { kind: "currency", code: "USD" },
        amount: expect.objectContaining({
          status: "known",
          value: "12.34567890123456789",
          source: expect.objectContaining({
            adapter: "refable",
            operation: "/api/auth/me",
            kind: "reported",
          }),
        }),
      }),
    ])
    expect(data.today_quota_consumption).toBeCloseTo(1.25 * QUOTA_PER_USD)
    expect(data.today_requests_count).toBe(7)
    expect(data.today_prompt_tokens).toBe(700)
    expect(data.today_completion_tokens).toBe(534)
    expect(data.todayStatsAvailability).toEqual({
      consumption: { status: "complete" },
      requests: { status: "complete" },
      tokens: { status: "complete" },
      income: { status: "unavailable", reason: "unsupported" },
    })
  })

  it("skips the usage window when today cashflow is excluded", async () => {
    let logCalls = 0
    server.use(
      http.get(`${origin}/api/usage/logs`, () => {
        logCalls += 1
        return HttpResponse.json(usageLogsSummary)
      }),
    )
    const data = await fetchAccountData({
      ...accountRequest("token"),
      includeTodayCashflow: false,
    } as ApiServiceAccountRequest)
    expect(logCalls).toBe(0)
    expect(data.settledConsumption).toBeUndefined()
    expect(data.todayStatsAvailability?.consumption).toEqual({
      status: "unavailable",
      reason: "not_collected",
    })
  })

  it("keeps a failed usage window unknown rather than reporting zero", async () => {
    server.use(
      http.get(`${origin}/api/usage/logs`, () =>
        HttpResponse.html("<html>blocked</html>", { status: 403 }),
      ),
    )
    const data = await fetchAccountData(accountRequest("token"))
    // A Cloudflare HTML block is a transport failure, not malformed console
    // JSON; either way the window stays unknown instead of silently zero.
    expect(data.todayStatsAvailability?.consumption).toEqual({
      status: "unavailable",
      reason: "request_failed",
    })
    expect(data.today_requests_count).toBe(0)
    expect(data.settledConsumption).toBeUndefined()
  })

  it("retains native charged USD with the requested day's scope", async () => {
    const data = await fetchAccountData(accountRequest("token"))
    expect(data.settledConsumption).toEqual([
      expect.objectContaining({
        asset: { kind: "currency", code: "USD" },
        scope: expect.objectContaining({
          authority: origin,
          walletId: "424242",
        }),
        amount: expect.objectContaining({
          status: "known",
          value: "1.25",
          source: expect.objectContaining({
            adapter: "refable",
            operation: "/api/usage/logs",
            kind: "reported",
          }),
        }),
        settlement: "settled",
        coverage: "complete",
        cumulative: true,
        window: expect.objectContaining({
          start: expect.any(Number),
          end: expect.any(Number),
          timeZone: expect.any(String),
        }),
      }),
    ])
  })
})

describe("Refable native keys", () => {
  it.each([null, { ...keyRow, raw_key: 123 }, { ...keyRow, raw_key: " " }])(
    "does not report a created secret when the accepted response is unusable",
    async (data) => {
      const create = vi.fn(() =>
        HttpResponse.json(envelope(data), { status: 201 }),
      )
      server.use(http.post(`${origin}/api/keys`, create))
      await expect(
        createRefableKey(accountRequest("token"), {
          name: "fixture",
          groupId: 43,
          quotaLimitUsd: null,
          modelIds: [],
          rpmLimit: 0,
          concurrencyLimit: 0,
          ipWhitelist: [],
          expiresAt: null,
        }),
      ).rejects.toMatchObject({ code: API_ERROR_CODES.JSON_PARSE_ERROR })
      expect(create).toHaveBeenCalledTimes(1)
    },
  )

  it.each([
    [
      "rename",
      (request: ApiServiceAccountRequest) =>
        updateRefableKey(request, 5911, { name: "fixture" }),
    ],
    [
      "disable",
      (request: ApiServiceAccountRequest) =>
        setRefableKeyStatus(request, 5911, REFABLE_KEY_STATUSES.Disabled),
    ],
  ] as const)(
    "rejects an unusable accepted response after %s without a second write",
    async (_action, send) => {
      const write = vi.fn(() => HttpResponse.json(envelope(null)))
      server.use(http.put(`${origin}/api/keys/5911`, write))
      await expect(send(accountRequest("token"))).rejects.toMatchObject({
        code: API_ERROR_CODES.JSON_PARSE_ERROR,
      })
      expect(write).toHaveBeenCalledTimes(1)
    },
  )

  it.each([
    ["missing list", { total: 0 }],
    ["non-array data", null],
    ["non-object row", { total: 1, list: [null] }],
  ])("rejects native key inventory containing %s", async (_kind, data) => {
    server.use(
      http.get(`${origin}/api/keys`, () => HttpResponse.json(envelope(data))),
    )
    await expect(
      fetchRefableKeys(accountRequest("token")),
    ).rejects.toMatchObject({ code: API_ERROR_CODES.JSON_PARSE_ERROR })
  })

  it.each([
    { id: "1" },
    { id: 0 },
    { name: null },
    { key_prefix: null },
    { status: 0 },
    { quota_limit: "invalid" },
    { used_amount: null },
    { models: [42] },
    { group_id: -1 },
    { rpm_limit: 0.5 },
    { concurrency_limit: -1 },
    { ip_whitelist: "192.0.2.1" },
    { expires_at: 42 },
    { last_used_at: 42 },
    { created_at: null },
  ])("rejects a malformed native key row %j", async (changes) => {
    server.use(
      http.get(`${origin}/api/keys`, () =>
        HttpResponse.json(
          envelope({ total: 1, list: [{ ...keyRow, ...changes }] }),
        ),
      ),
    )
    await expect(
      fetchRefableKeys(accountRequest("token")),
    ).rejects.toMatchObject({ code: API_ERROR_CODES.JSON_PARSE_ERROR })
  })

  it.each([
    null,
    { models: null, groups: [] },
    { models: [], groups: null },
    { models: [null], groups: [] },
    { models: [{ name: "" }], groups: [] },
    { models: [{ name: 42 }], groups: [] },
    { models: [], groups: [null] },
    { models: [], groups: [{ id: "1", name: "Group" }] },
    { models: [], groups: [{ id: 0, name: "Group" }] },
    { models: [], groups: [{ id: 1, name: "" }] },
    { models: [], groups: [{ id: 1, name: null }] },
    { models: [], groups: [], models_by_group: { 1: null } },
    { models: [], groups: [], models_by_group: { 1: [42] } },
  ])("rejects malformed key-editor options %j", async (data) => {
    server.use(
      http.get(`${origin}/api/keys/options`, () =>
        HttpResponse.json(envelope(data)),
      ),
    )
    await expect(
      fetchRefableKeyOptions(accountRequest("token")),
    ).rejects.toMatchObject({ code: API_ERROR_CODES.JSON_PARSE_ERROR })
  })

  it.each(["repeated page", "changed total", "premature empty page"])(
    "refuses incomplete inventory when the server returns a %s",
    async (scenario) => {
      let reads = 0
      server.use(
        http.get(`${origin}/api/keys`, () => {
          reads += 1
          return HttpResponse.json(
            envelope({
              list:
                reads > 1 && scenario === "premature empty page"
                  ? []
                  : [
                      {
                        ...keyRow,
                        id: scenario === "repeated page" ? 1 : reads,
                      },
                    ],
              total: reads > 1 && scenario === "changed total" ? 3 : 2,
              page: reads,
              size: 50,
            }),
          )
        }),
      )
      await expect(fetchRefableKeys(accountRequest("token"))).rejects.toThrow(
        "Invalid Refable response",
      )
      expect(reads).toBe(2)
    },
  )

  it("lists and resolves keys beyond the first upstream page", async () => {
    const rows = Array.from({ length: 51 }, (_, index) => ({
      ...keyRow,
      id: index + 1,
    }))
    const requestedPages: number[] = []
    server.use(
      http.get(`${origin}/api/keys`, ({ request }) => {
        const page = Number(new URL(request.url).searchParams.get("page") ?? 1)
        requestedPages.push(page)
        return HttpResponse.json(
          envelope({
            list: rows.slice((page - 1) * 50, page * 50),
            total: 51,
            page,
            size: 50,
          }),
        )
      }),
    )
    const session = await refableKeyResources.open({
      account: { id: "refable-account", siteType: SITE_TYPES.REFABLE },
      request: { ...accountRequest("token"), accountId: "refable-account" },
    })
    const collection = await session.openCollection("account")
    const page = await collection.list()
    expect(page.total).toBe(51)
    expect(page.items).toHaveLength(51)
    expect(requestedPages).toEqual([1, 2])
    await expect(
      collection.get({
        accountId: "refable-account",
        siteType: SITE_TYPES.REFABLE,
        scopeKey: "account",
        resourceId: "51",
      }),
    ).resolves.toMatchObject({ ref: { resourceId: "51" } })
  })
  it.each(["0.3", null])(
    "preserves the native USD budget for cap %s",
    async (limit) => {
      server.use(
        http.get(`${origin}/api/keys`, () =>
          HttpResponse.json(
            envelope({
              list: [{ ...keyRow, quota_limit: limit, used_amount: "0.1" }],
              total: 1,
              page: 1,
              size: 50,
            }),
          ),
        ),
      )
      const session = await refableKeyResources.open({
        account: { id: "refable-account", siteType: SITE_TYPES.REFABLE },
        request: { ...accountRequest("token"), accountId: "refable-account" },
      })
      const collection = await session.openCollection("account")
      const item = (await collection.list()).items[0]!
      const expectedBudget = expect.objectContaining({
        fieldId: "quota",
        kind: "budget-constraint",
        budget: expect.objectContaining({
          asset: { kind: "currency", code: "USD" },
          limitState: limit === null ? "unlimited" : "finite",
          limit: expect.objectContaining(
            limit === null
              ? { status: "unknown" }
              : { status: "known", value: "0.3" },
          ),
          used: expect.objectContaining({ status: "known", value: "0.1" }),
          remaining: expect.objectContaining(
            limit === null
              ? { status: "unknown" }
              : {
                  status: "known",
                  value: "0.2",
                  source: expect.objectContaining({ kind: "derived" }),
                },
          ),
          scope: expect.objectContaining({
            authority: origin,
            keys: { kind: "restricted", ids: ["5911"] },
            groups: { kind: "restricted", ids: ["43"] },
            models: { kind: "all" },
          }),
          window: { kind: "lifetime" },
        }),
      })
      expect(item.displayFacts).toContainEqual(expectedBudget)
      const detail = await collection.get(item.ref)
      expect(detail.displayFacts).toContainEqual(expectedBudget)
    },
  )

  it("reads the masked inventory and reports the one-time secret availability", async () => {
    server.use(
      http.get(`${origin}/api/keys`, () =>
        HttpResponse.json(
          envelope({ list: [keyRow], total: 1, page: 1, size: 50 }),
        ),
      ),
    )
    const keys = await fetchRefableKeys(accountRequest("token"))
    expect(keys).toHaveLength(1)
    expect(keys[0]).toMatchObject({
      id: 5911,
      name: "refable-fixture-key",
      maskedKey: "sk-FIXTR",
      status: REFABLE_KEY_STATUSES.Active,
      /** No list/detail route carries plaintext; the secret is create-only. */
      secret: null,
      quotaLimitUsd: null,
      usedAmountUsd: 0,
      groupId: 43,
      groupName: "Fixture group",
      groupBillingMode: REFABLE_GROUP_BILLING_MODES.PerRequest,
    })
  })

  it("reads the group and model options the console offers", async () => {
    server.use(
      http.get(`${origin}/api/keys/options`, () =>
        HttpResponse.json(
          envelope({
            models: [
              {
                name: "claude-opus-5-5",
                display_name: "Claude Opus 5.5",
                provider_type: "openai",
              },
            ],
            groups: [
              {
                id: 43,
                name: "Fixture group",
                description: "fixture",
                rate_multiplier: 1,
                billing_mode: REFABLE_GROUP_BILLING_MODES.PerRequest,
                sort: 43,
              },
            ],
            models_by_group: { "43": ["claude-opus-5-5"] },
          }),
        ),
      ),
    )
    const options = await fetchRefableKeyOptions(accountRequest("token"))
    expect(options.groups).toEqual([
      {
        id: 43,
        name: "Fixture group",
        description: "fixture",
        rateMultiplier: 1,
        billingMode: REFABLE_GROUP_BILLING_MODES.PerRequest,
      },
    ])
    expect(options.models).toEqual([
      {
        name: "claude-opus-5-5",
        displayName: "Claude Opus 5.5",
        providerType: "openai",
      },
    ])
    expect(options.modelsByGroup).toEqual({ "43": ["claude-opus-5-5"] })
  })

  it("creates a key and reads the one-time secret from the response only", async () => {
    let sent: Record<string, unknown> | null = null
    server.use(
      http.post(`${origin}/api/keys`, async ({ request }) => {
        sent = (await request.json()) as Record<string, unknown>
        return HttpResponse.json(
          {
            code: 1,
            message: "创建成功（请立即保存，此后无法再次查看）",
            data: { ...keyRow, raw_key: "sk-FIXTRTHEONETIMESECRET" },
          },
          { status: 201 },
        )
      }),
    )
    const created = await createRefableKey(accountRequest("token"), {
      name: "refable-fixture-key",
      groupId: 43,
      modelIds: [],
      quotaLimitUsd: null,
      rpmLimit: 0,
      concurrencyLimit: 0,
      ipWhitelist: [],
      expiresAt: null,
    })
    expect(created.secret).toBe("sk-FIXTRTHEONETIMESECRET")
    expect(created.item.id).toBe(5911)
    expect(sent).toMatchObject({
      name: "refable-fixture-key",
      group_id: 43,
      models: [],
      quota_limit: null,
      rpm_limit: 0,
      concurrency_limit: 0,
      expires_at: null,
    })
  })

  it("sends only the changed fields on update and reads the accepted record back", async () => {
    let putBody: Record<string, unknown> | null = null
    const reads: number[] = []
    server.use(
      http.put(`${origin}/api/keys/5911`, async ({ request }) => {
        putBody = (await request.json()) as Record<string, unknown>
        return HttpResponse.json(envelope({ ...keyRow, name: "renamed" }))
      }),
      http.get(`${origin}/api/keys`, () => {
        reads.push(1)
        return HttpResponse.json(
          envelope({ list: [keyRow], total: 1, page: 1, size: 50 }),
        )
      }),
    )
    await updateRefableKey(accountRequest("token"), 5911, { name: "renamed" })
    // The console treats PUT as a partial update; untouched fields are omitted
    // so an unrelated remote edit survives.
    expect(Object.keys(putBody ?? {})).toEqual(["name"])
    expect(reads).toHaveLength(0)
  })

  it("toggles the lifecycle with the console's own status value", async () => {
    let putBody: Record<string, unknown> | null = null
    server.use(
      http.put(`${origin}/api/keys/5911`, async ({ request }) => {
        putBody = (await request.json()) as Record<string, unknown>
        return HttpResponse.json(envelope({ ...keyRow, status: 2 }))
      }),
    )
    await setRefableKeyStatus(
      accountRequest("token"),
      5911,
      REFABLE_KEY_STATUSES.Disabled,
    )
    expect(putBody).toEqual({ status: 2 })
  })

  it("deletes a key and treats an already-removed record as gone", async () => {
    server.use(
      http.delete(`${origin}/api/keys/5911`, () =>
        HttpResponse.json(
          { code: 1, message: "删除成功", result_key: "deleted" },
          { status: 200 },
        ),
      ),
    )
    await expect(
      deleteRefableKey(accountRequest("token"), 5911),
    ).resolves.toBeUndefined()
    server.use(
      http.delete(`${origin}/api/keys/5911`, () =>
        HttpResponse.json(
          { code: 0, message: "Key does not exist", error_key: "key.notFound" },
          { status: 404 },
        ),
      ),
    )
    await expect(
      deleteRefableKey(accountRequest("token"), 5911),
    ).resolves.toBeUndefined()
  })

  it("rejects an invalid key locator before making a request", async () => {
    await expect(
      deleteRefableKey(accountRequest("token"), "0"),
    ).rejects.toMatchObject({
      code: API_ERROR_CODES.JSON_PARSE_ERROR,
    })
  })

  it("does not treat an unrelated 404 as confirmed deletion", async () => {
    server.use(
      http.delete(`${origin}/api/keys/5911`, () =>
        HttpResponse.json(
          { code: 0, message: "Not found", error_key: "route.notFound" },
          { status: 404 },
        ),
      ),
    )
    await expect(
      deleteRefableKey(accountRequest("token"), 5911),
    ).rejects.toMatchObject({
      statusCode: 404,
      upstreamCode: "route.notFound",
    })
  })

  it("surfaces a server failure on delete instead of claiming success", async () => {
    server.use(
      http.delete(`${origin}/api/keys/5911`, () =>
        HttpResponse.json(
          { code: 0, message: "Internal server error", data: null },
          { status: 500 },
        ),
      ),
    )
    await expect(
      deleteRefableKey(accountRequest("token"), 5911),
    ).rejects.toThrow(ApiError)
  })
})

describe("Refable models and simple features", () => {
  it.each([null, { list: null }, { list: [null] }])(
    "rejects a malformed model catalog %j",
    async (data) => {
      server.use(
        http.get(`${origin}/api/models/available`, () =>
          HttpResponse.json(envelope(data)),
        ),
      )
      await expect(
        fetchRefableAvailableModels(accountRequest("token")),
      ).rejects.toMatchObject({ code: API_ERROR_CODES.JSON_PARSE_ERROR })
    },
  )

  it.each([
    [null, undefined],
    [{}, false],
    [{ enabled: false }, false],
    [
      {
        enabled: true,
        checked_in_today: true,
        streak: 3,
        today_reward: "0.01",
      },
      true,
    ],
  ])(
    "reads check-in support from a console status payload %j",
    async (data, expected) => {
      server.use(
        http.get(`${origin}/api/checkin/status`, ({ request }) => {
          expect(request.headers.get("authorization")).toBeNull()
          return HttpResponse.json(envelope(data))
        }),
      )
      const support = refableAccountBootstrap.fetchCheckInSupport(
        accountRequest(),
        {},
      )
      if (expected === undefined) {
        await expect(support).rejects.toMatchObject({
          code: API_ERROR_CODES.JSON_PARSE_ERROR,
        })
      } else {
        await expect(support).resolves.toBe(expected)
      }
    },
  )

  it("rejects a persisted bearer for Refable's browser-cookie account", async () => {
    await expect(
      refableAccountBootstrap.getOrCreateAccessToken(accountRequest()),
    ).rejects.toMatchObject({
      code: API_ERROR_CODES.FEATURE_UNSUPPORTED,
    })
    await expect(
      refableAccountBootstrap.resolveRoutePath(
        { baseUrl: origin, siteType: SITE_TYPES.REFABLE },
        "login",
      ),
    ).resolves.toBe("/signin")
  })

  it.each([
    null,
    { code: null },
    { code: " " },
    { code: "invite", invite_url: null },
    { code: "invite", invite_url: " " },
  ])("rejects an unusable share URL payload %j", async (data) => {
    server.use(
      http.get(`${origin}/api/invite`, () => HttpResponse.json(envelope(data))),
    )
    await expect(
      fetchRefableInvite(accountRequest("token")),
    ).rejects.toMatchObject({ code: API_ERROR_CODES.JSON_PARSE_ERROR })
  })

  it("copies the console's canonical share link when registration statistics are absent", async () => {
    const inviteUrl = "https://refable.ai/signup?ref=FIXTURE"
    server.use(
      http.get(`${origin}/api/invite`, () =>
        HttpResponse.json(
          envelope({
            code: " FIXTURE ",
            invite_url: ` ${inviteUrl} `,
          }),
        ),
      ),
    )
    const request = accountRequest("token")
    await expect(
      refableCapabilities.account?.inviteLink?.fetchInviteLink({ request }),
    ).resolves.toBe(inviteUrl)
    await expect(fetchRefableInvite(request)).resolves.toMatchObject({
      registered: 0,
    })
  })

  it.each([null, { list: null }])(
    "rejects a malformed notice collection %j",
    async (data) => {
      server.use(
        http.get(`${origin}/api/notices`, () =>
          HttpResponse.json(envelope(data)),
        ),
      )
      await expect(
        fetchRefableAnnouncements(accountRequest("token")),
      ).rejects.toMatchObject({ code: API_ERROR_CODES.JSON_PARSE_ERROR })
    },
  )

  it("omits unusable notices and retains valid titles without fabricating dates", async () => {
    server.use(
      http.get(`${origin}/api/notices`, () =>
        HttpResponse.json(
          envelope({
            list: [
              null,
              { id: "one", title: "Wrong id" },
              { id: 1.5, title: "Fractional id" },
              { id: 1, title: 1 },
              { id: 1, title: " " },
              { id: 2, title: " Valid ", created_at: "invalid" },
              {
                id: 3,
                title: "Scheduled",
                starts_at: "2026-11-29T08:00:00.000Z",
                created_at: "2026-11-28T08:00:00.000Z",
              },
              { id: 4, title: "Undated", starts_at: " " },
            ],
          }),
        ),
      ),
    )
    await expect(
      refableCapabilities.site?.announcements?.fetch(accountRequest("token")),
    ).resolves.toEqual([
      { id: "2", title: "Valid", content: "" },
      {
        id: "3",
        title: "Scheduled",
        content: "",
        createdAt: Date.parse("2026-11-29T08:00:00.000Z"),
      },
      { id: "4", title: "Undated", content: "" },
    ])
  })

  it.each([0.25, "0.25000000000000001", undefined])(
    "retains original USD charge %s in usage history",
    async (charge) => {
      server.use(
        http.get(`${origin}/api/usage/logs`, () =>
          HttpResponse.json(
            envelope({
              list: [
                {
                  id: 41,
                  created_at: "2026-10-28T12:00:00Z",
                  model: "fixture-model",
                  user_cost: charge,
                },
              ],
              total: 1,
              summary: { requests: 1, cost: 0.25 },
            }),
          ),
        ),
      )
      const page = await refableUsageHistory.fetchPage(
        accountRequest("token"),
        {
          page: 1,
          pageSize: 20,
          startTimestamp: 0,
          endTimestamp: 2000000000,
        },
      )
      expect(page.items[0]?.consumption).toMatchObject({
        asset: { kind: "currency", code: "USD" },
        amount:
          charge === undefined
            ? { status: "unavailable" }
            : {
                status: "known",
                value: String(charge),
                source: { adapter: "refable", kind: "reported" },
              },
        scope: { authority: origin },
        settlement: "settled",
        coverage: "partial",
        window: {
          start: Date.parse("2026-10-28T12:00:00Z"),
          end: Date.parse("2026-10-28T12:00:00Z") + 1,
          timeZone: "UTC",
        },
      })
    },
  )

  it("reads the account-visible model catalogue with per-million token prices", async () => {
    server.use(
      http.get(`${origin}/api/models/available`, () =>
        HttpResponse.json(
          envelope({
            list: [
              {
                name: "claude-opus-5-5",
                display_name: "Claude Opus 5.5",
                provider_type: "anthropic",
                description: null,
                knowledge_cutoff: "2026-09",
                release_date: "2026-09",
                context_length: 1000000,
                max_output: 127998,
                is_vision: true,
                is_function_call: true,
                is_image_generation: false,
                is_video_generation: false,
                input_price: 4,
                output_price: 20,
                cache_price: 0.2,
                cache_write_price: 8,
                per_request_price: null,
              },
            ],
            count: 1,
            updated_at: "2026-10-28T13:07:10.355Z",
          }),
        ),
      ),
    )
    const models = await fetchRefableAvailableModels(accountRequest("token"))
    expect(models).toHaveLength(1)
    expect(models[0]).toMatchObject({
      name: "claude-opus-5-5",
      displayName: "Claude Opus 5.5",
      providerType: "anthropic",
      contextLength: 1000000,
      maxOutput: 127998,
      isVision: true,
      isFunctionCall: true,
      inputPriceUsdPerMillion: 4,
      outputPriceUsdPerMillion: 20,
      cacheReadPriceUsdPerMillion: 0.2,
      cacheWritePriceUsdPerMillion: 8,
      perRequestPriceUsd: null,
    })
  })

  it("reads the referral code and its canonical invite URL", async () => {
    server.use(
      http.get(`${origin}/api/invite`, () =>
        HttpResponse.json(
          envelope({
            code: "F17ECA5E",
            invite_url: "https://refable.ai/signup?ref=F17ECA5E",
            stats: { registered: 0, rewarded: 0, total_reward: 0 },
          }),
        ),
      ),
    )
    await expect(fetchRefableInvite(accountRequest("token"))).resolves.toEqual({
      code: "F17ECA5E",
      inviteUrl: "https://refable.ai/signup?ref=F17ECA5E",
      registered: 0,
    })
  })

  it("reads site-wide notices with their priority and publication time", async () => {
    server.use(
      http.get(`${origin}/api/notices`, () =>
        HttpResponse.json(
          envelope({
            list: [
              {
                id: 16,
                title: "系统公告",
                content: "fixture content",
                priority: 1,
                scope: "global",
                starts_at: null,
                created_at: "2026-10-14T01:57:36.000Z",
              },
            ],
            total: 1,
            page: 1,
            size: 20,
          }),
        ),
      ),
    )
    await expect(
      fetchRefableAnnouncements(accountRequest("token")),
    ).resolves.toEqual([
      {
        id: "16",
        title: "系统公告",
        content: "fixture content",
        createdAt: Date.parse("2026-10-14T01:57:36.000Z"),
      },
    ])
  })
})

describe("Refable site registration", () => {
  it("registers one account-only Cookie site type", async () => {
    const { getAccountSiteDefinition } =
      await import("~/services/accountSiteDefinitions/registry")
    const definition = getAccountSiteDefinition(SITE_TYPES.REFABLE)
    expect(definition).toBeDefined()
    expect(definition?.scopes).toEqual(["account"])
    expect(definition?.onboarding?.detection?.hostnames).toEqual(["refable.ai"])
    expect(definition?.productProfile?.auth).toMatchObject({
      usesBrowserCookieSession: true,
      defaultAuthType: AuthTypeEnum.Cookie,
    })
  })

  it("keeps the refresh Cookie on the console origin and never offers a paste path", () => {
    expect(REFABLE_REFRESH_COOKIE_NAME).toBe("tg_refable_refresh")
  })
})

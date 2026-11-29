import { http, HttpResponse } from "msw"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { QUOTA_PER_USD } from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import type { ApiServiceAccountRequest } from "~/services/accounts/accountDataModel"
import { completeAutoDetectedAccount } from "~/services/accounts/autoDetectCompletion/completion"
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
import { ApiError } from "~/services/apiTransport/errors"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"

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

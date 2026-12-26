import { http, HttpResponse } from "msw"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { validateAccountCookie } from "~/services/accounts/cookieValidation"
import {
  analyzeAutoDetectError,
  AutoDetectErrorType,
} from "~/services/accounts/utils/autoDetectUtils"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { performCheckIn } from "~/services/apiService/xiaoen/checkIn"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { xiaoenProvider } from "~/services/checkin/autoCheckin/providers/xiaoen"
import { loadAccountCatalogSource } from "~/services/modelCatalog/loader"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"
import { installCookieTransport } from "~~/tests/test-utils/cookieTransport"
import {
  buildDisplaySiteData,
  buildSiteAccount,
} from "~~/tests/test-utils/factories"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

import { createCheckInConfig } from "../../apiAdapters/checkInFixtures"

const capabilities = getSiteTypeCapabilities(SITE_TYPES.XIAOEN)
const origin = "https://free.supxh.xin"
const user = {
  id: "sample-account",
  username: "sample",
  quota: 36000,
  permanentQuota: 34000,
  dailyQuota: 2000,
  hasSignedInToday: true,
  isVip: false,
  vipExpiresAt: null,
  apiKey: "sk-test-service-key",
  apiBaseUrl: "https://speed27.toter.me",
  inviteCode: "CODE",
}
const request = {
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  baseUrl: origin,
  auth: { authType: AuthTypeEnum.Cookie, userId: user.id },
}

describe("肖恩 AI console", () => {
  it("keeps two day-crossing identity reads unavailable without sending a sign-in", async () => {
    const startedAt = new Date(2026, 0, 31, 23, 59, 59).getTime()
    const account = buildSiteAccount({
      site_type: SITE_TYPES.XIAOEN,
      site_url: origin,
      authType: AuthTypeEnum.Cookie,
      account_info: { ...buildSiteAccount().account_info, id: user.id },
    })
    let reads = 0
    const mutation = vi.fn(() => HttpResponse.json({ success: true }))
    vi.useFakeTimers()
    vi.setSystemTime(startedAt)
    try {
      server.use(
        http.get(`${origin}/api/auth/me`, () => {
          vi.setSystemTime(startedAt + 2_000 + reads++ * 86_400_000)
          return HttpResponse.json({
            success: true,
            data: { ...user, hasSignedInToday: false },
          })
        }),
        http.post(`${origin}/api/user/signin`, mutation),
      )
      await expect(
        xiaoenProvider.checkIn(account, {
          tempWindowRequestSource: {} as never,
          protectionBypassExecution: {} as never,
        }),
      ).resolves.toMatchObject({
        status: "uncertain",
        reasonCode: "checkin_unconfirmed",
        confirmation: { kind: "unavailable" },
      })
      expect(reads).toBe(2)
      expect(mutation).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it("claims the new day once after discarding a previous-day checked identity", async () => {
    const startedAt = new Date(2026, 0, 31, 23, 59, 59).getTime()
    let reads = 0
    const mutation = vi.fn(() => {
      vi.setSystemTime(startedAt + 2_000 + 86_400_000)
      return HttpResponse.json({ success: true, data: { bonus: 2962 } })
    })
    vi.useFakeTimers()
    vi.setSystemTime(startedAt)
    try {
      server.use(
        http.get(`${origin}/api/auth/me`, () => {
          const checked = reads++ === 0
          if (checked) vi.setSystemTime(startedAt + 2_000)
          return HttpResponse.json({
            success: true,
            data: { ...user, hasSignedInToday: checked },
          })
        }),
        http.post(`${origin}/api/user/signin`, mutation),
      )
      await expect(performCheckIn(request)).resolves.toMatchObject({
        alreadyChecked: false,
        status: "success",
        data: { bonus: 2962 },
      })
      expect(reads).toBe(2)
      expect(mutation).toHaveBeenCalledOnce()
    } finally {
      vi.useRealTimers()
    }
  })

  it("confirms an already-checked read after midnight using a fresh GET and one Cookie capture", async () => {
    const startedAt = new Date(2026, 0, 31, 23, 59, 59).getTime()
    const account = buildSiteAccount({
      site_type: SITE_TYPES.XIAOEN,
      site_url: origin,
      authType: AuthTypeEnum.Cookie,
      account_info: { ...buildSiteAccount().account_info, id: user.id },
    })
    let capturesAtFirstRead = 0
    let reads = 0
    const mutation = vi.fn(() => HttpResponse.json({ success: true }))
    vi.useFakeTimers()
    vi.setSystemTime(startedAt)
    try {
      server.use(
        http.get(`${origin}/api/auth/me`, ({ request }) => {
          expect(request.headers.get("cookie")).toBe(
            "auth_token=browser-account",
          )
          if (reads++ === 0) {
            capturesAtFirstRead = vi.mocked(browser.cookies.getAll).mock.calls
              .length
            vi.setSystemTime(startedAt + 2_000)
          }
          return HttpResponse.json({ success: true, data: user })
        }),
        http.post(`${origin}/api/user/signin`, mutation),
      )
      await expect(
        xiaoenProvider.checkIn(account, {
          tempWindowRequestSource: {} as never,
          protectionBypassExecution: {} as never,
        }),
      ).resolves.toMatchObject({
        status: "already_checked",
        confirmation: {
          kind: "observed",
          accountId: account.id,
          siteUrl: origin,
          userId: user.id,
          observedAt: startedAt + 2_000,
          status: {
            outcome: "known",
            today: "checked",
            evidence: { source: "probe", observedAt: startedAt + 2_000 },
          },
        },
      })
      expect(reads).toBe(2)
      expect(browser.cookies.getAll).toHaveBeenCalledTimes(capturesAtFirstRead)
      expect(mutation).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it("limits the actual account Model List loader to runtime-visible models, retaining missing-price models", async () => {
    server.use(
      http.get("https://speed27.toter.me/v1/models", ({ request: native }) => {
        expect(native.headers.get("authorization")).toBe(
          "Bearer sk-test-service-key",
        )
        return HttpResponse.json({
          data: [
            { id: "visible-model" },
            { id: "unpriced-model" },
            { id: "blank-price-label" },
          ],
        })
      }),
      http.get(`${origin}/api/models/pricing`, () =>
        HttpResponse.json({
          success: true,
          data: {
            models: [
              {
                name: "visible-model",
                priceLabel: "300 额度/1K tokens",
                priceType: "token",
              },
              {
                name: "locked-model",
                priceLabel: "900 额度/次",
                priceType: "call",
              },
              {
                name: "blank-price-label",
                description: "Description only",
                priceLabel: "  ",
                priceType: "call",
              },
            ],
          },
        }),
      ),
    )
    const result = await loadAccountCatalogSource({
      account: buildDisplaySiteData({
        id: "xiaoen-loader",
        siteType: SITE_TYPES.XIAOEN,
        baseUrl: origin,
        authType: AuthTypeEnum.Cookie,
        userId: user.id,
        token: "",
      }),
      loadScope: {},
    })
    const data = result.contexts[0]!.pricing.data
    expect(data.map((model) => model.model_name)).toEqual([
      "visible-model",
      "unpriced-model",
      "blank-price-label",
    ])
    expect(data[0]).toMatchObject({
      model_description: "300 额度/1K tokens",
      price_metadata: {
        precision: "unavailable",
        unavailable_reason: "native-quota-only",
      },
    })
    expect(data[1]).toMatchObject({
      price_metadata: {
        precision: "unavailable",
        unavailable_reason: "official-price-missing",
      },
    })
    expect(data[2]).toMatchObject({
      model_description: "Description only",
      price_metadata: { unavailable_reason: "official-price-missing" },
    })
  })
  it("checks in with only the selected console login, including when the other is already checked", async () => {
    const go = "https://go.toter.me"
    const freeCookie = atIndex(await browser.cookies.getAll({}), 0)
    vi.mocked(browser.cookies.getAll).mockResolvedValue([
      freeCookie,
      { ...freeCookie, domain: new URL(go).hostname, value: "go-login" },
    ])
    const requests: string[] = []
    server.use(
      http.get(`${go}/api/auth/me`, ({ request }) => {
        requests.push("go identity " + request.headers.get("cookie"))
        return HttpResponse.json({
          success: true,
          data: { ...user, id: "go-account", hasSignedInToday: false },
        })
      }),
      http.post(`${go}/api/user/signin`, ({ request }) => {
        requests.push("go sign-in " + request.headers.get("cookie"))
        return HttpResponse.json({ success: true, data: { bonus: 123 } })
      }),
      http.get(`${origin}/api/auth/me`, ({ request }) => {
        requests.push("free identity " + request.headers.get("cookie"))
        return HttpResponse.json({ success: true, data: user })
      }),
    )
    const selected = {
      ...request,
      baseUrl: go,
      auth: { ...request.auth, userId: "go-account" },
    }
    await expect(
      Promise.all([performCheckIn(request), performCheckIn(selected)]),
    ).resolves.toMatchObject([
      { alreadyChecked: true },
      { status: "success", data: { bonus: 123 } },
    ])
    expect(requests.sort()).toEqual([
      "free identity auth_token=browser-account",
      "go identity auth_token=go-login",
      "go sign-in auth_token=go-login",
    ])
    requests.length = 0
    await expect(
      performCheckIn({ ...request, baseUrl: go }),
    ).rejects.toMatchObject({ code: "ACCOUNT_IDENTITY_MISMATCH" })
    expect(requests).toEqual(["go identity auth_token=go-login"])
    vi.mocked(browser.cookies.getAll).mockResolvedValue([freeCookie])
    await expect(performCheckIn(selected)).rejects.toMatchObject({
      statusCode: 401,
    })
    expect(requests).toHaveLength(1)
  })

  it("uses an explicitly selected deployment outside the known hostnames", async () => {
    const baseUrl = "http://another.example:8443"
    const reads: string[] = []
    server.use(
      http.get(baseUrl + "/api/auth/me", ({ request }) => {
        reads.push(request.headers.get("cookie") ?? "")
        return HttpResponse.json({ success: true, data: user })
      }),
    )
    await capabilities.account!.bootstrap!.fetchUserInfo({
      ...request,
      baseUrl,
      auth: { ...request.auth, cookie: "auth_token=custom" },
    })
    expect(reads).toEqual(["auth_token=custom"])
  })

  it("rejects invalid console URLs and token auth without borrowing Cookie sessions", async () => {
    const capability = capabilities.account!.bootstrap!
    await expect(
      capability.fetchUserInfo({
        ...request,
        baseUrl: "https://user@go.toter.me",
      }),
    ).rejects.toMatchObject({ code: "FEATURE_UNSUPPORTED" })
    await expect(
      capability.fetchUserInfo({
        ...request,
        auth: {
          ...request.auth,
          authType: AuthTypeEnum.AccessToken,
          accessToken: user.apiKey,
        },
      }),
    ).rejects.toMatchObject({ code: "FEATURE_UNSUPPORTED" })
  })
  it("does not display incomplete credits as zero", async () => {
    server.use(
      http.get(`${origin}/api/auth/me`, () =>
        HttpResponse.json({
          success: true,
          data: { ...user, dailyQuota: null },
        }),
      ),
    )
    await expect(
      capabilities.account!.data!.fetchData({
        ...request,
        checkIn: createCheckInConfig(SITE_TYPES.XIAOEN),
      }),
    ).resolves.toMatchObject({
      balance: {
        positions: expect.arrayContaining([
          expect.objectContaining({
            id: "daily",
            amount: expect.objectContaining({ status: "unavailable" }),
          }),
        ]),
      },
    })
  })
  it.each([
    ["36000.000000000000001", "34000", "2000"],
    ["9".repeat(256), "9".repeat(256), "1"],
  ])(
    "keeps credit components when the provider total cannot be verified",
    async (quota, permanentQuota, dailyQuota) => {
      server.use(
        http.get(`${origin}/api/auth/me`, () =>
          HttpResponse.json({
            success: true,
            data: { ...user, quota, permanentQuota, dailyQuota },
          }),
        ),
      )
      const data = await capabilities.account!.data!.fetchData({
        ...request,
        checkIn: createCheckInConfig(SITE_TYPES.XIAOEN),
      })
      expect(data.balance?.positions).toMatchObject([
        { id: "available", amount: { status: "unavailable" } },
        { id: "permanent", amount: { status: "known", value: permanentQuota } },
        { id: "daily", amount: { status: "known", value: dailyQuota } },
      ])
    },
  )

  it("does not export a masked inference key", async () => {
    server.use(
      http.get(`${origin}/api/auth/me`, () =>
        HttpResponse.json({
          success: true,
          data: { ...user, apiKey: "sk-****" },
        }),
      ),
    )
    await expect(
      capabilities.account!.serviceCredential!.fetch(request),
    ).rejects.toMatchObject({ code: "JSON_PARSE_ERROR" })
  })
  it("reports authoritative status using only the identity GET", async () => {
    expect(
      await xiaoenProvider.getStatus!({ request, observedAt: 12345 }),
    ).toMatchObject({
      outcome: "known",
      availability: "enabled",
      today: "checked",
      evidence: { observedAt: 12345 },
    })
  })
  it("classifies an expired Cookie as authentication required", async () => {
    server.use(
      http.get(`${origin}/api/auth/me`, () =>
        HttpResponse.json({ success: false, message: "未登录" }),
      ),
    )
    expect(
      await xiaoenProvider.getStatus!({ request, observedAt: 12345 }),
    ).toMatchObject({ outcome: "unknown", reason: "authentication_required" })
  })
  it("submits once and keeps daily credit awards distinct from cash", async () => {
    server.use(
      http.get(`${origin}/api/auth/me`, () =>
        HttpResponse.json({
          success: true,
          data: { ...user, hasSignedInToday: false },
        }),
      ),
    )
    const mutation = vi.fn(({ request: native }: { request: Request }) => {
      expect(native.headers.get("authorization")).toBeNull()
      return HttpResponse.json({
        success: true,
        message: "签到成功！获得 +2962 额度 (当日有效)",
        data: { bonus: 2962, newQuota: 38962 },
      })
    })
    server.use(http.post(`${origin}/api/user/signin`, mutation))
    expect(await performCheckIn(request)).toMatchObject({
      alreadyChecked: false,
      data: { bonus: 2962 },
      message: "签到成功！获得 +2962 额度 (当日有效)",
    })
    expect(mutation).toHaveBeenCalledTimes(1)
  })
  it("rejects missing status without submitting", async () => {
    server.use(
      http.get(`${origin}/api/auth/me`, () =>
        HttpResponse.json({
          success: true,
          data: { id: user.id, username: user.username },
        }),
      ),
    )
    const mutation = vi.fn(() => HttpResponse.json({ success: true }))
    server.use(http.post(`${origin}/api/user/signin`, mutation))
    await expect(performCheckIn(request)).rejects.toMatchObject({
      code: "JSON_PARSE_ERROR",
    })
    expect(mutation).not.toHaveBeenCalled()
  })
  it("uses the account route for key-visible models and excludes the public catalog", async () => {
    server.use(
      http.get("https://speed27.toter.me/v1/models", ({ request: native }) => {
        expect(native.headers.get("authorization")).toBe(
          "Bearer sk-test-service-key",
        )
        return HttpResponse.json({
          data: [{ id: "visible-model" }],
          object: "list",
        })
      }),
    )
    const models = await capabilities.account!.modelCatalog!.fetchModels(
      { ...request, auth: { ...request.auth, apiKey: user.apiKey } },
      { accountRequest: request },
    )
    expect(models).toMatchObject([{ id: "visible-model" }])
  })
  beforeEach(() => {
    installCookieTransport("auth_token", new URL(origin).hostname)
    server.use(
      http.get(`${origin}/api/auth/me`, () =>
        HttpResponse.json({ success: true, data: user }),
      ),
    )
  })
  afterEach(() => vi.restoreAllMocks())

  it.each([
    [{ success: false, message: "未登录" }, "authentication_required"],
    [{ message: "未登录" }, undefined],
    [{ success: false, message: "gateway refused" }, undefined],
  ] as const)(
    "attributes a 401 only to Xiaoen's signed-out identity response %j",
    async (body, code) => {
      server.use(
        http.get(`${origin}/api/auth/me`, () =>
          HttpResponse.json(body, { status: 401 }),
        ),
      )
      const result = await capabilities.account!.refresh!.refreshAccount({
        ...request,
        checkIn: createCheckInConfig(SITE_TYPES.XIAOEN),
      })
      expect(result.healthStatus.status).toBe("warning")
      expect(result.healthStatus.code).toBe(code)
      const bootstrap = capabilities.account!.bootstrap!
      const failure = bootstrap
        .fetchUserInfo(request)
        .catch(analyzeAutoDetectError)
      await expect(failure).resolves.toMatchObject({
        type: code
          ? AutoDetectErrorType.UNAUTHORIZED
          : AutoDetectErrorType.UNKNOWN,
      })
      await expect(
        validateAccountCookie({
          site_type: SITE_TYPES.XIAOEN,
          site_url: origin,
          account_info: { id: user.id },
          cookieAuth: { sessionCookie: "auth_token=fixture" },
        }),
      ).resolves.toEqual(
        code
          ? { status: "invalid" }
          : { status: "unavailable", reason: "invalid_response" },
      )
    },
  )

  it("reports the missing console session without trying another origin", async () => {
    vi.mocked(browser.cookies.getAll).mockResolvedValue([])
    const result = await capabilities.account!.refresh!.refreshAccount({
      ...request,
      checkIn: createCheckInConfig(SITE_TYPES.XIAOEN),
    })
    expect(result.healthStatus).toMatchObject({
      status: "warning",
      code: "authentication_required",
    })
  })

  it("refreshes native expiring credits without assigning a dollar value", async () => {
    const data = await capabilities.account!.data!.fetchData({
      ...request,
      checkIn: createCheckInConfig(SITE_TYPES.XIAOEN),
    })
    expect(data).toMatchObject({
      balance: {
        positions: [
          {
            id: "available",
            amount: { value: "36000" },
            asset: { kind: "quota", id: "xiaoen:credits" },
          },
          {
            id: "permanent",
            labelKey: "permanentBalance",
            amount: { value: "34000" },
            validity: { kind: "no-expiry" },
          },
          {
            id: "daily",
            labelKey: "dailyBalance",
            amount: { value: "2000" },
            validity: { kind: "unknown" },
          },
        ],
      },
    })
    expect(data).not.toHaveProperty("quota")
    expect(data).not.toHaveProperty("nativeBalance")
  })
  it("exports the singleton inference credential to its account-specific route", async () => {
    expect(
      await capabilities.account!.serviceCredential!.fetch(request),
    ).toMatchObject({
      kind: "singleton_service_key",
      key: "sk-test-service-key",
      baseUrl: "https://speed27.toter.me/v1",
    })
    expect(capabilities.account!.serviceCredential!.rotate).toBeUndefined()
  })
  it("uses the official invitation host and encodes the native code", async () => {
    server.use(
      http.get(`${origin}/api/site-config`, () =>
        HttpResponse.json({
          success: true,
          data: { externalLinks: { siteUrl: "https://go.toter.me" } },
        }),
      ),
    )
    expect(
      await capabilities.account!.inviteLink!.fetchInviteLink({ request }),
    ).toBe("https://go.toter.me/register?code=CODE")
  })
  it("rejects another identity before accepting account facts or inference secrets", async () => {
    await expect(
      capabilities.account!.serviceCredential!.fetch({
        ...request,
        auth: { ...request.auth, userId: "other" },
      }),
    ).rejects.toMatchObject({ code: "ACCOUNT_IDENTITY_MISMATCH" })
  })
  it("does not submit again when the authoritative status is already checked", async () => {
    const mutation = vi.fn(() =>
      HttpResponse.json({ success: true, data: { bonus: 2962 } }),
    )
    server.use(http.post(`${origin}/api/user/signin`, mutation))
    expect(await performCheckIn(request)).toMatchObject({
      alreadyChecked: true,
      statusObservation: {
        observation: { id: user.id, hasSignedInToday: true },
        observedAt: expect.any(Number),
      },
    })
    expect(mutation).not.toHaveBeenCalled()
  })
  it("retains public native price labels without inventing a dollar price or key access", async () => {
    server.use(
      http.get("https://speed27.toter.me/v1/models", () =>
        HttpResponse.json({ data: [{ id: "example" }] }),
      ),
      http.get(`${origin}/api/models/pricing`, () =>
        HttpResponse.json({
          success: true,
          data: {
            models: [
              {
                name: "example",
                description: "",
                priceLabel: "300 额度/1K tokens",
                priceType: "token",
              },
            ],
          },
        }),
      ),
    )
    const catalog =
      await capabilities.account!.modelPricing!.fetchPricing(request)
    expect(catalog.data[0]).toMatchObject({
      model_name: "example",
      model_description: "300 额度/1K tokens",
      price_metadata: { precision: "unavailable" },
    })
  })
  it("does not follow a redirect to another console for public data", async () => {
    const other = vi.fn(() => HttpResponse.json({ success: true, data: [] }))
    const target = "https://go.toter.me/api/announcements"
    server.use(
      http.get(`${origin}/api/announcements`, () =>
        HttpResponse.redirect(target),
      ),
      http.get(target, other),
    )
    await expect(
      capabilities.site!.announcements!.fetch(request),
    ).rejects.toThrow()
    expect(other).not.toHaveBeenCalled()
  })
  it("reads public announcements without acknowledging upstream messages", async () => {
    server.use(
      http.get(`${origin}/api/announcements`, () =>
        HttpResponse.json({
          success: true,
          data: [
            {
              id: "announcement",
              content: "Migration",
              isActive: true,
              createdAt: "2026-09-23T02:46:06.838Z",
            },
          ],
        }),
      ),
    )
    expect(await capabilities.site!.announcements!.fetch(request)).toEqual([
      {
        id: "announcement",
        content: "Migration",
        createdAt: Date.parse("2026-09-23T02:46:06.838Z"),
      },
    ])
  })
})

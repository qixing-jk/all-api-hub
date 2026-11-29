import { http, HttpResponse } from "msw"
import { afterEach, describe, expect, it, vi } from "vitest"

import type { ApiServiceAccountRequest } from "~/services/accounts/accountDataModel"
import { financialConsumptionFactSchema } from "~/services/amounts/usage"
import { fetchAccountData } from "~/services/apiService/midcode"
import { fetchMidcodeAnnouncements } from "~/services/apiService/midcode/announcements"
import {
  encodeMidcodeCredentials,
  isMidcodeApiKey,
  isMidcodeConsoleJwt,
  MIDCODE_ENDPOINTS,
  parseMidcodeCredentials,
  resolveMidcodeBearer,
} from "~/services/apiService/midcode/constants"
import { fetchMidcodeInvite } from "~/services/apiService/midcode/invite"
import { redeemMidcodeCode } from "~/services/apiService/midcode/redemption"
import { bindApiTransportRequest } from "~/services/apiTransport/recovery"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import {
  ACCOUNT_TODAY_METRIC_REASONS,
  ACCOUNT_TODAY_METRIC_STATUSES,
} from "~/types/accountTodayStats"
import { server } from "~~/tests/msw/server"

const origin = "https://midcode.example.invalid"
const accountToken = "a".repeat(64)

const profile = {
  id: 404,
  username: "limb",
  email: "user@example.invalid",
  role: "user",
  group: "",
}

const accountRequest = (
  overrides: Partial<ApiServiceAccountRequest> = {},
): ApiServiceAccountRequest =>
  bindApiTransportRequest(
    {
      baseUrl: origin,
      auth: {
        authType: AuthTypeEnum.AccessToken,
        userId: "404",
        accessToken: accountToken,
      },
      includeTodayCashflow: true,
      checkIn: {
        automaticExecutionEnabled: false,
        selection: { mode: "automatic" as const },
        methodKnowledge: { methods: {} },
      },
      ...overrides,
    },
    API_DIRECT_REQUEST_REASONS.ProviderProtocol,
  )

/** The console labels its daily buckets with `MM-DD` in Asia/Shanghai. */
const todayLabel = () =>
  new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    month: "2-digit",
    day: "2-digit",
  })
    .formatToParts(new Date())
    .filter((part) => part.type === "month" || part.type === "day")
    .map((part) => part.value)
    .join("-")

const mockIdentity = () =>
  server.use(
    http.get(`${origin}${MIDCODE_ENDPOINTS.Profile}`, (info) => {
      if (
        info.request.headers.get("Authorization") !== `Bearer ${accountToken}`
      )
        return HttpResponse.json({ error: "请先登录" }, { status: 401 })
      return HttpResponse.json(profile)
    }),
  )

describe("MidCode credential envelope", () => {
  it("treats a bare value as an API key", () => {
    expect(parseMidcodeCredentials(accountToken)).toEqual({
      apiKey: accountToken,
      consoleToken: "",
    })
  })

  it("round-trips a paired credential", () => {
    const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOjQwNH0.signature"
    const encoded = encodeMidcodeCredentials({
      apiKey: accountToken,
      consoleToken: jwt,
    })
    expect(parseMidcodeCredentials(encoded)).toEqual({
      apiKey: accountToken,
      consoleToken: jwt,
    })
    // The API key is authoritative when both halves are stored.
    expect(resolveMidcodeBearer(encoded)).toBe(accountToken)
  })

  it("keeps a console-only import readable but key-less", () => {
    const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOjQwNH0.signature"
    const encoded = encodeMidcodeCredentials({ apiKey: "", consoleToken: jwt })
    expect(parseMidcodeCredentials(encoded)).toEqual({
      apiKey: "",
      consoleToken: jwt,
    })
    expect(resolveMidcodeBearer(encoded)).toBe(jwt)
  })

  it("never sends a malformed envelope as a bearer token", () => {
    const raw = `midcode-credentials:{oops`
    expect(parseMidcodeCredentials(raw)).toEqual({
      apiKey: "",
      consoleToken: "",
    })
    expect(resolveMidcodeBearer(raw)).toBe("")
  })

  it("distinguishes the two credential shapes", () => {
    expect(isMidcodeApiKey(accountToken)).toBe(true)
    expect(isMidcodeApiKey("eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOjF9.sig")).toBe(false)
    expect(isMidcodeConsoleJwt("eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOjF9.sig")).toBe(
      true,
    )
    expect(isMidcodeConsoleJwt(accountToken)).toBe(false)
  })
})

describe("MidCode account data", () => {
  afterEach(() => vi.restoreAllMocks())

  it("rejects an undecodable saved credential before sending an account request", async () => {
    const profile = vi.fn(() =>
      HttpResponse.json({ error: "unauthorized" }, { status: 401 }),
    )
    server.use(http.get(`${origin}${MIDCODE_ENDPOINTS.Profile}`, profile))
    await expect(
      fetchAccountData(
        accountRequest({
          auth: {
            authType: AuthTypeEnum.AccessToken,
            userId: "404",
            accessToken: "midcode-credentials:{invalid",
          },
        }),
      ),
    ).rejects.toMatchObject({
      code: "HTTP_401",
      message: "MidCode account credential is missing or invalid",
    })
    expect(profile).not.toHaveBeenCalled()
  })

  it("preserves available totals and marks malformed daily counters partial", async () => {
    mockIdentity()
    server.use(
      http.get(`${origin}${MIDCODE_ENDPOINTS.Balance}`, () =>
        HttpResponse.json({ balance_credits: 0 }),
      ),
      http.get(`${origin}${MIDCODE_ENDPOINTS.Stats}`, () =>
        HttpResponse.json({
          today_consumed: 1_000_000,
          daily_requests: [
            { day: todayLabel(), success: 7, failed: "unknown" },
          ],
        }),
      ),
      http.get(`${origin}${MIDCODE_ENDPOINTS.TokenStats}`, () =>
        HttpResponse.json({
          items: [
            null,
            {
              non_cached_input_tokens: 11,
              cache_read_tokens: -1,
              cache_creation_tokens: 0,
              output_tokens: 3,
            },
          ],
          total: 2,
        }),
      ),
    )
    const data = await fetchAccountData(accountRequest())
    const partial = {
      status: ACCOUNT_TODAY_METRIC_STATUSES.Partial,
      reason: ACCOUNT_TODAY_METRIC_REASONS.InvalidPayload,
    }
    expect(data).toMatchObject({
      today_requests_count: 7,
      today_prompt_tokens: 11,
      today_completion_tokens: 3,
      todayStatsAvailability: { requests: partial, tokens: partial },
    })
    expect(data.settledConsumption?.[0]?.amount).toMatchObject({ value: "1" })
  })

  it.each(["consumption", "tokens"])(
    "keeps the wallet when the %s payload is malformed",
    async (metric) => {
      mockIdentity()
      server.use(
        http.get(`${origin}${MIDCODE_ENDPOINTS.Balance}`, () =>
          HttpResponse.json({ balance_credits: 1_000_000 }),
        ),
        http.get(`${origin}${MIDCODE_ENDPOINTS.Stats}`, () =>
          HttpResponse.json({
            today_consumed:
              metric === "consumption" ? "not an amount" : 2_000_000,
            daily_requests: [{ day: todayLabel(), success: 1, failed: 0 }],
          }),
        ),
        http.get(`${origin}${MIDCODE_ENDPOINTS.TokenStats}`, () =>
          HttpResponse.json({ items: { total: 0 } }),
        ),
      )
      const data = await fetchAccountData(accountRequest())
      expect(data.balance?.positions[0]?.amount).toMatchObject({ value: "1" })
      expect(
        data.todayStatsAvailability?.[metric as "consumption" | "tokens"],
      ).toMatchObject({
        status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
        reason: ACCOUNT_TODAY_METRIC_REASONS.InvalidPayload,
      })
      if (metric === "consumption")
        expect(data.settledConsumption).toBeUndefined()
      else
        expect(data.settledConsumption?.[0]?.amount).toMatchObject({
          value: "2",
        })
    },
  )

  it.each(
    [MIDCODE_ENDPOINTS.Stats, MIDCODE_ENDPOINTS.TokenStats].flatMap(
      (endpoint) =>
        [401, 403, 503, 200].map((status) => ({ endpoint, status })),
    ),
  )(
    "preserves statistics failure policy for $endpoint ($status)",
    async ({ endpoint, status }) => {
      mockIdentity()
      server.use(
        http.get(`${origin}${MIDCODE_ENDPOINTS.Balance}`, () =>
          HttpResponse.json({ balance_credits: 7_200_001 }),
        ),
        http.get(`${origin}${MIDCODE_ENDPOINTS.Stats}`, () =>
          HttpResponse.json({
            today_consumed: -1_000_001,
            daily_requests: [{ day: todayLabel(), success: 2, failed: 1 }],
          }),
        ),
      )
      server.use(
        http.get(`${origin}${endpoint}`, () =>
          HttpResponse.json(
            status === 200 ? null : { error: "stats unavailable" },
            { status },
          ),
        ),
      )
      const result = fetchAccountData(accountRequest())
      if (status === 401 || status === 403) {
        await expect(result).rejects.toMatchObject({ statusCode: status })
        return
      }
      const data = await result
      expect(data.balance?.positions[0]?.amount).toMatchObject({
        value: "7.200001",
      })
      const failedMetric =
        endpoint === MIDCODE_ENDPOINTS.Stats ? "requests" : "tokens"
      expect(data.todayStatsAvailability?.[failedMetric]).toEqual({
        status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
        reason:
          status === 200
            ? ACCOUNT_TODAY_METRIC_REASONS.InvalidPayload
            : ACCOUNT_TODAY_METRIC_REASONS.RequestFailed,
      })
      if (endpoint === MIDCODE_ENDPOINTS.TokenStats) {
        expect(data.today_requests_count).toBe(3)
        expect(data.settledConsumption?.[0]?.amount).toMatchObject({
          value: "-1.000001",
        })
      }
    },
  )

  it.each([7.2, 10])(
    "retains exact CNY wallet amounts regardless of exchange rate %s",
    async (exchangeRate) => {
      mockIdentity()
      server.use(
        http.get(`${origin}${MIDCODE_ENDPOINTS.Balance}`, () =>
          HttpResponse.json({ balance_credits: 7_200_001, balance_cny: 7.2 }),
        ),
      )
      const data = await fetchAccountData(
        accountRequest({ exchangeRate, includeTodayCashflow: false }),
      )
      expect(data.quota).toBeUndefined()
      expect(data.balance).toMatchObject({
        coverage: "complete",
        positions: [
          {
            asset: { kind: "currency", code: "CNY" },
            amount: { status: "known", value: "7.200001" },
          },
        ],
      })
      expect(data.balanceRefreshParts).toHaveLength(1)
    },
  )

  it("maps stored credit and the console's today counters", async () => {
    mockIdentity()
    server.use(
      http.get(`${origin}${MIDCODE_ENDPOINTS.Balance}`, () =>
        HttpResponse.json({
          balance_credits: 7_200_000,
          balance_cny: 7.2,
        }),
      ),
      http.get(`${origin}${MIDCODE_ENDPOINTS.Stats}`, () =>
        HttpResponse.json({
          today_consumed: 720_000,
          total_consumed: 1_440_000,
          daily_credits: [{ day: todayLabel(), credits: 720_000 }],
          daily_requests: [{ day: todayLabel(), success: 3, failed: 1 }],
        }),
      ),
      http.get(`${origin}${MIDCODE_ENDPOINTS.TokenStats}`, () =>
        HttpResponse.json({
          items: [
            {
              model: "claude-opus",
              non_cached_input_tokens: 100,
              cache_read_tokens: 10,
              cache_creation_tokens: 1,
              output_tokens: 50,
              total_tokens: 161,
            },
          ],
          total: 1,
          page: 1,
          page_size: 100,
        }),
      ),
    )
    const data = await fetchAccountData(accountRequest())
    expect(data.balance?.positions[0]?.amount).toMatchObject({
      status: "known",
      value: "7.2",
    })
    expect(data.today_quota_consumption).toBeUndefined()
    expect(data.settledConsumption).toMatchObject([
      {
        asset: { kind: "currency", code: "CNY" },
        amount: { status: "known", value: "0.72" },
        window: { timeZone: "Asia/Shanghai" },
        cumulative: true,
        settlement: "settled",
        coverage: "complete",
      },
    ])
    expect(data.today_requests_count).toBe(4)
    // Cache counters belong to the input side and are not counted twice.
    expect(data.today_prompt_tokens).toBe(111)
    expect(data.today_completion_tokens).toBe(50)
    expect(data.todayStatsAvailability).toMatchObject({
      consumption: {
        status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
        reason: ACCOUNT_TODAY_METRIC_REASONS.LegacyUnclassified,
      },
      requests: { status: ACCOUNT_TODAY_METRIC_STATUSES.Complete },
      tokens: { status: ACCOUNT_TODAY_METRIC_STATUSES.Complete },
      income: {
        status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
        reason: ACCOUNT_TODAY_METRIC_REASONS.Unsupported,
      },
    })
  })

  it("marks requests partial when the console has no bucket for today", async () => {
    mockIdentity()
    server.use(
      http.get(`${origin}${MIDCODE_ENDPOINTS.Balance}`, () =>
        HttpResponse.json({ balance_credits: 0, balance_cny: 0 }),
      ),
      http.get(`${origin}${MIDCODE_ENDPOINTS.Stats}`, () =>
        HttpResponse.json({
          today_consumed: 0,
          total_consumed: 0,
          daily_credits: [],
          daily_requests: [],
        }),
      ),
      http.get(`${origin}${MIDCODE_ENDPOINTS.TokenStats}`, () =>
        HttpResponse.json({ items: [], total: 0, page: 1, page_size: 100 }),
      ),
    )
    const data = await fetchAccountData(accountRequest())
    expect(data.todayStatsAvailability?.requests).toMatchObject({
      status: ACCOUNT_TODAY_METRIC_STATUSES.Partial,
      reason: ACCOUNT_TODAY_METRIC_REASONS.SourcePartial,
    })
    expect(data.today_requests_count).toBe(0)
  })

  it("preserves request and token counters when cross-day refunds exceed today's charges", async () => {
    mockIdentity()
    const readTokens = vi.fn(() =>
      HttpResponse.json({
        items: [
          {
            non_cached_input_tokens: 100,
            cache_read_tokens: 10,
            cache_creation_tokens: 1,
            output_tokens: 50,
          },
        ],
        total: 1,
      }),
    )
    server.use(
      http.get(`${origin}${MIDCODE_ENDPOINTS.Balance}`, () =>
        HttpResponse.json({ balance_credits: 7_200_000, balance_cny: 7.2 }),
      ),
      http.get(`${origin}${MIDCODE_ENDPOINTS.Stats}`, () =>
        HttpResponse.json({
          today_consumed: -1_000_000,
          daily_requests: [{ day: todayLabel(), success: 2, failed: 1 }],
        }),
      ),
      http.get(`${origin}${MIDCODE_ENDPOINTS.TokenStats}`, readTokens),
    )

    const data = await fetchAccountData(accountRequest())
    expect(data.today_requests_count).toBe(3)
    expect(data.today_prompt_tokens).toBe(111)
    expect(data.today_completion_tokens).toBe(50)
    expect(readTokens).toHaveBeenCalledOnce()
    expect(data.todayStatsAvailability).toMatchObject({
      requests: { status: ACCOUNT_TODAY_METRIC_STATUSES.Complete },
      tokens: { status: ACCOUNT_TODAY_METRIC_STATUSES.Complete },
    })
    // The canonical consumption contract retains the provider's signed net
    // amount; a refund never becomes a fabricated provider income amount.
    expect(data.settledConsumption).toMatchObject([
      {
        asset: { kind: "currency", code: "CNY" },
        amount: { status: "known", value: "-1" },
        cumulative: true,
        settlement: "settled",
      },
    ])
    expect(
      financialConsumptionFactSchema.safeParse(data.settledConsumption?.[0])
        .success,
    ).toBe(true)
    expect(data.reportedIncome).toBeUndefined()
    expect(data.today_quota_consumption).toBeUndefined()
  })

  it("keeps the balance usable when the statistics routes fail", async () => {
    mockIdentity()
    server.use(
      http.get(`${origin}${MIDCODE_ENDPOINTS.Balance}`, () =>
        HttpResponse.json({ balance_credits: 7_200_000, balance_cny: 7.2 }),
      ),
      http.get(`${origin}${MIDCODE_ENDPOINTS.Stats}`, () =>
        HttpResponse.json({}, { status: 503 }),
      ),
      http.get(`${origin}${MIDCODE_ENDPOINTS.TokenStats}`, () =>
        HttpResponse.json({}, { status: 503 }),
      ),
    )
    const data = await fetchAccountData(accountRequest())
    expect(data.balance?.positions[0]?.amount).toMatchObject({
      status: "known",
      value: "7.2",
    })
    expect(data.todayStatsAvailability?.consumption).toMatchObject({
      status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
      reason: ACCOUNT_TODAY_METRIC_REASONS.RequestFailed,
    })
    expect(data.todayStatsAvailability?.tokens).toMatchObject({
      status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
    })
  })

  it("reports an incomplete paginated token read instead of a partial sum", async () => {
    mockIdentity()
    server.use(
      http.get(`${origin}${MIDCODE_ENDPOINTS.Balance}`, () =>
        HttpResponse.json({ balance_credits: 0, balance_cny: 0 }),
      ),
      http.get(`${origin}${MIDCODE_ENDPOINTS.Stats}`, () =>
        HttpResponse.json({
          today_consumed: 0,
          total_consumed: 0,
          daily_credits: [],
          daily_requests: [{ day: todayLabel(), success: 0, failed: 0 }],
        }),
      ),
      http.get(`${origin}${MIDCODE_ENDPOINTS.TokenStats}`, (info) => {
        const page = Number(new URL(info.request.url).searchParams.get("page"))
        return HttpResponse.json({
          // Every page still claims more rows than it returns.
          items: [
            {
              model: `model-${page}`,
              non_cached_input_tokens: 1,
              cache_read_tokens: 0,
              cache_creation_tokens: 0,
              output_tokens: 1,
              total_tokens: 2,
            },
          ],
          total: 10_000,
          page,
          page_size: 100,
        })
      }),
    )
    const data = await fetchAccountData(accountRequest())
    expect(data.todayStatsAvailability?.tokens).toMatchObject({
      status: ACCOUNT_TODAY_METRIC_STATUSES.Partial,
      reason: ACCOUNT_TODAY_METRIC_REASONS.PageLimit,
    })
  })

  it("rejects an identity that does not match the saved account", async () => {
    server.use(
      http.get(`${origin}${MIDCODE_ENDPOINTS.Profile}`, () =>
        HttpResponse.json({ ...profile, id: 999 }),
      ),
      http.get(`${origin}${MIDCODE_ENDPOINTS.Balance}`, () =>
        HttpResponse.json({ balance_credits: 0, balance_cny: 0 }),
      ),
    )
    await expect(fetchAccountData(accountRequest())).rejects.toMatchObject({
      code: "ACCOUNT_IDENTITY_MISMATCH",
    })
  })

  it("maps a rejected credential to an auth failure", async () => {
    server.use(
      http.get(`${origin}${MIDCODE_ENDPOINTS.Profile}`, () =>
        HttpResponse.json({ error: "请先登录" }, { status: 401 }),
      ),
      http.get(`${origin}${MIDCODE_ENDPOINTS.Balance}`, () =>
        HttpResponse.json({ error: "请先登录" }, { status: 401 }),
      ),
    )
    await expect(fetchAccountData(accountRequest())).rejects.toMatchObject({
      statusCode: 401,
      code: "HTTP_401",
    })
  })

  it("does not read today statistics when the refresh excludes them", async () => {
    mockIdentity()
    const readStats = vi.fn(() =>
      HttpResponse.json({
        today_consumed: 0,
        total_consumed: 0,
        daily_credits: [],
        daily_requests: [],
      }),
    )
    server.use(
      http.get(`${origin}${MIDCODE_ENDPOINTS.Balance}`, () =>
        HttpResponse.json({ balance_credits: 0, balance_cny: 0 }),
      ),
      http.get(`${origin}${MIDCODE_ENDPOINTS.Stats}`, readStats),
    )
    await fetchAccountData(accountRequest({ includeTodayCashflow: false }))
    expect(readStats).not.toHaveBeenCalled()
  })

  it("rejects a malformed balance payload", async () => {
    mockIdentity()
    server.use(
      http.get(`${origin}${MIDCODE_ENDPOINTS.Balance}`, () =>
        HttpResponse.json({ balance_credits: "many" }),
      ),
    )
    await expect(fetchAccountData(accountRequest())).rejects.toMatchObject({
      code: "JSON_PARSE_ERROR",
    })
  })
})

describe("MidCode invite link", () => {
  afterEach(() => vi.restoreAllMocks())

  it("builds the console's own register link for the saved origin", async () => {
    mockIdentity()
    server.use(
      http.get(`${origin}${MIDCODE_ENDPOINTS.Invite}`, () =>
        HttpResponse.json({
          invite_code: "06dd85c8117922bc",
          invite_count: 2,
          frozen_balance: 12_000,
          inviter_id: null,
          can_bind: true,
          binding_deadline: "2026-11-04T14:41:25+08:00",
        }),
      ),
    )
    const invite = await fetchMidcodeInvite(accountRequest())
    expect(invite.inviteUrl).toBe(`${origin}/register?ref=06dd85c8117922bc`)
    expect(invite.invitedCount).toBe(2)
    expect(invite.frozenBalance).toBe(12_000)
  })

  it("rejects a payload without an invite code", async () => {
    mockIdentity()
    server.use(
      http.get(`${origin}${MIDCODE_ENDPOINTS.Invite}`, () =>
        HttpResponse.json({ invite_count: 0 }),
      ),
    )
    await expect(fetchMidcodeInvite(accountRequest())).rejects.toMatchObject({
      code: "JSON_PARSE_ERROR",
    })
  })
})

describe("MidCode card redemption", () => {
  afterEach(() => vi.restoreAllMocks())

  it("rejects another account's credential before consuming a card", async () => {
    const redeem = vi.fn(() => HttpResponse.json({ credits: 5_000_000 }))
    server.use(
      http.get(`${origin}${MIDCODE_ENDPOINTS.Profile}`, () =>
        HttpResponse.json({ ...profile, id: 405 }),
      ),
      http.post(`${origin}${MIDCODE_ENDPOINTS.Redeem}`, redeem),
    )
    await expect(
      redeemMidcodeCode(accountRequest(), "unused-card"),
    ).rejects.toMatchObject({ code: "ACCOUNT_IDENTITY_MISMATCH" })
    expect(redeem).not.toHaveBeenCalled()
  })

  it("submits one trimmed code and reports the granted quota", async () => {
    mockIdentity()
    let body: unknown
    server.use(
      http.post(`${origin}${MIDCODE_ENDPOINTS.Redeem}`, async ({ request }) => {
        body = await request.json()
        return HttpResponse.json({ credits: 5_000_000 })
      }),
    )
    expect(await redeemMidcodeCode(accountRequest(), "  card-code-1 ")).toEqual(
      {
        creditsGranted: 5_000_000,
      },
    )
    expect(body).toEqual({ code: "card-code-1" })
  })

  it("surfaces the console's own rejection message", async () => {
    mockIdentity()
    server.use(
      http.post(`${origin}${MIDCODE_ENDPOINTS.Redeem}`, () =>
        HttpResponse.json({ error: "卡密不存在或已被使用" }, { status: 400 }),
      ),
    )
    await expect(
      redeemMidcodeCode(accountRequest(), "used-code"),
    ).rejects.toMatchObject({
      statusCode: 400,
      message: "卡密不存在或已被使用",
    })
  })

  it("never sends an empty code", async () => {
    mockIdentity()
    const request = vi.fn()
    server.use(
      http.post(`${origin}${MIDCODE_ENDPOINTS.Redeem}`, () => {
        request()
        return HttpResponse.json({ credits: 1 })
      }),
    )
    await expect(redeemMidcodeCode(accountRequest(), "   ")).rejects.toThrow()
    expect(request).not.toHaveBeenCalled()
  })

  it("does not replay a card when the server response is lost", async () => {
    mockIdentity()
    const redeem = vi.fn(() => HttpResponse.error())
    server.use(http.post(`${origin}${MIDCODE_ENDPOINTS.Redeem}`, redeem))
    await expect(
      redeemMidcodeCode(accountRequest(), "possibly-consumed-card"),
    ).rejects.toThrow()
    expect(redeem).toHaveBeenCalledTimes(1)
  })

  it("rejects a success payload without a credit amount", async () => {
    mockIdentity()
    server.use(
      http.post(`${origin}${MIDCODE_ENDPOINTS.Redeem}`, () =>
        HttpResponse.json({ message: "兑换成功" }),
      ),
    )
    await expect(
      redeemMidcodeCode(accountRequest(), "card-code-2"),
    ).rejects.toMatchObject({ code: "JSON_PARSE_ERROR" })
  })
})

describe("MidCode announcements", () => {
  afterEach(() => vi.restoreAllMocks())

  it("publishes the console's standing notice", async () => {
    server.use(
      http.get(`${origin}${MIDCODE_ENDPOINTS.PublicSettings}`, () =>
        HttpResponse.json({
          settings: { notice_title: "最新公告", notice_content: " 维护通知 " },
        }),
      ),
    )
    expect(await fetchMidcodeAnnouncements(accountRequest())).toEqual([
      { id: "notice", title: "最新公告", content: "维护通知" },
    ])
  })

  it("returns nothing when the deployment publishes no notice", async () => {
    server.use(
      http.get(`${origin}${MIDCODE_ENDPOINTS.PublicSettings}`, () =>
        HttpResponse.json({ settings: { notice_content: "  " } }),
      ),
    )
    expect(await fetchMidcodeAnnouncements(accountRequest())).toEqual([])
  })
})

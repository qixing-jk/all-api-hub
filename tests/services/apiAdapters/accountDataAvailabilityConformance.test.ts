import { http, HttpResponse, type HttpHandler } from "msw"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { DEFAULT_USD_TO_CNY_RATE, QUOTA_PER_USD } from "~/constants/money"
import {
  ACCOUNT_SITE_ADAPTER_FAMILIES,
  ACCOUNT_SITE_TYPES,
  SITE_TYPES,
  type AccountSiteType,
} from "~/constants/siteType"
import type { AccountData } from "~/services/accounts/accountDataModel"
import { normalizeAccountTodayStatsAvailability } from "~/services/accounts/metrics/accountTodayStats"
import { ROUTERPARK_SESSION_COOKIE_NAME } from "~/services/accountSiteDefinitions/identifiers"
import { parseDecimal } from "~/services/amounts/decimal"
import type { SiteBackendFamily } from "~/services/apiAdapters/contracts/siteTypeCapabilities"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { EMRANK_SESSION_COOKIE_NAME } from "~/services/apiService/emrank/constants"
import { midcodeTodayLabel } from "~/services/apiService/midcode"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { LogType } from "~/services/history/usageHistory/usageLogModel"
import {
  ACCOUNT_TODAY_METRIC_REASONS,
  ACCOUNT_TODAY_METRIC_STATUSES,
  AuthTypeEnum,
  SiteHealthStatus,
} from "~/types"
import type { AccountTodayStatsAvailability } from "~/types/accountTodayStats"
import { server } from "~~/tests/msw/server"
import { accountStorageTestSurface } from "~~/tests/test-utils/accountStorageTestSurface"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import { installCookieTransport } from "~~/tests/test-utils/cookieTransport"

const complete = { status: ACCOUNT_TODAY_METRIC_STATUSES.Complete } as const
const unavailable = (
  reason: (typeof ACCOUNT_TODAY_METRIC_REASONS)[keyof typeof ACCOUNT_TODAY_METRIC_REASONS],
) => ({ status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable, reason }) as const
const nativeOnly = unavailable(ACCOUNT_TODAY_METRIC_REASONS.LegacyUnclassified)
const providerDay = unavailable(ACCOUNT_TODAY_METRIC_REASONS.WrongPeriod)
const partial = (
  reason: (typeof ACCOUNT_TODAY_METRIC_REASONS)[keyof typeof ACCOUNT_TODAY_METRIC_REASONS],
) => ({ status: ACCOUNT_TODAY_METRIC_STATUSES.Partial, reason }) as const

/** Neutral fixture identity: NanoGPT keys prove the account through this address. */
const NANOGPT_CONFORMANCE_DEPOSIT_ADDRESS = "nano_conformance_deposit_address"
const ROUTERPARK_CONFORMANCE_USER_ID = "0f9f4d1e-6a3b-4c58-9d27-2b8e5a7c1f30"

const collectedRequests = {
  newApiStat: 0,
  newApiIncome: 0,
  sub2ApiUsage: 0,
  aihubmixAccount: 0,
  sharedChatProfile: 0,
  sharedChatUsage: 0,
  voApiV2Stats: 0,
  openRouterCredits: 0,
  requestyOrg: 0,
  trustedRouterCredits: 0,
  rightCodeAccount: 0,
  rightCodeTodayStats: 0,
  rightCodeOverall: 0,
  kimiAccount: 0,
  grsaiAccount: 0,
  freeModelAccount: 0,
  cubenceAccount: 0,
  relayForAccount: 0,
  vercelAiGatewayCredits: 0,
  novitaBalance: 0,
  aimlApiBilling: 0,
  nanoGptBalance: 0,
  bananarouterOverview: 0,
  teamRouterBalance: 0,
  refableUsageLogs: 0,
  midcodeProfile: 0,
  midcodeBalance: 0,
  midcodeStats: 0,
  midcodeTokens: 0,
  routerParkStats: 0,
}

const expectClassifiedAvailability = (data: AccountData) => {
  expect(data.todayStatsAvailability).toBeDefined()
  expect(data.todayStatsAvailability).toEqual(
    normalizeAccountTodayStatsAvailability(data.todayStatsAvailability),
  )

  for (const [metric, availability] of Object.entries(
    data.todayStatsAvailability!,
  )) {
    if (
      availability.reason === ACCOUNT_TODAY_METRIC_REASONS.LegacyUnclassified
    ) {
      const facts =
        metric === "consumption" ? data.settledConsumption : data.reportedIncome
      expect(["consumption", "income"]).toContain(metric)
      expect(facts?.length).toBeGreaterThan(0)
      expect(facts).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            amount: expect.objectContaining({ status: "known" }),
          }),
        ]),
      )
    }
    expect(Object.values(ACCOUNT_TODAY_METRIC_STATUSES)).toContain(
      availability.status,
    )
  }
}

type ProducerFamily = Exclude<
  SiteBackendFamily,
  typeof ACCOUNT_SITE_ADAPTER_FAMILIES.Unsupported
>

type ProducerFixture = {
  baseUrl: string
  authType: AuthTypeEnum
  expectedAvailability: AccountTodayStatsAvailability
  handlers: readonly HttpHandler[]
  expectRequests: (snapshotCount: number) => void
}

/**
 * Kimi is one producer family with two consoles, and each site type answers
 * only on its own account domain, so the family fixture cannot serve both.
 */
const kimiConsoleOriginBySiteType: Partial<Record<AccountSiteType, string>> = {
  [SITE_TYPES.KIMI]: "https://platform.kimi.com",
  [SITE_TYPES.KIMI_GLOBAL]: "https://platform.kimi.ai",
}

const compatibleQuotaFixture = {
  baseUrl: "https://new-api-family.example.invalid",
  authType: AuthTypeEnum.AccessToken,
  expectedAvailability: {
    consumption: nativeOnly,
    requests: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
    tokens: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
    income: nativeOnly,
  },
  handlers: [
    http.get("https://new-api-family.example.invalid/api/user/self", () =>
      HttpResponse.json({
        success: true,
        message: "",
        data: { id: "user-1", quota: 100 },
      }),
    ),
    http.get("https://new-api-family.example.invalid/api/log/self/stat", () => {
      collectedRequests.newApiStat += 1
      return HttpResponse.json({
        success: true,
        message: "",
        data: { quota: 25 },
      })
    }),
    http.get(
      "https://new-api-family.example.invalid/api/log/self",
      ({ request }) => {
        collectedRequests.newApiIncome += 1
        const isDoneHub = new URL(request.url).searchParams.has("log_type")
        return HttpResponse.json({
          success: true,
          message: "",
          data: isDoneHub
            ? { data: [], total_count: 0 }
            : new URL(request.url).searchParams.has("pageSize")
              ? []
              : { items: [], total: 0 },
        })
      },
    ),
  ],
  expectRequests: (snapshotCount: number) => {
    expect(collectedRequests.newApiStat).toBe(snapshotCount)
    expect(collectedRequests.newApiIncome).toBe(snapshotCount * 2)
  },
} satisfies ProducerFixture

const producerFixturesByFamily = {
  [ACCOUNT_SITE_ADAPTER_FAMILIES.WorkBuddy]: {
    baseUrl: "https://www.workbuddy.cn",
    authType: AuthTypeEnum.Cookie,
    expectedAvailability: {
      consumption: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      requests: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      tokens: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
    },
    handlers: [
      http.get("https://www.workbuddy.cn/console/account", () =>
        HttpResponse.json({ code: 0, data: { uid: "user-1" } }),
      ),
      http.post(
        "https://www.workbuddy.cn/billing/meter/get-user-resource-summary",
        () => HttpResponse.json({ code: 0, data: { TotalCredits: 5 } }),
      ),
    ],
    expectRequests: () => {},
  },
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Nofxone]: {
    baseUrl: "https://nofxone.com",
    authType: AuthTypeEnum.Cookie,
    expectedAvailability: {
      consumption: providerDay,
      requests: providerDay,
      tokens: providerDay,
      income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
    },
    handlers: [
      http.get("https://nofxone.com/api/auth/get-session", () =>
        HttpResponse.json({
          session: { userId: "user-1" },
          user: { id: "user-1", name: "User" },
        }),
      ),
      http.get("https://nofxone.com/en/dashboard", () =>
        HttpResponse.html(
          '<div data-slot="card"><div data-slot="card-description">Requests today</div><div data-slot="card-content"><p>0</p><p>0 tokens</p></div></div>',
        ),
      ),
    ],
    expectRequests: () => {},
  },

  [ACCOUNT_SITE_ADAPTER_FAMILIES.GptGod]: {
    baseUrl: "https://gptgod.online",
    authType: AuthTypeEnum.Cookie,
    expectedAvailability: {
      consumption: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      requests: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      tokens: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
    },
    handlers: [
      http.get("https://gptgod.online/api/user/info", () =>
        HttpResponse.json({
          code: 0,
          msg: "ok",
          data: {
            uid: 66348,
            email: "user@example.invalid",
            tokens: 10000,
            checkin: true,
            checkin_credits: { web: 2000, god_agent: 5000 },
            invite_code: "code",
          },
        }),
      ),
    ],
    expectRequests: () => {},
  },
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Pmplan]: {
    baseUrl: "https://plan.pmcat.top",
    authType: AuthTypeEnum.Cookie,
    expectedAvailability: {
      consumption: unavailable(ACCOUNT_TODAY_METRIC_REASONS.WrongPeriod),
      requests: unavailable(ACCOUNT_TODAY_METRIC_REASONS.WrongPeriod),
      tokens: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
    },
    handlers: [
      http.get("https://plan.pmcat.top/api/me", () =>
        HttpResponse.json({
          user: { id: 1, username: "sample" },
          checkin: { today: "2026-11-03" },
          daily_usage: [{ day: "11-03", requests: 3, cost_micro: 125000 }],
          plan: { name: "Lite" },
          usage: {
            h5_used: 0,
            h5_limit: 1000000,
            weekly_used: 0,
            weekly_limit: 2000000,
            monthly_used: 0,
            monthly_limit: 5000000,
            requests_30d: 0,
            tokens_30d: 0,
          },
        }),
      ),
    ],
    expectRequests: () => {},
  },
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Xiaoen]: {
    baseUrl: "https://free.supxh.xin",
    authType: AuthTypeEnum.Cookie,
    expectedAvailability: {
      consumption: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      requests: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      tokens: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
    },
    handlers: [
      http.get("https://free.supxh.xin/api/auth/me", () =>
        HttpResponse.json({
          success: true,
          data: {
            id: "user-1",
            username: "user",
            quota: 36000,
            permanentQuota: 36000,
            dailyQuota: 0,
            hasSignedInToday: true,
          },
        }),
      ),
    ],
    expectRequests: () => {},
  },
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Emrank]: {
    baseUrl: "https://emrank.tech",
    authType: AuthTypeEnum.Cookie,
    expectedAvailability: {
      consumption: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      requests: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      tokens: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
    },
    handlers: [
      http.get("https://emrank.tech/api/auth/session", () =>
        HttpResponse.json({
          authenticated: true,
          user: { id: 6088, username: "user", display_name: "User" },
        }),
      ),
      http.get("https://emrank.tech/api/account", () =>
        HttpResponse.json({ quota: "20000000", tokens_per_m: "1000000" }),
      ),
    ],
    expectRequests: () => {},
  },
  [ACCOUNT_SITE_ADAPTER_FAMILIES.RouterPark]: {
    baseUrl: "https://routerpark.com",
    authType: AuthTypeEnum.Cookie,
    // The console renders these counters as 今日用量, so they are the site's own
    // "today"; it publishes no per-day award total, leaving income unavailable.
    expectedAvailability: {
      consumption: providerDay,
      requests: providerDay,
      tokens: providerDay,
      income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
    },
    handlers: [
      http.get("https://routerpark.com/api/auth/session", () =>
        HttpResponse.json({
          user: {
            id: ROUTERPARK_CONFORMANCE_USER_ID,
            name: "user",
            email: "user@example.com",
          },
          expires: "2026-11-27T12:01:13.061Z",
        }),
      ),
      http.get("https://routerpark.com/api/user/stats", () => {
        collectedRequests.routerParkStats += 1
        return HttpResponse.json({
          success: true,
          data: {
            balance: { amount: 3000, amount_usd: "30.00" },
            usage: {
              daily_spend: 0,
              daily_spend_usd: "0.00",
              daily_requests: 0,
              daily_tokens: 0,
              daily_cache_hits: 0,
              monthly_spend: 0,
              monthly_spend_usd: "0.00",
              monthly_requests: 0,
              monthly_tokens: 0,
              monthly_cache_hits: 0,
              total_spend: 1250,
              total_spend_usd: "12.50",
              total_requests: 12,
              total_tokens: 4096,
            },
            limits: { daily_spend_limit: 10000 },
            remaining: { daily_spend_remaining: 10000 },
          },
        })
      }),
    ],
    expectRequests: (snapshotCount: number) => {
      expect(collectedRequests.routerParkStats).toBe(snapshotCount)
    },
  },
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Krill]: {
    baseUrl: "https://www.krill-code.com",
    authType: AuthTypeEnum.Cookie,
    expectedAvailability: {
      consumption: complete,
      requests: complete,
      tokens: complete,
      income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
    },
    handlers: [
      http.get("https://www.krill-code.com/api/auth/me", () =>
        HttpResponse.json({
          success: true,
          code: 0,
          data: {
            id: 7,
            email: "user@example.com",
            credit_balance_usd: "0.000000",
            enterprise_memberships: [],
          },
        }),
      ),
      http.get("https://www.krill-code.com/api/subscription", () =>
        HttpResponse.json({
          success: true,
          code: 0,
          data: {
            subscriptions: [],
            summary: {
              total_daily_quota_usd: "0",
              total_used_usd: "0",
              total_remaining_usd: "0",
              total_forwarded_remaining_usd: "0",
              entry_route_keys: [],
              subscription_end_at: null,
            },
            credit_balance_usd: "0.000000",
            welfare_balance_usd: "0",
            request_count_quota: null,
            freeze_policy: {
              enabled: true,
              free_mode: false,
              can_freeze: false,
            },
          },
        }),
      ),
      http.post("https://www.krill-code.com/api/request-logs/stats", () =>
        HttpResponse.json({
          success: true,
          code: 0,
          data: {
            total_requests: 0,
            success_requests: 0,
            failed_requests: 0,
            input_tokens: 0,
            cache_creation_input_tokens: 0,
            cache_read_input_tokens: 0,
            output_tokens: 0,
            total_tokens: 0,
            total_cost_usd: "0",
            rpm: 0,
            peak_rpm: 0,
            tpm: 0,
            range_start: "2026-10-14T16:00:00Z",
            range_end: "2026-10-14T23:59:59Z",
            bucket_seconds: 3600,
            trend: [],
          },
        }),
      ),
    ],
    expectRequests: () => {},
  },
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Apione]: {
    baseUrl: "https://apione.ai",
    authType: AuthTypeEnum.Cookie,
    expectedAvailability: {
      consumption: unavailable(ACCOUNT_TODAY_METRIC_REASONS.NotCollected),
      requests: unavailable(ACCOUNT_TODAY_METRIC_REASONS.NotCollected),
      tokens: unavailable(ACCOUNT_TODAY_METRIC_REASONS.NotCollected),
      income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.NotCollected),
    },
    handlers: [],
    expectRequests: () => undefined,
  },
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Daya]: {
    baseUrl: "https://api.dayaai.com",
    authType: AuthTypeEnum.Cookie,
    expectedAvailability: {
      consumption: complete,
      requests: complete,
      tokens: complete,
      income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
    },
    handlers: [
      http.get("https://api.dayaai.com/api/v1/auth/me", () =>
        HttpResponse.json({
          code: 0,
          message: "success",
          data: {
            id: 615,
            username: "daya-test-user",
            balance: 3.5,
            status: "active",
          },
        }),
      ),
      http.get("https://api.dayaai.com/api/v1/usage/dashboard/stats", () =>
        HttpResponse.json({
          code: 0,
          message: "success",
          data: {
            total_api_keys: 1,
            active_api_keys: 1,
            total_requests: 0,
            total_input_tokens: 0,
            total_output_tokens: 0,
            total_cache_creation_tokens: 0,
            total_cache_read_tokens: 0,
            total_tokens: 0,
            total_cost: 0,
            total_actual_cost: 0,
            today_requests: 0,
            today_input_tokens: 0,
            today_output_tokens: 0,
            today_cache_creation_tokens: 0,
            today_cache_read_tokens: 0,
            today_tokens: 0,
            today_cost: 0,
            today_actual_cost: 0,
            average_duration_ms: 0,
            rpm: 0,
            tpm: 0,
          },
        }),
      ),
    ],
    expectRequests: () => {},
  },
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Pmapi]: {
    baseUrl: "https://pmcat.top",
    authType: AuthTypeEnum.AccessToken,
    expectedAvailability: {
      consumption: providerDay,
      requests: providerDay,
      tokens: providerDay,
      income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
    },
    handlers: [
      http.get("https://pmcat.top/api/me", () =>
        HttpResponse.json({
          success: true,
          message: "",
          data: {
            id: 10171,
            username: "pm-test-user",
            quota: 0,
            used_quota: 0,
            checked_in_today: false,
          },
        }),
      ),
      http.get("https://pmcat.top/api/me/stats", () =>
        HttpResponse.json({
          success: true,
          message: "",
          data: {
            models: [],
            rpm: 0,
            series: [],
            today: { latency: 0, quota: 0, requests: 0, tokens: 0 },
            token_count: 0,
          },
        }),
      ),
    ],
    expectRequests: () => {},
  },
  [ACCOUNT_SITE_ADAPTER_FAMILIES.FoxCode]: {
    baseUrl: "https://foxcode.rjj.cc",
    authType: AuthTypeEnum.Cookie,
    expectedAvailability: {
      consumption: unavailable(ACCOUNT_TODAY_METRIC_REASONS.NotCollected),
      requests: unavailable(ACCOUNT_TODAY_METRIC_REASONS.NotCollected),
      tokens: unavailable(ACCOUNT_TODAY_METRIC_REASONS.NotCollected),
      income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.NotCollected),
    },
    handlers: [
      http.get("https://foxcode.rjj.cc/api/auth/me", () =>
        HttpResponse.json({
          success: true,
          data: { user: { id: "user-1", name: "Work" } },
        }),
      ),
      http.get("https://foxcode.rjj.cc/api/user/dashboard", () =>
        HttpResponse.json({
          success: true,
          data: {
            user: { id: "user-1", name: "Work" },
            subscription: { active: [] },
          },
        }),
      ),
      http.get("https://foxcode.rjj.cc/api/user/quota/usage", () =>
        HttpResponse.json({
          success: true,
          data: { records: [], pagination: { page: 1, pages: 1 } },
        }),
      ),
    ],
    expectRequests: () => {},
  },
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Dahl]: {
    baseUrl: "https://inference.dahl.global",
    authType: AuthTypeEnum.Cookie,
    expectedAvailability: {
      consumption: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      requests: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      tokens: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
    },
    handlers: [
      http.get("https://inference.dahl.global/v1/account", () =>
        HttpResponse.json({
          user: {
            user_id: "00000000-0000-4000-8000-000000000001",
            username: "sample",
          },
          token_balance: 100000000,
          tokens_on_keys: 0,
        }),
      ),
      http.get("https://inference.dahl.global/v1/account/usage", () =>
        HttpResponse.json({
          total_input_tokens: 0,
          total_output_tokens: 0,
          total_requests: 0,
        }),
      ),
    ],
    expectRequests: () => {},
  },
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Cubence]: {
    baseUrl: "https://cubence.com",
    authType: AuthTypeEnum.Cookie,
    expectedAvailability: {
      consumption: complete,
      requests: complete,
      tokens: complete,
      income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
    },
    handlers: [
      http.get("https://cubence.com/api/v1/auth/me", ({ request }) => {
        expect(request.headers.get("cookie")).toBe("token=browser-account")
        collectedRequests.cubenceAccount += 1
        return HttpResponse.json({
          user: {
            id: 7,
            username: "Example",
            active: true,
            normal_balance: 1000000,
          },
        })
      }),
      http.get(
        "https://cubence.com/api/v1/analytics/apikeys/hourly-usage",
        () =>
          HttpResponse.json({
            code: 200,
            range: "today",
            as_of: new Date(Date.now()).toISOString(),
            window_start: `${new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10)}T00:00:00+08:00`,
            summary: {
              cost: 10,
              calls: 1,
              tokens: 5,
              input_tokens: 2,
              output_tokens: 3,
              cache_read_tokens: 0,
              cache_creation_tokens: 0,
            },
          }),
      ),
    ],
    expectRequests: (snapshotCount: number) => {
      expect(collectedRequests.cubenceAccount).toBe(snapshotCount)
    },
  },
  [ACCOUNT_SITE_ADAPTER_FAMILIES.FreeModel]: {
    baseUrl: "https://freemodel.dev",
    authType: AuthTypeEnum.Cookie,
    expectedAvailability: {
      consumption: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      requests: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      tokens: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
    },
    handlers: [
      http.get("https://freemodel.dev/api/auth/me", () =>
        HttpResponse.json({ user: { id: 7, name: "Example" } }),
      ),
      http.get("https://freemodel.dev/api/billing", () => {
        collectedRequests.freeModelAccount += 1
        return HttpResponse.json({
          creditCents: 125,
          signupCreditCents: 0,
          subscription: { planId: "free", status: "canceled" },
        })
      }),
      http.get("https://freemodel.dev/api/usage", () =>
        HttpResponse.json({
          window5h: { usedCents: 0, limitCents: 0 },
          windowWeek: { usedCents: 0, limitCents: 0 },
        }),
      ),
    ],
    expectRequests: (snapshotCount: number) => {
      expect(collectedRequests.freeModelAccount).toBe(snapshotCount)
    },
  },
  [ACCOUNT_SITE_ADAPTER_FAMILIES.NewApiFamily]: compatibleQuotaFixture,
  [ACCOUNT_SITE_ADAPTER_FAMILIES.ShellApiFamily]: compatibleQuotaFixture,
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Sub2Api]: {
    baseUrl: "https://sub2api.example.invalid",
    authType: AuthTypeEnum.AccessToken,
    expectedAvailability: {
      consumption: providerDay,
      requests: providerDay,
      tokens: providerDay,
      income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
    },
    handlers: [
      http.get("https://sub2api.example.invalid/api/v1/auth/me", () =>
        HttpResponse.json({
          code: 0,
          message: "ok",
          data: { id: 1, username: "example-user", balance: 1 },
        }),
      ),
      http.get("https://sub2api.example.invalid/api/v1/usage/stats", () => {
        collectedRequests.sub2ApiUsage += 1
        return HttpResponse.json({
          code: 0,
          message: "ok",
          data: {
            total_requests: 2,
            total_input_tokens: 3,
            total_output_tokens: 4,
            total_actual_cost: 0.25,
          },
        })
      }),
    ],
    expectRequests: (snapshotCount: number) => {
      expect(collectedRequests.sub2ApiUsage).toBe(snapshotCount)
    },
  },
  [ACCOUNT_SITE_ADAPTER_FAMILIES.VoApiV2]: {
    baseUrl: "https://voapi-v2.example.invalid",
    authType: AuthTypeEnum.AccessToken,
    expectedAvailability: {
      consumption: complete,
      requests: complete,
      tokens: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
    },
    handlers: [
      http.get("https://voapi-v2.example.invalid/api/user/info", () =>
        HttpResponse.json({
          code: 0,
          data: { id: 1, basicBalance: 1, bindBalance: 0 },
        }),
      ),
      http.get("https://voapi-v2.example.invalid/api/dash/statistics", () => {
        collectedRequests.voApiV2Stats += 1
        return HttpResponse.json({
          code: 0,
          data: {
            d: {
              requests: 2,
              usedBasicBalance: 0.25,
              usedBindBalance: 0,
            },
          },
        })
      }),
    ],
    expectRequests: (snapshotCount: number) => {
      expect(collectedRequests.voApiV2Stats).toBe(snapshotCount)
    },
  },
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Aihubmix]: {
    baseUrl: "https://aihubmix.com",
    authType: AuthTypeEnum.AccessToken,
    expectedAvailability: {
      consumption: unavailable(ACCOUNT_TODAY_METRIC_REASONS.WrongPeriod),
      requests: unavailable(ACCOUNT_TODAY_METRIC_REASONS.WrongPeriod),
      tokens: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
    },
    handlers: [
      http.get("https://aihubmix.com/api/user/self", () => {
        collectedRequests.aihubmixAccount += 1
        return HttpResponse.json({
          success: true,
          message: "",
          data: { username: "example-user", quota: 100 },
        })
      }),
    ],
    expectRequests: (snapshotCount: number) => {
      expect(collectedRequests.aihubmixAccount).toBe(snapshotCount)
    },
  },
  [ACCOUNT_SITE_ADAPTER_FAMILIES.SharedChat]: {
    baseUrl: "https://sharedchat.example.invalid",
    authType: AuthTypeEnum.Cookie,
    expectedAvailability: {
      consumption: unavailable(ACCOUNT_TODAY_METRIC_REASONS.NotCollected),
      requests: unavailable(ACCOUNT_TODAY_METRIC_REASONS.NotCollected),
      tokens: unavailable(ACCOUNT_TODAY_METRIC_REASONS.NotCollected),
      income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
    },
    handlers: [
      http.get("https://sharedchat.example.invalid/frontend-api/getme", () => {
        collectedRequests.sharedChatProfile += 1
        return HttpResponse.json({
          code: 1,
          data: { id: "user-1", name: "member" },
        })
      }),
      http.get(
        "https://sharedchat.example.invalid/frontend-api/vibe-code/quota",
        () => {
          collectedRequests.sharedChatUsage += 1
          return HttpResponse.json({
            code: 1,
            msg: "success",
            data: {
              codex: {
                subscriptions: { remainingAmount: 1 },
                currentUsage: {
                  totalRequests: 2,
                  totalTokens: 3,
                  totalCost: 0.25,
                },
              },
            },
          })
        },
      ),
    ],
    expectRequests: (snapshotCount: number) => {
      // Direct reads only fetch quota. Saved refresh verifies identity first.
      expect(collectedRequests.sharedChatProfile).toBe(snapshotCount - 1)
      expect(collectedRequests.sharedChatUsage).toBe(snapshotCount)
    },
  },
  [ACCOUNT_SITE_ADAPTER_FAMILIES.OpenRouter]: {
    baseUrl: "https://mirror.example.invalid",
    authType: AuthTypeEnum.AccessToken,
    expectedAvailability: {
      consumption: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      requests: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      tokens: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
    },
    handlers: [
      http.get("https://openrouter.ai/api/v1/credits", () => {
        collectedRequests.openRouterCredits += 1
        return HttpResponse.json({
          data: { total_credits: 10, total_usage: 2 },
        })
      }),
    ],
    expectRequests: (snapshotCount: number) => {
      expect(collectedRequests.openRouterCredits).toBe(snapshotCount)
    },
  },
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Requesty]: {
    baseUrl: "https://app.requesty.ai",
    authType: AuthTypeEnum.AccessToken,
    expectedAvailability: {
      consumption: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      requests: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      tokens: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
    },
    handlers: [
      http.get("https://api-v2.requesty.ai/v1/manage/org", () => {
        collectedRequests.requestyOrg += 1
        return HttpResponse.json({ name: "example-org", balance: "12.5" })
      }),
    ],
    expectRequests: (snapshotCount: number) => {
      expect(collectedRequests.requestyOrg).toBe(snapshotCount)
    },
  },
  [ACCOUNT_SITE_ADAPTER_FAMILIES.TrustedRouter]: {
    baseUrl: "https://trustedrouter.com",
    authType: AuthTypeEnum.AccessToken,
    expectedAvailability: {
      consumption: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      requests: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      tokens: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
    },
    handlers: [
      http.get("https://trustedrouter.com/v1/credits", () => {
        collectedRequests.trustedRouterCredits += 1
        return HttpResponse.json({
          data: {
            total_credits_microdollars: 20_000_000,
            total_usage_microdollars: 7_000_000,
            reserved_microdollars: 500_000,
            available_microdollars: 12_500_000,
          },
        })
      }),
    ],
    expectRequests: (snapshotCount: number) => {
      expect(collectedRequests.trustedRouterCredits).toBe(snapshotCount)
    },
  },
  [ACCOUNT_SITE_ADAPTER_FAMILIES.VercelAiGateway]: {
    // The saved URL stays the console origin; credits answer on the gateway.
    baseUrl: "https://vercel.com",
    authType: AuthTypeEnum.AccessToken,
    expectedAvailability: {
      // Spend reports are plan-gated, so no today window is published.
      consumption: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      requests: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      tokens: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
    },
    handlers: [
      http.get("https://ai-gateway.vercel.sh/v1/credits", ({ request }) => {
        collectedRequests.vercelAiGatewayCredits += 1
        // The team must be named on the request; the access token alone is
        // rejected by the deployment.
        expect(new URL(request.url).searchParams.get("teamId")).toBe("user-1")
        return HttpResponse.json({ balance: "12.5", total_used: "3" })
      }),
    ],
    expectRequests: (snapshotCount: number) => {
      expect(collectedRequests.vercelAiGatewayCredits).toBe(snapshotCount)
    },
  },
  [ACCOUNT_SITE_ADAPTER_FAMILIES.RightCode]: {
    baseUrl: "https://right-code.example.invalid",
    authType: AuthTypeEnum.AccessToken,
    expectedAvailability: {
      consumption: providerDay,
      requests: providerDay,
      tokens: providerDay,
      income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
    },
    handlers: [
      http.get("https://right-code.example.invalid/auth/me", () => {
        collectedRequests.rightCodeAccount += 1
        return HttpResponse.json({
          id: 1,
          username: "example-user",
          user_token: "account-token",
          balance: 1,
        })
      }),
      http.get(
        "https://right-code.example.invalid/use-log/stats",
        ({ request }) => {
          const query = new URL(request.url).searchParams
          collectedRequests.rightCodeTodayStats += 1
          return HttpResponse.json({
            total_requests: 2,
            total_tokens: 3,
            total_cost: 0.5,
            start_date: `${query.get("start_date")}T00:00`,
            end_date: `${query.get("end_date")}T00:00`,
          })
        },
      ),
      http.get(
        "https://right-code.example.invalid/use-log/stats/overall",
        () => {
          collectedRequests.rightCodeOverall += 1
          return HttpResponse.json({
            total_requests: 5,
            total_tokens: 6,
            total_cost: 0.25,
            period_days: 0,
            note: "统计范围为全部历史",
          })
        },
      ),
      http.get("https://right-code.example.invalid/subscriptions/list", () =>
        HttpResponse.json({ subscriptions: [], total: 0 }),
      ),
      http.get(
        "https://right-code.example.invalid/subscriptions/summary/total",
        () =>
          HttpResponse.json({
            total_quota: 0,
            used_quota: 0,
            remaining_quota: 0,
            active_subscription_count: 0,
          }),
      ),
    ],
    expectRequests: (snapshotCount: number) => {
      expect(collectedRequests.rightCodeAccount).toBe(snapshotCount)
      expect(collectedRequests.rightCodeTodayStats).toBe(snapshotCount)
      expect(collectedRequests.rightCodeOverall).toBe(snapshotCount)
    },
  },
  [ACCOUNT_SITE_ADAPTER_FAMILIES.KimiOpenPlatform]: {
    baseUrl: "https://platform.kimi.ai",
    authType: AuthTypeEnum.AccessToken,
    expectedAvailability: {
      consumption: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      requests: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      tokens: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
    },
    handlers: [
      http.get(/^https:\/\/platform\.kimi\.(?:com|ai)\/api$/, ({ request }) => {
        collectedRequests.kimiAccount += 1
        const endpoint = new URL(request.url).searchParams.get("endpoint")
        if (endpoint !== "organizationAccountInfo") {
          return HttpResponse.json(
            { code: 404, message: "unexpected" },
            { status: 404 },
          )
        }
        return HttpResponse.json({
          code: 0,
          data: {
            cur: 1,
            voucher_cur: 0,
            acc: 0,
            voucher_acc: 0,
            voucher_expired: 0,
            recharge_bonus_percent: 0,
            use: 0,
            today_consume: 0.25,
          },
        })
      }),
    ],
    expectRequests: (snapshotCount: number) => {
      expect(collectedRequests.kimiAccount).toBe(snapshotCount)
    },
  },
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Grsai]: {
    // The console serves its frontend and its data API from different hosts, so
    // the account's own origin is not where the adapter reads from.
    baseUrl: "https://grsai.com",
    authType: AuthTypeEnum.AccessToken,
    expectedAvailability: {
      consumption: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      // The deployment reports no request, token or income series at all.
      requests: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      tokens: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
    },
    handlers: [
      http.post("https://eb.grsaiapi.com/client/common/getConfig", () =>
        HttpResponse.json({
          code: 0,
          msg: "success",
          data: {
            token: "grsai-session-token",
            kis: "kis-blob",
            ra1: "ra1",
            ra2: "ra2",
            random: "1234567890",
            isAuth: true,
          },
        }),
      ),
      http.post("https://eb.grsaiapi.com/client/grsai/getUserInfo", () =>
        HttpResponse.json({
          code: 0,
          msg: "success",
          data: {
            id: "user-1",
            mail: "example@example.invalid",
            credits: 5000,
          },
        }),
      ),
      http.post("https://eb.grsaiapi.com/client/grsai/getDashboardData", () => {
        collectedRequests.grsaiAccount += 1
        return HttpResponse.json({
          code: 0,
          msg: "success",
          data: { credits: 5000, todayConsumed: 1000, totalConsumed: 250000 },
        })
      }),
    ],
    expectRequests: (snapshotCount: number) => {
      expect(collectedRequests.grsaiAccount).toBe(snapshotCount)
    },
  },
  [ACCOUNT_SITE_ADAPTER_FAMILIES.RelayFor]: {
    baseUrl: "https://relayfor.example.invalid",
    authType: AuthTypeEnum.AccessToken,
    expectedAvailability: {
      consumption: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      requests: complete,
      tokens: complete,
      income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
    },
    handlers: [
      http.get("https://relayfor.example.invalid/api/user/timed-quotas", () =>
        HttpResponse.error(),
      ),
      http.get("https://relayfor.example.invalid/api/user/overview", () => {
        collectedRequests.relayForAccount += 1
        return HttpResponse.json({
          user: {
            id: 1,
            username: "relay-user",
            quota: 500000,
            role: 1,
          },
          today: {
            requests: 5,
            tokens: 100,
            quota: 2500,
          },
          requests: 50,
          token_count: 1000,
          total_quota: 25000,
        })
      }),
    ],
    expectRequests: (snapshotCount: number) => {
      expect(collectedRequests.relayForAccount).toBe(snapshotCount)
    },
  },
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Novita]: {
    // The console origin stays on novita.ai while the account reads go to the
    // key-authenticated OpenAPI on api.novita.ai.
    baseUrl: "https://novita.example.invalid",
    authType: AuthTypeEnum.AccessToken,
    expectedAvailability: {
      consumption: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      requests: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      tokens: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
    },
    handlers: [
      http.get(
        "https://api.novita.ai/openapi/v1/billing/balance/detail",
        () => {
          collectedRequests.novitaBalance += 1
          return HttpResponse.json({
            availableBalance: "1000000",
            cashBalance: "800000",
            creditLimit: "200000",
            pendingCharges: "0",
            outstandingInvoices: "0",
          })
        },
      ),
    ],
    expectRequests: (snapshotCount: number) => {
      expect(collectedRequests.novitaBalance).toBe(snapshotCount)
    },
  },
  [ACCOUNT_SITE_ADAPTER_FAMILIES.AiMlApi]: {
    // Balance and today's usage come from the saved-key API host, not from
    // the console origin the user adds.
    baseUrl: "https://aimlapi.com",
    authType: AuthTypeEnum.AccessToken,
    expectedAvailability: {
      consumption: complete,
      requests: complete,
      tokens: complete,
      // The deployment reports no income series at all.
      income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
    },
    handlers: [
      http.get("https://api.aimlapi.com/v2/billing", () => {
        collectedRequests.aimlApiBilling += 1
        return HttpResponse.json({ current_balance: 4, currency: "USD" })
      }),
      http.get("https://api.aimlapi.com/v2/usage/detail", () =>
        HttpResponse.json({
          api_key_prefix: null,
          start: "2026-10-24T00:00:00.000Z",
          end: "2026-10-25T00:00:00.000Z",
          spend: 1,
          currency: "USD",
          requests: 2,
          models: [],
          groups: [
            {
              day: "2026-10-24",
              spend: 1,
              tokens: { input: 10, output: 20, total: 30 },
              requests: { total: 2, charged: 2, succeeded: 2, failed: 0 },
            },
          ],
        }),
      ),
    ],
    expectRequests: (snapshotCount: number) => {
      expect(collectedRequests.aimlApiBilling).toBe(snapshotCount)
    },
  },
  [ACCOUNT_SITE_ADAPTER_FAMILIES.NanoGPT]: {
    // The saved inference key reads its account routes on the documented direct
    // API host, not on the console origin the account is stored against.
    baseUrl: "https://nano-gpt.example.invalid",
    authType: AuthTypeEnum.AccessToken,
    expectedAvailability: {
      // The only usage contract is a key-scoped UTC aggregate with no day
      // boundary, so no per-day series is claimed.
      consumption: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      requests: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      tokens: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
    },
    handlers: [
      http.post("https://api.nano-gpt.com/api/check-balance", () => {
        collectedRequests.nanoGptBalance += 1
        return HttpResponse.json({
          usd_balance: "12.5",
          nano_balance: "0",
          nanoDepositAddress: NANOGPT_CONFORMANCE_DEPOSIT_ADDRESS,
        })
      }),
      http.get("https://api.nano-gpt.com/api/v1/usage", () =>
        HttpResponse.json({
          object: "usage",
          totals: {
            requests: 3,
            costUsd: 0.25,
            netCostUsd: 0.2,
            totalTokens: 4096,
          },
        }),
      ),
      http.get("https://api.nano-gpt.com/api/subscription/v1/usage", () =>
        HttpResponse.json({
          active: false,
          state: "inactive",
          limits: {
            dailyInputTokens: null,
            weeklyInputTokens: null,
            dailyImages: null,
          },
        }),
      ),
    ],
    expectRequests: (snapshotCount: number) => {
      expect(collectedRequests.nanoGptBalance).toBe(snapshotCount)
    },
  },
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Bananarouter]: {
    baseUrl: "https://bananarouter.com",
    authType: AuthTypeEnum.AccessToken,
    expectedAvailability: {
      consumption: unavailable(ACCOUNT_TODAY_METRIC_REASONS.WrongPeriod),
      requests: unavailable(ACCOUNT_TODAY_METRIC_REASONS.WrongPeriod),
      tokens: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
    },
    handlers: [
      http.get("https://bananarouter.com/api/user/profile", () =>
        HttpResponse.json({
          id: 2651,
          username: "probe-user",
          email: "probe@example.com",
          balance: 333,
          creditLimit: 0,
        }),
      ),
      http.get("https://bananarouter.com/api/user/stats/overview", () => {
        collectedRequests.bananarouterOverview += 1
        return HttpResponse.json({
          balance: 333,
          creditLimit: 0,
          totalHistoryCost: 900,
          requestCount: 12,
          successRate: 0.75,
          avgLatencySec: 16,
          totalCost: 120,
        })
      }),
      http.get("https://bananarouter.com/api/user/request-logs", () =>
        HttpResponse.json({
          items: [],
          page: 1,
          pageSize: 1,
          total: 0,
          totalPages: 0,
          summary: {
            totalUserAmount: 0,
            requestCount: 12,
            todayRequestCount: 4,
            lastMinuteRequestCount: 0,
          },
        }),
      ),
    ],
    expectRequests: (snapshotCount: number) => {
      expect(collectedRequests.bananarouterOverview).toBe(snapshotCount)
    },
  },
  [ACCOUNT_SITE_ADAPTER_FAMILIES.TeamRouter]: {
    baseUrl: "https://teamorouter.example.invalid",
    authType: AuthTypeEnum.AccessToken,
    expectedAvailability: {
      consumption: unavailable(ACCOUNT_TODAY_METRIC_REASONS.WrongPeriod),
      // The gateway's usage rollup carries tokens and cost only; its own
      // "requests" column is a discount-sample count, so no request total and no
      // income figure are reported.
      requests: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      tokens: unavailable(ACCOUNT_TODAY_METRIC_REASONS.WrongPeriod),
      income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
    },
    handlers: [
      http.get("https://teamorouter.example.invalid/api/user/me", () =>
        HttpResponse.json({ user_id: "user-1", username: "user-1" }),
      ),
      http.get("https://teamorouter.example.invalid/v1/orgs/current", () =>
        HttpResponse.json({
          code: "ok",
          message: "ok",
          data: { current_org: { org_id: "1", name: "Personal" } },
        }),
      ),
      http.get(
        "https://teamorouter.example.invalid/v1/billing/me/balance",
        () => {
          collectedRequests.teamRouterBalance += 1
          return HttpResponse.json({
            code: 0,
            message: "success",
            data: {
              total_balance: "1.00000000",
              available_balance: "1.00000000",
              frozen_balance: "0.00000000",
              lifetime_spent: "0.00000000",
              currency: "USD",
              status: "ACTIVE",
            },
          })
        },
      ),
      http.get(
        "https://teamorouter.example.invalid/v1/orgs/1/usage/summary",
        () =>
          HttpResponse.json({
            code: "ok",
            message: "ok",
            data: {
              daily: [],
              models: [],
              total_cost: "0.00000000",
              total_prompt_tokens: 0,
              total_completion_tokens: 0,
            },
          }),
      ),
    ],
    expectRequests: (snapshotCount: number) => {
      expect(collectedRequests.teamRouterBalance).toBe(snapshotCount)
    },
  },
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Refable]: {
    baseUrl: "https://refable.example.invalid",
    authType: AuthTypeEnum.Cookie,
    expectedAvailability: {
      consumption: complete,
      requests: complete,
      tokens: complete,
      income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
    },
    handlers: [
      http.get(`${"https://refable.example.invalid"}/api/auth/me`, () =>
        HttpResponse.json({
          code: 1,
          message: "ok",
          data: {
            id: 1,
            username: "refable-conformance",
            balance: "2.5",
            used_amount: "0.5",
          },
        }),
      ),
      http.post(`${"https://refable.example.invalid"}/api/auth/refresh`, () =>
        HttpResponse.json({
          code: 1,
          message: "ok",
          data: {
            access_token: "refable-conformance-access",
            refresh_token: "rotated",
          },
        }),
      ),
      http.get(`${"https://refable.example.invalid"}/api/usage/logs`, () => {
        collectedRequests.refableUsageLogs += 1
        return HttpResponse.json({
          code: 1,
          message: "ok",
          data: {
            list: [],
            total: 0,
            page: 1,
            size: 1,
            summary: {
              requests: 4,
              success: 4,
              failed: 0,
              input_tokens: 10,
              output_tokens: 20,
              cache_read_tokens: 0,
              cache_write_tokens: 0,
              cache_tokens: 0,
              total_tokens: 30,
              cost: 1.5,
              avg_ms: 0,
            },
          },
        })
      }),
    ],
    expectRequests: (snapshotCount: number) => {
      expect(collectedRequests.refableUsageLogs).toBe(snapshotCount)
    },
  },
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Midcode]: {
    // The console origin serves the account routes, its own today counters and
    // the per-model token window.
    baseUrl: "https://midcode.example.invalid",
    authType: AuthTypeEnum.AccessToken,
    expectedAvailability: {
      consumption: unavailable(ACCOUNT_TODAY_METRIC_REASONS.LegacyUnclassified),
      requests: complete,
      tokens: complete,
      income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
    },
    handlers: [
      http.get("https://midcode.example.invalid/api/user/profile", () => {
        collectedRequests.midcodeProfile += 1
        return HttpResponse.json({
          id: 404,
          username: "limb",
          email: "user@example.invalid",
          role: "user",
          group: "",
        })
      }),
      http.get("https://midcode.example.invalid/api/user/balance", () => {
        collectedRequests.midcodeBalance += 1
        return HttpResponse.json({
          balance_credits: 36_000_000,
          balance_cny: 36,
        })
      }),
      http.get("https://midcode.example.invalid/api/user/stats", () => {
        collectedRequests.midcodeStats += 1
        return HttpResponse.json({
          today_consumed: 500_000,
          total_consumed: 1_000_000,
          daily_credits: [{ day: midcodeTodayLabel(), credits: 500_000 }],
          daily_requests: [{ day: midcodeTodayLabel(), success: 3, failed: 1 }],
        })
      }),
      http.get("https://midcode.example.invalid/api/user/stats/tokens", () => {
        collectedRequests.midcodeTokens += 1
        return HttpResponse.json({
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
        })
      }),
    ],
    expectRequests: (snapshotCount: number) => {
      expect(collectedRequests.midcodeProfile).toBe(snapshotCount)
      expect(collectedRequests.midcodeBalance).toBe(snapshotCount)
      expect(collectedRequests.midcodeStats).toBe(snapshotCount)
      expect(collectedRequests.midcodeTokens).toBe(snapshotCount)
    },
  },
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Weiwan]: {
    baseUrl: "https://weiwan.me",
    authType: AuthTypeEnum.Cookie,
    expectedAvailability: {
      consumption: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      requests: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      tokens: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
    },
    handlers: [
      http.get("https://weiwan.me/api/storefront/session", () =>
        HttpResponse.json({
          success: true,
          message: "",
          data: {
            authenticated: true,
            user: { id: 1, username: "user-1" },
          },
        }),
      ),
      http.get("https://weiwan.me/api/storefront/account", () =>
        HttpResponse.json({
          success: true,
          message: "",
          data: {
            site_id: "qiyu",
            unit: "点",
            remaining_count: 40,
            paid_count: 0,
            gift_count: 40,
            usage_count: 0,
          },
        }),
      ),
    ],
    expectRequests: () => undefined,
  },
} satisfies Record<ProducerFamily, ProducerFixture>

const getProducerFixture = (siteType: AccountSiteType): ProducerFixture => {
  const family = getSiteTypeCapabilities(siteType).family
  if (!family || family === ACCOUNT_SITE_ADAPTER_FAMILIES.Unsupported) {
    throw new Error(`Missing producer family metadata for ${siteType}`)
  }
  return producerFixturesByFamily[family]
}

const resolveConformanceBaseUrl = (siteType: AccountSiteType): string =>
  kimiConsoleOriginBySiteType[siteType] ?? getProducerFixture(siteType).baseUrl

const createRequest = (siteType: AccountSiteType) => {
  const fixture = getProducerFixture(siteType)
  return {
    directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
    baseUrl: resolveConformanceBaseUrl(siteType),
    accountId: `account-${siteType}`,
    auth: {
      authType: fixture.authType,
      userId:
        siteType === SITE_TYPES.BANANAROUTER
          ? "2651"
          : siteType === SITE_TYPES.DAHL
            ? "00000000-0000-4000-8000-000000000001"
            : siteType === SITE_TYPES.FREEMODEL ||
                siteType === SITE_TYPES.CUBENCE ||
                siteType === SITE_TYPES.KRILL
              ? "7"
              : siteType === SITE_TYPES.EMRANK
                ? "6088"
                : siteType === SITE_TYPES.DAYA
                  ? "615"
                  : siteType === SITE_TYPES.PMAPI
                    ? "10171"
                    : siteType === SITE_TYPES.PMPLAN ||
                        siteType === SITE_TYPES.REFABLE ||
                        siteType === SITE_TYPES.SUB2API ||
                        siteType === SITE_TYPES.WEIWAN ||
                        siteType === SITE_TYPES.VO_API_V2
                      ? "1"
                      : siteType === SITE_TYPES.NANOGPT
                        ? NANOGPT_CONFORMANCE_DEPOSIT_ADDRESS
                        : siteType === SITE_TYPES.MIDCODE
                          ? "404"
                          : siteType === SITE_TYPES.ROUTERPARK
                            ? ROUTERPARK_CONFORMANCE_USER_ID
                            : siteType === SITE_TYPES.GPTGOD
                              ? "66348"
                              : "user-1",
      accessToken:
        siteType === SITE_TYPES.TEAMO_ROUTER
          ? "sk-teamo-account-token"
          : "account-token",
      ...(siteType === SITE_TYPES.WEIWAN ? { cookie: "session=test" } : {}),
    },
    checkIn: buildCheckInConfig(),
    includeTodayCashflow: true,
    // AI/ML API keeps billing behind the account's regular API key; production
    // callers carry it on the request from the saved account.
    ...(getSiteTypeCapabilities(siteType).family ===
    ACCOUNT_SITE_ADAPTER_FAMILIES.AiMlApi
      ? { aimlApiKey: "regular-api-key" }
      : {}),
    ...(getSiteTypeCapabilities(siteType).family ===
    ACCOUNT_SITE_ADAPTER_FAMILIES.KimiOpenPlatform
      ? {
          kimiOpenPlatformAuth: {
            accessToken: "account-token",
            refreshToken: "refresh-token",
            organizationId: "org-1",
          },
        }
      : {}),
  }
}

/**
 * Kimi reloads its saved console session by account id and rejects the request
 * when that account's site type, origin, identity, or session has moved on, so
 * that path needs the stored account its production callers always have.
 */
const createStoredKimiAccount = async (
  siteType: AccountSiteType,
  baseUrl: string,
) =>
  accountStorageTestSurface.addAccount({
    site_name: `Conformance ${siteType}`,
    site_url: baseUrl,
    site_type: siteType,
    health: { status: SiteHealthStatus.Healthy },
    authType: AuthTypeEnum.AccessToken,
    disabled: false,
    excludeFromTotalBalance: false,
    excludeFromTodayIncome: false,
    exchange_rate: DEFAULT_USD_TO_CNY_RATE,
    notes: "",
    tagIds: [],
    checkIn: buildCheckInConfig(),
    last_sync_time: 0,
    account_info: {
      id: "user-1",
      access_token: "account-token",
      username: "user-1",
      quota: 0,
      today_prompt_tokens: 0,
      today_completion_tokens: 0,
      today_quota_consumption: 0,
      today_requests_count: 0,
      today_income: 0,
    },
    kimiOpenPlatformAuth: {
      refreshToken: "refresh-token",
      organizationId: "org-1",
    },
  })

const createAccountScopedRequest = async (siteType: AccountSiteType) => {
  const request = createRequest(siteType)
  if (
    getSiteTypeCapabilities(siteType).family !==
    ACCOUNT_SITE_ADAPTER_FAMILIES.KimiOpenPlatform
  ) {
    return request
  }
  const accountId = await createStoredKimiAccount(siteType, request.baseUrl)
  return { ...request, accountId }
}

describe("AccountData availability producer conformance", () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2026-11-19T06:00:00Z"))
    vi.spyOn(browser.permissions, "contains").mockResolvedValue(false)
    server.resetHandlers()
    Object.assign(collectedRequests, {
      newApiStat: 0,
      newApiIncome: 0,
      sub2ApiUsage: 0,
      aihubmixAccount: 0,
      sharedChatProfile: 0,
      sharedChatUsage: 0,
      voApiV2Stats: 0,
      openRouterCredits: 0,
      requestyOrg: 0,
      trustedRouterCredits: 0,
      rightCodeAccount: 0,
      rightCodeTodayStats: 0,
      rightCodeOverall: 0,
      kimiAccount: 0,
      grsaiAccount: 0,
      freeModelAccount: 0,
      cubenceAccount: 0,
      relayForAccount: 0,
      vercelAiGatewayCredits: 0,
      novitaBalance: 0,
      aimlApiBilling: 0,
      nanoGptBalance: 0,
      bananarouterOverview: 0,
      teamRouterBalance: 0,
      midcodeProfile: 0,
      midcodeBalance: 0,
      midcodeStats: 0,
      midcodeTokens: 0,
      routerParkStats: 0,
    })
    server.use(
      ...Object.values(producerFixturesByFamily).flatMap(
        ({ handlers }) => handlers,
      ),
    )
  })

  it("rejects invalid status and reason coupling", () => {
    const invalidData: AccountData = {
      quota: 0,
      today_quota_consumption: 0,
      today_requests_count: 0,
      today_prompt_tokens: 0,
      today_completion_tokens: 0,
      today_income: 0,
      todayStatsAvailability: {
        consumption: {
          status: ACCOUNT_TODAY_METRIC_STATUSES.Complete,
          reason: ACCOUNT_TODAY_METRIC_REASONS.Unsupported,
        },
        requests: {
          status: ACCOUNT_TODAY_METRIC_STATUSES.Partial,
          reason: ACCOUNT_TODAY_METRIC_REASONS.Unsupported,
        },
        tokens: {
          status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
        },
        income: {
          status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
          reason: ACCOUNT_TODAY_METRIC_REASONS.Unsupported,
        },
      },
      checkIn: buildCheckInConfig(),
    }

    expect(() => expectClassifiedAvailability(invalidData)).toThrow()
  })

  it("classifies malformed New API usage rows per metric through the real producer", async () => {
    server.use(
      http.get("https://new-api-family.example.invalid/api/log/self/stat", () =>
        HttpResponse.json({
          success: true,
          message: "",
          data: { quota: "not-a-number" },
        }),
      ),
      http.get(
        "https://new-api-family.example.invalid/api/log/self",
        ({ request }) => {
          const params = new URL(request.url).searchParams
          const logType = params.get("type")
          if (logType === String(LogType.Consume)) {
            return HttpResponse.json({
              success: true,
              message: "",
              data: {
                items: [
                  null,
                  "not-a-row",
                  {
                    quota: Number.NaN,
                    prompt_tokens: Number.POSITIVE_INFINITY,
                    completion_tokens: "3",
                  },
                  { quota: 10, prompt_tokens: 2, completion_tokens: 4 },
                ],
                total: 4,
              },
            })
          }
          return HttpResponse.json({
            success: true,
            message: "",
            data: { items: [], total: 0 },
          })
        },
      ),
    )

    const capabilities = getSiteTypeCapabilities(SITE_TYPES.NEW_API)
    const data = await capabilities.account!.data!.fetchData(
      createRequest(SITE_TYPES.NEW_API),
    )

    expect(data.today_quota_consumption).toBe(10)
    expect(data.today_prompt_tokens).toBe(2)
    expect(data.today_completion_tokens).toBe(4)
    expect(data.today_requests_count).toBe(2)
    expect(data.todayStatsAvailability).toEqual({
      consumption: nativeOnly,
      requests: partial(ACCOUNT_TODAY_METRIC_REASONS.SourcePartial),
      tokens: partial(ACCOUNT_TODAY_METRIC_REASONS.SourcePartial),
      income: nativeOnly,
    })
    expect(data.settledConsumption?.[0]).toMatchObject({
      asset: { kind: "currency", code: "USD" },
      amount: { status: "known", value: "0.00002" },
      coverage: "partial",
    })
    expectClassifiedAvailability(data)
  })

  it("uses content for absent or zero quota, prefers nonzero quota, and classifies invalid rows as partial", async () => {
    server.use(
      http.get(
        "https://new-api-family.example.invalid/api/log/self",
        ({ request }) => {
          const logType = new URL(request.url).searchParams.get("type")
          return HttpResponse.json({
            success: true,
            message: "",
            data:
              logType === String(LogType.Topup)
                ? {
                    items: [
                      { quota: 0, content: "$50" },
                      { quota: 5, content: "$20" },
                      { quota: "invalid", content: "invalid" },
                      { content: "$2" },
                    ],
                    total: 4,
                  }
                : { items: [], total: 0 },
          })
        },
      ),
    )

    const capabilities = getSiteTypeCapabilities(SITE_TYPES.NEW_API)
    const data = await capabilities.account!.data!.fetchData(
      createRequest(SITE_TYPES.NEW_API),
    )

    expect(data.today_income).toBe(QUOTA_PER_USD * 52 + 5)
    expect(data.todayStatsAvailability?.income).toEqual(nativeOnly)
    expect(data.reportedIncome).toEqual([
      expect.objectContaining({
        asset: { kind: "currency", code: "USD" },
        amount: expect.objectContaining({ status: "known", value: "52.00001" }),
        coverage: "partial",
      }),
    ])
  })

  it("marks income unavailable when every covered row is invalid", async () => {
    server.use(
      http.get("https://new-api-family.example.invalid/api/log/self", () =>
        HttpResponse.json({
          success: true,
          message: "",
          data: {
            items: [{ quota: "invalid", content: "invalid" }],
            total: 1,
          },
        }),
      ),
    )

    const capabilities = getSiteTypeCapabilities(SITE_TYPES.NEW_API)
    const data = await capabilities.account!.data!.fetchData(
      createRequest(SITE_TYPES.NEW_API),
    )

    expect(data.today_income).toBe(0)
    expect(data.reportedIncome).toBeUndefined()
    expect(data.todayStatsAvailability?.income).toEqual(
      unavailable(ACCOUNT_TODAY_METRIC_REASONS.InvalidPayload),
    )
  })

  it.each(ACCOUNT_SITE_TYPES)(
    "classifies both registered producer paths for %s",
    async (siteType) => {
      const capabilities = getSiteTypeCapabilities(siteType)
      if (capabilities.family === ACCOUNT_SITE_ADAPTER_FAMILIES.WorkBuddy)
        installCookieTransport("session", "www.workbuddy.cn")
      if (capabilities.family === ACCOUNT_SITE_ADAPTER_FAMILIES.Nofxone) {
        installCookieTransport(
          "__Secure-better-auth.session_token",
          "nofxone.com",
        )
      }
      if (capabilities.family === ACCOUNT_SITE_ADAPTER_FAMILIES.GptGod) {
        const boundary = installCookieTransport("EGG_SESS", "gptgod.online")
        boundary.cookies.mockResolvedValue([
          {
            ...(await browser.cookies.getAll({}))[0]!,
            domain: "gptgod.online",
            name: "EGG_SESS",
          },
        ])
      }
      if (capabilities.family === ACCOUNT_SITE_ADAPTER_FAMILIES.Pmplan) {
        installCookieTransport("pmplan_session", "plan.pmcat.top")
      }
      if (capabilities.family === ACCOUNT_SITE_ADAPTER_FAMILIES.Xiaoen) {
        const boundary = installCookieTransport()
        const cookie = (await browser.cookies.getAll({}))[0]!
        boundary.cookies.mockResolvedValue([
          { ...cookie, domain: "free.supxh.xin", name: "auth_token" },
        ])
      }
      if (capabilities.family === ACCOUNT_SITE_ADAPTER_FAMILIES.FoxCode) {
        const boundary = installCookieTransport()
        const cookie = (await browser.cookies.getAll({}))[0]!
        boundary.cookies.mockResolvedValue([
          { ...cookie, domain: "foxcode.rjj.cc", name: "auth_token" },
        ])
      }
      if (capabilities.family === ACCOUNT_SITE_ADAPTER_FAMILIES.Cubence) {
        installCookieTransport()
      }
      if (capabilities.family === ACCOUNT_SITE_ADAPTER_FAMILIES.Krill) {
        const boundary = installCookieTransport()
        const cookie = (await browser.cookies.getAll({}))[0]!
        boundary.cookies.mockResolvedValue([
          { ...cookie, domain: "www.krill-code.com", name: "krill_jwt" },
        ])
      }
      if (capabilities.family === ACCOUNT_SITE_ADAPTER_FAMILIES.Emrank) {
        installCookieTransport(EMRANK_SESSION_COOKIE_NAME, "emrank.tech")
      }
      if (capabilities.family === ACCOUNT_SITE_ADAPTER_FAMILIES.Apione) {
        const consolePage = await import("~/services/apiService/apione/console")
        vi.spyOn(consolePage, "fetchApioneWallet").mockResolvedValue({
          id: "user-1",
          username: "Alice",
          balanceUsd: parseDecimal("12.34")!,
        })
      }
      if (capabilities.family === ACCOUNT_SITE_ADAPTER_FAMILIES.Daya) {
        installCookieTransport("daya_sid", "api.dayaai.com")
      }
      if (capabilities.family === ACCOUNT_SITE_ADAPTER_FAMILIES.Refable) {
        installCookieTransport("tg_refable_refresh", "refable.example.invalid")
      }
      if (capabilities.family === ACCOUNT_SITE_ADAPTER_FAMILIES.RouterPark) {
        installCookieTransport(ROUTERPARK_SESSION_COOKIE_NAME, "routerpark.com")
      }
      if (capabilities.family === ACCOUNT_SITE_ADAPTER_FAMILIES.Weiwan) {
        installCookieTransport("storefront_qiyu_customer", "weiwan.me")
      }
      if (capabilities.family === ACCOUNT_SITE_ADAPTER_FAMILIES.Dahl) {
        const boundary = installCookieTransport()
        const cookie = (await browser.cookies.getAll({}))[0]!
        boundary.cookies.mockResolvedValue([
          { ...cookie, domain: "inference.dahl.global", name: "dahl_session" },
        ])
      }
      const fixture = getProducerFixture(siteType)
      const request = await createAccountScopedRequest(siteType)
      const fetchData = capabilities.account?.data?.fetchData
      const refreshAccount = capabilities.account?.refresh?.refreshAccount

      expect(fetchData).toBeTypeOf("function")
      expect(refreshAccount).toBeTypeOf("function")

      const data = await fetchData!(request)
      expectClassifiedAvailability(data)
      expect(data.todayStatsAvailability).toEqual(fixture.expectedAvailability)
      fixture.expectRequests(1)

      const refreshResult = await refreshAccount!(request)
      expect(refreshResult.success).toBe(true)
      if (refreshResult.success) {
        expectClassifiedAvailability(refreshResult.data)
        expect(refreshResult.data.todayStatsAvailability).toEqual(
          fixture.expectedAvailability,
        )
        fixture.expectRequests(2)
      }
    },
  )
})

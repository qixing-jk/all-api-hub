import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"

// Initialize provider registrations before measuring the shared snapshot queries.
import "~/services/checkin/autoCheckin/providers"

import { beforeEach, describe, expect, it, vi } from "vitest"

import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { accountPresentation } from "~/services/accounts/accountStorage/accountPresentation"
import { fetchAccountDataWithCheckInStatus } from "~/services/accounts/refresh/fetchAccountData"
import {
  defaultAccountDataImplementation,
  fetchAccountData,
  fetchAccountQuota,
  fetchTodayIncome,
  fetchTodayUsage,
} from "~/services/apiService/newApiFamily/default/accountData"
import * as accountDataUtils from "~/services/apiService/newApiFamily/default/accountDataUtils"
import { fetchTodayUsage as fetchDoneHubTodayUsage } from "~/services/apiService/newApiFamily/variants/doneHub"
import { ApiError } from "~/services/apiTransport/errors"
import { getSelectedCheckInStatus } from "~/services/checkin/autoCheckin/discovery/inspection"
import { LogType } from "~/services/history/usageHistory/usageLogModel"
import {
  ACCOUNT_TODAY_METRIC_REASONS,
  ACCOUNT_TODAY_METRIC_STATUSES,
  AuthTypeEnum,
} from "~/types"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import { buildSiteAccount } from "~~/tests/test-utils/factories"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

import { createCheckInConfig } from "../../apiAdapters/checkInFixtures"

const {
  mockAggregateIncomeData,
  mockAggregateUsageData,
  mockExtractAmount,
  mockFetchApiData,
  mockFetchApiPayload,
  mockGetTodayTimestampRange,
} = vi.hoisted(() => ({
  mockAggregateIncomeData: vi.fn(),
  mockAggregateUsageData: vi.fn(),
  mockExtractAmount: vi.fn(),
  mockFetchApiData: vi.fn(),
  mockFetchApiPayload: vi.fn(),
  mockGetTodayTimestampRange: vi.fn(),
}))

const { mockLoggerDebug, mockLoggerError, mockLoggerInfo, mockLoggerWarn } =
  vi.hoisted(() => ({
    mockLoggerDebug: vi.fn(),
    mockLoggerError: vi.fn(),
    mockLoggerInfo: vi.fn(),
    mockLoggerWarn: vi.fn(),
  }))

vi.mock("~/constants/money", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/constants/money")>()
  return {
    ...actual,
    DEFAULT_USD_TO_CNY_RATE: 7,
    QUOTA_PER_USD: 100,
  }
})

vi.mock("~/services/apiTransport/constant", () => ({
  REQUEST_CONFIG: {
    DEFAULT_PAGE_SIZE: 2,
    MAX_PAGES: 2,
  },
}))

vi.mock("~/services/apiService/newApiFamily/request", () => ({
  newApiFamilyRequests: {
    data: mockFetchApiData,
    payload: mockFetchApiPayload,
  },
}))

vi.mock(
  "~/services/apiService/newApiFamily/default/accountDataUtils",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/services/apiService/newApiFamily/default/accountDataUtils")
    >()),
    aggregateIncomeData: mockAggregateIncomeData,
    aggregateUsageData: mockAggregateUsageData,
    extractAmount: mockExtractAmount,
    getTodayTimestampRange: mockGetTodayTimestampRange,
  }),
)

vi.mock("~/utils/core/logger", () => ({
  createLogger: vi.fn(() => ({
    debug: mockLoggerDebug,
    error: mockLoggerError,
    info: mockLoggerInfo,
    warn: mockLoggerWarn,
  })),
}))

const baseRequest = {
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  baseUrl: "https://data.example.invalid",
  accountId: "account-1",
  siteType: SITE_TYPES.NEW_API,
  auth: {
    authType: AuthTypeEnum.AccessToken,
    userId: "user-1",
    accessToken: "access-token",
  },
  checkIn: createCheckInConfig(SITE_TYPES.NEW_API, {
    isCheckedInToday: false,
  }),
}

const complete = { status: ACCOUNT_TODAY_METRIC_STATUSES.Complete } as const
const unavailable = (reason: string) => ({
  status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
  reason,
})
const partial = (reason: string) => ({
  status: ACCOUNT_TODAY_METRIC_STATUSES.Partial,
  reason,
})

describe("newApiFamily accountData", () => {
  beforeEach(() => {
    mockAggregateIncomeData.mockReset()
    mockAggregateUsageData.mockReset()
    mockExtractAmount.mockReset()
    mockFetchApiData.mockReset()
    mockFetchApiPayload.mockReset()
    mockGetTodayTimestampRange.mockReset()
    mockLoggerDebug.mockReset()
    mockLoggerError.mockReset()
    mockLoggerInfo.mockReset()
    mockLoggerWarn.mockReset()
    vi.useRealTimers()

    mockGetTodayTimestampRange.mockReturnValue({
      start: 111,
      end: 222,
    })
    mockAggregateUsageData.mockImplementation((items: any[], initial?: any) => {
      const result = structuredClone(
        initial ?? {
          today_quota_consumption: 0,
          today_prompt_tokens: 0,
          today_completion_tokens: 0,
          coverage: {
            rows: { validCount: 0, invalidCount: 0 },
            consumption: { validCount: 0, invalidCount: 0 },
            promptTokens: { validCount: 0, invalidCount: 0 },
            completionTokens: { validCount: 0, invalidCount: 0 },
          },
        },
      )
      for (const item of items) {
        result.coverage.rows.validCount += 1
        for (const indexedEntry of [
          ["quota", "today_quota_consumption", "consumption"],
          ["prompt_tokens", "today_prompt_tokens", "promptTokens"],
          ["completion_tokens", "today_completion_tokens", "completionTokens"],
        ]) {
          const field = atIndex(indexedEntry, 0)
          const total = atIndex(indexedEntry, 1)
          const coverage = atIndex(indexedEntry, 2)
          const value = item[field]
          if (typeof value === "number" && Number.isFinite(value)) {
            result[total] += value
            result.coverage[coverage].validCount += 1
          } else {
            result.coverage[coverage].invalidCount += 1
          }
        }
      }
      return result
    })
    mockAggregateIncomeData.mockImplementation(
      (
        items: any[],
        exchangeRate: number,
        conversionFactor: number,
        initial?: any,
      ) => {
        const result = structuredClone(
          initial ?? {
            today_income: 0,
            coverage: { validCount: 0, invalidCount: 0 },
          },
        )
        for (const item of items) {
          const value = Object.hasOwn(item, "quota")
            ? item.quota
            : conversionFactor *
              (mockExtractAmount(item.content, exchangeRate)?.amount ??
                Number.NaN)
          if (typeof value === "number" && Number.isFinite(value)) {
            result.today_income += value
            result.coverage.validCount += 1
          } else {
            result.coverage.invalidCount += 1
          }
        }
        return result
      },
    )
    mockExtractAmount.mockReturnValue({ amount: 0 })
  })

  it("fetchAccountQuota preserves a missing native quota", async () => {
    mockFetchApiData.mockResolvedValueOnce({})

    await expect(fetchAccountQuota(baseRequest)).resolves.toBeUndefined()
  })

  it("keeps Qulink paid quota and lifetime usage separate from daily points", async () => {
    mockFetchApiPayload.mockResolvedValueOnce({
      micro_per_point: 1_000_000,
      wallets: {
        available: { free: 60000000 },
        ordinary: { free: 43000000 },
        subscriptions: { free: 17000000 },
      },
    })
    mockFetchApiData.mockResolvedValueOnce({
      quota: 7654321,
      used_quota: 1250000,
      package_used_quota: 250000,
      request_count: 23,
    })
    const result = await fetchAccountData({
      ...baseRequest,
      siteType: SITE_TYPES.QULINK,
      baseUrl: "https://qulink.cyou",
      includeTodayCashflow: false,
    })
    expect(result.balance?.positions).toMatchObject([
      { id: "available-points", amount: { value: "60" } },
      {
        parentId: "available-points",
        relation: "component",
        amount: { value: "43" },
      },
      {
        parentId: "available-points",
        relation: "component",
        amount: { value: "17" },
      },
      {
        id: "paid-quota",
        asset: { kind: "currency", code: "USD" },
        amount: { value: "15.308642" },
      },
    ])
    expect(result.usage).toMatchObject({
      scope: "lifetime",
      totalRequests: 23,
      cost: { asset: { code: "USD" }, amount: { value: "2.5" } },
    })
    expect(result.settledConsumption).toBeUndefined()
    expect(mockFetchApiData).toHaveBeenCalledWith(expect.anything(), {
      endpoint: "/api/dist/user/usage",
    })
  })

  it("keeps Qulink points usable when the optional paid endpoint fails", async () => {
    mockFetchApiPayload.mockResolvedValueOnce({
      micro_per_point: 1_000_000,
      wallets: { available: { free: 60_000_000 } },
    })
    mockFetchApiData.mockRejectedValueOnce(
      new Error("paid dashboard unavailable"),
    )
    const result = await fetchAccountData({
      ...baseRequest,
      siteType: SITE_TYPES.QULINK,
      baseUrl: "https://qulink.cyou",
      includeTodayCashflow: false,
    })
    expect(result.balance?.positions).toMatchObject([
      { id: "available-points", amount: { value: "60" } },
    ])
    expect(result.usage).toBeUndefined()
  })

  it("attributes a host-detected Qulink wallet without a saved site type to the family adapter", async () => {
    mockFetchApiPayload.mockResolvedValueOnce({
      micro_per_point: 1000000,
      wallets: { available: { free: 30000000 } },
    })
    const result = await fetchAccountData({
      ...baseRequest,
      siteType: undefined,
      baseUrl: "https://qulink.cyou",
      includeTodayCashflow: false,
    })
    expect(result.balance?.positions[0]?.amount).toMatchObject({
      value: "30",
      source: { adapter: "new-api-family" },
    })
  })
  it("uses Qulink's available points wallet for account balance", async () => {
    mockFetchApiPayload.mockResolvedValueOnce({
      identity: { stationUserId: "user-1" },
      micro_per_point: 1_000_000,
      wallets: {
        available: { free: 30_000_000 },
      },
    })

    const result = await fetchAccountData({
      ...baseRequest,
      baseUrl: "https://qulink.cyou",
      includeTodayCashflow: false,
    })

    expect(result.balance?.positions).toMatchObject([
      {
        id: "available-points",
        asset: {
          kind: "quota",
          id: "qulink:daily-points",
          label: "Qulink daily points",
          displayScale: 1,
          displayLabel: "points",
        },
        amount: {
          status: "known",
          value: "30",
          source: {
            operation: "/api/points/wallets",
            amountInputs: {
              "wallets.available.free": "30000000",
              micro_per_point: "1000000",
            },
          },
        },
      },
    ])
    expect(mockFetchApiPayload).toHaveBeenCalledTimes(1)
    expect(mockFetchApiPayload).toHaveBeenCalledWith(
      expect.objectContaining({ baseUrl: "https://qulink.cyou" }),
      { endpoint: "/api/points/wallets" },
    )
  })

  it("keeps an invalid Qulink wallet unknown instead of falling back to quota", async () => {
    mockFetchApiPayload.mockResolvedValueOnce({ quota: 0 })

    const result = await fetchAccountData({
      ...baseRequest,
      baseUrl: "https://qulink.cyou",
      includeTodayCashflow: false,
    })

    expect(result.balance?.positions[0]?.amount).toMatchObject({
      status: "unavailable",
    })
    expect(mockFetchApiPayload).toHaveBeenCalledTimes(1)
    expect(mockFetchApiPayload).toHaveBeenCalledWith(
      expect.objectContaining({ baseUrl: "https://qulink.cyou" }),
      { endpoint: "/api/points/wallets" },
    )
  })

  it("fetchTodayUsage short-circuits when cashflow collection is disabled", async () => {
    await expect(
      fetchTodayUsage({
        ...baseRequest,
        includeTodayCashflow: false,
      }),
    ).resolves.toMatchObject({
      today_quota_consumption: 0,
      today_prompt_tokens: 0,
      today_completion_tokens: 0,
      today_requests_count: 0,
      todayStatsAvailability: {
        consumption: unavailable(ACCOUNT_TODAY_METRIC_REASONS.NotCollected),
        requests: unavailable(ACCOUNT_TODAY_METRIC_REASONS.NotCollected),
        tokens: unavailable(ACCOUNT_TODAY_METRIC_REASONS.NotCollected),
      },
    })
    expect(mockFetchApiData).not.toHaveBeenCalled()
  })

  it("fetchTodayUsage uses only the stat endpoint on the fast path", async () => {
    mockFetchApiData.mockResolvedValueOnce({
      quota: 60,
    })

    await expect(fetchTodayUsage(baseRequest)).resolves.toMatchObject({
      today_quota_consumption: 60,
      today_prompt_tokens: 0,
      today_completion_tokens: 0,
      today_requests_count: 0,
      todayStatsAvailability: {
        consumption: unavailable(
          ACCOUNT_TODAY_METRIC_REASONS.LegacyUnclassified,
        ),
        requests: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
        tokens: unavailable(ACCOUNT_TODAY_METRIC_REASONS.Unsupported),
      },
    })

    expect(mockFetchApiData).toHaveBeenCalledTimes(1)
    expect(mockFetchApiData).toHaveBeenCalledWith(baseRequest, {
      credentialRecovery: "read",
      endpoint: `/api/log/self/stat?${new URLSearchParams({
        p: "1",
        page_size: "2",
        token_name: "",
        model_name: "",
        start_timestamp: "111",
        end_timestamp: "222",
        type: String(LogType.Consume),
        group: "",
      }).toString()}`,
    })
  })

  it("keeps paid lifetime requests when cost is missing", async () => {
    mockFetchApiPayload.mockResolvedValueOnce({
      micro_per_point: 1000,
      wallets: { available: { free: 3000 } },
    })
    mockFetchApiData.mockResolvedValueOnce({ request_count: 3, quota: 125000 })
    const data = await fetchAccountData({
      ...baseRequest,
      siteType: SITE_TYPES.QULINK,
      baseUrl: "https://qulink.cyou",
      includeTodayCashflow: false,
    })
    expect(data.usage).toMatchObject({ totalRequests: 3 })
    expect(data.usage?.cost).toBeUndefined()
  })

  it("keeps malformed Qulink wallet components as unavailable alongside valid balances", async () => {
    mockFetchApiPayload.mockResolvedValueOnce({
      micro_per_point: 1000,
      wallets: {
        available: { free: 3000 },
        ordinary: { free: 2000 },
        subscriptions: { free: "not-a-number" },
      },
    })
    const data = await fetchAccountData({
      ...baseRequest,
      baseUrl: "https://qulink.cyou",
      includeTodayCashflow: false,
    })
    expect(data.balance?.positions).toMatchObject([
      { id: "available-points", amount: { value: "3" } },
      { id: "ordinary", amount: { value: "2" } },
      { id: "subscriptions", amount: { status: "unavailable" } },
    ])
  })

  it.each([0, 8])(
    "exposes only counters for the local calendar day (UTC+%i)",
    async (offset) => {
      const now = Date.parse("2026-12-17T17:00:00Z")
      const start =
        Date.parse(offset ? "2026-12-17T16:00:00Z" : "2026-12-17T00:00:00Z") /
        1000
      const clock = vi.spyOn(Date, "now").mockReturnValue(now)
      const range = { start, end: start + 86399 }
      try {
        mockFetchApiPayload.mockResolvedValueOnce({
          micro_per_point: 1000,
          partial: false,
          summary: {
            requests: 3,
            inputTokens: 5,
            outputTokens: 7,
            freeMicro: 1000,
            unverifiedChargeRequests: 0,
          },
        })
        const usage = await fetchTodayUsage(
          {
            ...baseRequest,
            baseUrl: "https://qulink.cyou",
            siteType: "qulink",
          },
          undefined,
          range,
        )
        const expected =
          offset === 8
            ? { status: "complete" }
            : { status: "unavailable", reason: "wrong_period" }
        expect(usage.todayStatsAvailability).toMatchObject({
          requests: expected,
          tokens: expected,
        })
        expect(usage).toMatchObject({
          settledConsumption: [
            { amount: { value: "1" }, window: { timeZone: "Asia/Shanghai" } },
          ],
        })
      } finally {
        clock.mockRestore()
      }
    },
  )

  it.each(["user-1", ""])(
    "uses the Qulink points day summary without treating the paid wallet as spending (user=%s)",
    async (userId) => {
      mockFetchApiPayload.mockResolvedValueOnce({
        micro_per_point: 1000000,
        partial: false,
        summary: {
          requests: 3,
          inputTokens: 101,
          outputTokens: 11,
          freeMicro: 1250000,
          unverifiedChargeRequests: 0,
        },
      })
      const result = await fetchTodayUsage({
        ...baseRequest,
        baseUrl: "https://qulink.cyou",
        siteType: "qulink",
        auth: { ...baseRequest.auth, userId },
      })
      expect(result.settledConsumption?.[0]?.scope.walletId).toBe(
        userId ? "user:user-1" : undefined,
      )
      expect(result).toMatchObject({
        today_requests_count: 3,
        today_prompt_tokens: 101,
        today_completion_tokens: 11,
        settledConsumption: [
          { asset: { id: "qulink:daily-points" }, amount: { value: "1.25" } },
        ],
      })
      expect(mockFetchApiData).not.toHaveBeenCalled()
    },
  )

  it.each([true, false])(
    "shows confirmed zero only for unambiguous Qulink usage (overlap %s)",
    async (ambiguousFreeOverlap) => {
      mockFetchApiPayload
        .mockResolvedValueOnce({
          micro_per_point: 1000000,
          wallets: { available: { free: 12000000 } },
        })
        .mockResolvedValueOnce({
          micro_per_point: 1000000,
          partial: false,
          ambiguousFreeOverlap,
          summary: {
            requests: 2,
            inputTokens: 10,
            outputTokens: 5,
            freeMicro: 0,
            unverifiedChargeRequests: 0,
          },
        })
      mockFetchApiData
        .mockResolvedValueOnce({ quota: 0, used_quota: 0, request_count: 0 })
        .mockResolvedValueOnce({
          items: [],
          next_cursor: null,
          raw_quota_per_point: 500000,
        })
      const account = buildSiteAccount({
        site_type: SITE_TYPES.QULINK,
        site_url: "https://qulink.cyou",
        last_sync_time: Date.now(),
      })
      const data = await fetchAccountData({
        ...baseRequest,
        siteType: account.site_type,
        baseUrl: account.site_url,
      })
      const display = accountPresentation.convertToDisplayData({
        ...account,
        account_info: { ...account.account_info, ...data },
      })
      const status = ambiguousFreeOverlap ? "unavailable" : "complete"
      const local = accountDataUtils.getTodayTimestampRange()
      const window = data.settledConsumption?.[0]?.window
      const counterStatus =
        window?.start === local.start * 1000 &&
        window.end === (local.end + 1) * 1000
          ? status
          : "unavailable"
      expect(display.todayStatsAvailability).toMatchObject({
        requests: { status: counterStatus },
        tokens: { status: counterStatus },
      })
      if (
        ambiguousFreeOverlap ||
        Intl.DateTimeFormat().resolvedOptions().timeZone === "Asia/Shanghai"
      ) {
        expect(display.todayStatsAvailability?.consumption.status).toBe(status)
        expect(display.consumptionProjection?.nativeCoverage.status).toBe(
          status,
        )
      }
      expect(data.balance?.positions[0]?.asset).toMatchObject({
        id: "qulink:daily-points",
      })
      if (ambiguousFreeOverlap)
        expect(display.settledConsumption).toBeUndefined()
      else
        expect(display.settledConsumption).toMatchObject([
          { amount: { value: "0" } },
        ])
    },
  )

  it("accumulates today's points ledger across pages using its own quota scale", async () => {
    const page = {
      raw_quota_per_point: 500000,
      items: [{ amount: 5000000, created_at: Math.floor(Date.now() / 1000) }],
    }
    mockFetchApiData
      .mockResolvedValueOnce({ ...page, next_cursor: "1" })
      .mockResolvedValueOnce({ ...page, next_cursor: null })
    const result = await fetchTodayIncome({
      ...baseRequest,
      siteType: "qulink",
      baseUrl: "https://qulink.cyou",
    })
    expect(result.reportedIncome).toMatchObject([
      { asset: { id: "qulink:daily-points" }, amount: { value: "20" } },
    ])
    expect(mockFetchApiData).toHaveBeenLastCalledWith(expect.anything(), {
      endpoint: expect.stringContaining("cursor=1"),
    })
  })

  it.each([
    { partial: true },
    { items: null },
    { items: [{ created_at: "bad" }] },
    { items: [{ created_at: Date.now() / 1000, amount: "bad" }] },
  ])(
    "keeps malformed or incomplete ledger totals unavailable for %j",
    async (page) => {
      mockFetchApiData.mockResolvedValueOnce({
        items: [],
        raw_quota_per_point: 1000,
        next_cursor: null,
        ...page,
      })
      const result = await fetchTodayIncome({
        ...baseRequest,
        siteType: "qulink",
        baseUrl: "https://qulink.cyou",
      })
      expect(result.reportedIncome).toBeUndefined()
      expect(result.todayStatsAvailability?.income.status).toBe("unavailable")
    },
  )
  it("keeps income within the Shanghai day and stops at earlier ledger entries", async () => {
    const clock = vi
      .spyOn(Date, "now")
      .mockReturnValue(Date.parse("2026-12-17T17:00:00Z"))
    try {
      const midnight = Date.parse("2026-12-17T16:00:00Z") / 1000
      mockFetchApiData.mockResolvedValueOnce({
        items: [midnight + 86400, midnight, midnight - 1].map((created_at) => ({
          created_at,
          amount: 5000,
        })),
        raw_quota_per_point: 1000,
        next_cursor: "12",
      })
      const result = await fetchTodayIncome({
        ...baseRequest,
        siteType: "qulink",
        baseUrl: "https://qulink.cyou",
      })
      expect(result.reportedIncome).toMatchObject([{ amount: { value: "5" } }])
      expect(mockFetchApiData).toHaveBeenCalledOnce()
    } finally {
      clock.mockRestore()
    }
  })
  it("uses points for raw quota without substituting the paid wallet", async () => {
    mockFetchApiPayload.mockResolvedValueOnce({
      micro_per_point: 1000,
      wallets: { available: { free: 1250 } },
    })
    await expect(
      fetchAccountQuota({ ...baseRequest, baseUrl: "https://qulink.cyou" }),
    ).resolves.toBe("1.25")
    expect(mockFetchApiData).not.toHaveBeenCalled()
  })
  it("retains verified counters without publishing an unverified charge", async () => {
    mockFetchApiPayload.mockResolvedValueOnce({
      micro_per_point: 1000,
      partial: false,
      summary: {
        requests: 1,
        inputTokens: 2,
        outputTokens: 3,
        freeMicro: 0,
        unverifiedChargeRequests: 1,
      },
    })
    const usage = await fetchTodayUsage({
      ...baseRequest,
      baseUrl: "https://qulink.cyou",
      siteType: "qulink",
    })
    expect(usage).toMatchObject({
      today_requests_count: 1,
      todayStatsAvailability: {
        consumption: { status: "unavailable", reason: "request_failed" },
      },
    })
    expect(usage.settledConsumption).toBeUndefined()
  })

  it("does not count a stalled points ledger as zero income", async () => {
    mockFetchApiData.mockResolvedValue({
      raw_quota_per_point: 500000,
      items: [],
      next_cursor: "1",
    })
    const result = await fetchTodayIncome({
      ...baseRequest,
      siteType: "qulink",
      baseUrl: "https://qulink.cyou",
    })
    expect(result.reportedIncome).toBeUndefined()
    expect(result.todayStatsAvailability?.income.status).toBe("unavailable")
    expect(mockFetchApiData).toHaveBeenCalledTimes(2)
  })

  it("preserves the points wallet when daily statistics are incomplete", async () => {
    mockFetchApiPayload
      .mockResolvedValueOnce({
        micro_per_point: 1000000,
        wallets: { available: { free: 12000000 } },
      })
      .mockResolvedValueOnce({ partial: true })
    mockFetchApiData.mockResolvedValueOnce({
      items: [],
      next_cursor: null,
      raw_quota_per_point: 500000,
    })
    const result = await fetchAccountData({
      ...baseRequest,
      siteType: "qulink",
      baseUrl: "https://qulink.cyou",
    })
    expect(result.balance?.positions[0]?.asset).toMatchObject({
      id: "qulink:daily-points",
    })
    expect(result.settledConsumption).toBeUndefined()
    expect(result.todayStatsAvailability?.requests.status).toBe("unavailable")
  })

  it.each([undefined, Number.NaN, Number.POSITIVE_INFINITY])(
    "fetchTodayUsage falls back when stat quota is not finite (%s)",
    async (quota) => {
      mockFetchApiData
        .mockResolvedValueOnce({ quota })
        .mockResolvedValueOnce({ items: [], total: 0 })

      await expect(fetchTodayUsage(baseRequest)).resolves.toMatchObject({
        today_quota_consumption: 0,
        today_prompt_tokens: 0,
        today_completion_tokens: 0,
        today_requests_count: 0,
        todayStatsAvailability: {
          consumption: unavailable(
            ACCOUNT_TODAY_METRIC_REASONS.LegacyUnclassified,
          ),
          requests: complete,
          tokens: complete,
        },
      })
    },
  )

  it("classifies a full-log failure before any covered page as unavailable", async () => {
    mockFetchApiData
      .mockRejectedValueOnce(new Error("stat unavailable"))
      .mockRejectedValueOnce(new Error("logs unavailable"))

    await expect(fetchTodayUsage(baseRequest)).resolves.toMatchObject({
      today_quota_consumption: 0,
      today_requests_count: 0,
      todayStatsAvailability: {
        consumption: unavailable(ACCOUNT_TODAY_METRIC_REASONS.RequestFailed),
        requests: unavailable(ACCOUNT_TODAY_METRIC_REASONS.RequestFailed),
        tokens: unavailable(ACCOUNT_TODAY_METRIC_REASONS.RequestFailed),
      },
    })
  })

  it("classifies a full-log failure after a covered page as partial", async () => {
    mockFetchApiData
      .mockRejectedValueOnce(new Error("stat unavailable"))
      .mockResolvedValueOnce({
        items: [{ quota: 10, prompt_tokens: 2, completion_tokens: 3 }],
        total: 3,
      })
      .mockRejectedValueOnce(new Error("page unavailable"))

    await expect(fetchTodayUsage(baseRequest)).resolves.toMatchObject({
      today_quota_consumption: 10,
      today_requests_count: 1,
      todayStatsAvailability: {
        consumption: unavailable(
          ACCOUNT_TODAY_METRIC_REASONS.LegacyUnclassified,
        ),
        requests: partial(ACCOUNT_TODAY_METRIC_REASONS.SourcePartial),
        tokens: partial(ACCOUNT_TODAY_METRIC_REASONS.SourcePartial),
      },
    })
  })

  it("fetchTodayUsage supports overridden log query params on the fast path", async () => {
    mockFetchApiData.mockResolvedValueOnce({
      quota: 60,
    })

    await expect(
      fetchTodayUsage(baseRequest, {
        endpoint: "/api/log/self",
        pageParamName: "page",
        pageSizeParamName: "size",
        logTypeParamName: "log_type",
        itemsField: "data",
        totalField: "total_count",
        includeGroupParam: false,
      }),
    ).resolves.toMatchObject({
      today_quota_consumption: 60,
      today_prompt_tokens: 0,
      today_completion_tokens: 0,
      today_requests_count: 0,
    })

    expect(mockFetchApiData).toHaveBeenCalledTimes(1)
    expect(mockFetchApiData).toHaveBeenCalledWith(baseRequest, {
      credentialRecovery: "read",
      endpoint: `/api/log/self/stat?${new URLSearchParams({
        page: "1",
        size: "2",
        token_name: "",
        model_name: "",
        start_timestamp: "111",
        end_timestamp: "222",
        log_type: String(LogType.Consume),
      }).toString()}`,
    })
  })

  it("fetchTodayUsage falls back to full log aggregation when the fast path fails", async () => {
    mockFetchApiData
      .mockRejectedValueOnce(new Error("stat unavailable"))
      .mockResolvedValueOnce({
        items: [{ quota: 10, prompt_tokens: 2, completion_tokens: 3 }],
        total: 99,
      })
      .mockResolvedValueOnce({
        items: [{ quota: 20, prompt_tokens: 4, completion_tokens: 5 }],
        total: 99,
      })

    await expect(fetchTodayUsage(baseRequest)).resolves.toMatchObject({
      today_quota_consumption: 30,
      today_prompt_tokens: 6,
      today_completion_tokens: 8,
      today_requests_count: 2,
      todayStatsAvailability: {
        consumption: unavailable(
          ACCOUNT_TODAY_METRIC_REASONS.LegacyUnclassified,
        ),
        requests: partial(ACCOUNT_TODAY_METRIC_REASONS.PageLimit),
        tokens: partial(ACCOUNT_TODAY_METRIC_REASONS.PageLimit),
      },
    })

    expect(mockLoggerWarn).toHaveBeenCalledWith(
      "今日消费快路径失败，回退到日志聚合",
      expect.any(Error),
    )
    expect(mockLoggerWarn).toHaveBeenCalledWith(
      "达到最大分页限制，数据可能不完整",
      {
        maxPages: 2,
      },
    )
  })

  it("preserves page-limit classification when paginated rows include invalid metrics", async () => {
    mockFetchApiData
      .mockRejectedValueOnce(new Error("stat unavailable"))
      .mockResolvedValueOnce({
        items: [
          { quota: 10, prompt_tokens: 2, completion_tokens: 3 },
          {
            quota: "invalid",
            prompt_tokens: "invalid",
            completion_tokens: "invalid",
          },
        ],
        total: 99,
      })
      .mockResolvedValueOnce({ items: [], total: 99 })

    await expect(fetchTodayUsage(baseRequest)).resolves.toMatchObject({
      today_quota_consumption: 10,
      today_prompt_tokens: 2,
      today_completion_tokens: 3,
      today_requests_count: 2,
      todayStatsAvailability: {
        consumption: unavailable(
          ACCOUNT_TODAY_METRIC_REASONS.LegacyUnclassified,
        ),
        requests: partial(ACCOUNT_TODAY_METRIC_REASONS.PageLimit),
        tokens: partial(ACCOUNT_TODAY_METRIC_REASONS.PageLimit),
      },
    })
  })

  it.each([
    ["null payload", null],
    ["missing items", { total: 0 }],
    ["null items", { items: null, total: 0 }],
    ["non-array items", { items: "not-an-array", total: 0 }],
    ["missing total", { items: [] }],
    ["null total", { items: [], total: null }],
    ["non-numeric total", { items: [], total: "0" }],
    ["NaN total", { items: [], total: Number.NaN }],
    ["infinite total", { items: [], total: Number.POSITIVE_INFINITY }],
    ["negative total", { items: [], total: -1 }],
  ])(
    "fetchTodayUsage rejects a default log payload with %s",
    async (_label, payload) => {
      mockFetchApiData.mockImplementation(async (_request, { endpoint }) => {
        if (endpoint.startsWith("/api/log/self/stat?")) {
          throw new Error("stat unavailable")
        }
        return payload
      })

      await expect(fetchTodayUsage(baseRequest)).resolves.toMatchObject({
        today_quota_consumption: 0,
        today_prompt_tokens: 0,
        today_completion_tokens: 0,
        today_requests_count: 0,
        todayStatsAvailability: {
          consumption: unavailable(ACCOUNT_TODAY_METRIC_REASONS.InvalidPayload),
          requests: unavailable(ACCOUNT_TODAY_METRIC_REASONS.InvalidPayload),
          tokens: unavailable(ACCOUNT_TODAY_METRIC_REASONS.InvalidPayload),
        },
      })
    },
  )

  it.each([
    ["malformed data", { data: null, total_count: 0 }],
    ["malformed total_count", { data: [], total_count: "0" }],
  ])(
    "fetchTodayUsage rejects a DoneHub log payload with %s",
    async (_label, payload) => {
      mockFetchApiData.mockImplementation(async (_request, { endpoint }) => {
        if (endpoint.startsWith("/api/log/self/stat?")) {
          throw new Error("stat unavailable")
        }
        return payload
      })

      await expect(fetchDoneHubTodayUsage(baseRequest)).resolves.toMatchObject({
        today_quota_consumption: 0,
        today_requests_count: 0,
        todayStatsAvailability: {
          consumption: unavailable(ACCOUNT_TODAY_METRIC_REASONS.InvalidPayload),
          requests: unavailable(ACCOUNT_TODAY_METRIC_REASONS.InvalidPayload),
          tokens: unavailable(ACCOUNT_TODAY_METRIC_REASONS.InvalidPayload),
        },
      })
    },
  )

  it("classifies malformed pagination after a covered page as partial", async () => {
    mockFetchApiData.mockImplementation(async (_request, { endpoint }) => {
      if (endpoint.startsWith("/api/log/self/stat?")) {
        throw new Error("stat unavailable")
      }

      const page = new URL(
        endpoint,
        "https://example.invalid",
      ).searchParams.get("p")
      return page === "1"
        ? {
            items: [{ quota: 10, prompt_tokens: 2, completion_tokens: 3 }],
            total: 3,
          }
        : { items: null, total: 3 }
    })

    await expect(fetchTodayUsage(baseRequest)).resolves.toMatchObject({
      today_quota_consumption: 10,
      today_prompt_tokens: 2,
      today_completion_tokens: 3,
      today_requests_count: 1,
      todayStatsAvailability: {
        consumption: unavailable(
          ACCOUNT_TODAY_METRIC_REASONS.LegacyUnclassified,
        ),
        requests: partial(ACCOUNT_TODAY_METRIC_REASONS.SourcePartial),
        tokens: partial(ACCOUNT_TODAY_METRIC_REASONS.SourcePartial),
      },
    })
  })

  it("fetchTodayUsage aggregates legacy array log responses with extra query params", async () => {
    mockFetchApiData
      .mockRejectedValueOnce(new Error("stat unavailable"))
      .mockResolvedValueOnce([
        { quota: 10, prompt_tokens: 2, completion_tokens: 3 },
      ])

    await expect(
      fetchTodayUsage(baseRequest, {
        extraParams: {
          source: "admin",
        },
      }),
    ).resolves.toMatchObject({
      today_quota_consumption: 10,
      today_prompt_tokens: 2,
      today_completion_tokens: 3,
      today_requests_count: 1,
    })

    expect(mockFetchApiData).toHaveBeenNthCalledWith(2, baseRequest, {
      credentialRecovery: "read",
      endpoint: `/api/log/self?${new URLSearchParams({
        p: "1",
        page_size: "2",
        token_name: "",
        model_name: "",
        start_timestamp: "111",
        end_timestamp: "222",
        type: String(LogType.Consume),
        group: "",
        source: "admin",
      }).toString()}`,
    })
  })

  it("fetchTodayIncome short-circuits when cashflow collection is disabled", async () => {
    await expect(
      fetchTodayIncome({
        ...baseRequest,
        includeTodayCashflow: false,
      }),
    ).resolves.toMatchObject({
      today_income: 0,
      todayStatsAvailability: {
        income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.NotCollected),
      },
    })
  })

  it("classifies income as partial when exactly one source is covered", async () => {
    mockFetchApiData
      .mockResolvedValueOnce({ items: [], total: 0 })
      .mockRejectedValueOnce(new Error("system logs unavailable"))

    await expect(fetchTodayIncome(baseRequest)).resolves.toMatchObject({
      today_income: 0,
      todayStatsAvailability: {
        income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.LegacyUnclassified),
      },
    })
  })

  it("classifies one covered income source plus one malformed source as partial", async () => {
    mockFetchApiData.mockImplementation(async (_request, { endpoint }) => {
      const logType = new URL(
        endpoint,
        "https://example.invalid",
      ).searchParams.get("type")
      return logType === String(LogType.Topup)
        ? { items: [{ quota: 10 }], total: 1 }
        : { items: null, total: 0 }
    })

    await expect(fetchTodayIncome(baseRequest)).resolves.toMatchObject({
      today_income: 10,
      todayStatsAvailability: {
        income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.LegacyUnclassified),
      },
    })
  })

  it("classifies income as unavailable when neither source is covered", async () => {
    mockFetchApiData
      .mockRejectedValueOnce(new Error("topup logs unavailable"))
      .mockRejectedValueOnce(new Error("system logs unavailable"))

    await expect(fetchTodayIncome(baseRequest)).resolves.toMatchObject({
      today_income: 0,
      todayStatsAvailability: {
        income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.RequestFailed),
      },
    })
  })

  it("freezes one timestamp range for the whole account snapshot", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-07-17T23:59:59.900"))
    mockFetchApiData.mockImplementation(async (_request, { endpoint }) => {
      if (endpoint === "/api/user/self") return { quota: 1 }
      if (endpoint.startsWith("/api/log/self/stat?")) {
        vi.setSystemTime(new Date("2026-07-18T00:00:00.100"))
        throw new Error("stat unavailable")
      }
      if (endpoint.startsWith("/api/log/self?")) {
        const params = new URL(endpoint, "https://example.invalid").searchParams
        const isConsume = params.get("type") === String(LogType.Consume)
        const page = Number(params.get("p"))
        return {
          items: [],
          total: isConsume && page === 1 ? 3 : 0,
        }
      }
      throw new Error(`Unexpected endpoint: ${endpoint}`)
    })

    await fetchAccountData({
      ...baseRequest,
      checkIn: buildCheckInConfig(),
    })

    expect(mockGetTodayTimestampRange).toHaveBeenCalledTimes(1)
    const todayEndpoints = mockFetchApiData.mock.calls
      .map(([, options]) => options.endpoint as string)
      .filter((endpoint) => endpoint.includes("start_timestamp"))
    expect(todayEndpoints).toHaveLength(5)
    expect(todayEndpoints.every((endpoint) => endpoint.includes("111"))).toBe(
      true,
    )
    expect(todayEndpoints.every((endpoint) => endpoint.includes("222"))).toBe(
      true,
    )
  })

  it.each(["conversion", "native subtotal", "text subtotal"])(
    "keeps valid CNY income partial when the %s exceeds decimal bounds",
    async (failure) => {
      mockExtractAmount.mockReturnValue({ amount: 7, currency: "CNY" })
      const operands =
        failure === "conversion"
          ? [{ quota: `0.${"0".repeat(253)}1` }]
          : failure === "native subtotal"
            ? [{ quota: "9".repeat(256) }, { quota: "9".repeat(256) }]
            : [
                { quota: 0, content: `充值 ＄${"9".repeat(256)} 额度` },
                { quota: 0, content: `充值 ＄${"9".repeat(256)} 额度` },
              ]
      mockFetchApiData
        .mockResolvedValueOnce({
          items: [...operands, { quota: 0, content: "充值 ¥7.00 额度" }],
          total: operands.length + 1,
        })
        .mockResolvedValueOnce({ items: [], total: 0 })
      const result = await fetchTodayIncome({ ...baseRequest, exchangeRate: 7 })
      expect(
        result.reportedIncome?.find(
          (fact) => fact.asset.kind === "currency" && fact.asset.code === "CNY",
        ),
      ).toMatchObject({
        amount: { status: "known", value: "7" },
        coverage: "partial",
      })
    },
  )

  it("fetchTodayIncome uses the request exchange rate and parses quota fallbacks", async () => {
    mockExtractAmount.mockReturnValueOnce({ amount: 3 })
    mockFetchApiData
      .mockResolvedValueOnce({
        items: [{ quota: 50 }, { content: "recharge 3 USD" }],
        total: 2,
      })
      .mockResolvedValueOnce({
        items: [{ quota: 25 }],
        total: 1,
      })

    await expect(
      fetchTodayIncome({
        ...baseRequest,
        exchangeRate: 9,
      }),
    ).resolves.toMatchObject({
      today_income: 375,
      todayStatsAvailability: {
        income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.LegacyUnclassified),
      },
    })

    expect(mockExtractAmount).toHaveBeenCalledWith("recharge 3 USD", 9)
  })

  it("aggregates zero-quota reward content across income sources and pages", async () => {
    const { aggregateIncomeData } = await vi.importActual<
      typeof import("~/services/apiService/newApiFamily/default/accountDataUtils")
    >("~/services/apiService/newApiFamily/default/accountDataUtils")
    mockAggregateIncomeData.mockImplementation(aggregateIncomeData)
    mockFetchApiData.mockImplementation(async (_request, { endpoint }) => {
      const params = new URL(endpoint, baseRequest.baseUrl).searchParams
      if (params.get("type") === String(LogType.Topup)) {
        return params.get("p") === "1"
          ? {
              items: [
                { quota: 0, content: "通过兑换码充值 ＄2.000000 额度" },
                { quota: 50, content: "充值 ＄100.00 额度" },
              ],
              total: 3,
            }
          : { items: [{ quota: 0, content: "充值 ¥7.00 额度" }], total: 3 }
      }
      return {
        items: [{ quota: 0, content: "签到奖励 ＄0.500000 额度" }],
        total: 1,
      }
    })

    await expect(
      fetchTodayIncome({ ...baseRequest, exchangeRate: 7 }),
    ).resolves.toMatchObject({
      today_income: 400,
      reportedIncome: expect.arrayContaining([
        expect.objectContaining({
          asset: { kind: "currency", code: "USD" },
          amount: expect.objectContaining({ status: "known", value: "2.5001" }),
        }),
        expect.objectContaining({
          asset: { kind: "currency", code: "CNY" },
          amount: expect.objectContaining({ status: "known", value: "7" }),
        }),
      ]),
      todayStatsAvailability: {
        income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.LegacyUnclassified),
      },
    })
    expect(mockFetchApiData).toHaveBeenCalledTimes(3)
  })

  it.each([
    ["negative", -7, 100],
    ["zero", 0, 100],
    ["NaN", Number.NaN, 100],
    ["infinite", Number.POSITIVE_INFINITY, 100],
    ["missing", undefined, 100],
    ["positive", 14, 50],
  ])(
    "normalizes a %s request exchange rate before parsing zero-quota CNY income",
    async (_label, exchangeRate, expectedIncome) => {
      const { aggregateIncomeData } = await vi.importActual<
        typeof import("~/services/apiService/newApiFamily/default/accountDataUtils")
      >("~/services/apiService/newApiFamily/default/accountDataUtils")
      mockAggregateIncomeData.mockImplementation(aggregateIncomeData)
      mockFetchApiData
        .mockResolvedValueOnce({
          items: [{ quota: 0, content: "充值 ¥7.00 额度" }],
          total: 1,
        })
        .mockResolvedValueOnce({ items: [], total: 0 })

      await expect(
        fetchTodayIncome({ ...baseRequest, exchangeRate }),
      ).resolves.toMatchObject({
        today_income: expectedIncome,
        todayStatsAvailability: {
          income: unavailable(ACCOUNT_TODAY_METRIC_REASONS.LegacyUnclassified),
        },
      })
    },
  )

  it("fetchTodayIncome uses the default exchange rate when the request has no exchange rate", async () => {
    mockExtractAmount.mockReturnValueOnce({ amount: 2 })
    mockFetchApiData
      .mockResolvedValueOnce({
        items: [{ content: "recharge 2 USD" }],
        total: 1,
      })
      .mockResolvedValueOnce({
        items: [],
        total: 0,
      })

    await expect(fetchTodayIncome(baseRequest)).resolves.toMatchObject({
      today_income: 200,
    })
    expect(mockExtractAmount).toHaveBeenCalledWith("recharge 2 USD", 7)
  })

  it("fetchTodayIncome treats unparsable income log content as zero", async () => {
    mockExtractAmount.mockReturnValueOnce(null)
    mockFetchApiData
      .mockResolvedValueOnce({
        items: [{ content: "unparsed income" }],
        total: 1,
      })
      .mockResolvedValueOnce({
        items: [],
        total: 0,
      })

    await expect(fetchTodayIncome(baseRequest)).resolves.toMatchObject({
      today_income: 0,
    })
  })

  it("fetchTodayIncome supports overridden log query params and response fields", async () => {
    mockFetchApiData
      .mockResolvedValueOnce({
        data: [{ quota: 20 }],
        total_count: 1,
      })
      .mockResolvedValueOnce({
        data: [{ quota: 30 }],
        total_count: 1,
      })

    await expect(
      fetchTodayIncome(baseRequest, {
        endpoint: "/api/log/self",
        pageParamName: "page",
        pageSizeParamName: "size",
        logTypeParamName: "log_type",
        itemsField: "data",
        totalField: "total_count",
        includeGroupParam: false,
      }),
    ).resolves.toMatchObject({
      today_income: 50,
    })

    expect(mockFetchApiData).toHaveBeenNthCalledWith(1, baseRequest, {
      credentialRecovery: "read",
      endpoint: `/api/log/self?${new URLSearchParams({
        page: "1",
        size: "2",
        token_name: "",
        model_name: "",
        start_timestamp: "111",
        end_timestamp: "222",
        log_type: String(LogType.Topup),
      }).toString()}`,
    })

    expect(mockFetchApiData).toHaveBeenNthCalledWith(2, baseRequest, {
      credentialRecovery: "read",
      endpoint: `/api/log/self?${new URLSearchParams({
        page: "1",
        size: "2",
        token_name: "",
        model_name: "",
        start_timestamp: "111",
        end_timestamp: "222",
        log_type: String(LogType.System),
      }).toString()}`,
    })
  })

  it("fetchAccountData does not query a selected check-in method", async () => {
    mockFetchApiData.mockResolvedValue({ quota: 321 })
    const checkIn = createCheckInConfig(SITE_TYPES.NEW_API)
    const result = await fetchAccountData({
      ...baseRequest,
      includeTodayCashflow: false,
      checkIn,
    })
    expect(result.checkIn).toBe(checkIn)
    expect(mockFetchApiData).toHaveBeenCalledTimes(1)
  })

  it("fetchAccountData preserves check-in knowledge when no method is selected", async () => {
    mockFetchApiData.mockResolvedValueOnce({ quota: 321 })

    const implementation = defaultAccountDataImplementation
    const checkIn = createCheckInConfig(SITE_TYPES.NEW_API, {
      matched: false,
    })

    const result = await implementation.fetchAccountData({
      ...baseRequest,
      includeTodayCashflow: false,
      checkIn,
    })

    expect(result).toMatchObject({
      balance: expect.objectContaining({
        positions: [
          expect.objectContaining({
            amount: expect.objectContaining({ value: "0.000642" }),
          }),
        ],
      }),
      today_income: 0,
      today_quota_consumption: 0,
      today_prompt_tokens: 0,
      today_completion_tokens: 0,
      today_requests_count: 0,
      checkIn,
    })
  })

  it("public account snapshot maps refresh results into selected-method status", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-03-28T12:00:00.000Z"))
    mockFetchApiData.mockImplementation((_request, { endpoint }) => {
      if (endpoint === "/api/user/self") {
        return Promise.resolve({ quota: 99 })
      }

      if (String(endpoint).startsWith("/api/log/self/stat?")) {
        return Promise.resolve({ quota: 3 })
      }

      if (String(endpoint).startsWith("/api/log/self?")) {
        return Promise.resolve({
          items: [],
          total: 0,
        })
      }

      if (String(endpoint).startsWith("/api/user/checkin?")) {
        return Promise.resolve({
          enabled: true,
          stats: {
            checked_in_today: false,
          },
        })
      }

      return Promise.reject(new Error(`Unexpected endpoint: ${endpoint}`))
    })
    const result = await fetchAccountDataWithCheckInStatus(
      { fetchData: fetchAccountData },
      {
        ...baseRequest,
        checkIn: createCheckInConfig(SITE_TYPES.NEW_API),
      },
    )

    expect(
      getSelectedCheckInStatus({
        config: result.checkIn,
        siteType: SITE_TYPES.NEW_API,
      }),
    ).toEqual({
      outcome: "known",
      today: "not_checked",
      availability: "enabled",
      evidence: {
        source: "probe",
        observedAt: Date.parse("2026-03-28T12:00:00.000Z"),
      },
    })
    vi.useRealTimers()
  })

  it("public account snapshot marks only the selected method unsupported on 404", async () => {
    mockFetchApiData.mockImplementation((_request, { endpoint }) => {
      if (endpoint === "/api/user/self") {
        return Promise.resolve({ quota: 99 })
      }

      if (String(endpoint).startsWith("/api/log/self/stat?")) {
        return Promise.resolve({ quota: 0 })
      }

      if (String(endpoint).startsWith("/api/log/self?")) {
        return Promise.resolve({ items: [], total: 0 })
      }

      if (String(endpoint).startsWith("/api/user/checkin?")) {
        return Promise.reject(new ApiError("unsupported", 404))
      }

      return Promise.reject(new Error(`Unexpected endpoint: ${endpoint}`))
    })

    const result = await fetchAccountDataWithCheckInStatus(
      { fetchData: fetchAccountData },
      {
        ...baseRequest,
        checkIn: createCheckInConfig(SITE_TYPES.NEW_API),
      },
    )
    const methodId = AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn

    expect(result.checkIn?.methodKnowledge.methods[methodId]).toMatchObject({
      detection: {
        outcome: "unsupported",
      },
    })
    expect(result.checkIn?.selection).toEqual({
      mode: "automatic",
      methodId,
    })
    expect(
      mockFetchApiData.mock.calls.filter(([, options]) =>
        String(options.endpoint).startsWith("/api/user/checkin?"),
      ),
    ).toHaveLength(1)
  })
})

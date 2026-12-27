import { http, HttpResponse } from "msw"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
  ACCOUNT_CREDENTIAL_RECOVERY_OPERATIONS,
  ACCOUNT_LOGIN_PROVIDERS,
} from "~/constants/accountLogin"
import { BROWSER_LOGIN_STATUS } from "~/constants/browserLogin"
import { SITE_TYPES } from "~/constants/siteType"
import * as accountLogin from "~/services/accountLogin"
import { accountConfigStore } from "~/services/accounts/accountStorage/accountConfigStore"
import { accountMutations } from "~/services/accounts/accountStorage/accountMutations"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { AccountUpdateUserTimestampMode } from "~/services/accounts/editing/accountDefaults"
import { newApiFamilyRequests } from "~/services/apiService/newApiFamily/request"
import { REQUEST_CONFIG } from "~/services/apiTransport/constant"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import * as transport from "~/services/apiTransport/request"
import {
  USAGE_HISTORY_ALARM_NAME,
  USAGE_HISTORY_LIMITS,
} from "~/services/history/usageHistory/constants"
import {
  resolveUsageHistorySyncNowMessage,
  usageHistoryScheduler,
} from "~/services/history/usageHistory/scheduler"
import { usageHistoryStorage } from "~/services/history/usageHistory/storage"
import {
  syncUsageHistoryForAccount,
  USAGE_HISTORY_SYNC_TRIGGERS,
} from "~/services/history/usageHistory/sync"
import { LogType } from "~/services/history/usageHistory/usageLogModel"
import type { LogItem } from "~/services/history/usageHistory/usageLogModel"
import * as notifications from "~/services/notifications/taskNotificationService"
import { userPreferences } from "~/services/preferences/userPreferences"
import { AuthTypeEnum, SiteHealthStatus, type SiteAccount } from "~/types"
import {
  USAGE_HISTORY_SCHEDULE_MODE,
  type UsageHistoryPreferences,
} from "~/types/usageHistory"
import * as alarms from "~/utils/browser/alarms"
import { getDayKeyFromUnixSeconds } from "~/utils/core/dayKey"
import { server } from "~~/tests/msw/server"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

/**
 * Create a fully populated Consume log item for usage-history sync tests.
 */
function createConsumeLogItem(
  overrides: Partial<LogItem> & { created_at: number },
): LogItem {
  const { created_at, ...rest } = overrides
  return {
    id: rest.id ?? 1,
    user_id: rest.user_id ?? 1,
    created_at,
    type: rest.type ?? LogType.Consume,
    content: rest.content ?? "",
    username: rest.username ?? "test",
    token_name: rest.token_name ?? "",
    model_name: rest.model_name ?? "gpt-4",
    quota: rest.quota ?? 1,
    prompt_tokens: rest.prompt_tokens ?? 1,
    completion_tokens: rest.completion_tokens ?? 1,
    use_time: rest.use_time ?? 0,
    is_stream: rest.is_stream ?? false,
    channel_id: rest.channel_id ?? 1,
    channel_name: rest.channel_name ?? "",
    token_id: rest.token_id ?? 1,
    group: rest.group ?? "",
    ip: rest.ip ?? "",
    other: rest.other ?? "{}",
    ...rest,
  }
}

/**
 * Create and persist a minimal New-API test account, returning its generated id.
 */
async function createTestAccount(
  baseUrl: string,
  siteType: SiteAccount["site_type"] = SITE_TYPES.NEW_API,
  auth: Partial<Pick<SiteAccount, "authType" | "cookieAuth" | "login">> = {},
): Promise<string> {
  const accountData: Omit<
    SiteAccount,
    "id" | "created_at" | "updated_at" | "user_updated_at"
  > = {
    site_name: "Example",
    site_url: baseUrl,
    health: { status: SiteHealthStatus.Healthy },
    site_type: siteType,
    exchange_rate: 7.2,
    account_info: {
      id: "1",
      access_token: "mock-token",
      username: "tester",
      quota: 0,
      today_prompt_tokens: 0,
      today_completion_tokens: 0,
      today_quota_consumption: 0,
      today_requests_count: 0,
      today_income: 0,
    },
    last_sync_time: Date.now(),
    notes: "",
    tagIds: [],
    disabled: false,
    excludeFromTotalBalance: false,
    excludeFromTodayIncome: false,
    authType: AuthTypeEnum.AccessToken,
    checkIn: buildCheckInConfig(),
    ...auth,
  }

  return await accountMutations.addAccount(accountData)
}

function enableAfterRefreshSync() {
  return userPreferences.savePreferences({
    usageHistory: {
      enabled: true,
      scheduleMode: USAGE_HISTORY_SCHEDULE_MODE.AFTER_REFRESH,
    },
  })
}

function createCookieAccount(automaticRecovery?: boolean) {
  return createTestAccount("https://anyrouter.top", SITE_TYPES.ANYROUTER, {
    authType: AuthTypeEnum.Cookie,
    cookieAuth: { sessionCookie: "session=old" },
    login: { methodId: ACCOUNT_LOGIN_PROVIDERS.Github, automaticRecovery },
  })
}

function mockCookieHistory(
  rejects: (page: string | null, cookie: string | undefined) => boolean,
) {
  const login = vi.spyOn(accountLogin, "loginAccount").mockResolvedValue({
    status: BROWSER_LOGIN_STATUS.Authenticated,
    identity: "1",
    credential: { cookie: "session=new" },
  })
  const requests: [string, string | null, string | undefined][] = []
  const now = Math.floor(Date.now() / 1000)
  vi.spyOn(transport, "fetchApiData").mockImplementation(
    async (request, options) => {
      const { pathname, searchParams } = new URL(
        options.endpoint,
        request.baseUrl,
      )
      const page = searchParams.get("p")
      requests.push([pathname, page, request.auth.cookie])
      if (pathname === "/api/user/self") return { id: 1, username: "tester" }
      if (rejects(page, request.auth.cookie)) {
        throw new ApiError("expired", 401, pathname, API_ERROR_CODES.HTTP_401)
      }
      return {
        items: [
          createConsumeLogItem({
            created_at: now - Number(page),
          }),
        ],
        total: REQUEST_CONFIG.DEFAULT_PAGE_SIZE + 1,
      }
    },
  )
  return { login, requests }
}

describe("usageHistory sync (MSW)", () => {
  // Inject failures and cancellation into this history store only.
  const historyBackend = usageHistoryStorage["storage"]

  it.each([
    [SITE_TYPES.GPTGOD, "https://gptgod.online"],
    [SITE_TYPES.APIONE, "https://apione.ai"],
  ] as const)(
    "marks %s history unsupported without dispatching New API log requests",
    async (siteType, url) => {
      const accountId = await createTestAccount(url, siteType)
      const fetch = vi
        .spyOn(newApiFamilyRequests, "data")
        .mockResolvedValue({ items: [], total: 0 })
      expect(
        await syncUsageHistoryForAccount({
          accountId,
          trigger: USAGE_HISTORY_SYNC_TRIGGERS.Manual,
          force: true,
        }),
      ).toMatchObject({ status: "unsupported", ingestedCount: 0 })
      expect(fetch).not.toHaveBeenCalled()
    },
  )
  it.each([
    USAGE_HISTORY_SYNC_TRIGGERS.Manual,
    USAGE_HISTORY_SYNC_TRIGGERS.AfterRefresh,
  ])(
    "marks MidCode history unsupported on %s without sending New API log requests",
    async (trigger) => {
      const accountId = await createTestAccount(
        "https://midcode.cc",
        SITE_TYPES.MIDCODE,
      )
      const logRequest = vi.fn(() =>
        HttpResponse.json({ error: "请先登录" }, { status: 401 }),
      )
      server.use(http.get("https://midcode.cc/api/log/self", logRequest))

      expect(
        await syncUsageHistoryForAccount({ accountId, trigger, force: true }),
      ).toMatchObject({ status: "unsupported", ingestedCount: 0 })
      expect(logRequest).not.toHaveBeenCalled()
      expect(
        (await usageHistoryStorage.getAccountStore(accountId)).status.state,
      ).toBe("unsupported")
    },
  )

  it("marks NanoGPT aggregate-only history unsupported without dispatching New API log requests", async () => {
    const accountId = await createTestAccount("https://nano-gpt.com", "nanogpt")
    const fetch = vi
      .spyOn(newApiFamilyRequests, "data")
      .mockResolvedValue({ items: [], total: 0 })
    expect(
      await syncUsageHistoryForAccount({
        accountId,
        trigger: USAGE_HISTORY_SYNC_TRIGGERS.Manual,
        force: true,
      }),
    ).toMatchObject({ status: "unsupported", ingestedCount: 0 })
    expect(fetch).not.toHaveBeenCalled()
  })

  afterEach(() => vi.restoreAllMocks())

  it("keeps measured zeros and marks partial token counts on compatible logs", async () => {
    const accountId = await createTestAccount("https://example.test")
    const created_at = Math.floor(Date.now() / 1000) - 1
    const row = createConsumeLogItem({ created_at, prompt_tokens: 10 })
    const items = [
      { ...row, model_name: "measured", completion_tokens: "0" },
      { ...row, model_name: "missing", completion_tokens: undefined },
      { ...row, model_name: "invalid", completion_tokens: " " },
    ]
    vi.spyOn(newApiFamilyRequests, "data").mockResolvedValue({
      items,
      total: items.length,
    })
    const result = await syncUsageHistoryForAccount({
      accountId,
      trigger: USAGE_HISTORY_SYNC_TRIGGERS.Manual,
      force: true,
    })
    expect(result.ingestedCount).toBe(3)
    const store = await usageHistoryStorage.getAccountStore(accountId)
    const day = getDayKeyFromUnixSeconds(created_at)
    expect(store.daily[day]).toMatchObject({
      totalTokens: 30,
      tokensIncomplete: true,
    })
    expect(store.dailyByModel.measured?.[day]?.tokensIncomplete).toBeUndefined()
    expect(store.dailyByModel.missing?.[day]?.tokensIncomplete).toBe(true)
    expect(store.dailyByModel.invalid?.[day]?.tokensIncomplete).toBe(true)
  })

  it.each([SITE_TYPES.NEW_API, SITE_TYPES.ANYROUTER])(
    "limits streaming response coverage to confirmed New API logs on %s",
    async (siteType) => {
      const accountId = await createTestAccount(
        "https://example.test",
        siteType,
      )
      const created_at = Math.floor(Date.now() / 1000) - 1
      const items = [
        '{"frt":0}',
        '{"frt":90,"sensitive":"ignored"}',
        '{"frt":-1000}',
        "bad",
        "{}",
        '{"frt":"23"}',
        '{"frt":null}',
        '{"frt":45}',
        '{"frt":33}',
        '{"frt":1e308}',
        '{"frt":1e308}',
      ].map((other, i) => ({
        ...createConsumeLogItem({
          created_at,
          quota: i + 1,
          other,
          use_time: 6,
        }),
        is_stream: i === 8 ? undefined : i !== 7,
        firstTokenMs: 777,
        firstResponseMs: 888,
      }))
      vi.spyOn(newApiFamilyRequests, "data").mockResolvedValue({
        items,
        total: items.length,
      })
      const run = () =>
        syncUsageHistoryForAccount({
          accountId,
          trigger: USAGE_HISTORY_SYNC_TRIGGERS.Manual,
          force: true,
        })
      expect(await run()).toMatchObject({
        status: "success",
        ingestedCount: 11,
      })
      expect(await run()).toMatchObject({ status: "success", ingestedCount: 0 })
      const store = await usageHistoryStorage.getAccountStore(accountId)
      const day = getDayKeyFromUnixSeconds(created_at)
      expect(store.daily[day]?.requests).toBe(11)
      for (const days of [
        store.latencyDaily,
        store.latencyDailyByModel["gpt-4"],
        store.latencyDailyByToken["1"],
        store.latencyDailyByTokenByModel["1"]?.["gpt-4"],
      ]) {
        const timing = days?.[day]
        expect(timing).toMatchObject({ count: 11, slowCount: 11, sum: 66 })
        expect(timing?.firstTokenMs).toBeUndefined()
        if (siteType === SITE_TYPES.NEW_API)
          expect(timing?.firstResponseMs).toEqual({
            count: 2,
            eligible: 9,
            sum: 90,
            max: 90,
            buckets: [1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
          })
        else expect(timing?.firstResponseMs).toBeUndefined()
      }
      expect(JSON.stringify(store)).not.toContain("sensitive")
    },
  )

  it("recovers an opted-in saved Cookie once and uses it on subsequent pages", async () => {
    const accountId = await createCookieAccount(true)
    const { login, requests } = mockCookieHistory(
      (_page, cookie) => cookie !== "session=new",
    )
    const result = await syncUsageHistoryForAccount({
      accountId,
      trigger: USAGE_HISTORY_SYNC_TRIGGERS.Manual,
      force: true,
    })
    expect(result).toMatchObject({
      status: "success",
      ingestedCount: 2,
      pagesFetched: 2,
    })
    expect(login).toHaveBeenCalledOnce()
    expect(requests).toEqual([
      ["/api/log/self", "1", "session=old"],
      ["/api/user/self", null, "session=new"],
      ["/api/log/self", "1", "session=new"],
      ["/api/log/self", "2", "session=new"],
    ])
    expect(
      (await accountQueries.getAccountById(accountId))?.cookieAuth
        ?.sessionCookie,
    ).toBe("session=new")
  })

  it("restarts from the newest page when recovery changes the session mid-collection", async () => {
    const accountId = await createCookieAccount(true)
    const { login, requests } = mockCookieHistory(
      (page, cookie) => page === "2" && cookie === "session=old",
    )
    const result = await syncUsageHistoryForAccount({
      accountId,
      trigger: USAGE_HISTORY_SYNC_TRIGGERS.Manual,
      force: true,
    })
    expect(result).toMatchObject({
      status: "success",
      ingestedCount: 2,
      pagesFetched: 2,
    })
    expect(login).toHaveBeenCalledOnce()
    expect(requests).toEqual([
      ["/api/log/self", "1", "session=old"],
      ["/api/log/self", "2", "session=old"],
      ["/api/user/self", null, "session=new"],
      ["/api/log/self", "2", "session=new"],
      ["/api/log/self", "1", "session=new"],
      ["/api/log/self", "2", "session=new"],
    ])
  })

  it("stops after a rejected page retry without committing earlier logs", async () => {
    const accountId = await createCookieAccount(true)
    const { login, requests } = mockCookieHistory((page) => page === "2")
    const result = await syncUsageHistoryForAccount({
      accountId,
      trigger: USAGE_HISTORY_SYNC_TRIGGERS.Manual,
      force: true,
    })
    expect(result).toMatchObject({ status: "error", ingestedCount: 0 })
    expect(login).toHaveBeenCalledOnce()
    expect(requests).toEqual([
      ["/api/log/self", "1", "session=old"],
      ["/api/log/self", "2", "session=old"],
      ["/api/user/self", null, "session=new"],
      ["/api/log/self", "2", "session=new"],
    ])
    const store = await usageHistoryStorage.getAccountStore(accountId)
    expect(store.status.state).toBe("error")
    expect(store.cursor.lastSeenCreatedAt).toBe(0)
    expect(store.daily).toEqual({})
  })

  it.each([false, undefined])(
    "does not log in for expired history without opt-in (%s)",
    async (automaticRecovery) => {
      const accountId = await createCookieAccount(automaticRecovery)
      const { login, requests } = mockCookieHistory(() => true)
      const result = await syncUsageHistoryForAccount({
        accountId,
        trigger: USAGE_HISTORY_SYNC_TRIGGERS.Manual,
        force: true,
      })
      expect(result).toMatchObject({ status: "error", ingestedCount: 0 })
      expect(login).not.toHaveBeenCalled()
      expect(requests).toEqual([["/api/log/self", "1", "session=old"]])
    },
  )

  it.each([
    [10, 30, false],
    [0, 20, false],
    [-1, 20, true],
    [undefined, 20, true],
    ["invalid", 20, true],
  ] as const)(
    "syncs paginated RelayFor charges once with prompt_tokens=%s on the newest row",
    async (prompt, totalTokens, incomplete) => {
      const now = Date.UTC(2026, 9, 20, 12)
      vi.spyOn(Date, "now").mockReturnValue(now)
      const accountId = await createTestAccount(
        "https://relayfor.xyz",
        "relayfor",
      )
      const pages: number[] = []
      server.use(
        http.get("https://relayfor.xyz/api/user/logs", ({ request }) => {
          const url = new URL(request.url)
          const page = Number(url.searchParams.get("page"))
          pages.push(page)
          expect(url.searchParams.get("start_timestamp")).toBeTruthy()
          expect(url.searchParams.get("sort_order")).toBe("desc")
          return HttpResponse.json({
            total_pages: 2,
            items: [
              {
                id: page,
                created_at: new Date(now - page * 1000).toISOString(),
                model: "gpt-4o",
                quota: 500000,
                billing_detail: { refund_quota: page === 1 ? 100000 : 200000 },
                prompt_tokens: page === 1 ? prompt : 10,
                completion_tokens: 5,
                token_id: 7,
                token_name: "Work",
                duration_ms: 1000,
              },
            ],
          })
        }),
      )
      const config = {
        enabled: true,
        retentionDays: 30,
        scheduleMode: USAGE_HISTORY_SCHEDULE_MODE.MANUAL,
        syncIntervalMinutes: 60,
      }
      const params = {
        accountId,
        trigger: USAGE_HISTORY_SYNC_TRIGGERS.Manual,
        force: true,
        timeZone: "UTC",
        config,
      }
      await expect(syncUsageHistoryForAccount(params)).resolves.toMatchObject({
        status: "success",
        pagesFetched: 2,
        ingestedCount: 2,
      })
      const store = await usageHistoryStorage.getAccountStore(accountId)
      expect(store.daily["2026-10-20"]).toMatchObject({
        requests: 2,
        consumption: [
          expect.objectContaining({
            asset: { kind: "currency", code: "USD" },
            amount: expect.objectContaining({ value: "1.4" }),
          }),
        ],
        totalTokens,
      })
      for (const aggregate of [
        store.daily["2026-10-20"],
        store.dailyByModel["gpt-4o"]?.["2026-10-20"],
        store.dailyByToken["7"]?.["2026-10-20"],
      ]) {
        expect(aggregate?.totalTokens).toBe(totalTokens)
        expect(!!aggregate?.tokensIncomplete).toBe(incomplete)
      }
      expect(store.dailyByModel["gpt-4o"]?.["2026-10-20"]).toMatchObject({
        requests: 2,
      })
      expect(store.tokenNamesById["7"]).toBe("Work")
      await expect(syncUsageHistoryForAccount(params)).resolves.toMatchObject({
        status: "success",
        ingestedCount: 0,
      })
      expect(pages).toEqual([1, 2, 1, 2])
    },
  )

  it.each([
    [Number.NaN, 1],
    [0, 1],
    [-3, 1],
    ["invalid", 1],
    ["2.8", 2],
    [1e100, 3],
  ])("normalizes stored retention %s at commit time", async (raw, retained) => {
    const now = Date.UTC(2026, 0, 10, 12)
    vi.spyOn(Date, "now").mockReturnValue(now)
    const accountId = await createTestAccount(
      "https://history-retention.invalid",
    )
    const config: UsageHistoryPreferences = {
      enabled: true,
      retentionDays: 30,
      scheduleMode: USAGE_HISTORY_SCHEDULE_MODE.MANUAL,
      syncIntervalMinutes: 60,
    }
    const preferences = await userPreferences.getPreferencesStrict()
    vi.spyOn(userPreferences, "getPreferencesStrict").mockResolvedValue({
      ...preferences,
      usageHistory: { ...config, retentionDays: raw as number },
    })
    await usageHistoryStorage.updateAccountStore(accountId, (store) => {
      store.daily["2026-01-01"] = {
        requests: 1,
        referenceCostUsd: 0.000002,
        promptTokens: 1,
        completionTokens: 1,
        totalTokens: 2,
      }
    })
    vi.spyOn(newApiFamilyRequests, "data").mockResolvedValue({
      items: [0, 1, 2].map((daysAgo) =>
        createConsumeLogItem({
          id: daysAgo + 1,
          created_at: now / 1000 - daysAgo * 86400,
        }),
      ),
      total: 3,
    })

    await expect(
      syncUsageHistoryForAccount({
        accountId,
        trigger: USAGE_HISTORY_SYNC_TRIGGERS.Manual,
        force: true,
        timeZone: "UTC",
        config,
      }),
    ).resolves.toMatchObject({ status: "success", ingestedCount: retained })
    const store = await usageHistoryStorage.getAccountStore(accountId)
    expect(Object.keys(store.daily).sort()).toEqual(
      retained === 3
        ? ["2026-01-01", "2026-01-08", "2026-01-09", "2026-01-10"]
        : retained === 2
          ? ["2026-01-09", "2026-01-10"]
          : ["2026-01-10"],
    )
  })

  it.each([0, 201])(
    "uses user-command protection only on manual sync and cancels before advancing a page cursor (total %i)",
    async (total) => {
      const accountId = await createTestAccount("https://manual.invalid")
      const controller = new AbortController()
      const request = vi
        .spyOn(newApiFamilyRequests, "data")
        .mockImplementation(async () => {
          controller.abort()
          return { items: [], total }
        })
      const result = await syncUsageHistoryForAccount({
        accountId,
        trigger: USAGE_HISTORY_SYNC_TRIGGERS.Manual,
        force: true,
        signal: controller.signal,
      })
      expect(
        request.mock.calls[0]?.[0].protectionBypassExecution,
      ).toMatchObject({
        kind: "user_command",
        command: "sync_usage_history",
        surface: "options",
      })
      expect(result.status).toBe("skipped")
      expect(request).toHaveBeenCalledOnce()
      expect(
        (await usageHistoryStorage.getAccountStore(accountId)).status.state,
      ).toBe("never")
      request.mockResolvedValue({ items: [], total: 0 })
      await syncUsageHistoryForAccount({
        accountId,
        trigger: USAGE_HISTORY_SYNC_TRIGGERS.PageOpen,
      })
      expect(request).toHaveBeenCalledTimes(2)
      expect(
        request.mock.calls[1]?.[0].protectionBypassExecution,
      ).toBeUndefined()
    },
  )

  it.each([true, false])(
    "rechecks pending targets against current history for manual commands (enabled=%s)",
    async (enabled) => {
      await userPreferences.savePreferences({
        usageHistory: {
          enabled,
          scheduleMode: USAGE_HISTORY_SCHEDULE_MODE.MANUAL,
          syncIntervalMinutes: 360,
        },
      })
      const fresh = await createTestAccount("https://fresh.invalid")
      const cooling = await createTestAccount("https://cooling.invalid")
      const due = await createTestAccount("https://due.invalid")
      const accountIds = [fresh, cooling, due]
      const now = Date.now()
      await usageHistoryStorage.updateAccountStore(fresh, (store) => {
        store.status = { state: "success", lastSuccessAt: now }
      })
      await usageHistoryStorage.updateAccountStore(cooling, (store) => {
        store.status = { state: "unsupported", unsupportedUntil: now + 3600000 }
      })
      await usageHistoryStorage.updateAccountStore(due, (store) => {
        store.status = {
          state: "error",
          lastSuccessAt: now - 3600000,
          lastSyncAt: now,
        }
      })
      const request = vi
        .spyOn(newApiFamilyRequests, "data")
        .mockResolvedValue({ items: [], total: 0 })
      const result = await resolveUsageHistorySyncNowMessage({
        runId: "pending",
        accountIds,
        pendingOnly: true,
      })
      expect(request.mock.calls.map(([req]) => req.baseUrl)).toEqual([
        "https://due.invalid",
      ])
      expect(
        request.mock.calls[0]?.[0].protectionBypassExecution,
      ).toMatchObject({
        kind: "user_command",
        command: "sync_usage_history",
        surface: "options",
      })
      expect(result).toMatchObject({
        success: true,
        data: { totals: { success: 1, skipped: 2 } },
      })

      request.mockClear()
      await resolveUsageHistorySyncNowMessage({
        runId: "immediate",
        accountIds,
      })
      expect(request.mock.calls.map(([req]) => req.baseUrl)).toEqual([
        "https://fresh.invalid",
        "https://cooling.invalid",
        "https://due.invalid",
      ])
    },
  )

  it.each(["off", "manual", "disabled"] as const)(
    "rechecks queued accounts after %s",
    async (change) => {
      const a = await createTestAccount("https://a.invalid")
      const b = await createTestAccount("https://b.invalid")
      const manual = change === "disabled"
      await userPreferences.savePreferences({
        usageHistory: {
          enabled: !manual,
          scheduleMode: USAGE_HISTORY_SCHEDULE_MODE.AFTER_REFRESH,
        },
      })
      const request = vi
        .spyOn(newApiFamilyRequests, "data")
        .mockImplementation(async () => {
          if (manual) await accountMutations.setAccountDisabled(b, true)
          else
            await userPreferences.savePreferences({
              usageHistory:
                change === "off"
                  ? { enabled: false }
                  : { scheduleMode: USAGE_HISTORY_SCHEDULE_MODE.MANUAL },
            })
          return { items: [], total: 0 }
        })
      const result = await usageHistoryScheduler.runPageSync({
        pageOpen: !manual,
        accountIds: [a, b],
      })
      expect(request).toHaveBeenCalledTimes(1)
      expect(result?.totals).toMatchObject({ success: 1, skipped: 1 })
    },
  )

  it.each([
    { enabled: false },
    { scheduleMode: USAGE_HISTORY_SCHEDULE_MODE.MANUAL },
  ])(
    "stops before requesting the next page after a policy change to %j",
    async (change) => {
      const accountId = await createTestAccount("https://pages.invalid")
      await enableAfterRefreshSync()
      const request = vi
        .spyOn(newApiFamilyRequests, "data")
        .mockImplementation(async () => {
          await userPreferences.savePreferences({ usageHistory: change })
          return { items: [], total: REQUEST_CONFIG.DEFAULT_PAGE_SIZE + 1 }
        })
      const result = await usageHistoryScheduler.runPageSync({
        pageOpen: true,
        accountIds: [accountId],
      })
      expect(request).toHaveBeenCalledTimes(1)
      expect(result?.totals.skipped).toBe(1)
      expect(
        (await usageHistoryStorage.getSyncState(accountId)).status
          .lastSuccessAt,
      ).toBeUndefined()
    },
  )

  it("retains the success receipt if the final write wins cancellation", async () => {
    const accountId = await createTestAccount("https://final.invalid")
    const commit = usageHistoryStorage.commitSync.bind(usageHistoryStorage)
    vi.spyOn(usageHistoryStorage, "commitSync").mockImplementationOnce(
      async (...args) => {
        const receipt = await commit(...args)
        usageHistoryScheduler.controlSync("final", true)
        return receipt
      },
    )
    vi.spyOn(newApiFamilyRequests, "data").mockResolvedValue({
      items: [],
      total: 0,
    })
    const result = await usageHistoryScheduler.runPageSync({
      runId: "final",
      accountIds: [accountId],
    })
    expect(result?.totals.success).toBe(1)
    expect(result?.cancelled).toBeFalsy()
  })

  it("skips a pre-cancelled account without issuing a request", async () => {
    const accountId = await createTestAccount("https://aborted.invalid")
    const request = vi
      .spyOn(newApiFamilyRequests, "data")
      .mockResolvedValue({ items: [], total: 0 })
    const result = await syncUsageHistoryForAccount({
      accountId,
      trigger: USAGE_HISTORY_SYNC_TRIGGERS.Manual,
      force: true,
      signal: AbortSignal.abort(),
    })
    expect(request).not.toHaveBeenCalled()
    expect(result.status).toBe("skipped")
  })

  it("cancels a collected account while its locked commit reads retention", async () => {
    const accountId = await createTestAccount("https://cancel.invalid")
    const before = await usageHistoryStorage.getSyncState(accountId)
    const prefs = await userPreferences.getPreferencesStrict()
    vi.spyOn(newApiFamilyRequests, "data").mockImplementation(async () => {
      vi.spyOn(userPreferences, "getPreferencesStrict").mockImplementationOnce(
        async () => {
          expect(usageHistoryScheduler.controlSync("commit", true)).toEqual({
            completed: 0,
          })
          return prefs
        },
      )
      return {
        items: [
          createConsumeLogItem({ created_at: Math.floor(Date.now() / 1000) }),
        ],
        total: 1,
      }
    })
    const result = await usageHistoryScheduler.runPageSync({
      runId: "commit",
      accountIds: [accountId],
    })
    expect(await usageHistoryStorage.getSyncState(accountId)).toEqual(before)
    expect(result).toMatchObject({
      cancelled: true,
      totals: { skipped: 1, success: 0 },
    })
  })

  it("discards a page failure cancelled during the locked history read", async () => {
    const accountId = await createTestAccount("https://cancel-error.invalid")
    const before = await usageHistoryStorage.getStore()
    vi.spyOn(newApiFamilyRequests, "data").mockImplementationOnce(async () => {
      const read = historyBackend.get.bind(historyBackend)
      vi.spyOn(historyBackend, "get").mockImplementationOnce((key) => {
        usageHistoryScheduler.controlSync("cancel-error", true)
        return read(key)
      })
      throw new ApiError("unsupported", 404, "/api/log/self")
    })
    const result = await usageHistoryScheduler.runPageSync({
      pageOpen: true,
      runId: "cancel-error",
      accountIds: [accountId],
    })
    expect(await usageHistoryStorage.getStore()).toEqual(before)
    expect(result).toMatchObject({
      cancelled: true,
      totals: { skipped: 1, unsupported: 0, error: 0 },
    })
  })

  it.each([false, true])(
    "honors cancellation during the final account read (failed: %s)",
    async (failed) => {
      const accountId = await createTestAccount("https://recheck.invalid")
      const before = await usageHistoryStorage.getStore()
      const read = accountConfigStore.read.bind(accountConfigStore)
      vi.spyOn(newApiFamilyRequests, "data").mockImplementationOnce(
        async () => {
          vi.spyOn(accountConfigStore, "read").mockImplementationOnce(
            async () => {
              const current = await read()
              usageHistoryScheduler.controlSync("recheck", true)
              return current
            },
          )
          if (failed) throw new Error("cancelled error")
          return { items: [], total: 0 }
        },
      )
      const result = await usageHistoryScheduler.runPageSync({
        runId: "recheck",
        accountIds: [accountId],
      })
      expect(await usageHistoryStorage.getStore()).toEqual(before)
      expect(result).toMatchObject({
        cancelled: true,
        totals: { skipped: 1, success: 0, error: 0 },
      })
    },
  )

  it("allows unrelated edits while a manual commit reads retention and rechecks the target afterwards", async () => {
    const accountId = await createTestAccount("https://pending.invalid")
    const otherId = await createTestAccount("https://other.invalid")
    const prefs = await userPreferences.getPreferencesStrict()
    const reading = createDeferred<void>()
    const resume = createDeferred<void>()
    vi.spyOn(newApiFamilyRequests, "data").mockImplementationOnce(async () => {
      vi.spyOn(userPreferences, "getPreferencesStrict").mockImplementationOnce(
        async () => {
          reading.resolve()
          await resume.promise
          return prefs
        },
      )
      return { items: [], total: 0 }
    })
    const running = usageHistoryScheduler.runManualSync([accountId])
    await reading.promise
    const options = { userTimestampMode: AccountUpdateUserTimestampMode.Touch }
    const edits = Promise.all([
      accountMutations.updateAccount(otherId, { notes: "edited" }, options),
      accountMutations.updateAccount(accountId, { disabled: true }, options),
    ])
    try {
      await vi.waitFor(async () => {
        expect((await accountQueries.getAccountById(otherId))?.notes).toBe(
          "edited",
        )
        expect((await accountQueries.getAccountById(accountId))?.disabled).toBe(
          true,
        )
      })
    } finally {
      resume.resolve()
      await edits
    }
    expect((await running)?.totals.skipped).toBe(1)
    expect(
      (await usageHistoryStorage.getStore()).accounts[accountId],
    ).toBeUndefined()
  })

  it("preserves the replacement user's history when a manual request finishes late", async () => {
    const accountId = await createTestAccount("https://switch.invalid")
    const now = Math.floor(Date.now() / 1000)
    const started = createDeferred<void>()
    const resume = createDeferred<void>()
    vi.spyOn(newApiFamilyRequests, "data")
      .mockImplementationOnce(async () => {
        started.resolve()
        await resume.promise
        return { items: [createConsumeLogItem({ created_at: now })], total: 1 }
      })
      .mockResolvedValueOnce({
        items: [createConsumeLogItem({ created_at: now - 5, user_id: 2 })],
        total: 1,
      })
    const original = usageHistoryScheduler.runManualSync([accountId])
    await started.promise
    await accountMutations.updateAccount(
      accountId,
      { account_info: { id: "2" } },
      { userTimestampMode: AccountUpdateUserTimestampMode.Touch },
    )
    const replacement = await syncUsageHistoryForAccount({
      accountId,
      trigger: USAGE_HISTORY_SYNC_TRIGGERS.Manual,
      force: true,
    })
    const before = await usageHistoryStorage.getAccountStore(accountId)
    resume.resolve()
    const result = await original
    expect(replacement).toMatchObject({ status: "success", ingestedCount: 1 })
    expect(before.cursor.lastSeenCreatedAt).toBe(now - 5)
    expect(await usageHistoryStorage.getAccountStore(accountId)).toEqual(before)
    expect(result?.perAccount).toMatchObject([
      { status: "skipped", ingestedCount: 0 },
    ])
  })

  it.each([true, false])(
    "checks the saved site before queued usage requests (matches: %s)",
    async (matches) => {
      const id = await createTestAccount(
        matches ? "https://original.invalid" : "https://replacement.invalid",
      )
      await enableAfterRefreshSync()
      const request = vi.spyOn(newApiFamilyRequests, "data").mockResolvedValue({
        items: [],
        total: 0,
      })
      const result = await usageHistoryScheduler.runAfterRefreshSync(
        [id],
        (current) => current.site_url === "https://original.invalid",
      )
      expect(request).toHaveBeenCalledTimes(matches ? 1 : 0)
      expect(result?.totals[matches ? "success" : "skipped"]).toBe(1)
    },
  )

  it("skips stale alarm results and still imports for a renamed account", async () => {
    const register = vi.spyOn(alarms, "onAlarm").mockReturnValue(() => {})
    vi.spyOn(alarms, "clearAlarm").mockResolvedValue(true)
    const notify = vi
      .spyOn(notifications, "notifyTaskResult")
      .mockResolvedValue(true)
    await usageHistoryScheduler.initialize()
    await userPreferences.savePreferences({
      usageHistory: {
        enabled: true,
        scheduleMode: USAGE_HISTORY_SCHEDULE_MODE.ALARM,
      },
    })
    const switched = await createTestAccount("https://switched.invalid")
    const deleted = await createTestAccount("https://deleted.invalid")
    const renamed = await createTestAccount("https://renamed.invalid")
    const options = { userTimestampMode: AccountUpdateUserTimestampMode.Touch }
    const now = Math.floor(Date.now() / 1000)
    const request = vi
      .spyOn(newApiFamilyRequests, "data")
      .mockImplementation(async ({ baseUrl }) => {
        if (baseUrl === "https://switched.invalid") {
          await accountMutations.updateAccount(
            switched,
            { account_info: { id: "2" } },
            options,
          )
          throw new ApiError("old endpoint", 404, "/api/log/self")
        }
        if (baseUrl === "https://deleted.invalid") {
          await accountMutations.deleteAccount(deleted)
        } else {
          await accountMutations.updateAccount(
            renamed,
            { site_name: "Renamed" },
            options,
          )
        }
        return { items: [createConsumeLogItem({ created_at: now })], total: 1 }
      })
    const [onAlarm] = atIndex(register.mock.calls, 0)
    await onAlarm({ name: USAGE_HISTORY_ALARM_NAME, scheduledTime: Date.now() })
    expect(request).toHaveBeenCalledTimes(3)
    expect(await accountQueries.getAccountById(switched)).toMatchObject({
      account_info: { id: "2" },
    })
    expect(await accountQueries.getAccountById(deleted)).toBeNull()
    expect(await accountQueries.getAccountById(renamed)).toMatchObject({
      site_name: "Renamed",
    })
    const { accounts } = await usageHistoryStorage.getStore()
    expect(Object.keys(accounts)).toEqual([renamed])
    expect(accounts[renamed]).toMatchObject({
      cursor: { lastSeenCreatedAt: now },
      status: { state: "success" },
    })
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        counts: { total: 3, skipped: 2, success: 1, failed: 0 },
      }),
    )
  })

  const { Manual, PageOpen, AfterRefresh } = USAGE_HISTORY_SYNC_TRIGGERS
  const SavedSite = "saved-site"
  describe.each([Manual, PageOpen, AfterRefresh, SavedSite] as const)(
    "%s",
    (entry) => {
      it.each([
        {
          change: "site",
          updates: { site_url: "https://replacement.invalid" },
          failed: false,
        },
        {
          change: "site type",
          updates: { site_type: SITE_TYPES.SHELL_API },
          failed: false,
        },
        {
          change: "user",
          updates: { account_info: { id: "2" } },
          failed: true,
        },
        {
          change: "authentication",
          updates: { authType: AuthTypeEnum.Cookie },
          failed: false,
        },
        { change: "disabled", updates: { disabled: true }, failed: false },
        { change: "deleted", updates: null, failed: true },
        { change: "deleted before success", updates: null, failed: false },
      ])(
        "discards usage results on a mid-request account change ($change)",
        async ({ updates, failed }) => {
          const url = "https://original.invalid"
          const id = await createTestAccount(url)
          await enableAfterRefreshSync()
          const before = await usageHistoryStorage.getStore()
          const request = vi
            .spyOn(newApiFamilyRequests, "data")
            .mockImplementationOnce(async () => {
              if (updates) {
                await accountMutations.updateAccount(id, updates, {
                  userTimestampMode: AccountUpdateUserTimestampMode.Touch,
                })
              } else {
                await accountMutations.deleteAccount(id)
              }
              if (failed) throw new Error("original site failed")
              return {
                items: [
                  createConsumeLogItem({
                    created_at: Math.floor(Date.now() / 1000),
                  }),
                ],
                total: 1,
              }
            })
          const result =
            entry === Manual || entry === PageOpen
              ? await usageHistoryScheduler.runPageSync({
                  accountIds: [id],
                  runId: entry,
                  pageOpen: entry === PageOpen,
                })
              : await usageHistoryScheduler.runAfterRefreshSync(
                  [id],
                  entry === SavedSite
                    ? (current) => current.site_url === url
                    : undefined,
                )
          expect(request).toHaveBeenCalledOnce()
          const current = await accountQueries.getAccountById(id)
          if (updates) expect(current).toMatchObject(updates)
          else expect(current).toBeNull()
          expect(await usageHistoryStorage.getStore()).toEqual(before)
          expect(result?.totals.skipped).toBe(1)
        },
      )
    },
  )

  it("does not admit automatic or manual imports on failed preference reads", async () => {
    const id = await createTestAccount("https://unknown.invalid")
    vi.spyOn(userPreferences, "getPreferencesStrict").mockRejectedValue(
      new Error("read failed"),
    )
    vi.spyOn(userPreferences, "getPreferences").mockResolvedValue({
      ...(await userPreferences.getPreferences()),
      usageHistory: {
        enabled: true,
        retentionDays: 30,
        scheduleMode: USAGE_HISTORY_SCHEDULE_MODE.AFTER_REFRESH,
        syncIntervalMinutes: 360,
      },
    })
    const request = vi
      .spyOn(newApiFamilyRequests, "data")
      .mockResolvedValue({ items: [], total: 0 })
    await usageHistoryScheduler.runAfterRefreshSync([id])
    const manual = await resolveUsageHistorySyncNowMessage({
      accountIds: [id],
      runId: "manual",
    })
    expect(request).not.toHaveBeenCalled()
    expect(manual).toMatchObject({ success: false, error: "read failed" })
  })

  it.each([false, true])(
    "queues page imports behind refresh, rechecks freshness and isolates cancellation (%s)",
    async (cancel) => {
      const a = await createTestAccount("https://refresh.invalid")
      const b = await createTestAccount("https://page.invalid")
      await enableAfterRefreshSync()
      const started = createDeferred<void>()
      const finish = createDeferred<void>()
      const request = vi
        .spyOn(newApiFamilyRequests, "data")
        .mockImplementation(async () => {
          started.resolve()
          await finish.promise
          return { items: [], total: 0 }
        })
      const active = usageHistoryScheduler.runAfterRefreshSync([a])
      await started.promise
      const queued = usageHistoryScheduler.runPageSync({
        pageOpen: true,
        runId: "waiting",
        accountIds: [a, b],
      })
      const progress = usageHistoryScheduler.controlSync("waiting", cancel)
      finish.resolve()
      expect((await active)?.totals.success).toBe(1)
      const result = await queued
      expect(progress).toEqual({ completed: 0 })
      expect(result?.perAccount.map((x) => x.status)).toEqual(
        cancel ? [] : ["skipped", "success"],
      )
      expect(request).toHaveBeenCalledTimes(cancel ? 1 : 2)
      expect(usageHistoryScheduler.controlSync("waiting")).toBeNull()
    },
  )

  it("skips an account disabled after the page sync batch started", async () => {
    const accountId = await createTestAccount("https://disabled.invalid")
    const account = await accountQueries.getAccountById(accountId)
    vi.spyOn(accountQueries, "getAccountById").mockResolvedValueOnce({
      ...account!,
      disabled: true,
    })
    const request = vi
      .spyOn(newApiFamilyRequests, "data")
      .mockResolvedValue({ items: [], total: 0 })
    const result = await syncUsageHistoryForAccount({
      accountId,
      trigger: USAGE_HISTORY_SYNC_TRIGGERS.PageOpen,
    })
    expect(result.status).toBe("skipped")
    expect(request).not.toHaveBeenCalled()
  })

  it("uses successful sync time for page freshness and after-refresh retries", async () => {
    const now = Date.now()
    const accountId = await createTestAccount("https://freshness.invalid")
    const request = vi
      .spyOn(newApiFamilyRequests, "data")
      .mockResolvedValue({ items: [], total: 0 })
    const config: UsageHistoryPreferences = {
      enabled: true,
      retentionDays: 7,
      scheduleMode: USAGE_HISTORY_SCHEDULE_MODE.AFTER_REFRESH,
      syncIntervalMinutes: 360,
    }
    const open = () =>
      syncUsageHistoryForAccount({
        accountId,
        trigger: USAGE_HISTORY_SYNC_TRIGGERS.PageOpen,
        config,
      })
    await usageHistoryStorage.updateAccountStore(accountId, (store) => {
      store.status = { state: "success", lastSyncAt: now, lastSuccessAt: now }
    })
    expect((await open()).status).toBe("skipped")
    await usageHistoryStorage.updateAccountStore(accountId, (store) => {
      store.status = {
        state: "error",
        lastSyncAt: now,
        lastSuccessAt: now - 3600001,
      }
    })
    expect((await open()).status).toBe("success")
    await usageHistoryStorage.updateAccountStore(accountId, (store) => {
      store.status = { state: "error", lastSyncAt: now }
    })
    expect(
      (
        await syncUsageHistoryForAccount({
          accountId,
          trigger: USAGE_HISTORY_SYNC_TRIGGERS.AfterRefresh,
          config,
        })
      ).status,
    ).toBe("success")
    config.scheduleMode = USAGE_HISTORY_SCHEDULE_MODE.MANUAL
    await usageHistoryStorage.updateAccountStore(accountId, (store) => {
      store.status = { state: "never" }
    })
    expect((await open()).status).toBe("skipped")
    expect(request).toHaveBeenCalledTimes(2)
  })
  it.each([
    [60, 3600000],
    [2.9, 120000],
    [0, 60000],
    [-5, 60000],
    [Number.NaN, 60000],
  ])(
    "waits for the normalized %s-minute interval before automatic sync",
    async (syncIntervalMinutes, intervalMs) => {
      const now = Date.UTC(2026, 0, 10, 12)
      vi.spyOn(Date, "now").mockReturnValue(now)
      const accountId = await createTestAccount(
        "https://history-interval.invalid",
      )
      const config: UsageHistoryPreferences = {
        enabled: true,
        retentionDays: 30,
        scheduleMode: USAGE_HISTORY_SCHEDULE_MODE.ALARM,
        syncIntervalMinutes,
      }
      const request = vi
        .spyOn(newApiFamilyRequests, "data")
        .mockResolvedValue({ items: [], total: 0 })
      await usageHistoryStorage.updateAccountStore(accountId, (store) => {
        store.status.lastSyncAt = now - intervalMs + 1
      })
      await expect(
        syncUsageHistoryForAccount({
          accountId,
          trigger: USAGE_HISTORY_SYNC_TRIGGERS.Alarm,
          config,
        }),
      ).resolves.toMatchObject({ status: "skipped" })
      expect(request).not.toHaveBeenCalled()

      await usageHistoryStorage.updateAccountStore(accountId, (store) => {
        store.status.lastSyncAt = now - intervalMs
      })
      await expect(
        syncUsageHistoryForAccount({
          accountId,
          trigger: USAGE_HISTORY_SYNC_TRIGGERS.Alarm,
          config,
        }),
      ).resolves.toMatchObject({ status: "success" })
      expect(request).toHaveBeenCalledOnce()
    },
  )

  it.each(["get", "set"] as const)(
    "does not report success when history %s fails",
    async (operation) => {
      const accountId = await createTestAccount(
        "https://history-storage-failure.example.invalid",
      )
      vi.spyOn(newApiFamilyRequests, "data").mockResolvedValue({
        items: [
          createConsumeLogItem({
            created_at: Math.floor(Date.now() / 1000) - 1,
          }),
        ],
        total: 1,
      })
      vi.spyOn(historyBackend, operation).mockRejectedValueOnce(
        new Error(`history ${operation} failed`),
      )
      const result = await syncUsageHistoryForAccount({
        accountId,
        trigger: USAGE_HISTORY_SYNC_TRIGGERS.Manual,
        force: true,
      })
      expect(result.status).toBe("error")
      expect(result.ingestedCount).toBe(0)
      const store = await usageHistoryStorage.getAccountStore(accountId)
      expect(store.cursor.lastSeenCreatedAt).toBe(0)
      expect(store.daily).toEqual({})
    },
  )

  it("rejects a failed commit read after collecting logs", async () => {
    const accountId = await createTestAccount(
      "https://history-commit-read-failure.example.invalid",
    )
    vi.spyOn(newApiFamilyRequests, "data").mockImplementation(async () => {
      vi.spyOn(historyBackend, "get").mockRejectedValueOnce(
        new Error("commit read failed"),
      )
      return {
        items: [
          createConsumeLogItem({
            created_at: Math.floor(Date.now() / 1000) - 1,
          }),
        ],
        total: 1,
      }
    })
    expect(
      await syncUsageHistoryForAccount({
        accountId,
        trigger: USAGE_HISTORY_SYNC_TRIGGERS.Manual,
        force: true,
      }),
    ).toMatchObject({
      status: "error",
      ingestedCount: 0,
      error: "commit read failed",
    })
    expect(
      (await usageHistoryStorage.getAccountStore(accountId)).daily,
    ).toEqual({})
  })

  it("keeps raw quota for unclassified sites and skips non-consume logs", async () => {
    const accountId = await createTestAccount(
      "https://history-non-consume.example.invalid",
      SITE_TYPES.UNKNOWN,
    )
    const createdAt = Math.floor(Date.now() / 1000) - 1
    vi.spyOn(newApiFamilyRequests, "data").mockResolvedValue({
      items: [
        createConsumeLogItem({ type: LogType.Topup, created_at: Number.NaN }),
        createConsumeLogItem({ created_at: createdAt, quota: 42 }),
      ],
      total: 2,
    })
    expect(
      await syncUsageHistoryForAccount({
        accountId,
        trigger: USAGE_HISTORY_SYNC_TRIGGERS.Manual,
        force: true,
        timeZone: "UTC",
      }),
    ).toMatchObject({ status: "success", ingestedCount: 1 })
    const store = await usageHistoryStorage.getAccountStore(accountId)
    expect(
      store.daily[getDayKeyFromUnixSeconds(createdAt, "UTC")],
    ).toMatchObject({
      consumption: [{ asset: { kind: "quota" }, amount: { value: "42" } }],
    })
  })

  it("reports a persistence error even when saving the error status also fails", async () => {
    const accountId = await createTestAccount(
      "https://history-double-write-failure.example.invalid",
    )
    vi.spyOn(newApiFamilyRequests, "data").mockResolvedValue({
      items: [],
      total: 0,
    })
    const write = vi
      .spyOn(historyBackend, "set")
      .mockRejectedValue(new Error("history write failed"))
    await expect(
      syncUsageHistoryForAccount({
        accountId,
        trigger: USAGE_HISTORY_SYNC_TRIGGERS.Manual,
        force: true,
      }),
    ).resolves.toMatchObject({ status: "error" })
    expect(write).toHaveBeenCalledTimes(2)
  })

  it("keeps the latest retention policy when settings prune history during collection", async () => {
    const accountId = await createTestAccount(
      "https://history-retention-race.example.invalid",
    )
    const now = Math.floor(Date.now() / 1000)
    const oldTimestamp = now - 10 * 24 * 60 * 60
    const oldDay = getDayKeyFromUnixSeconds(oldTimestamp, "UTC")
    const config: UsageHistoryPreferences = {
      enabled: true,
      retentionDays: 30,
      scheduleMode: USAGE_HISTORY_SCHEDULE_MODE.MANUAL,
      syncIntervalMinutes: 60,
    }
    await userPreferences.savePreferences({ usageHistory: config })
    await usageHistoryStorage.updateAccountStore(accountId, (store) => {
      store.daily[oldDay] = {
        requests: 1,
        referenceCostUsd: 0.000002,
        promptTokens: 1,
        completionTokens: 1,
        totalTokens: 2,
      }
    })
    let release!: () => void
    const pending = new Promise<void>((resolve) => {
      release = resolve
    })
    let started!: () => void
    const collecting = new Promise<void>((resolve) => {
      started = resolve
    })
    vi.spyOn(newApiFamilyRequests, "data").mockImplementation(async () => {
      started()
      await pending
      return {
        items: [
          createConsumeLogItem({ created_at: now - 1 }),
          createConsumeLogItem({ created_at: oldTimestamp }),
        ],
        total: 2,
      }
    })
    const running = syncUsageHistoryForAccount({
      accountId,
      trigger: USAGE_HISTORY_SYNC_TRIGGERS.Manual,
      force: true,
      timeZone: "UTC",
      config,
    })
    await collecting
    await userPreferences.savePreferences({
      usageHistory: { ...config, retentionDays: 1 },
    })
    await usageHistoryStorage.pruneAllAccounts(1, "UTC")
    release()
    expect(await running).toMatchObject({ status: "success" })
    const store = await usageHistoryStorage.getAccountStore(accountId)
    expect(store.daily[oldDay]).toBeUndefined()
    expect(
      Object.values(store.daily).reduce(
        (total, day) => total + day.requests,
        0,
      ),
    ).toBe(1)
  })

  it("deduplicates overlapping collections against the cursor committed by the other sync", async () => {
    const accountId = await createTestAccount(
      "https://history-overlap.example.invalid",
    )
    const now = Math.floor(Date.now() / 1000)
    const items = [
      createConsumeLogItem({ id: 2, created_at: now - 1 }),
      createConsumeLogItem({ id: 1, created_at: now - 2 }),
    ]
    let release!: () => void
    const pending = new Promise<void>((resolve) => {
      release = resolve
    })
    let started!: () => void
    const collecting = new Promise<void>((resolve) => {
      started = resolve
    })
    vi.spyOn(newApiFamilyRequests, "data")
      .mockImplementationOnce(async () => {
        started()
        await pending
        return { items, total: items.length }
      })
      .mockResolvedValue({ items, total: items.length })
    const params = {
      accountId,
      trigger: USAGE_HISTORY_SYNC_TRIGGERS.Manual,
      force: true,
      timeZone: "UTC",
    }
    const first = syncUsageHistoryForAccount(params)
    await collecting
    const second = await syncUsageHistoryForAccount(params)
    release()
    const older = await first
    expect(second).toMatchObject({ status: "success", ingestedCount: 2 })
    expect(older).toMatchObject({ status: "success", ingestedCount: 0 })
    const store = await usageHistoryStorage.getAccountStore(accountId)
    expect(
      Object.values(store.daily).reduce(
        (total, day) => total + day.requests,
        0,
      ),
    ).toBe(2)
    expect(store.cursor.lastSeenCreatedAt).toBe(now - 1)
  })

  it("retains all current boundary fingerprints without recounting usage and discards them when the cursor advances", async () => {
    const baseUrl = "https://usage-history-unlimited.example.invalid"
    const accountId = await createTestAccount(baseUrl)
    const createdAt = Math.floor(Date.now() / 1000) - 10
    const items = Array.from({ length: 300 }, (_, index) =>
      createConsumeLogItem({
        id: index + 1,
        created_at: createdAt,
        quota: index + 1,
      }),
    )
    server.use(
      http.get(`${baseUrl}/api/log/self`, ({ request }) => {
        const url = new URL(request.url)
        const page = Number(url.searchParams.get("p"))
        const pageSize = Number(url.searchParams.get("page_size"))
        const startTimestamp = Number(url.searchParams.get("start_timestamp"))
        const filtered = items.filter(
          (item) => item.created_at >= startTimestamp,
        )
        return HttpResponse.json({
          success: true,
          data: {
            items: filtered.slice((page - 1) * pageSize, page * pageSize),
            total: filtered.length,
          },
        })
      }),
    )
    const params = {
      accountId,
      trigger: USAGE_HISTORY_SYNC_TRIGGERS.Manual,
      force: true,
      timeZone: "UTC",
      config: {
        enabled: true,
        retentionDays: 30,
        scheduleMode: USAGE_HISTORY_SCHEDULE_MODE.MANUAL,
        syncIntervalMinutes: 60,
      },
    }

    expect(await syncUsageHistoryForAccount(params)).toMatchObject({
      status: "success",
      ingestedCount: 300,
    })
    expect(
      (await usageHistoryStorage.getAccountStore(accountId)).cursor
        .fingerprintsAtLastSeenCreatedAt,
    ).toHaveLength(300)
    expect(await syncUsageHistoryForAccount(params)).toMatchObject({
      status: "success",
      ingestedCount: 0,
    })

    const nextItem = createConsumeLogItem({
      id: 301,
      created_at: createdAt + 1,
    })
    items.unshift(nextItem)
    expect(await syncUsageHistoryForAccount(params)).toMatchObject({
      status: "success",
      ingestedCount: 1,
    })
    const advancedStore = await usageHistoryStorage.getAccountStore(accountId)
    expect(advancedStore.cursor.lastSeenCreatedAt).toBe(createdAt + 1)
    expect(advancedStore.cursor.fingerprintsAtLastSeenCreatedAt).toHaveLength(1)
    expect(
      Object.values(advancedStore.daily).reduce(
        (total, day) => total + day.requests,
        0,
      ),
    ).toBe(301)
    expect(await syncUsageHistoryForAccount(params)).toMatchObject({
      status: "success",
      ingestedCount: 0,
    })
  })

  it.each([
    [SITE_TYPES.NEW_API, ACCOUNT_CREDENTIAL_RECOVERY_OPERATIONS.Read],
    [SITE_TYPES.SHELL_API, ACCOUNT_CREDENTIAL_RECOVERY_OPERATIONS.Read],
    [SITE_TYPES.SUB2API, undefined],
  ] as const)(
    "declares recovery for compatible log reads only (%s)",
    async (siteType, credentialRecovery) => {
      const baseUrl = "https://usage-history.example.invalid"
      const accountId = await createTestAccount(baseUrl, siteType)
      const dataSpy = vi
        .spyOn(newApiFamilyRequests, "data")
        .mockResolvedValue({ items: [], total: 0 })

      await syncUsageHistoryForAccount({
        accountId,
        trigger: USAGE_HISTORY_SYNC_TRIGGERS.Manual,
        force: true,
        config: {
          enabled: true,
          retentionDays: 30,
          scheduleMode: USAGE_HISTORY_SCHEDULE_MODE.MANUAL,
          syncIntervalMinutes: 60,
        },
      })

      expect(dataSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          baseUrl,
          accountId,
          allowAccountCredentialRecovery: true,
        }),
        expect.objectContaining({
          endpoint: expect.stringContaining("/api/log/self?"),
          credentialRecovery,
        }),
      )
      dataSpy.mockRestore()
    },
  )

  it("skips disabled sync and mismatched scheduled triggers before loading accounts", async () => {
    const disabledConfig: UsageHistoryPreferences = {
      enabled: false,
      retentionDays: 30,
      scheduleMode: USAGE_HISTORY_SCHEDULE_MODE.MANUAL,
      syncIntervalMinutes: 60,
    }

    await expect(
      syncUsageHistoryForAccount({
        accountId: "missing-disabled",
        trigger: USAGE_HISTORY_SYNC_TRIGGERS.Manual,
        config: disabledConfig,
      }),
    ).resolves.toMatchObject({
      accountId: "missing-disabled",
      status: "skipped",
      partial: false,
    })

    const afterRefreshConfig: UsageHistoryPreferences = {
      enabled: true,
      retentionDays: 30,
      scheduleMode: USAGE_HISTORY_SCHEDULE_MODE.MANUAL,
      syncIntervalMinutes: 60,
    }

    await expect(
      syncUsageHistoryForAccount({
        accountId: "missing-after-refresh",
        trigger: USAGE_HISTORY_SYNC_TRIGGERS.AfterRefresh,
        config: afterRefreshConfig,
      }),
    ).resolves.toMatchObject({
      accountId: "missing-after-refresh",
      status: "skipped",
      partial: false,
    })

    const alarmConfig: UsageHistoryPreferences = {
      enabled: true,
      retentionDays: 30,
      scheduleMode: USAGE_HISTORY_SCHEDULE_MODE.AFTER_REFRESH,
      syncIntervalMinutes: 60,
    }

    await expect(
      syncUsageHistoryForAccount({
        accountId: "missing-alarm",
        trigger: USAGE_HISTORY_SYNC_TRIGGERS.Alarm,
        config: alarmConfig,
      }),
    ).resolves.toMatchObject({
      accountId: "missing-alarm",
      status: "skipped",
      partial: false,
    })
  })

  it("returns an error when the requested account no longer exists", async () => {
    const config: UsageHistoryPreferences = {
      enabled: true,
      retentionDays: 30,
      scheduleMode: USAGE_HISTORY_SCHEDULE_MODE.MANUAL,
      syncIntervalMinutes: 60,
    }

    const result = await syncUsageHistoryForAccount({
      accountId: "missing-account",
      trigger: USAGE_HISTORY_SYNC_TRIGGERS.Manual,
      config,
    })

    expect(result.status).toBe("error")
    expect(result.error).toBe("messages:storage.accountNotFound")
  })

  it("syncs /api/log/self with paging and is idempotent at the cursor boundary", async () => {
    const baseUrl = "https://api.example.com"
    const accountId = await createTestAccount(baseUrl)

    const nowUnixSeconds = Math.floor(Date.now() / 1000)
    // Exercise paging across UTC midnight regardless of the runner's clock.
    const newestCreatedAt =
      (Math.floor(nowUnixSeconds / 86_400) - 1) * 86_400 + 56

    const dataset: LogItem[] = Array.from({ length: 101 }).map((_, index) => {
      // Newest-first ordering (page 1 is newest).
      const createdAt = newestCreatedAt - index
      return createConsumeLogItem({
        id: index + 1,
        created_at: createdAt,
        model_name: index % 2 === 0 ? "gpt-4" : "gpt-3.5-turbo",
        quota: 1,
        prompt_tokens: 1,
        completion_tokens: 1,
      })
    })

    server.use(
      http.get(`${baseUrl}/api/log/self`, ({ request }) => {
        const url = new URL(request.url)
        const page = Number(url.searchParams.get("p") ?? "1")
        const pageSize = Number(url.searchParams.get("page_size") ?? "100")
        const startTimestamp = Number(
          url.searchParams.get("start_timestamp") ?? "0",
        )
        const endTimestamp = Number(
          url.searchParams.get("end_timestamp") ?? String(nowUnixSeconds),
        )

        const filtered = dataset
          .filter(
            (item) =>
              item.created_at >= startTimestamp &&
              item.created_at <= endTimestamp,
          )
          .sort((a, b) => b.created_at - a.created_at)

        const total = filtered.length
        const startIndex = (page - 1) * pageSize
        const items = filtered.slice(startIndex, startIndex + pageSize)

        return HttpResponse.json({
          success: true,
          message: "",
          data: {
            items,
            total,
          },
        })
      }),
    )

    const config: UsageHistoryPreferences = {
      enabled: true,
      retentionDays: 30,
      scheduleMode: USAGE_HISTORY_SCHEDULE_MODE.MANUAL,
      syncIntervalMinutes: 60,
    }

    const first = await syncUsageHistoryForAccount({
      accountId,
      trigger: USAGE_HISTORY_SYNC_TRIGGERS.Manual,
      force: true,
      timeZone: "UTC",
      config,
    })

    expect(first.status).toBe("success")
    expect(first.pagesFetched).toBeGreaterThanOrEqual(1)

    const storeAfterFirst = await usageHistoryStorage.getStore()
    const accountStoreAfterFirst = atIndex(storeAfterFirst.accounts, accountId)
    expect(accountStoreAfterFirst).toBeDefined()
    expect(accountStoreAfterFirst.cursor.lastSeenCreatedAt).toBe(
      newestCreatedAt,
    )

    const dayKey = getDayKeyFromUnixSeconds(newestCreatedAt, "UTC")
    const previousDay = getDayKeyFromUnixSeconds(newestCreatedAt - 100, "UTC")
    for (const [day, requests, value] of [
      [previousDay, 44, "0.000088"],
      [dayKey, 57, "0.000114"],
    ] as const) {
      expect(atIndex(accountStoreAfterFirst.daily, day)).toMatchObject({
        requests,
        consumption: [
          { asset: { kind: "currency", code: "USD" }, amount: { value } },
        ],
      })
    }
    expect(
      atIndex(accountStoreAfterFirst.dailyByToken, "1")[dayKey],
    ).toBeDefined()
    expect(atIndex(accountStoreAfterFirst.latencyDaily, dayKey)).toBeDefined()
    expect(
      atIndex(accountStoreAfterFirst.latencyDailyByToken, "1")[dayKey],
    ).toBeDefined()
    expect(atIndex(accountStoreAfterFirst.latencyDaily, dayKey).count).toBe(
      atIndex(accountStoreAfterFirst.daily, dayKey).requests,
    )

    const snapshotDaily = JSON.stringify(accountStoreAfterFirst.daily)
    const snapshotDailyByToken = JSON.stringify(
      accountStoreAfterFirst.dailyByToken,
    )
    const snapshotLatencyDaily = JSON.stringify(
      accountStoreAfterFirst.latencyDaily,
    )

    // Second run: should not double-count boundary items.
    const second = await syncUsageHistoryForAccount({
      accountId,
      trigger: USAGE_HISTORY_SYNC_TRIGGERS.Manual,
      force: true,
      timeZone: "UTC",
      config,
    })

    expect(second.status).toBe("success")
    const storeAfterSecond = await usageHistoryStorage.getStore()
    expect(
      JSON.stringify(atIndex(storeAfterSecond.accounts, accountId).daily),
    ).toBe(snapshotDaily)
    expect(
      JSON.stringify(
        atIndex(storeAfterSecond.accounts, accountId).dailyByToken,
      ),
    ).toBe(snapshotDailyByToken)
    expect(
      JSON.stringify(
        atIndex(storeAfterSecond.accounts, accountId).latencyDaily,
      ),
    ).toBe(snapshotLatencyDaily)
  })

  it("ingests a new item at the same cursor timestamp (fingerprint boundary)", async () => {
    const baseUrl = "https://api.example.com"
    const accountId = await createTestAccount(baseUrl)

    const nowUnixSeconds = Math.floor(Date.now() / 1000)
    const cursorCreatedAt = nowUnixSeconds - 10

    let dataset: LogItem[] = [
      createConsumeLogItem({
        id: 1,
        created_at: cursorCreatedAt,
        model_name: "gpt-4",
        quota: 1,
        prompt_tokens: 1,
        completion_tokens: 1,
      }),
    ]

    server.use(
      http.get(`${baseUrl}/api/log/self`, ({ request }) => {
        const url = new URL(request.url)
        const startTimestamp = Number(
          url.searchParams.get("start_timestamp") ?? "0",
        )
        const endTimestamp = Number(
          url.searchParams.get("end_timestamp") ?? String(nowUnixSeconds),
        )
        const page = Number(url.searchParams.get("p") ?? "1")
        const pageSize = Number(url.searchParams.get("page_size") ?? "100")

        const filtered = dataset
          .filter(
            (item) =>
              item.created_at >= startTimestamp &&
              item.created_at <= endTimestamp,
          )
          .sort((a, b) => b.created_at - a.created_at)

        const total = filtered.length
        const startIndex = (page - 1) * pageSize
        const items = filtered.slice(startIndex, startIndex + pageSize)

        return HttpResponse.json({
          success: true,
          message: "",
          data: {
            items,
            total,
          },
        })
      }),
    )

    const config: UsageHistoryPreferences = {
      enabled: true,
      retentionDays: 30,
      scheduleMode: USAGE_HISTORY_SCHEDULE_MODE.MANUAL,
      syncIntervalMinutes: 60,
    }

    await syncUsageHistoryForAccount({
      accountId,
      trigger: USAGE_HISTORY_SYNC_TRIGGERS.Manual,
      force: true,
      timeZone: "UTC",
      config,
    })

    // Add a new log at the same second as the cursor, but with a different fingerprint.
    dataset = [
      ...dataset,
      createConsumeLogItem({
        id: 2,
        created_at: cursorCreatedAt,
        model_name: "gpt-4",
        quota: 2,
        prompt_tokens: 2,
        completion_tokens: 2,
      }),
    ]

    const before = await usageHistoryStorage.getStore()
    const dayKey = getDayKeyFromUnixSeconds(cursorCreatedAt, "UTC")
    const beforeRequests =
      atIndex(before.accounts, accountId).daily[dayKey]?.requests ?? 0

    await syncUsageHistoryForAccount({
      accountId,
      trigger: USAGE_HISTORY_SYNC_TRIGGERS.Manual,
      force: true,
      timeZone: "UTC",
      config,
    })

    const after = await usageHistoryStorage.getStore()
    const afterRequests =
      atIndex(after.accounts, accountId).daily[dayKey]?.requests ?? 0
    expect(afterRequests).toBe(beforeRequests + 1)
    expect(
      atIndex(after.accounts, accountId).latencyDaily[dayKey]?.count ?? 0,
    ).toBe(afterRequests)
  })

  it.each([SITE_TYPES.NEW_API, SITE_TYPES.SHELL_API] as const)(
    "marks %s unsupported endpoints and then respects the cooldown window",
    async (siteType) => {
      const baseUrl = "https://api-unsupported.example.com"
      const accountId = await createTestAccount(baseUrl, siteType)

      server.use(
        http.get(`${baseUrl}/api/log/self`, () =>
          HttpResponse.json(
            { success: false, message: "not found" },
            { status: 404 },
          ),
        ),
      )

      const config: UsageHistoryPreferences = {
        enabled: true,
        retentionDays: 30,
        scheduleMode: USAGE_HISTORY_SCHEDULE_MODE.MANUAL,
        syncIntervalMinutes: 60,
      }

      const first = await syncUsageHistoryForAccount({
        accountId,
        trigger: USAGE_HISTORY_SYNC_TRIGGERS.Manual,
        force: true,
        config,
      })

      expect(first.status).toBe("unsupported")
      expect(first.error).toBeTruthy()

      const storeAfterFailure =
        await usageHistoryStorage.getAccountStore(accountId)
      expect(storeAfterFailure.status.state).toBe("unsupported")
      expect(storeAfterFailure.status.unsupportedUntil).toBeGreaterThan(
        Date.now(),
      )

      const skipped = await syncUsageHistoryForAccount({
        accountId,
        trigger: USAGE_HISTORY_SYNC_TRIGGERS.Manual,
        config,
      })

      expect(skipped).toMatchObject({
        accountId,
        status: "skipped",
        partial: false,
      })
    },
  )

  it("records generic fetch failures without marking the endpoint unsupported", async () => {
    const baseUrl = "https://api-error.example.com"
    const accountId = await createTestAccount(baseUrl)

    server.use(
      http.get(`${baseUrl}/api/log/self`, () =>
        HttpResponse.json(
          { success: false, message: "forbidden" },
          { status: 401 },
        ),
      ),
    )

    const config: UsageHistoryPreferences = {
      enabled: true,
      retentionDays: 30,
      scheduleMode: USAGE_HISTORY_SCHEDULE_MODE.MANUAL,
      syncIntervalMinutes: 60,
    }

    const result = await syncUsageHistoryForAccount({
      accountId,
      trigger: USAGE_HISTORY_SYNC_TRIGGERS.Manual,
      force: true,
      config,
    })

    expect(result.status).toBe("error")
    expect(result.error).toBeTruthy()

    const store = await usageHistoryStorage.getAccountStore(accountId)
    expect(store.status.state).toBe("error")
    expect(store.status.unsupportedUntil).toBeUndefined()
  })

  it.each([
    ["native-array", (row: LogItem) => [row]],
    ["missing-items", () => ({ total: 1 })],
    ["missing-total", (row: LogItem) => ({ items: [row] })],
    ["negative-total", (row: LogItem) => ({ items: [row], total: -1 })],
    ["fractional-total", (row: LogItem) => ({ items: [row], total: 0.5 })],
    ["string-total", (row: LogItem) => ({ items: [row], total: "1" })],
  ])(
    "rejects %s history pages without committing an empty successful sync",
    async (_label, malformedPage) => {
      const baseUrl = "https://shell-history.example.com"
      const accountId = await createTestAccount(baseUrl, SITE_TYPES.SHELL_API)
      const row = createConsumeLogItem({
        created_at: Math.floor(Date.now() / 1000) - 60,
      })
      let data: unknown = { items: [row], total: 1 }
      server.use(
        http.get(`${baseUrl}/api/log/self`, () =>
          HttpResponse.json({ success: true, data }),
        ),
      )
      const params = {
        accountId,
        trigger: USAGE_HISTORY_SYNC_TRIGGERS.Manual,
        force: true,
        config: {
          enabled: true,
          retentionDays: 30,
          scheduleMode: USAGE_HISTORY_SCHEDULE_MODE.MANUAL,
          syncIntervalMinutes: 60,
        },
      }
      await expect(syncUsageHistoryForAccount(params)).resolves.toMatchObject({
        status: "success",
        ingestedCount: 1,
      })
      const before = await usageHistoryStorage.getAccountStore(accountId)
      data = malformedPage(row)
      await expect(syncUsageHistoryForAccount(params)).resolves.toMatchObject({
        status: "error",
        ingestedCount: 0,
      })
      const after = await usageHistoryStorage.getAccountStore(accountId)
      expect(after.cursor).toEqual(before.cursor)
      expect(after.daily).toEqual(before.daily)
      expect(after.status.state).toBe("error")
      expect(after.status.lastSuccessAt).toBe(before.status.lastSuccessAt)
      expect(after.status.unsupportedUntil).toBeUndefined()
    },
  )

  it("keeps the item safety cap", async () => {
    const baseUrl = "https://api-item-cap.example.com"
    const accountId = await createTestAccount(baseUrl)
    const nowUnixSeconds = Math.floor(Date.now() / 1000)
    const originalMaxItems = USAGE_HISTORY_LIMITS.maxItems

    server.use(
      http.get(`${baseUrl}/api/log/self`, () =>
        HttpResponse.json({
          success: true,
          message: "",
          data: {
            items: [
              createConsumeLogItem({ id: 1, created_at: nowUnixSeconds - 2 }),
              createConsumeLogItem({ id: 2, created_at: nowUnixSeconds - 1 }),
            ],
            total: 2,
          },
        }),
      ),
    )

    try {
      ;(USAGE_HISTORY_LIMITS as { maxItems: number }).maxItems = 1

      const result = await syncUsageHistoryForAccount({
        accountId,
        trigger: USAGE_HISTORY_SYNC_TRIGGERS.Manual,
        force: true,
        config: {
          enabled: true,
          retentionDays: 30,
          scheduleMode: USAGE_HISTORY_SCHEDULE_MODE.MANUAL,
          syncIntervalMinutes: 60,
        },
      })

      expect(result).toMatchObject({
        accountId,
        status: "success",
        partial: true,
        pagesFetched: 1,
        itemsFetched: 1,
        ingestedCount: 1,
      })

      const store = await usageHistoryStorage.getAccountStore(accountId)
      expect(store.status.state).toBe("success")
      expect(store.status.lastWarning).toContain("Reached safety limits")
    } finally {
      ;(USAGE_HISTORY_LIMITS as { maxItems: number }).maxItems =
        originalMaxItems
    }
  })

  it.each(["maxPages", "maxItems"] as const)(
    "keeps the %s safety cap at a page boundary",
    async (limit) => {
      const baseUrl = "https://api-page-cap.example.com"
      const accountId = await createTestAccount(baseUrl)
      const nowUnixSeconds = Math.floor(Date.now() / 1000)
      const originalLimit = USAGE_HISTORY_LIMITS[limit]

      const dataset: LogItem[] = Array.from({ length: 101 }).map((_, index) =>
        createConsumeLogItem({
          id: index + 1,
          created_at: nowUnixSeconds - index - 1,
        }),
      )

      server.use(
        http.get(`${baseUrl}/api/log/self`, ({ request }) => {
          const url = new URL(request.url)
          const page = Number(url.searchParams.get("p") ?? "1")
          const pageSize = Number(url.searchParams.get("page_size") ?? "100")
          const startIndex = (page - 1) * pageSize
          const items = dataset.slice(startIndex, startIndex + pageSize)

          return HttpResponse.json({
            success: true,
            message: "",
            data: {
              items,
              total: dataset.length,
            },
          })
        }),
      )

      try {
        ;(USAGE_HISTORY_LIMITS as Record<typeof limit, number>)[limit] = 1

        const result = await syncUsageHistoryForAccount({
          accountId,
          trigger: USAGE_HISTORY_SYNC_TRIGGERS.Manual,
          force: true,
          config: {
            enabled: true,
            retentionDays: 30,
            scheduleMode: USAGE_HISTORY_SCHEDULE_MODE.MANUAL,
            syncIntervalMinutes: 60,
          },
        })

        expect(result).toMatchObject({
          accountId,
          status: "success",
          partial: true,
          pagesFetched: limit === "maxPages" ? 1 : 2,
          itemsFetched: 1,
          ingestedCount: 1,
        })

        const store = await usageHistoryStorage.getAccountStore(accountId)
        expect(store.status.lastWarning).toContain("Reached safety limits")
      } finally {
        ;(USAGE_HISTORY_LIMITS as Record<typeof limit, number>)[limit] =
          originalLimit
      }
    },
  )
})

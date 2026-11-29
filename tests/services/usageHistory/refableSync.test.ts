import { http, HttpResponse } from "msw"
import { afterEach, expect, it, vi } from "vitest"

import { accountMutations } from "~/services/accounts/accountStorage/accountMutations"
import { usageHistoryStorage } from "~/services/history/usageHistory/storage"
import {
  syncUsageHistoryForAccount,
  USAGE_HISTORY_SYNC_TRIGGERS,
} from "~/services/history/usageHistory/sync"
import { AuthTypeEnum, SiteHealthStatus } from "~/types"
import { USAGE_HISTORY_SCHEDULE_MODE } from "~/types/usageHistory"
import { server } from "~~/tests/msw/server"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"

afterEach(() => vi.restoreAllMocks())

it("advances Refable history beyond the 20-page cap without old or future rows poisoning its cursor", async () => {
  const now = Date.UTC(2026, 10, 27, 12)
  vi.spyOn(Date, "now").mockReturnValue(now)
  const origin = "https://refable.ai"
  const accountId = await accountMutations.addAccount({
    site_name: "Refable",
    site_url: origin,
    health: { status: SiteHealthStatus.Healthy },
    site_type: "refable",
    exchange_rate: 7.2,
    account_info: {
      id: "424242",
      access_token: "console-token",
      username: "fixture",
      today_prompt_tokens: 0,
      today_completion_tokens: 0,
      today_quota_consumption: 0,
      today_requests_count: 0,
      today_income: 0,
    },
    last_sync_time: now,
    notes: "",
    tagIds: [],
    disabled: false,
    excludeFromTotalBalance: false,
    excludeFromTodayIncome: false,
    authType: AuthTypeEnum.Cookie,
    checkIn: buildCheckInConfig(),
  })
  const row = (id: number, time: number) => ({
    id,
    created_at: new Date(time).toISOString(),
    model: "gpt-4o",
    key_name: "fixture",
    user_cost: "0.01",
    input_tokens: 1,
    output_tokens: 1,
    status: "success",
  })
  const data = [
    row(9999, now + 60_000),
    ...Array.from({ length: 2200 }, (_, index) =>
      row(2200 - index, now - (index + 1) * 1000),
    ),
    row(9998, now - 40 * 86_400_000),
  ]
  server.use(
    http.get(`${origin}/api/auth/me`, () =>
      HttpResponse.json({
        code: 1,
        data: {
          id: 424242,
          username: "fixture",
          balance: "0",
          used_amount: "0",
        },
      }),
    ),
    http.get(`${origin}/api/usage/logs`, ({ request }) => {
      const url = new URL(request.url)
      const page = Number(url.searchParams.get("page"))
      const size = Number(url.searchParams.get("size"))
      return HttpResponse.json({
        code: 1,
        data: {
          list: data.slice((page - 1) * size, page * size),
          total: data.length,
          page,
          size,
          summary: { requests: data.length, cost: 22 },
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
  await expect(syncUsageHistoryForAccount(params)).resolves.toMatchObject({
    status: "success",
    ingestedCount: 2000,
    partial: true,
  })
  await expect(syncUsageHistoryForAccount(params)).resolves.toMatchObject({
    status: "success",
    ingestedCount: 200,
    partial: false,
  })
  await expect(syncUsageHistoryForAccount(params)).resolves.toMatchObject({
    status: "success",
    ingestedCount: 0,
    partial: false,
  })
  const history = await usageHistoryStorage.getAccountStore(accountId)
  expect(history.daily["2026-11-27"]?.requests).toBe(2200)
  expect(history.cursor.lastSeenCreatedAt).toBe(now / 1000 - 1)
  expect(Object.keys(history.daily)).toEqual(["2026-11-27"])
})

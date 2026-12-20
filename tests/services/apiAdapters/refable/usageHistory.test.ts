import { http, HttpResponse } from "msw"
import { beforeEach, expect, it, vi } from "vitest"

import { refableUsageHistory } from "~/services/apiAdapters/refable/usageHistory"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import {
  createEmptyUsageHistoryAccountStore,
  fingerprintLogItem,
  ingestConsumeLogItems,
} from "~/services/history/usageHistory/core"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"

const origin = "https://refable.ai"
const request = () => ({
  baseUrl: origin,
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  auth: {
    authType: AuthTypeEnum.Cookie,
    accessToken: "fixture",
    userId: "424242",
  },
})
const epoch = Date.UTC(2026, 10, 27, 12) / 1000
const query = {
  page: 1,
  pageSize: 2,
  startTimestamp: epoch - 3,
  endTimestamp: epoch - 1,
}

function mockUsageLogs(read: (page: number, size: number) => unknown) {
  server.use(
    http.get(`${origin}/api/usage/logs`, ({ request }) => {
      const url = new URL(request.url)
      const page = Number(url.searchParams.get("page"))
      const size = Number(url.searchParams.get("size"))
      return HttpResponse.json({ code: 1, data: read(page, size) })
    }),
  )
}

const logRow = (id: number, second: number) => ({
  id,
  created_at: new Date(second * 1000).toISOString(),
  model: "fixture",
  user_cost: "0.01",
})

const logPage = (list: unknown[], total = list.length) => ({
  list,
  total,
  summary: { requests: total, cost: 0 },
})

/** Native endpoint deliberately ignores custom timestamps, as the console does. */
function nativeLogs(seconds: number[]) {
  const rows = seconds.map((second, index) => logRow(index + 1, second))
  mockUsageLogs((page, size) =>
    logPage(rows.slice((page - 1) * size, page * size), rows.length),
  )
}

beforeEach(() => {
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
  )
})

it.each([
  [-480, "+08:00"],
  [210, "-03:30"],
])(
  "sends the browser timezone %s as one URL-encoded offset",
  async (minutes, expected) => {
    const offset = vi
      .spyOn(Date.prototype, "getTimezoneOffset")
      .mockReturnValue(minutes)
    const timezones: (string | null)[] = []
    server.use(
      http.get(`${origin}/api/usage/logs`, ({ request }) => {
        timezones.push(new URL(request.url).searchParams.get("tz"))
        return HttpResponse.json({
          code: 1,
          data: { list: [], total: 0, summary: { requests: 0, cost: 0 } },
        })
      }),
    )
    try {
      await refableUsageHistory.fetchPage(request(), query)
      expect(timezones.length).toBeGreaterThan(0)
      expect(new Set(timezones)).toEqual(new Set([expected]))
    } finally {
      offset.mockRestore()
    }
  },
)

it("pages the inclusive range without dropping equal timestamps at either boundary", async () => {
  nativeLogs([
    epoch + 1,
    epoch - 1,
    epoch - 1,
    epoch - 2,
    epoch - 3,
    epoch - 3,
    epoch - 4,
  ])
  const scoped = request()
  const results = await Promise.all(
    [1, 2, 3].map(async (page) =>
      refableUsageHistory.fetchPage(scoped, { ...query, page }),
    ),
  )
  expect(results.map((result) => result.items.map((row) => row.id))).toEqual([
    [2, 3],
    [4, 5],
    [6],
  ])
  expect(results.map((result) => result.total)).toEqual([5, 5, 5])
})

it("recalculates the window when the same request is used with new cursor bounds", async () => {
  nativeLogs([epoch, epoch - 1, epoch - 2, epoch - 3, epoch - 4])
  const scoped = request()
  expect((await refableUsageHistory.fetchPage(scoped, query)).total).toBe(3)
  const page = await refableUsageHistory.fetchPage(scoped, {
    ...query,
    startTimestamp: epoch,
    endTimestamp: epoch,
  })
  expect(page.total).toBe(1)
  expect(page.items.map((item) => item.id)).toEqual([1])
})

it("rejects shifting native pages instead of returning a cursor from a different snapshot", async () => {
  nativeLogs([epoch, epoch - 1, epoch - 2, epoch - 3, epoch - 4])
  const scoped = request()
  await refableUsageHistory.fetchPage(scoped, query)
  nativeLogs([epoch + 1, epoch, epoch - 1, epoch - 2, epoch - 3, epoch - 4])
  await expect(
    refableUsageHistory.fetchPage(scoped, { ...query, page: 2 }),
  ).rejects.toThrow("Invalid Refable response")
})

it("rejects observed ascending order instead of guessing timestamp boundaries", async () => {
  nativeLogs([epoch - 3, epoch - 2, epoch - 1])
  await expect(refableUsageHistory.fetchPage(request(), query)).rejects.toThrow(
    "Invalid Refable response",
  )
})

it("returns an empty range when all native logs are outside it", async () => {
  nativeLogs([epoch + 1, epoch, epoch - 4, epoch - 5])
  expect(await refableUsageHistory.fetchPage(request(), query)).toEqual({
    items: [],
    total: 0,
  })
})

it.each([
  { page: 0 },
  { pageSize: 0 },
  { page: 1.5 },
  { pageSize: 1.5 },
  { startTimestamp: 1.5 },
  { endTimestamp: 1.5 },
  { endTimestamp: query.startTimestamp - 1 },
])(
  "rejects invalid range arguments %j before reading the provider",
  async (overrides) => {
    const read = vi.fn()
    mockUsageLogs(read)
    await expect(
      refableUsageHistory.fetchPage(request(), { ...query, ...overrides }),
    ).rejects.toThrow("Invalid Refable response")
    expect(read).not.toHaveBeenCalled()
  },
)

it.each([
  ["non-object data", null],
  ["missing list", { total: 1, summary: { requests: 1, cost: 0 } }],
  ["missing summary", { total: 1, list: [] }],
  ["non-numeric total", { ...logPage([]), total: "1" }],
  ["missing request count", { ...logPage([]), summary: { cost: 0 } }],
  ["missing cost", { ...logPage([]), summary: { requests: 0 } }],
  ["negative total", logPage([], -1)],
  ["fractional total", logPage([], 0.5)],
  ["short page", logPage([logRow(1, epoch)], 2)],
  ["missing row", logPage([null])],
  ["invalid row id", logPage([{ ...logRow(1, epoch), id: "1" }])],
  [
    "missing creation time",
    logPage([{ ...logRow(1, epoch), created_at: null }]),
  ],
  [
    "invalid creation time",
    logPage([{ ...logRow(1, epoch), created_at: "invalid" }]),
  ],
  ["missing model", logPage([{ ...logRow(1, epoch), model: null }])],
  ["duplicate row", logPage([logRow(1, epoch), logRow(1, epoch - 1)])],
])("rejects a malformed provider snapshot with %s", async (_kind, response) => {
  mockUsageLogs(() => response)
  await expect(refableUsageHistory.fetchPage(request(), query)).rejects.toThrow(
    "Invalid Refable response",
  )
})

it.each([
  ["an overlapping row", [logRow(2, epoch - 1), logRow(4, epoch - 3)], 4],
  [
    "a newer timestamp on the next page",
    [logRow(3, epoch), logRow(4, epoch - 3)],
    4,
  ],
  ["a changed page total", [logRow(3, epoch - 2), logRow(4, epoch - 3)], 5],
])("rejects native pagination with %s", async (_kind, rows, total) => {
  mockUsageLogs((page) =>
    page === 1
      ? logPage([logRow(1, epoch), logRow(2, epoch - 1)], 4)
      : logPage(rows, total),
  )
  await expect(refableUsageHistory.fetchPage(request(), query)).rejects.toThrow(
    "Invalid Refable response",
  )
})

it.each([
  [logRow(1, epoch), 2],
  [logRow(2, epoch), 1],
])(
  "rejects a native head that changes during pagination",
  async (newHead, total) => {
    let reads = 0
    mockUsageLogs(() =>
      ++reads === 1 ? logPage([logRow(1, epoch)]) : logPage([newHead], total),
    )
    await expect(
      refableUsageHistory.fetchPage(request(), query),
    ).rejects.toThrow("Invalid Refable response")
  },
)

it.each([
  [{ input_tokens: 100 }, 100, true],
  [{ output_tokens: 50 }, 50, true],
  [{ input_tokens: 100, output_tokens: 0 }, 100, false],
  [{ input_tokens: 100, output_tokens: -1 }, 100, true],
  [{ input_tokens: 0, output_tokens: 0 }, 0, false],
] as const)(
  "distinguishes missing Refable token counts from measured zeros for %j",
  async (counts, totalTokens, incomplete) => {
    mockUsageLogs(() => logPage([{ ...logRow(1, epoch - 1), ...counts }]))
    const { items } = await refableUsageHistory.fetchPage(request(), query)
    const accountStore = createEmptyUsageHistoryAccountStore()
    ingestConsumeLogItems({
      accountStore,
      startCursor: accountStore.cursor,
      cursorCandidate: structuredClone(accountStore.cursor),
      items,
      timeZone: "UTC",
    })
    const day = accountStore.daily["2026-11-27"]
    expect(day).toMatchObject({
      requests: 1,
      totalTokens,
      consumption: [{ amount: { value: "0.01" } }],
    })
    expect(!!day?.tokensIncomplete).toBe(incomplete)
  },
)

it.each([undefined, -1])(
  "isolates first token measurements and skips the old paid boundary with output_tokens=%s",
  async (output_tokens) => {
    mockUsageLogs(() =>
      logPage([
        { ...logRow(1, epoch - 1), first_token_ms: 6000, output_tokens },
        { ...logRow(2, epoch - 1), first_token_ms: 100, user_cost: "0.02" },
      ]),
    )
    const { items } = await refableUsageHistory.fetchPage(request(), query)
    const accountStore = createEmptyUsageHistoryAccountStore()
    accountStore.cursor = {
      lastSeenCreatedAt: epoch - 1,
      fingerprintsAtLastSeenCreatedAt: [
        fingerprintLogItem({
          ...items[0]!,
          completion_tokens: output_tokens ?? 0,
          legacyUseTime: undefined,
          use_time: 6,
        }),
      ],
    }
    const result = ingestConsumeLogItems({
      accountStore,
      startCursor: accountStore.cursor,
      cursorCandidate: structuredClone(accountStore.cursor),
      items,
      timeZone: "UTC",
    })
    expect(result.ingestedCount).toBe(1)
    expect(Object.values(accountStore.latencyDaily)).toMatchObject([
      {
        count: 0,
        unknownCount: 1,
        slowCount: 0,
        firstTokenMs: { count: 1, sum: 100, max: 100 },
      },
    ])
    expect(Object.values(accountStore.daily)).toMatchObject([
      {
        requests: 1,
        tokensIncomplete: true,
        consumption: [{ amount: { value: "0.02" } }],
      },
    ])
  },
)

it("counts distinct first-token times at the same millisecond once across cursor replays", async () => {
  const rows = [{ ...logRow(1, epoch - 1), first_token_ms: 150 }]
  mockUsageLogs(() => logPage(rows))
  const accountStore = createEmptyUsageHistoryAccountStore()
  const sync = async () => {
    const { items } = await refableUsageHistory.fetchPage(request(), query)
    const { cursorCandidate, ingestedCount } = ingestConsumeLogItems({
      accountStore,
      startCursor: accountStore.cursor,
      cursorCandidate: structuredClone(accountStore.cursor),
      items,
      timeZone: "UTC",
    })
    accountStore.cursor = cursorCandidate
    return ingestedCount
  }

  expect(await sync()).toBe(1)
  rows.unshift({ ...logRow(2, epoch - 1), first_token_ms: 300 })
  expect(await sync()).toBe(1)
  expect(await sync()).toBe(0)
  expect(Object.values(accountStore.daily)).toMatchObject([
    { requests: 2, consumption: [{ amount: { value: "0.02" } }] },
  ])
  expect(Object.values(accountStore.latencyDaily)).toMatchObject([
    {
      count: 0,
      unknownCount: 2,
      firstTokenMs: { count: 2, sum: 450, max: 300 },
    },
  ])
})

it.each([null, 0, -1, "12"])(
  "keeps ambiguous Refable first token %j out of both distributions",
  async (first_token_ms) => {
    mockUsageLogs(() => logPage([{ ...logRow(1, epoch - 1), first_token_ms }]))
    const { items } = await refableUsageHistory.fetchPage(request(), query)
    expect(items[0]?.firstTokenMs).toBeUndefined()
    expect(items[0]?.use_time).toBe(-1)
    expect(items[0]?.legacyUseTime).toBe(first_token_ms === 0 ? 0 : undefined)
  },
)

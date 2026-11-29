import { http, HttpResponse } from "msw"
import { beforeEach, expect, it, vi } from "vitest"

import { refableUsageHistory } from "~/services/apiAdapters/refable/usageHistory"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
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

/** Native endpoint deliberately ignores custom timestamps, as the console does. */
function nativeLogs(seconds: number[]) {
  const rows = seconds.map((second, index) => ({
    id: index + 1,
    created_at: new Date(second * 1000).toISOString(),
    model: "fixture",
    user_cost: "0.01",
  }))
  server.use(
    http.get(`${origin}/api/usage/logs`, ({ request }) => {
      const url = new URL(request.url)
      const page = Number(url.searchParams.get("page"))
      const size = Number(url.searchParams.get("size"))
      return HttpResponse.json({
        code: 1,
        data: {
          list: rows.slice((page - 1) * size, page * size),
          total: rows.length,
          summary: { requests: rows.length, cost: 0 },
        },
      })
    }),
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

it("sends the browser timezone as one URL-encoded offset", async () => {
  const offset = vi
    .spyOn(Date.prototype, "getTimezoneOffset")
    .mockReturnValue(-480)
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
    expect(new Set(timezones)).toEqual(new Set(["+08:00"]))
  } finally {
    offset.mockRestore()
  }
})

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

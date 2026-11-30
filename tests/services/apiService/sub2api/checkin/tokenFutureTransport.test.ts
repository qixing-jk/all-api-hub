import { afterEach, expect, it, vi } from "vitest"

import {
  fetchTokenFutureStatus,
  performTokenFutureClaim,
} from "~/services/apiService/sub2api/checkin/tokenFutureCheckIn"
import { API_ERROR_CODES } from "~/services/apiTransport/errors"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { createDeferred } from "~~/tests/test-utils/deferred"

const withSiteApiRequestLease = vi.hoisted(() => vi.fn())
vi.mock("~/services/apiTransport/siteRequestLimiter", async (original) => ({
  ...(await original<
    typeof import("~/services/apiTransport/siteRequestLimiter")
  >()),
  withSiteApiRequestLease,
}))

const request = {
  baseUrl: "https://tokenfuture.example.invalid",
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  auth: {
    authType: AuthTypeEnum.AccessToken,
    accessToken: "example-token",
    userId: "42",
  },
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  withSiteApiRequestLease.mockReset()
})

it("blocks a claim across Beijing midnight when the status reports UTC", async () => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-11-29T15:59:59Z"))
  withSiteApiRequestLease
    .mockImplementationOnce((_key, task) => task().result)
    .mockImplementationOnce((_key, task) => {
      vi.setSystemTime(new Date("2026-11-29T16:00:01Z"))
      return task().result
    })
  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (_url, options) =>
      Response.json({
        code: 0,
        message: "success",
        data:
          options?.method === "POST"
            ? {
                already_checked_in: false,
                record: { date: "2026-11-29", amount: "1" },
              }
            : {
                enabled: true,
                checked_in: false,
                server_date: "2026-11-29",
                timezone: "UTC",
              },
      }),
    )

  const result = await fetchTokenFutureStatus(request)
    .then((status) => performTokenFutureClaim(request, status))
    .catch((error) => error)

  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(result).toMatchObject({ code: API_ERROR_CODES.JSON_PARSE_ERROR })
})

it.each(["site reset", "account intent changed"])(
  "blocks a queued POST after %s",
  async (change) => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2026-11-29T15:59:59Z"))
    withSiteApiRequestLease.mockImplementation((_key, task) => task().result)
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({
        code: 0,
        message: "success",
        data: {
          enabled: true,
          checked_in: false,
          server_date: "2026-11-29",
          timezone: "Asia/Shanghai",
        },
      }),
    )
    const status = await fetchTokenFutureStatus(request)

    const queue = createDeferred<() => void>()
    withSiteApiRequestLease.mockImplementationOnce(
      (_key, task) =>
        new Promise((resolve, reject) => {
          queue.resolve(() => void task().result.then(resolve, reject))
        }),
    )
    fetchMock.mockResolvedValueOnce(
      Response.json({
        code: 0,
        message: "success",
        data: {
          already_checked_in: false,
          record: { date: "2026-11-30", amount: "1" },
        },
      }),
    )
    let eligible = true
    const claim = performTokenFutureClaim(request, status, {
      revalidateAccount: async () => eligible,
    }).catch((error) => error)
    const release = await queue.promise
    if (change === "site reset")
      vi.setSystemTime(new Date("2026-11-29T16:00:01Z"))
    else eligible = false
    release()
    const result = await claim
    expect(fetchMock).toHaveBeenCalledTimes(1)
    if (change === "account intent changed")
      expect(result).toMatchObject({ reason: "precondition_failed" })
  },
)

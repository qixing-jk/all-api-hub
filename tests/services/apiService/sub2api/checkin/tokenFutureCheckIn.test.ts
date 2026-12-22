import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest"

import { parseClawhudDailyCheckInStatusResponse } from "~/services/apiService/sub2api/checkin/clawhudCheckIn"
import { DATED_CHECK_IN_RESULT_KINDS } from "~/services/apiService/sub2api/checkin/datedCheckIn"
import { ForeignCheckInContractError } from "~/services/apiService/sub2api/checkin/foreignCheckInContract"
import { parseFreeApiDailyCheckInStatusResponse } from "~/services/apiService/sub2api/checkin/freeApiCheckIn"
import { parseGeniusProgrammerDailyCheckInStatusResponse } from "~/services/apiService/sub2api/checkin/geniusProgrammerCheckIn"
import { fetchLinxiStatus } from "~/services/apiService/sub2api/checkin/linxiCheckIn"
import {
  fetchTokenFutureStatus,
  parseTokenFutureClaim,
  parseTokenFutureStatus,
  performTokenFutureClaim,
} from "~/services/apiService/sub2api/checkin/tokenFutureCheckIn"
import { parseXingchiDailyCheckInStatusResponse } from "~/services/apiService/sub2api/checkin/xingchiCheckIn"
import { fetchApiResponse } from "~/services/apiTransport/request"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import type { ApiTransportResponse } from "~/services/apiTransport/type"
import * as observation from "~/services/checkin/statusObservation"
import { AuthTypeEnum } from "~/types"

vi.mock("~/services/apiTransport/request", async (original) => ({
  ...(await original<typeof import("~/services/apiTransport/request")>()),
  fetchApiResponse: vi.fn(),
}))

const now = new Date("2026-11-28T20:00:00Z").getTime()
const response = (data: unknown): ApiTransportResponse<unknown> => ({
  ok: true,
  status: 200,
  headers: {},
  body: { code: 0, message: "success", data },
})
const nativeStatus = {
  enabled: true,
  checked_in: false,
  server_date: "2026-11-29",
  timezone: "Asia/Shanghai",
  reward_amount: "1.00000000",
  streak_day: 1,
}
const request = {
  baseUrl: "https://tokenfuture.si",
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  auth: {
    authType: AuthTypeEnum.AccessToken,
    accessToken: "example-token",
    userId: "42",
  },
}

describe("TokenFuture native check-in", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.useFakeTimers()
    vi.setSystemTime(now)
  })
  afterEach(() => vi.useRealTimers())

  it("reads the native day and availability independently of the browser calendar", () => {
    expect(parseTokenFutureStatus(response(nativeStatus))).toEqual({
      enabled: true,
      checkedInToday: false,
      observedAt: now,
      resetTimeZone: "Asia/Shanghai",
    })
  })

  it.each([
    "checked_in_today",
    "today_checked_in",
    "claimed_today",
    "free_claimed",
  ])("rejects a response mixing the sibling %s contract", (field) => {
    expect(() =>
      parseTokenFutureStatus(response({ ...nativeStatus, [field]: false })),
    ).toThrow()
  })

  it.each([
    { enabled: false, checked_in: false },
    { enabled: true, checked_in: true },
  ])("preserves disabled and already-checked status: %j", (fields) => {
    expect(
      parseTokenFutureStatus(response({ ...nativeStatus, ...fields })),
    ).toMatchObject({
      enabled: fields.enabled,
      checkedInToday: fields.checked_in,
    })
  })

  it.each([
    { checked_in: "false" },
    { enabled: "true" },
    { server_date: "2026-11-28" },
    { server_date: "2026-11-30" },
    { timezone: "Not/A_Zone" },
    { server_date: undefined },
    { timezone: undefined },
  ])("rejects malformed or stale eligibility: %j", (fields) => {
    expect(() =>
      parseTokenFutureStatus(response({ ...nativeStatus, ...fields })),
    ).toThrow()
  })

  it("classifies shared-path sibling contracts as absent instead of inconclusive", () => {
    for (const parse of [
      parseFreeApiDailyCheckInStatusResponse,
      parseXingchiDailyCheckInStatusResponse,
    ]) {
      expect(() => parse(response(nativeStatus))).toThrow(
        ForeignCheckInContractError,
      )
    }
    for (const sibling of [
      { enabled: true, claimed_today: false },
      { enabled: true, checked_in_today: false, min_amount: 1, max_amount: 9 },
      { enabled: false, checked_in_today: false, min_amount: 1, max_amount: 9 },
    ]) {
      expect(() => parseTokenFutureStatus(response(sibling))).toThrow(
        ForeignCheckInContractError,
      )
    }
  })

  it("preserves a dated fresh receipt and distinguishes a duplicate without awarding it again", () => {
    const record = {
      date: "2026-11-29",
      amount: "1.123456789012345678",
      streak_day: 1,
    }
    expect(
      parseTokenFutureClaim(response({ already_checked_in: false, record })),
    ).toEqual({
      kind: DATED_CHECK_IN_RESULT_KINDS.Applied,
      amount: record.amount,
      completedAt: now,
      resetTimeZone: "Asia/Shanghai",
    })
    expect(
      parseTokenFutureClaim(response({ already_checked_in: true, record })),
    ).toEqual({
      kind: DATED_CHECK_IN_RESULT_KINDS.AlreadyChecked,
      completedAt: now,
      resetTimeZone: "Asia/Shanghai",
    })
  })

  it.each([
    ["FreeAPI", parseFreeApiDailyCheckInStatusResponse, "checked_in_today"],
    ["Clawhud", parseClawhudDailyCheckInStatusResponse, "checked_in_today"],
    [
      "Genius",
      parseGeniusProgrammerDailyCheckInStatusResponse,
      "today_checked_in",
    ],
    ["Xingchi", parseXingchiDailyCheckInStatusResponse, "claimed_today"],
  ] as const)(
    "prevents %s from accepting a mixed TokenFuture contract",
    (_, parse, field) => {
      expect(() =>
        parse(response({ ...nativeStatus, [field]: true })),
      ).toThrow()
    },
  )

  it.each([
    {
      already_checked_in: "false",
      record: { date: "2026-11-29", amount: "1" },
    },
    { already_checked_in: false },
    { already_checked_in: false, record: { date: "2026-11-28", amount: "1" } },
    { already_checked_in: false, record: { date: "2026-11-29", amount: "-1" } },
    {
      already_checked_in: false,
      record: { date: "2026-11-29", amount: "1 USD" },
    },
  ])("rejects an unconfirmed receipt: %j", (data) => {
    expect(() => parseTokenFutureClaim(response(data))).toThrow()
  })

  it("reads status without mutation and sends one native JSON claim after admission", async () => {
    vi.mocked(fetchApiResponse).mockResolvedValueOnce(response(nativeStatus))
    const status = await fetchTokenFutureStatus(request)
    expect(fetchApiResponse).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({
        endpoint:
          "/api/v1/user/checkin?history_page=1&timezone=Asia%2FShanghai",
        options: { method: "GET", cache: "no-store" },
      }),
    )
    vi.mocked(fetchApiResponse).mockResolvedValueOnce(
      response({
        already_checked_in: false,
        record: { date: "2026-11-29", amount: "1.00000000" },
      }),
    )
    await expect(
      performTokenFutureClaim(request, status),
    ).resolves.toMatchObject({
      kind: DATED_CHECK_IN_RESULT_KINDS.Applied,
      amount: "1.00000000",
    })
    expect(fetchApiResponse).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({
        endpoint: "/api/v1/user/checkin",
        options: expect.objectContaining({
          method: "POST",
          body: "{}",
          redirect: "error",
        }),
      }),
    )
    expect(fetchApiResponse).toHaveBeenCalledTimes(2)
  })

  it("does not submit after account revalidation fails", async () => {
    await expect(
      performTokenFutureClaim(
        request,
        parseTokenFutureStatus(response(nativeStatus)),
        {
          revalidateAccount: async () => false,
        },
      ),
    ).rejects.toMatchObject({ reason: "precondition_failed" })
    expect(fetchApiResponse).not.toHaveBeenCalled()
  })

  it("blocks submission if the admitted day ends before the dispatch deadline is computed", async () => {
    const admission = parseTokenFutureStatus(response(nativeStatus))
    const current = observation.isCheckInObservationCurrent
    const check = vi
      .spyOn(observation, "isCheckInObservationCurrent")
      .mockImplementationOnce((...args) => {
        const valid = current(...args)
        vi.setSystemTime(new Date("2026-11-29T16:00:00Z"))
        return valid
      })
    onTestFinished(() => check.mockRestore())
    await expect(
      performTokenFutureClaim(request, admission),
    ).rejects.toMatchObject({
      reason: "status_unavailable",
    })
    expect(check).toHaveReturnedWith(true)
    expect(fetchApiResponse).not.toHaveBeenCalled()
  })

  it("does not admit a delayed transport at the reset deadline", async () => {
    const onAdmitted = vi.fn()
    vi.mocked(fetchApiResponse).mockImplementationOnce(async (_, options) => {
      vi.setSystemTime(new Date("2026-11-29T16:00:00Z"))
      await options.beforeDispatch?.()
      throw new Error("Unexpected dispatch")
    })
    await expect(
      performTokenFutureClaim(
        request,
        parseTokenFutureStatus(response(nativeStatus)),
        { onAdmitted },
      ),
    ).rejects.toMatchObject({
      reason: "status_unavailable",
    })
    expect(onAdmitted).not.toHaveBeenCalled()
  })

  it.each([
    {
      name: "TokenFuture",
      read: fetchTokenFutureStatus,
      makeStatus: (day: string) => ({ ...nativeStatus, server_date: day }),
    },
    {
      name: "Linxi",
      read: fetchLinxiStatus,
      makeStatus: (day: string) => ({
        enabled: true,
        checked_in_today: false,
        turnstile_required: false,
        check_in_date: day,
        timezone: "Asia/Shanghai",
      }),
    },
  ])(
    "rejects $name status when both permitted reads cross the reset",
    async ({ read, makeStatus }) => {
      const fetchResponse = vi.mocked(fetchApiResponse)
      fetchResponse
        .mockImplementationOnce(async () => {
          vi.setSystemTime(new Date("2026-11-29T16:00:01Z"))
          return response(makeStatus("2026-11-29"))
        })
        .mockImplementationOnce(async () => {
          vi.setSystemTime(new Date("2026-11-30T16:00:01Z"))
          return response(makeStatus("2026-11-30"))
        })

      await expect(read(request)).rejects.toThrow(/invalid/i)
      expect(
        fetchResponse.mock.calls.map(([, opts]) => opts.options?.method),
      ).toEqual(["GET", "GET"])
    },
  )

  it("refreshes a previous day's admission and skips a completed new day", async () => {
    const admission = parseTokenFutureStatus(response(nativeStatus))
    vi.setSystemTime(new Date("2026-11-29T16:00:01Z"))
    vi.mocked(fetchApiResponse).mockResolvedValue(
      response({
        ...nativeStatus,
        server_date: "2026-11-30",
        checked_in: true,
      }),
    )
    await expect(
      performTokenFutureClaim(request, admission),
    ).resolves.toMatchObject({
      kind: DATED_CHECK_IN_RESULT_KINDS.Observed,
      status: { checkedInToday: true },
    })
    expect(fetchApiResponse).toHaveBeenCalledTimes(1)
    expect(vi.mocked(fetchApiResponse).mock.calls[0]?.[1].options?.method).toBe(
      "GET",
    )
  })
})

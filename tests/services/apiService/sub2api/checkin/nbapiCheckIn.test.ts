import { http, HttpResponse } from "msw"
import { describe, expect, it } from "vitest"

import {
  fetchNbapiCheckInStatus,
  NBAPI_DAILY_CHECK_IN_CLAIM_ENDPOINT,
  NBAPI_DAILY_CHECK_IN_RESULT_KINDS,
  performNbapiDailyCheckIn,
} from "~/services/apiService/sub2api/checkin/nbapiCheckIn"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"

const request = {
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  baseUrl: "https://nbapi.moyuhut.top",
  auth: {
    authType: AuthTypeEnum.AccessToken,
    accessToken: "synthetic-member",
    userId: "42",
  },
}
const statusPath = "/api/v1/user/daily-checkin"

it.each([false, true])(
  "reads checked_in=%s through the member UI GET without claiming",
  async (checked_in) => {
    const calls: Request[] = []
    server.use(
      http.all("*", ({ request }) => {
        calls.push(request)
        const data = {
          checked_in,
          balance: 42,
          min_reward: 5,
          max_reward: 20,
          reward: checked_in ? 11 : null,
        }
        return HttpResponse.json(checked_in ? data : { code: 0, data })
      }),
    )
    expect(await fetchNbapiCheckInStatus(request)).toEqual({
      enabled: true,
      checkedInToday: checked_in,
    })
    expect(calls).toHaveLength(1)
    expect(calls[0]?.method).toBe("GET")
    expect(calls[0]?.url).toBe(
      request.baseUrl +
        statusPath +
        "?timezone=" +
        encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone),
    )
    expect(calls[0]?.headers.get("X-User-UI-Request")).toBe("1")
    expect(calls[0]?.headers.get("authorization")).toBe(
      "Bearer synthetic-member",
    )
  },
)

it.each([
  { checked_in: "false" },
  { code: 403, message: "denied", data: { checked_in: true } },
  { success: false, checked_in: false },
  { enabled: true, checked_today: true },
  { state: "claimed", amount_cents: 500 },
  { claimed: true, reward: 11 },
])("rejects errors and foreign status %j", async (body) => {
  server.use(
    http.get(request.baseUrl + statusPath, () => HttpResponse.json(body)),
  )
  await expect(fetchNbapiCheckInStatus(request)).rejects.toThrow()
})

it("keeps the site checkin_date when the status names a valid day", async () => {
  server.use(
    http.get(request.baseUrl + statusPath, () =>
      HttpResponse.json({
        code: 0,
        message: "ok",
        data: { checked_in: true, checkin_date: "2026-12-27", reward: 13 },
      }),
    ),
  )
  await expect(fetchNbapiCheckInStatus(request)).resolves.toEqual({
    enabled: true,
    checkedInToday: true,
    checkinDate: "2026-12-27",
  })
})

const datedStatusUrl = () =>
  request.baseUrl +
  statusPath +
  "?timezone=" +
  encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)

type RecordedCall = {
  method: string
  url: string
  ui: string | null
  auth: string | null
  body: string
}

/** Serves the dated status with a mutable checked day and one claimed receipt. */
function serveMemberDay({
  receipt = () => ({
    claimed: true,
    already_checked_in: false,
    reward: 13,
    balance: 23,
    checked_in_at: "2026-12-27T03:28:43+08:00",
    next_reset_at: "2026-12-28T00:00:00+08:00",
    min_reward: 5,
    max_reward: 20,
  }),
  keepCheckedAfterClaim = true,
}: {
  receipt?: (checked: boolean) => unknown
  keepCheckedAfterClaim?: boolean
} = {}) {
  let checked = false
  const calls: RecordedCall[] = []
  server.use(
    http.all("*", async ({ request: incoming }) => {
      const url = new URL(incoming.url)
      calls.push({
        method: incoming.method,
        url: incoming.url,
        ui: incoming.headers.get("X-User-UI-Request"),
        auth: incoming.headers.get("authorization"),
        body: incoming.method === "POST" ? await incoming.text() : "",
      })
      if (incoming.method === "GET" && url.pathname === statusPath) {
        return HttpResponse.json({
          code: 0,
          message: "ok",
          data: {
            checked_in: checked,
            balance: checked ? 23 : 10,
            reward: checked ? 13 : null,
            checkin_date: checked ? "2026-12-27" : null,
            next_reset_at: "2026-12-28T00:00:00+08:00",
            min_reward: 5,
            max_reward: 20,
          },
        })
      }
      if (
        incoming.method === "POST" &&
        url.pathname === NBAPI_DAILY_CHECK_IN_CLAIM_ENDPOINT
      ) {
        if (keepCheckedAfterClaim) checked = true
        return HttpResponse.json({
          code: 0,
          message: "success",
          data: receipt(checked),
        })
      }
      return new HttpResponse(null, { status: 404 })
    }),
  )
  return { calls, isChecked: () => checked }
}

describe("NBAPI daily check-in claim", () => {
  it("claims once with the saved access token and reads back the checked day", async () => {
    const { calls } = serveMemberDay()
    await expect(performNbapiDailyCheckIn(request)).resolves.toEqual({
      kind: NBAPI_DAILY_CHECK_IN_RESULT_KINDS.Applied,
      rewardAmount: 13,
      checkedInAt: "2026-12-27T03:28:43+08:00",
      day: "2026-12-27",
    })
    expect(calls).toEqual([
      {
        method: "POST",
        url: request.baseUrl + NBAPI_DAILY_CHECK_IN_CLAIM_ENDPOINT,
        ui: "1",
        auth: "Bearer synthetic-member",
        body: "",
      },
      {
        method: "GET",
        url: datedStatusUrl(),
        ui: "1",
        auth: "Bearer synthetic-member",
        body: "",
      },
    ])
  })

  it("treats a non-claiming receipt as an existing check-in without reward", async () => {
    const { calls } = serveMemberDay({
      receipt: () => ({
        claimed: false,
        already_checked_in: true,
        reward: 13,
        balance: 23,
      }),
    })
    await expect(performNbapiDailyCheckIn(request)).resolves.toEqual({
      kind: NBAPI_DAILY_CHECK_IN_RESULT_KINDS.AlreadyChecked,
      day: "2026-12-27",
    })
    expect(calls.map((call) => call.method)).toEqual(["POST", "GET"])
  })

  it.each([
    [13, 13],
    ["13.5", "13.5"],
    [0, 0],
    [undefined, undefined],
    [-1, undefined],
    ["not-a-number", undefined],
    [Number.NaN, undefined],
  ])(
    "keeps only an authoritative reward amount (%j -> %j)",
    async (reward, expected) => {
      serveMemberDay({
        receipt: () => ({
          claimed: true,
          already_checked_in: false,
          reward,
        }),
      })
      const result = await performNbapiDailyCheckIn(request)
      expect(result.kind).toBe(NBAPI_DAILY_CHECK_IN_RESULT_KINDS.Applied)
      if (result.kind === NBAPI_DAILY_CHECK_IN_RESULT_KINDS.Applied)
        expect(result.rewardAmount).toBe(expected)
    },
  )

  it.each([
    {},
    { claimed: "true" },
    { claimed: true, already_checked_in: "false" },
    { success: false, claimed: false },
    { failed: true },
  ])("rejects a malformed claim receipt %j", async (data) => {
    serveMemberDay({
      receipt: () => data,
    })
    await expect(performNbapiDailyCheckIn(request)).rejects.toThrow()
  })

  it("surfaces a business failure envelope from the claim", async () => {
    server.use(
      http.get(request.baseUrl + statusPath, () =>
        HttpResponse.json({
          code: 0,
          message: "ok",
          data: { checked_in: false },
        }),
      ),
      http.post(request.baseUrl + NBAPI_DAILY_CHECK_IN_CLAIM_ENDPOINT, () =>
        HttpResponse.json({
          code: 409,
          message: "already checked",
          reason: "ALREADY_CHECKED",
        }),
      ),
    )
    await expect(performNbapiDailyCheckIn(request)).rejects.toMatchObject({
      statusCode: undefined,
    })
  })

  it("does not report a claim when the post-claim status is still unchecked", async () => {
    const { calls } = serveMemberDay({ keepCheckedAfterClaim: false })
    await expect(performNbapiDailyCheckIn(request)).rejects.toThrow()
    expect(calls.map((call) => call.method)).toEqual(["POST", "GET"])
  })

  it("accepts an unwrapped claim only after the status confirms it", async () => {
    server.use(
      http.post(request.baseUrl + NBAPI_DAILY_CHECK_IN_CLAIM_ENDPOINT, () =>
        HttpResponse.json({ claimed: true, reward: "2.50" }),
      ),
      http.get(request.baseUrl + statusPath, () =>
        HttpResponse.json({
          code: 0,
          message: "ok",
          data: { checked_in: true },
        }),
      ),
    )
    await expect(performNbapiDailyCheckIn(request)).resolves.toEqual({
      kind: NBAPI_DAILY_CHECK_IN_RESULT_KINDS.Applied,
      rewardAmount: "2.50",
    })
  })

  it("propagates a rejected access token from the claim", async () => {
    server.use(
      http.get(request.baseUrl + statusPath, () =>
        HttpResponse.json({
          code: 0,
          message: "ok",
          data: { checked_in: false },
        }),
      ),
      http.post(request.baseUrl + NBAPI_DAILY_CHECK_IN_CLAIM_ENDPOINT, () =>
        HttpResponse.json(
          { code: "INVALID_TOKEN", message: "Invalid token" },
          { status: 401 },
        ),
      ),
    )
    await expect(performNbapiDailyCheckIn(request)).rejects.toMatchObject({
      statusCode: 401,
    })
  })
})

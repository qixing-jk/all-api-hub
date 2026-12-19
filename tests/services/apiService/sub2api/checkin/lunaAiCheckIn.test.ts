import { describe, expect, it } from "vitest"

import {
  LUNA_AI_CHECK_IN_ENDPOINT,
  LUNA_AI_POINTS_ENDPOINT,
  parseLunaAiCheckInResponse,
  parseLunaAiPointsResponse,
  performLunaAiCheckIn,
} from "~/services/apiService/sub2api/checkin/lunaAiCheckIn"
import type { ApiTransportResponse } from "~/services/apiTransport/type"

const response = (
  data: unknown,
  status = 200,
): ApiTransportResponse<unknown> => ({
  ok: status >= 200 && status < 300,
  status,
  headers: {},
  body: { code: 0, message: "success", data },
})

describe("Luna AI points check-in protocol", () => {
  it("requires a verified Turnstile token before posting a claim", async () => {
    await expect(performLunaAiCheckIn({} as never)).rejects.toThrow(
      "Turnstile verification is required",
    )
  })

  it("reads the points overview status used by the native page", () => {
    expect(
      parseLunaAiPointsResponse(
        response({
          balance: "42",
          checked_in_today: false,
          current_streak: 1,
          checkin_turnstile_enabled: true,
        }),
      ),
    ).toEqual({ enabled: true, checkedInToday: false, turnstileEnabled: true })
  })

  it("keeps checked-in status independent of the Turnstile setting", () => {
    expect(
      parseLunaAiPointsResponse(
        response({ checked_in_today: true, checkin_turnstile_enabled: false }),
      ),
    ).toEqual({ enabled: true, checkedInToday: true, turnstileEnabled: false })
  })

  it.each([
    null,
    [],
    {},
    { checked_in_today: "false" },
    { checked_in_today: false, checkin_turnstile_enabled: "false" },
    { balance: "1" },
  ])("rejects an incomplete points overview %j", (data) => {
    expect(() => parseLunaAiPointsResponse(response(data))).toThrow()
  })

  it("preserves the upstream endpoint in malformed-response errors", () => {
    expect(() =>
      parseLunaAiPointsResponse({ ...response(null, 500), body: "not-json" }),
    ).toThrow(expect.objectContaining({ endpoint: LUNA_AI_POINTS_ENDPOINT }))
  })

  it("reads the awarded points from the check-in attendance result", () => {
    expect(
      parseLunaAiCheckInResponse(
        response({ attendance: { awarded_points: "30" }, balance: "72" }),
      ),
    ).toMatchObject({ awardedPoints: "30" })
  })

  it.each([
    null,
    { attendance: null },
    { attendance: { awarded_points: -1 } },
    { attendance: { awarded_points: "" } },
  ])("rejects an invalid check-in result %j", (data) => {
    expect(() => parseLunaAiCheckInResponse(response(data))).toThrow(
      expect.objectContaining({ endpoint: LUNA_AI_CHECK_IN_ENDPOINT }),
    )
  })
})

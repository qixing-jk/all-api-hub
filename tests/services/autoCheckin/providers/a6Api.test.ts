import { afterEach, describe, expect, it, vi } from "vitest"

import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { newApiFamilyRequests } from "~/services/apiService/newApiFamily/request"
import {
  buildA6ApiSliderTrack,
  correlateA6ApiSliderGap,
  fetchA6ApiFreeTokenCaptcha,
  fetchA6ApiFreeTokenStatus,
  solveA6ApiFreeTokenCaptcha,
  submitA6ApiFreeTokenCheckin,
} from "~/services/apiService/newApiFamily/variants/a6apiFreeTokenCheckIn"
import {
  A6API_FREE_TOKEN_RESET_TIME_ZONE,
  readA6ApiFreeTokenStatus,
  toA6ApiMethodStatus,
} from "~/services/apiService/newApiFamily/variants/a6apiFreeTokenConfig"
import { API_ERROR_CODES } from "~/services/apiTransport/errors"
import {
  API_DIRECT_REQUEST_REASONS,
  type ApiServiceRequest,
} from "~/services/apiTransport/type"
import {
  getAutoCheckinCandidateMethodIds,
  getCheckInResetTimeZone,
  NON_REPEAT_SAFE_CHECKIN_METHOD_IDS,
  reportsCheckInServerDay,
} from "~/services/checkin/autoCheckin/providers/registry"
import { AuthTypeEnum } from "~/types"

const origin = "https://a6api.cc"
const request: ApiServiceRequest = {
  baseUrl: origin,
  auth: {
    authType: AuthTypeEnum.AccessToken,
    userId: "17",
    accessToken: "fixture-token",
  },
  directRequestReason: API_DIRECT_REQUEST_REASONS.ProviderProtocol,
}
const methodId = AUTO_CHECKIN_METHOD_IDS.A6ApiFreeTokenCheckIn
const record = (width: number, height: number, fill: number) => ({
  width,
  height,
  data: new Uint8ClampedArray(width * height * 4).fill(fill),
})

/** Envelope fixtures keep the site's extra `code` field without widening the response type. */
const envelopeFailure = (payload: {
  success: boolean
  message: string
  data?: unknown
  code?: unknown
}) => ({ data: undefined, ...payload })

/** Paint a deterministic high-contrast pattern inside a rectangle. */
function paintPattern(
  image: { width: number; height: number; data: Uint8ClampedArray },
  left: number,
  top: number,
  width: number,
  height: number,
  seed: number,
) {
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = ((top + y) * image.width + (left + x)) * 4
      const value = (x * 37 + y * 91 + seed) % 251
      image.data[index] = value
      image.data[index + 1] = (value * 3) % 251
      image.data[index + 2] = (value * 7) % 251
      image.data[index + 3] = 255
    }
  }
}

describe("A6API Free Tokens protocol", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("registers an origin-scoped strict-readback method with its own server day", () => {
    expect(methodId).toBe("a6api:free-token-checkin")
    expect(
      getAutoCheckinCandidateMethodIds(SITE_TYPES.NEW_API, "https://a6api.cc"),
    ).toContain(methodId)
    expect(
      getAutoCheckinCandidateMethodIds(
        SITE_TYPES.NEW_API,
        origin + "/#/free-token",
      ),
    ).toContain(methodId)
    for (const siteUrl of [
      "https://normal.example",
      "https://sub.a6api.cc",
      "http://a6api.cc",
      undefined,
    ]) {
      expect(
        getAutoCheckinCandidateMethodIds(SITE_TYPES.NEW_API, siteUrl),
      ).not.toContain(methodId)
    }
    expect(getCheckInResetTimeZone(methodId)).toBe(
      A6API_FREE_TOKEN_RESET_TIME_ZONE,
    )
    expect(A6API_FREE_TOKEN_RESET_TIME_ZONE).toBe("Asia/Shanghai")
    expect(NON_REPEAT_SAFE_CHECKIN_METHOD_IDS.has(methodId)).toBe(true)
    expect(reportsCheckInServerDay(methodId)).toBe(true)
  })

  it("extracts the verified status contract and rejects ambiguous payloads", () => {
    expect(
      readA6ApiFreeTokenStatus({
        enabled: true,
        checked_in_today: true,
        today: "2026-12-27",
        captcha_required: true,
        quota_per_unit: 500_000,
      }),
    ).toEqual({
      enabled: true,
      checkedInToday: true,
      today: "2026-12-27",
      captchaRequired: true,
      quotaPerUnit: 500_000,
    })
    expect(
      toA6ApiMethodStatus(
        {
          enabled: true,
          checkedInToday: true,
          today: "2026-12-27",
        },
        1700000000000,
      ),
    ).toEqual({
      outcome: "known",
      availability: "enabled",
      today: "checked",
      resetTimeZone: A6API_FREE_TOKEN_RESET_TIME_ZONE,
      evidence: {
        source: "probe",
        observedAt: 1700000000000,
        periodKey: "2026-12-27",
      },
    })
    expect(
      toA6ApiMethodStatus(
        { enabled: false, checkedInToday: false, today: "not-a-day" },
        1700000000000,
      ),
    ).toMatchObject({
      outcome: "known",
      availability: "disabled",
      today: "not_checked",
      evidence: { source: "probe", observedAt: 1700000000000 },
    })
    expect(
      toA6ApiMethodStatus(
        { enabled: false, checkedInToday: false, today: "not-a-day" },
        1700000000000,
      ).evidence,
    ).not.toHaveProperty("periodKey")

    for (const data of [
      undefined,
      null,
      [],
      {},
      { enabled: 1, checked_in_today: false },
      { enabled: true, checked_in_today: "false" },
      { enabled: true, checked_in_today: false, today: 20261227 },
      { enabled: true, checked_in_today: false, captcha_required: "true" },
    ]) {
      expect(readA6ApiFreeTokenStatus(data)).toBeUndefined()
    }
  })

  it("locates the slider gap in a 320x160 background with an alpha-masked piece", () => {
    const background = record(320, 160, 40)
    const piece = record(56, 56, 0)
    paintPattern(background, 137, 24, 56, 56, 11)
    paintPattern(piece, 0, 0, 56, 56, 11)
    // Transparent outer pixels must not affect the match.
    for (let i = 0; i < 4; i++) piece.data[i + 3] = 0

    const match = correlateA6ApiSliderGap(background, piece, 24, 320)
    expect(match).toBeDefined()
    expect(match!.dx).toBe(137)
    expect(match!.correlation).toBeGreaterThan(0.98)
  })

  it("rejects a piece outside the background or without opaque pixels", () => {
    const background = record(320, 160, 10)
    const piece = record(56, 56, 255)
    for (let i = 3; i < piece.data.length; i += 4) piece.data[i] = 0
    expect(correlateA6ApiSliderGap(background, piece, 24, 320)).toBeUndefined()
    const opaque = record(56, 56, 255)
    expect(
      correlateA6ApiSliderGap(background, opaque, 130, 320),
    ).toBeUndefined()
  })

  it("builds a bounded, monotonic slider track ending at the target", () => {
    const track = buildA6ApiSliderTrack(137.4)
    expect(track[0]).toEqual([0, 0, 0])
    expect(track.at(-1)).toEqual([1240, 137.4, 0])
    expect(track).toHaveLength(25)
    for (let i = 1; i < track.length; i++) {
      expect(track[i]![0]).toBeGreaterThan(track[i - 1]![0]!)
      expect(track[i]![1]).toBeGreaterThanOrEqual(track[i - 1]![1]!)
    }
    expect(track.at(-1)![1]).toBeLessThanOrEqual(264)
    for (const point of track) {
      expect(point).toHaveLength(3)
      expect(Number.isFinite(point[0])).toBe(true)
      expect(Number.isFinite(point[1])).toBe(true)
      expect(Number.isFinite(point[2])).toBe(true)
    }
  })

  it("solves a decoded challenge and returns the POST payload", async () => {
    const background = record(320, 160, 30)
    const piece = record(56, 56, 0)
    for (let i = 3; i < piece.data.length; i += 4) piece.data[i] = 255
    paintPattern(background, 84, 16, 56, 56, 5)
    paintPattern(piece, 0, 0, 56, 56, 5)
    const decode = async (url: string) =>
      url.includes("bg") ? background : piece
    const solution = await solveA6ApiFreeTokenCaptcha(
      {
        captchaId: "c".repeat(32),
        background: "data:image/jpeg;base64,bg",
        piece: "data:image/png;base64,piece",
        pieceY: 16,
        pieceSize: 56,
        width: 320,
        height: 160,
        expiresIn: 120,
      },
      decode,
    )
    expect(solution?.captchaX).toBe(84)
    expect(solution?.captchaTrack.at(-1)).toEqual([1240, 84, 0])
    expect(solution?.captchaTrack[0]).toEqual([0, 0, 0])
  })

  it("returns undefined when the solver lacks a confident match", async () => {
    const background = record(320, 160, 120)
    const piece = record(56, 56, 120)
    for (let i = 3; i < piece.data.length; i += 4) piece.data[i] = 255
    const solution = await solveA6ApiFreeTokenCaptcha(
      {
        captchaId: "id",
        background: "data:image/jpeg;base64,bg",
        piece: "data:image/png;base64,piece",
        pieceY: 16,
        pieceSize: 56,
        width: 320,
        height: 160,
        expiresIn: 120,
      },
      async (url) => (url.includes("bg") ? background : piece),
    )
    expect(solution).toBeUndefined()
  })

  it("keeps protocol paths and payloads aligned with the site contract", async () => {
    const rejection = {
      success: false,
      message: "验证未通过，请重新拖动滑块",
      data: null,
      code: "captcha_invalid",
    }
    const envelope = vi
      .spyOn(newApiFamilyRequests, "envelope")
      .mockResolvedValueOnce({
        success: true,
        message: "",
        data: { enabled: true, checked_in_today: false, today: "2026-12-27" },
      })
      .mockResolvedValueOnce({
        success: true,
        message: "",
        data: {
          captcha_id: "a".repeat(32),
          background: "data:image/jpeg;base64,",
          piece: "data:image/png;base64,",
          piece_y: 20,
          piece_size: 56,
          width: 320,
          height: 160,
          expires_in: 120,
        },
      })
      .mockResolvedValueOnce(rejection)
    await expect(fetchA6ApiFreeTokenStatus(request)).resolves.toMatchObject({
      enabled: true,
      checkedInToday: false,
    })
    await expect(fetchA6ApiFreeTokenCaptcha(request)).resolves.toMatchObject({
      captchaId: "a".repeat(32),
      pieceY: 20,
    })
    await expect(
      submitA6ApiFreeTokenCheckin(
        request,
        {
          captchaId: "a".repeat(32),
          captchaX: 84,
          captchaTrack: [[0, 0, 0]],
        },
        12345,
      ),
    ).resolves.toMatchObject({ code: "captcha_invalid", success: false })

    expect(envelope.mock.calls.map(([, options]) => options.endpoint)).toEqual([
      "/api/free-token/checkin",
      "/api/free-token/checkin/captcha",
      "/api/free-token/checkin",
    ])
    expect(envelope.mock.calls[2]![1]).toMatchObject({
      operationSemantics: "mutation",
      options: {
        dispatchDeadlineAt: 12345,
        method: "POST",
        body: JSON.stringify({
          captcha_id: "a".repeat(32),
          captcha_x: 84,
          captcha_track: [[0, 0, 0]],
        }),
      },
    })

    envelope.mockResolvedValueOnce({ success: true, message: "", data: {} })
    await submitA6ApiFreeTokenCheckin(
      request,
      {
        captchaId: "",
        captchaX: 0,
        captchaTrack: [],
      },
      12345,
    )
    expect(envelope.mock.calls[3]![1]).toMatchObject({
      options: { method: "POST", body: "{}" },
    })
  })

  it("classifies an unauthenticated envelope as an authentication failure", async () => {
    const failure = {
      success: false,
      message: "Unauthorized, New-Api-User header not provided",
      data: null,
      code: "dashboard_auth_user_id_missing",
    }
    vi.spyOn(newApiFamilyRequests, "envelope").mockResolvedValueOnce(failure)
    await expect(fetchA6ApiFreeTokenStatus(request)).rejects.toMatchObject({
      code: API_ERROR_CODES.BUSINESS_ERROR,
      upstreamCode: "dashboard_auth_user_id_missing",
    })
  })

  it("uses the default authentication text when the site omits a message", async () => {
    vi.spyOn(newApiFamilyRequests, "envelope").mockResolvedValueOnce(
      envelopeFailure({
        success: false,
        message: "",
        data: null,
        code: "dashboard_auth_user_id_missing",
      }),
    )
    await expect(fetchA6ApiFreeTokenStatus(request)).rejects.toMatchObject({
      message: "Unauthorized, New-Api-User header not provided",
      upstreamCode: "dashboard_auth_user_id_missing",
    })
  })

  it("surfaces status and captcha protocol errors with the server code and default text", async () => {
    const envelope = vi.spyOn(newApiFamilyRequests, "envelope")
    envelope.mockResolvedValueOnce(
      envelopeFailure({
        success: false,
        code: "checkin_failed",
        message: "  site failed  ",
      }),
    )
    await expect(fetchA6ApiFreeTokenStatus(request)).rejects.toMatchObject({
      message: "site failed",
      code: API_ERROR_CODES.BUSINESS_ERROR,
      upstreamCode: "checkin_failed",
    })

    envelope.mockResolvedValueOnce(
      envelopeFailure({ success: false, code: 500, message: "" }),
    )
    await expect(fetchA6ApiFreeTokenStatus(request)).rejects.toMatchObject({
      message: "A6API Free Tokens request failed",
      upstreamCode: undefined,
    })

    envelope.mockResolvedValueOnce({
      success: true,
      message: "",
      data: { enabled: "yes" },
    })
    await expect(fetchA6ApiFreeTokenStatus(request)).rejects.toThrow(
      "Invalid A6API Free Tokens status response",
    )

    envelope.mockResolvedValueOnce(
      envelopeFailure({
        success: false,
        code: "captcha_locked",
        message: "locked",
      }),
    )
    await expect(fetchA6ApiFreeTokenCaptcha(request)).rejects.toMatchObject({
      message: "locked",
      upstreamCode: "captcha_locked",
    })

    envelope.mockResolvedValueOnce({
      success: true,
      message: "",
      data: { captcha_id: "" },
    })
    await expect(fetchA6ApiFreeTokenCaptcha(request)).rejects.toThrow(
      "Invalid A6API Free Tokens captcha response",
    )
  })

  it("defaults a missing captcha expiry and rejects invalid expiry values", async () => {
    const captcha = {
      captcha_id: "a".repeat(32),
      background: "data:image/jpeg;base64,",
      piece: "data:image/png;base64,",
      piece_y: 20,
      piece_size: 56,
      width: 320,
      height: 160,
    }
    const envelope = vi.spyOn(newApiFamilyRequests, "envelope")
    envelope.mockResolvedValueOnce({
      success: true,
      message: "",
      data: captcha,
    })
    await expect(fetchA6ApiFreeTokenCaptcha(request)).resolves.toMatchObject({
      expiresIn: 0,
    })
    envelope.mockResolvedValueOnce({
      success: true,
      message: "",
      data: { ...captcha, expires_in: Number.NaN },
    })
    await expect(fetchA6ApiFreeTokenCaptcha(request)).resolves.toMatchObject({
      expiresIn: 0,
    })
  })

  it("decodes captcha images with the browser decoder and reports unavailable or invalid images", async () => {
    const challenge = {
      captchaId: "a".repeat(32),
      background: "data:image/png;base64,AAAA",
      piece: "data:image/png;base64,AAAA",
      pieceY: 0,
      pieceSize: 2,
      width: 4,
      height: 4,
      expiresIn: 120,
    }
    const imageData = {
      width: 4,
      height: 4,
      data: new Uint8ClampedArray(4 * 4 * 4).fill(200),
    }
    const createContext = () => ({
      drawImage: vi.fn(),
      getImageData: vi.fn(() => imageData),
    })

    try {
      vi.stubGlobal("createImageBitmap", undefined)
      vi.stubGlobal("OffscreenCanvas", undefined)
      await expect(solveA6ApiFreeTokenCaptcha(challenge)).rejects.toThrow(
        "A6API captcha image decoding is unavailable",
      )

      const closeBitmap = vi.fn()
      const createBitmap = vi.fn(async () => ({
        width: 4,
        height: 4,
        close: closeBitmap,
      }))
      vi.stubGlobal("createImageBitmap", createBitmap)
      vi.stubGlobal(
        "OffscreenCanvas",
        class {
          getContext() {
            return createContext()
          }
        },
      )
      await expect(
        solveA6ApiFreeTokenCaptcha({
          ...challenge,
          background: "data:image/png;base64",
        }),
      ).rejects.toThrow("Invalid A6API captcha image data URL")

      await expect(
        solveA6ApiFreeTokenCaptcha(challenge),
      ).resolves.toBeUndefined()
      expect(closeBitmap).toHaveBeenCalled()

      vi.stubGlobal("createImageBitmap", async () => ({ width: 4, height: 4 }))
      await expect(
        solveA6ApiFreeTokenCaptcha(challenge),
      ).resolves.toBeUndefined()

      vi.stubGlobal("createImageBitmap", async () => ({
        width: 4,
        height: 4,
        close: vi.fn(),
      }))
      vi.stubGlobal(
        "OffscreenCanvas",
        class {
          getContext() {
            return null
          }
        },
      )
      await expect(solveA6ApiFreeTokenCaptcha(challenge)).rejects.toThrow(
        "A6API captcha canvas is unavailable",
      )
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("rejects malformed image dimensions and mismatched challenge widths", () => {
    const background = record(320, 160, 10)
    const piece = record(56, 56, 255)
    expect(
      correlateA6ApiSliderGap(record(0, 160, 10), piece, 24, 320),
    ).toBeUndefined()
    expect(
      correlateA6ApiSliderGap(record(Number.NaN, 160, 10), piece, 24, 320),
    ).toBeUndefined()
    expect(
      correlateA6ApiSliderGap(background, record(0, 56, 255), 24, 320),
    ).toBeUndefined()
    expect(
      correlateA6ApiSliderGap(background, record(56, Number.NaN, 255), 24, 320),
    ).toBeUndefined()

    const patternedPiece = record(56, 56, 0)
    paintPattern(background, 84, 16, 56, 56, 5)
    paintPattern(patternedPiece, 0, 0, 56, 56, 5)
    expect(
      correlateA6ApiSliderGap(background, patternedPiece, 16),
    ).toMatchObject({ dx: 84 })
    expect(
      correlateA6ApiSliderGap(background, patternedPiece, 16, 200),
    ).toBeUndefined()

    const emptyData = {
      width: 56,
      height: 56,
      data: [] as unknown as Uint8ClampedArray,
    }
    expect(
      correlateA6ApiSliderGap(background, emptyData, 16, 320),
    ).toBeUndefined()
  })

  it("rejects non-positive quota values and trims blank optional fields", () => {
    expect(
      readA6ApiFreeTokenStatus({ enabled: true, checked_in_today: false }),
    ).toEqual({ enabled: true, checkedInToday: false })
    expect(
      readA6ApiFreeTokenStatus({
        enabled: true,
        checked_in_today: false,
        today: "   ",
        quota_per_unit: 500,
      }),
    ).toEqual({ enabled: true, checkedInToday: false, quotaPerUnit: 500 })
    for (const quota of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, "500"]) {
      expect(
        readA6ApiFreeTokenStatus({
          enabled: true,
          checked_in_today: false,
          quota_per_unit: quota,
        }),
      ).toBeUndefined()
    }
  })
})

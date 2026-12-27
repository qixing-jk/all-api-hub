import { newApiFamilyRequests } from "~/services/apiService/newApiFamily/request"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { HTTP_METHODS } from "~/services/apiTransport/httpMethods"
import {
  API_OPERATION_SEMANTICS,
  type ApiServiceRequest,
} from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"

import {
  A6API_FREE_TOKEN_CAPTCHA_ENDPOINT,
  A6API_FREE_TOKEN_CHECKIN_ENDPOINT,
  A6API_FREE_TOKEN_CODES,
  readA6ApiFreeTokenStatus,
  type A6ApiFreeTokenCaptcha,
  type A6ApiFreeTokenCheckinPayload,
  type A6ApiFreeTokenStatusData,
} from "./a6apiFreeTokenConfig"

/** Build an ApiError for an explicit site business code on this protocol. */
function protocolError(
  endpoint: string,
  code: unknown,
  message: unknown,
): ApiError {
  const text =
    typeof message === "string" && message.trim()
      ? message.trim()
      : "A6API Free Tokens request failed"
  return new ApiError(
    text,
    undefined,
    endpoint,
    API_ERROR_CODES.BUSINESS_ERROR,
    typeof code === "string" ? code : undefined,
  )
}

/** Read the authenticated Free Tokens check-in status. */
export async function fetchA6ApiFreeTokenStatus(
  request: ApiServiceRequest,
): Promise<A6ApiFreeTokenStatusData> {
  const response = await newApiFamilyRequests.envelope<unknown>(request, {
    endpoint: A6API_FREE_TOKEN_CHECKIN_ENDPOINT,
    options: { method: HTTP_METHODS.Get, cache: "no-store" },
  })
  if (response?.success !== true) {
    const code = (response as { code?: unknown })?.code
    if (code === A6API_FREE_TOKEN_CODES.MissingUserId)
      throw new ApiError(
        response?.message || "Unauthorized, New-Api-User header not provided",
        undefined,
        A6API_FREE_TOKEN_CHECKIN_ENDPOINT,
        API_ERROR_CODES.BUSINESS_ERROR,
        code,
      )
    throw protocolError(
      A6API_FREE_TOKEN_CHECKIN_ENDPOINT,
      code,
      response?.message,
    )
  }
  const status = readA6ApiFreeTokenStatus(response.data)
  if (!status)
    throw new ApiError(
      "Invalid A6API Free Tokens status response",
      undefined,
      A6API_FREE_TOKEN_CHECKIN_ENDPOINT,
      API_ERROR_CODES.BUSINESS_ERROR,
    )
  return status
}

/** Fetch a fresh slider challenge for the daily claim. */
export async function fetchA6ApiFreeTokenCaptcha(
  request: ApiServiceRequest,
): Promise<A6ApiFreeTokenCaptcha> {
  const response = await newApiFamilyRequests.envelope<unknown>(request, {
    endpoint: A6API_FREE_TOKEN_CAPTCHA_ENDPOINT,
    options: { method: HTTP_METHODS.Get, cache: "no-store" },
  })
  if (response?.success !== true) {
    throw protocolError(
      A6API_FREE_TOKEN_CAPTCHA_ENDPOINT,
      (response as { code?: unknown })?.code,
      response?.message,
    )
  }
  const data = response.data
  if (
    !isRecord(data) ||
    typeof data.captcha_id !== "string" ||
    !data.captcha_id.trim() ||
    typeof data.background !== "string" ||
    !data.background.startsWith("data:image/") ||
    typeof data.piece !== "string" ||
    !data.piece.startsWith("data:image/") ||
    typeof data.piece_y !== "number" ||
    !Number.isFinite(data.piece_y) ||
    data.piece_y < 0 ||
    typeof data.piece_size !== "number" ||
    !Number.isFinite(data.piece_size) ||
    data.piece_size <= 0 ||
    typeof data.width !== "number" ||
    !Number.isFinite(data.width) ||
    data.width <= 0 ||
    typeof data.height !== "number" ||
    !Number.isFinite(data.height) ||
    data.height <= 0
  )
    throw new ApiError(
      "Invalid A6API Free Tokens captcha response",
      undefined,
      A6API_FREE_TOKEN_CAPTCHA_ENDPOINT,
      API_ERROR_CODES.BUSINESS_ERROR,
    )
  return {
    captchaId: data.captcha_id.trim(),
    background: data.background,
    piece: data.piece,
    pieceY: data.piece_y,
    pieceSize: data.piece_size,
    width: data.width,
    height: data.height,
    expiresIn:
      typeof data.expires_in === "number" && Number.isFinite(data.expires_in)
        ? data.expires_in
        : 0,
  }
}

/** Submit one daily claim with the solved slider payload. */
export async function submitA6ApiFreeTokenCheckin(
  request: ApiServiceRequest,
  payload: A6ApiFreeTokenCheckinPayload,
  dispatchDeadlineAt: number,
): Promise<{
  success?: boolean
  message?: string
  data?: unknown
  code?: string
}> {
  const body = payload.captchaId.trim()
    ? {
        captcha_id: payload.captchaId,
        captcha_x: payload.captchaX,
        captcha_track: payload.captchaTrack,
      }
    : {}
  const response = await newApiFamilyRequests.envelope<unknown>(request, {
    endpoint: A6API_FREE_TOKEN_CHECKIN_ENDPOINT,
    operationSemantics: API_OPERATION_SEMANTICS.Mutation,
    options: {
      dispatchDeadlineAt,
      method: HTTP_METHODS.Post,
      body: JSON.stringify(body),
      cache: "no-store",
    },
  })
  return response
}

/* -------------------------------------------------------------------------- */
/* Slider captcha decoding and correlation                                    */
/* -------------------------------------------------------------------------- */

/** Minimal RGBA image shape shared by decoding and correlation. */
export interface RgbaImage {
  width: number
  height: number
  data: Uint8ClampedArray | number[]
}

/** Decode a data URL into raw bytes for the current browser runtime. */
function decodeBase64DataUrl(dataUrl: string) {
  const comma = dataUrl.indexOf(",")
  if (comma < 0) throw new Error("Invalid A6API captcha image data URL")
  const binary = atob(dataUrl.slice(comma + 1))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/** Injectable decoder used by tests and runtime image decoding. */
export type A6ApiCaptchaImageDecoder = (dataUrl: string) => Promise<RgbaImage>

/** Decode a captcha image with service-worker canvas APIs. */
async function defaultDecodeCaptchaImage(dataUrl: string): Promise<RgbaImage> {
  const { createImageBitmap: createBitmap, OffscreenCanvas: Offscreen } =
    globalThis
  if (typeof createBitmap !== "function" || !Offscreen)
    throw new Error("A6API captcha image decoding is unavailable")
  const bytes = decodeBase64DataUrl(dataUrl)
  const bitmap = await createBitmap(new Blob([bytes.buffer]))
  try {
    const canvas = new Offscreen(bitmap.width, bitmap.height)
    const context = canvas.getContext("2d", { willReadFrequently: true })
    if (!context) throw new Error("A6API captcha canvas is unavailable")
    context.drawImage(bitmap, 0, 0)
    const image = context.getImageData(0, 0, bitmap.width, bitmap.height)
    return { width: image.width, height: image.height, data: image.data }
  } finally {
    bitmap.close?.()
  }
}

const luminance = (r: number, g: number, b: number) =>
  r * 0.3 + g * 0.59 + b * 0.11

/**
 * Locate the transparent piece's gap by normalized cross-correlation against
 * the background at the challenge's reported vertical offset.
 */
export function correlateA6ApiSliderGap(
  background: RgbaImage,
  piece: RgbaImage,
  pieceY: number,
  fallbackWidth?: number,
): { dx: number; correlation: number } | undefined {
  const bgWidth = background.width
  const bgHeight = background.height
  if (
    !Number.isFinite(bgWidth) ||
    !Number.isFinite(bgHeight) ||
    bgWidth <= 0 ||
    bgHeight <= 0
  )
    return undefined
  const pw = piece.width
  const ph = piece.height
  if (!Number.isFinite(pw) || !Number.isFinite(ph) || pw <= 0 || ph <= 0)
    return undefined
  const expectedWidth = Math.round(fallbackWidth ?? bgWidth)
  if (
    expectedWidth > 0 &&
    Math.abs(bgWidth - expectedWidth) > Math.max(2, expectedWidth * 0.1)
  )
    return undefined
  const py = Math.round(pieceY)
  if (!Number.isFinite(py) || py < 0 || py + ph > bgHeight || pw > bgWidth)
    return undefined
  const pixels: Array<[number, number, number]> = []
  for (let y = 0; y < ph; y++) {
    for (let x = 0; x < pw; x++) {
      const i = (y * pw + x) * 4
      if ((piece.data[i + 3] ?? 0) > 100) {
        pixels.push([
          x,
          y,
          luminance(piece.data[i]!, piece.data[i + 1]!, piece.data[i + 2]!),
        ])
      }
    }
  }
  const n = pixels.length
  if (n < 16) return undefined
  let pieceMean = 0
  for (const pixel of pixels) pieceMean += pixel[2]
  pieceMean /= n
  let pieceVariance = 0
  for (const pixel of pixels) pieceVariance += (pixel[2] - pieceMean) ** 2
  if (pieceVariance <= 1e-6) return undefined

  let best: { dx: number; correlation: number } | undefined
  for (let dx = 0; dx <= bgWidth - pw; dx++) {
    let sum = 0
    let sumSq = 0
    let cross = 0
    for (const [x, y, l] of pixels) {
      const bi = ((py + y) * bgWidth + (dx + x)) * 4
      const value = luminance(
        background.data[bi]!,
        background.data[bi + 1]!,
        background.data[bi + 2]!,
      )
      sum += value
      sumSq += value * value
      cross += value * l
    }
    const mean = sum / n
    const variance = sumSq - n * mean * mean
    if (variance <= 1e-6) continue
    const correlation =
      (cross - n * mean * pieceMean) / Math.sqrt(variance * pieceVariance)
    if (!best || correlation > best.correlation) best = { dx, correlation }
  }
  return best
}

/**
 * Build a dense, bounded pointer track matching the site's slider component:
 * `[elapsedMs, naturalPixelX, naturalPixelY]` ending at the solved offset.
 */
export function buildA6ApiSliderTrack(
  targetX: number,
  options: { steps?: number; totalMs?: number } = {},
): number[][] {
  const steps = Math.max(2, Math.min(380, Math.round(options.steps ?? 24)))
  const totalMs = Math.max(100, Math.round(options.totalMs ?? 1200))
  const maxX = Math.max(0, Math.min(targetX, 264))
  const clamp = (value: number) => Math.round(value * 10) / 10
  const track: number[][] = [[0, 0, 0]]
  for (let i = 1; i <= steps; i++) {
    const t = i / steps
    const eased = 1 - Math.pow(1 - t, 2.2)
    const x = clamp(Math.min(maxX, Math.max(0, maxX * eased)))
    const y = clamp(0.8 * Math.sin(i / 2.3))
    track.push([Math.round(totalMs * t), x, y])
  }
  track[track.length - 1] = [totalMs + 40, clamp(maxX), 0]
  return track
}

/** Solved slider offset and pointer track ready for submission. */
export interface A6ApiSolvedCaptcha {
  captchaX: number
  captchaTrack: number[][]
  correlation: number
}

/**
 * Decode the challenge images and return the site's submission payload.
 * Returns undefined when the piece cannot be matched confidently; callers may
 * fetch a fresh challenge before falling back to manual guidance.
 */
export async function solveA6ApiFreeTokenCaptcha(
  challenge: A6ApiFreeTokenCaptcha,
  decode: A6ApiCaptchaImageDecoder = defaultDecodeCaptchaImage,
): Promise<A6ApiSolvedCaptcha | undefined> {
  const [background, piece] = await Promise.all([
    decode(challenge.background),
    decode(challenge.piece),
  ])
  const match = correlateA6ApiSliderGap(
    background,
    piece,
    challenge.pieceY,
    challenge.width,
  )
  if (!match || match.correlation < 0.5) return undefined
  const captchaX = Math.round(match.dx * 10) / 10
  return {
    captchaX,
    captchaTrack: buildA6ApiSliderTrack(captchaX),
    correlation: match.correlation,
  }
}

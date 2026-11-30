import {
  ApiError,
  hasUnattributedMessage,
} from "~/services/apiTransport/errors"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"

import { ROUTERPARK_ENDPOINTS } from "./constants"
import {
  invalidRouterParkResponse,
  readRouterPark,
  routerParkCents,
  routerParkEnvelopeData,
  withRouterParkSession,
} from "./transport"

/** The console's daily award is gated by one page token plus an image captcha. */
export type RouterParkCheckInChallenge = {
  /** Per-render token embedded in the console page's RSC payload. */
  pageToken: string
  captchaToken: string
  /** The four characters the console expects for `captchaToken`. */
  captchaCode: string
}

export type RouterParkCheckInClaim = {
  /** Integer cents of USD granted by this claim. */
  rewardCents: number
  /** Console-reported balance after the grant, in integer cents. */
  newBalanceCents: number
}

const PAGE_TOKEN_PATTERN = /checkInToken\\*["']:\s*\\*["']([^"\\]+)/
const CAPTCHA_TEXT_PATTERN = /<text[^>]*>([^<]*)<\/text>/g
const CAPTCHA_CODE_PATTERN = /^\w{4}$/

/**
 * The console hands the claim dialog a per-render `checkInToken` inside its RSC
 * payload (`self.__next_f.push`). It is not exposed by any JSON route, so the
 * page document is the only source; reading it is a plain GET and does not
 * perform the claim.
 */
async function fetchRouterParkPageCheckInToken(
  request: ApiServiceRequest,
  userId: string,
): Promise<string> {
  const endpoint = `/user/${encodeURIComponent(userId)}/console`
  const body = await withRouterParkSession(request, (scoped) =>
    readRouterPark(scoped, endpoint),
  )
  if (typeof body !== "string") return invalidRouterParkResponse(endpoint)
  // The payload is JSON escaped inside a script tag, so the quotes arrive
  // with one level of backslashes.
  const token = PAGE_TOKEN_PATTERN.exec(body)?.[1]?.trim()
  if (!token) return invalidRouterParkResponse(endpoint)
  return token
}

/**
 * `/api/user/check-in/captcha` answers a fresh token and an SVG whose digits are
 * literal `<text>` nodes. Decoding them is reading the site's own rendering, not
 * guessing: no OCR or image model is involved. Shuffle/skew/rotate attributes
 * change how the digits look, never their order, which follows the x positions
 * the console emits in document order.
 */
async function fetchRouterParkCaptchaCode(
  request: ApiServiceRequest,
): Promise<{ token: string; code: string }> {
  const endpoint = ROUTERPARK_ENDPOINTS.CheckInCaptcha
  const data = routerParkEnvelopeData(
    await withRouterParkSession(request, (scoped) =>
      readRouterPark(scoped, endpoint),
    ),
    endpoint,
  )
  if (
    !isRecord(data) ||
    typeof data.token !== "string" ||
    !data.token.trim() ||
    typeof data.image !== "string"
  )
    return invalidRouterParkResponse(endpoint)
  const payload = data.image.match(/^data:image\/svg\+xml;base64,(.+)$/)?.[1]
  if (!payload) return invalidRouterParkResponse(endpoint)
  let svg: string
  try {
    svg = atob(payload)
  } catch {
    return invalidRouterParkResponse(endpoint)
  }
  const code = [...svg.matchAll(CAPTCHA_TEXT_PATTERN)]
    .map((match) => (match[1] ?? "").trim())
    .join("")
  if (!CAPTCHA_CODE_PATTERN.test(code))
    return invalidRouterParkResponse(endpoint)
  return { token: data.token.trim(), code }
}

/** Collect both challenge parts; any missing piece aborts the attempt. */
export async function fetchRouterParkCheckInChallenge(
  request: ApiServiceRequest,
  userId: string,
): Promise<RouterParkCheckInChallenge> {
  const pageToken = await fetchRouterParkPageCheckInToken(request, userId)
  const captcha = await fetchRouterParkCaptchaCode(request)
  return {
    pageToken,
    captchaToken: captcha.token,
    captchaCode: captcha.code,
  }
}

/**
 * Submit the claim once. The response carries the authoritative award
 * (`reward` cents) and the resulting balance (`newBalance` cents); verified live
 * 2026-11-03 as `{success:true,data:{reward:500,newBalance:3500}}`.
 */
export async function claimRouterParkCheckIn(
  request: ApiServiceRequest,
  challenge: RouterParkCheckInChallenge,
): Promise<RouterParkCheckInClaim> {
  const endpoint = ROUTERPARK_ENDPOINTS.CheckIn
  const data = routerParkEnvelopeData(
    await withRouterParkSession(request, (scoped) =>
      readRouterPark(scoped, endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: challenge.pageToken,
          captchaToken: challenge.captchaToken,
          captchaCode: challenge.captchaCode,
        }),
      }),
    ),
    endpoint,
  )
  if (!isRecord(data)) return invalidRouterParkResponse(endpoint)
  return {
    rewardCents: routerParkCents(data.reward, endpoint),
    newBalanceCents: routerParkCents(data.newBalance, endpoint),
  }
}

/** A rejected captcha or page token is the site telling the user to retry by hand. */
export function isRouterParkCaptchaRejection(error: unknown): boolean {
  if (!(error instanceof ApiError) || hasUnattributedMessage(error))
    return false
  if (error.statusCode === 401) return true
  const message = error.message ?? ""
  return /验证码|captcha|verification token/i.test(message)
}

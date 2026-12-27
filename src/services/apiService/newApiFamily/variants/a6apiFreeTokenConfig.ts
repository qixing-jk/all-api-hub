/**
 * Pure metadata and status mapping for A6API's separate Free Tokens daily
 * check-in protocol.
 *
 * Verified 2026-12-27 on https://a6api.cc (r1039-7fb38a95f):
 * - The public `/api/status` payload reports `checkin_enabled: false`; the
 *   legacy `/api/user/checkin` route answers "签到功能未启用".
 * - The console's `#/free-token` page owns a separate daily check-in contract:
 *   GET `/api/free-token/checkin` (status), GET `/api/free-token/checkin/captcha`
 *   (slider challenge), POST `/api/free-token/checkin` with
 *   `{ captcha_id, captcha_x, captcha_track }`.
 * - Every endpoint requires both the saved Bearer access token and the
 *   `New-Api-User` compatibility user-id header.
 * - Status returns `{ enabled, checked_in_today, today, captcha_required,
 *   quota_per_unit }`; `today` is the site's Asia/Shanghai calendar day and the
 *   free-token page states that check-in resets daily at 00:00 Beijing time.
 */
import {
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_TODAY_STATUSES,
} from "~/constants/checkIn"
import { parseDayKey } from "~/utils/core/dayKey"
import { isRecord } from "~/utils/core/object"

export const A6API_FREE_TOKEN_CODES = {
  MissingUserId: "dashboard_auth_user_id_missing",
  AlreadyChecked: "already_checked_in",
  Disabled: "checkin_disabled",
  Failed: "checkin_failed",
  CaptchaRequired: "captcha_required",
  CaptchaInvalid: "captcha_invalid",
  CaptchaExpired: "captcha_expired",
  CaptchaLocked: "captcha_locked",
  CaptchaTooFrequent: "captcha_too_frequent",
  CaptchaUnavailable: "captcha_unavailable",
} as const

export const A6API_FREE_TOKEN_CHECKIN_ENDPOINT = "/api/free-token/checkin"
export const A6API_FREE_TOKEN_CAPTCHA_ENDPOINT =
  "/api/free-token/checkin/captcha"
export const A6API_FREE_TOKEN_RESET_TIME_ZONE = "Asia/Shanghai"

/** Status payload returned by `/api/free-token/checkin`. */
export interface A6ApiFreeTokenStatusData {
  enabled: boolean
  checkedInToday: boolean
  today?: string
  captchaRequired?: boolean
  quotaPerUnit?: number
}

/** Slider challenge payload returned by the captcha endpoint. */
export interface A6ApiFreeTokenCaptcha {
  captchaId: string
  background: string
  piece: string
  pieceY: number
  pieceSize: number
  width: number
  height: number
  expiresIn: number
}

/** Claim payload accepted by the site check-in endpoint. */
export interface A6ApiFreeTokenCheckinPayload {
  captchaId: string
  captchaX: number
  captchaTrack: number[][]
}

/** Validate the authenticated status DTO; ambiguous shapes are not evidence. */
export function readA6ApiFreeTokenStatus(
  data: unknown,
): A6ApiFreeTokenStatusData | undefined {
  if (!isRecord(data)) return undefined
  if (
    typeof data.enabled !== "boolean" ||
    typeof data.checked_in_today !== "boolean"
  )
    return undefined
  if (data.today !== undefined && typeof data.today !== "string")
    return undefined
  if (
    data.captcha_required !== undefined &&
    typeof data.captcha_required !== "boolean"
  )
    return undefined
  if (
    data.quota_per_unit !== undefined &&
    (typeof data.quota_per_unit !== "number" ||
      !Number.isFinite(data.quota_per_unit) ||
      data.quota_per_unit <= 0)
  )
    return undefined
  return {
    enabled: data.enabled,
    checkedInToday: data.checked_in_today,
    ...(typeof data.today === "string" && data.today.trim()
      ? { today: data.today.trim() }
      : {}),
    ...(typeof data.captcha_required === "boolean"
      ? { captchaRequired: data.captcha_required }
      : {}),
    ...(typeof data.quota_per_unit === "number"
      ? { quotaPerUnit: data.quota_per_unit }
      : {}),
  }
}

/** Project the site status into the shared method status model. */
export function toA6ApiMethodStatus(
  data: A6ApiFreeTokenStatusData,
  observedAt: number,
) {
  const periodKey =
    typeof data.today === "string" && parseDayKey(data.today)
      ? data.today
      : undefined
  return {
    outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
    availability: data.enabled
      ? CHECK_IN_METHOD_AVAILABILITIES.Enabled
      : CHECK_IN_METHOD_AVAILABILITIES.Disabled,
    today: data.checkedInToday
      ? CHECK_IN_METHOD_TODAY_STATUSES.Checked
      : CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
    resetTimeZone: A6API_FREE_TOKEN_RESET_TIME_ZONE,
    evidence: {
      source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
      observedAt,
      ...(periodKey ? { periodKey } : {}),
    },
  } as const
}

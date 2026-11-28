import { parseDecimal } from "~/services/amounts/decimal"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { isRecord } from "~/utils/core/object"

import { TEAMO_ROUTER_ENDPOINTS } from "./constants"

/**
 * USD amounts arrive as fixed 8-decimal strings (`"12.50000000"`) with numeric
 * mirrors that the UI uses directly. Strings stay authoritative: the mirrors are
 * absent from some payloads, and `0` must stay distinguishable from unavailable.
 */
export function parseUsdAmount(value: unknown): number | null {
  if (typeof value === "number")
    return Number.isFinite(value) && value >= 0 ? value : null
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) return null
  const parsed = Number(trimmed)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null
}

/** Native timestamps are ISO strings with an offset; `null` means "never". */
export function parseOptionalTimestamp(value: unknown): number | null {
  if (typeof value !== "string" || !value.trim()) return null
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : null
}

/** Non-negative integers arrive as numbers; numeric strings are accepted once. */
export function parseNonNegativeInteger(value: unknown): number | null {
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string" && /^\d+$/.test(value.trim())
        ? Number(value)
        : Number.NaN
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null
}

/** Picks the first readable localized string for one of the candidate locales. */
export function pickLocalizedText(
  value: unknown,
  locales: readonly string[],
): string | null {
  if (typeof value === "string") return value.trim() || null
  if (!isRecord(value)) return null
  for (const locale of locales) {
    const candidate = value[locale]
    if (typeof candidate === "string" && candidate.trim())
      return candidate.trim()
  }
  // Any remaining language is better than dropping a published notice.
  for (const candidate of Object.values(value)) {
    if (typeof candidate === "string" && candidate.trim())
      return candidate.trim()
  }
  return null
}

/** Keeps authoritative USD strings exact while retaining the gateway's nonnegative contract. */
export function requireUsdDecimal(value: unknown): string {
  if (parseUsdAmount(value) === null) throw new TypeError("invalid USD amount")
  const decimal = parseDecimal(value)
  if (decimal === undefined) throw new TypeError("invalid USD amount")
  return decimal
}

/** Malformed gateway payloads are protocol errors, never partial data. */
export function invalidTeamorouterResponse(endpoint: string): never {
  throw new ApiError(
    "Invalid TeamoRouter response",
    undefined,
    endpoint,
    API_ERROR_CODES.JSON_PARSE_ERROR,
  )
}

/** Keeps identity rejection consistent without changing the caller's endpoint context. */
export function createTeamorouterIdentityMismatchError(
  endpoint?: string,
): ApiError {
  return new ApiError(
    "TeamoRouter account identity mismatch",
    undefined,
    endpoint,
    API_ERROR_CODES.ACCOUNT_IDENTITY_MISMATCH,
  )
}

export type TeamorouterIdentity = {
  /** Opaque `u-…` identifier; the stable account key for duplicate detection. */
  userId: string
  /** Console sign-in name, which is the account email on this deployment. */
  username: string
  email: string
  /** Unix seconds; `0` when the payload omits it. */
  registerTime: number
}

/**
 * `/api/user/me` returns its payload raw (no `code`/`data` envelope). The
 * account is identified by `user_id`; `username` carries the sign-in email.
 */
export function parseTeamorouterIdentity(body: unknown): TeamorouterIdentity {
  const endpoint = TEAMO_ROUTER_ENDPOINTS.Identity
  if (!isRecord(body)) return invalidTeamorouterResponse(endpoint)
  const userId = body.user_id
  const username = typeof body.username === "string" ? body.username.trim() : ""
  const email = typeof body.email === "string" ? body.email.trim() : ""
  const displayName = username || email
  if (typeof userId !== "string" || !userId.trim() || !displayName)
    return invalidTeamorouterResponse(endpoint)
  return {
    userId: userId.trim(),
    username: displayName,
    email,
    registerTime:
      typeof body.register_time === "number" &&
      Number.isFinite(body.register_time)
        ? body.register_time
        : 0,
  }
}

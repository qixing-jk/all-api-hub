import { isRecord } from "~/utils/core/object"

const parseCount = (value: unknown) => {
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0)
    return String(value)
  if (typeof value === "string" && /^\d+$/.test(value.trim()))
    return value.trim()
  return null
}

/** Parse the cookie-backed storefront session identity. */
export function parseWeiwanSession(body: unknown) {
  if (!isRecord(body) || body.success !== true || !isRecord(body.data))
    return null
  if (body.data.authenticated !== true || !isRecord(body.data.user)) return null
  const user = body.data.user
  const id = parseCount(user.id)
  if (!id || typeof user.username !== "string" || !user.username.trim())
    return null
  return {
    id,
    username: user.username,
    displayName: typeof user.display_name === "string" ? user.display_name : "",
  }
}

/** Parse the native count balance and deployment unit. */
export function parseWeiwanAccount(body: unknown) {
  if (!isRecord(body) || body.success !== true || !isRecord(body.data))
    return null
  const data = body.data
  if (
    typeof data.site_id !== "string" ||
    !data.site_id.trim() ||
    typeof data.unit !== "string" ||
    !data.unit.trim()
  )
    return null
  const remaining = parseCount(data.remaining_count)
  const paid = parseCount(data.paid_count)
  const gift = parseCount(data.gift_count)
  const usage = parseCount(data.usage_count)
  if (!remaining || paid === null || gift === null || usage === null)
    return null
  return {
    siteId: data.site_id,
    unit: data.unit,
    remaining,
    paid,
    gift,
    usage,
  }
}

/** Parse status or mutation response while preserving native reward units. */
export function parseWeiwanCheckIn(
  body: unknown,
  source: "status" | "claim" = "status",
) {
  if (!isRecord(body) || body.success !== true || !isRecord(body.data))
    return null
  const data = body.data
  const reward = parseCount(data.reward)
  const calls = parseCount(data.calls)
  if (
    typeof data.checked_in !== "boolean" ||
    reward === null ||
    calls === null ||
    typeof data.unit !== "string" ||
    !data.unit.trim()
  )
    return null
  // The storefront reports Unix seconds. An invalid expiry leaves validity unknown.
  const expiry = data.expires_at
  const validExpiry =
    typeof expiry === "number" &&
    Number.isSafeInteger(expiry) &&
    expiry > 0 &&
    Number.isFinite(new Date(expiry * 1000).getTime())
  // The storefront treats an omitted already flag on a successful POST as a fresh claim.
  const already =
    source === "claim" && data.already === undefined ? false : data.already
  return {
    already: typeof already === "boolean" ? already : data.checked_in,
    checkedIn: data.checked_in,
    reward,
    calls,
    unit: data.unit,
    ...(validExpiry ? { expiresAt: expiry } : {}),
  }
}

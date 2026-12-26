/** Cap on a server-provided Retry-After, so a hostile value cannot stall a profile. */
const MAX_RETRY_AFTER_MS = 24 * 60 * 60 * 1000

/** Keep only positive finite delays from attempts and stored snapshots. */
export function coerceRetryAfterMs(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : undefined
}

/**
 * Parses an HTTP `Retry-After` header into a delay in milliseconds.
 *
 * Only meaningful for 429/503 responses; returns `undefined` for junk, negative
 * delays, and dates already in the past so a bad header cannot block a profile.
 */
export function parseRetryAfterHeader(
  value: string | undefined,
  now: number,
): number | undefined {
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  if (!trimmed) return undefined

  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed)
    if (!Number.isFinite(seconds) || seconds <= 0) return undefined
    return Math.min(seconds * 1000, MAX_RETRY_AFTER_MS)
  }

  const dateMs = Date.parse(trimmed)
  if (!Number.isFinite(dateMs)) return undefined
  const delay = dateMs - now
  if (delay <= 0) return undefined
  return Math.min(delay, MAX_RETRY_AFTER_MS)
}

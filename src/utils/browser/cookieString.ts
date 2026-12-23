/**
 * Cookie header parsing and merging utilities.
 *
 * These helpers are used to compose per-request Cookie headers for multi-account
 * cookie authentication without mutating the browser's global cookie jar.
 */

type CookieMap = Map<string, string>

/**
 * Normalizes a user-provided Cookie header value by stripping a leading
 * "Cookie:" prefix when present.
 */
export function normalizeCookieHeaderValue(value: string): string {
  if (!value) return ""
  const trimmed = value.trim()
  if (!trimmed) return ""
  return trimmed.replace(/^cookie\s*:\s*/i, "").trim()
}

/**
 * Parses a Cookie header string into a map.
 * @param header Raw Cookie header value (e.g. "a=1; b=2").
 * @returns Map of cookie name -> value.
 */
export function parseCookieHeader(header: string): CookieMap {
  const map: CookieMap = new Map()
  const normalized = normalizeCookieHeaderValue(header)
  if (!normalized) return map

  const parts = normalized.split(";")
  for (const rawPart of parts) {
    const part = rawPart.trim()
    if (!part) continue

    const eqIndex = part.indexOf("=")
    if (eqIndex <= 0) continue

    const name = part.slice(0, eqIndex).trim()
    const value = part.slice(eqIndex + 1)
    if (!name) continue

    map.set(name, value)
  }

  return map
}

/** A browser's numbered session chunks must never supplement a saved login. */
export function isSessionCookieName(name: string): boolean {
  return /^session(?:_(?:[2-9]|[1-9]\d+))?$/i.test(name)
}

/**
 * Keep the login and consecutive chunks from this header together. Other
 * cookies (e.g. WAF clearance) are resolved at request time.
 *
 * If no "session" cookie is present, this returns the normalized input string
 * unchanged (to avoid breaking sites that use a different session cookie name).
 */
export function extractSessionCookieHeader(header: string): string {
  const normalized = normalizeCookieHeaderValue(header)
  if (!normalized) return ""

  const parsed = parseCookieHeader(normalized)
  for (const [name, value] of parsed.entries()) {
    if (name.toLowerCase() === "session") {
      const parts = [`${name}=${value}`]
      for (let index = 2; parsed.has(`${name}_${index}`); index++) {
        const chunk = `${name}_${index}`
        parts.push(`${chunk}=${parsed.get(chunk)}`)
      }
      return parts.join("; ")
    }
  }

  return normalized
}

/**
 * Serializes a cookie map to a Cookie header string.
 * @param cookies Map of cookie name -> value.
 * @returns Cookie header string.
 */
function stringifyCookieHeader(cookies: CookieMap): string {
  if (!cookies || cookies.size === 0) return ""
  return Array.from(cookies.entries())
    .map(([name, value]) => `${name}=${value}`)
    .join("; ")
}

/**
 * Merges two Cookie headers.
 * @param base Base cookie header (lowest priority).
 * @param override Override cookie header (highest priority).
 * @returns A merged Cookie header string.
 */
export function mergeCookieHeaders(base: string, override: string): string {
  const baseMap = parseCookieHeader(base)
  const overrideMap = parseCookieHeader(override)

  for (const [name, value] of overrideMap.entries()) {
    baseMap.set(name, value)
  }

  return stringifyCookieHeader(baseMap)
}

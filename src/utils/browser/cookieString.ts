/**
 * Cookie header parsing and merging utilities.
 *
 * These helpers are used to compose per-request Cookie headers for multi-account
 * cookie authentication without mutating the browser's global cookie jar.
 */

type CookieMap = Map<string, string>
type CookiePair = [name: string, value: string]
const GENERIC_SESSION_COOKIE_NAME = "session"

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

/** Preserve duplicate names until the caller has resolved credential ambiguity. */
export function parseCookiePairs(header: string): CookiePair[] {
  const pairs: CookiePair[] = []
  const normalized = normalizeCookieHeaderValue(header)
  if (!normalized) return pairs

  const parts = normalized.split(";")
  for (const rawPart of parts) {
    const part = rawPart.trim()
    if (!part) continue

    const eqIndex = part.indexOf("=")
    if (eqIndex <= 0) continue

    const name = part.slice(0, eqIndex).trim()
    const value = part.slice(eqIndex + 1)
    if (!name) continue

    pairs.push([name, value])
  }

  return pairs
}

/** Ordinary header merges keep the last value of each exact name. */
export function parseCookieHeader(header: string): CookieMap {
  return new Map(parseCookiePairs(header))
}

/** A browser's numbered session chunks must never supplement a saved login. */
export function isSessionCookieName(name: string): boolean {
  return /^session(?:_(?:[2-9]|[1-9]\d+))?$/i.test(name)
}

/**
 * Keep the legacy session selection plus any verified console login and signature.
 * Without a generic session the normalized header still supports renamed logins.
 * Never collapse conflicting known logins before operation validation.
 */
export function extractSessionCookieHeader(
  header: string,
  credential?: { loginCookieName: string; companion?: string },
): string {
  const normalized = normalizeCookieHeaderValue(header)
  if (!normalized) return ""

  const pairs = parseCookiePairs(normalized)
  // Keep the first spelling with its last value, as in ordinary header merges.
  let session: CookiePair | undefined
  for (const pair of pairs) {
    if (
      session
        ? pair[0] === session[0]
        : pair[0].toLowerCase() === GENERIC_SESSION_COOKIE_NAME
    )
      session = pair
  }
  if (!session) return normalized
  const parsed = new Map(pairs)
  const parts: CookiePair[] = []
  for (let index = 2; parsed.has(`${session[0]}_${index}`); index++) {
    const chunk = `${session[0]}_${index}`
    parts.push([chunk, parsed.get(chunk)!])
  }
  if (
    !credential ||
    !pairs.some(
      ([name, value]) =>
        name === credential.loginCookieName &&
        (name !== session[0] || value !== session[1]),
    )
  )
    return stringifyCookieHeader([session, ...parts])

  return stringifyCookieHeader(
    pairs.filter(
      (pair) =>
        pair === session ||
        pair[0] === credential.loginCookieName ||
        pair[0] === credential.companion,
    ).concat(parts),
  )
}

/** Serialize either a merged map or ordered pairs that may contain duplicate names. */
function stringifyCookieHeader(cookies: Iterable<CookiePair>): string {
  return Array.from(cookies, ([name, value]) => `${name}=${value}`).join("; ")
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

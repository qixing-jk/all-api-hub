import {
  GENERIC_SESSION_COOKIE_NAME,
  isSessionCookieName,
  normalizeCookieHeaderValue,
  parseCookiePairs,
  stringifyCookieHeader,
  type CookiePair,
} from "~/utils/browser/cookieString"

import {
  getAccountCookieCredential,
  type ConsoleCookieCredential,
} from "./cookieSessions"

/** Match only the exact names belonging to this deployment. */
function isLoginField(credential: ConsoleCookieCredential, name: string) {
  return name === credential.loginCookieName || name === credential.companion
}

/**
 * Keep the legacy session selection plus any verified console login and signature.
 * Without a generic session the normalized header still supports renamed logins.
 * Never collapse conflicting known logins before operation validation.
 */
export function selectForStorage(
  siteType: string | undefined,
  consoleUrl: string,
  header: string,
): string {
  const normalized = normalizeCookieHeaderValue(header)
  if (!normalized) return ""

  const credential = getAccountCookieCredential(siteType, consoleUrl)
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
    pairs
      .filter((pair) => pair === session || isLoginField(credential, pair[0]))
      .concat(parts),
  )
}

/** One deployment's captured credential, independent of the active browser login. */
export interface ConsoleCookieBinding extends ConsoleCookieCredential {
  cookieHeader: string
}

/**
 * Without browser supplements keep the original header, including duplicate
 * names. Check before collapsing pairs, even for a header from older storage.
 */
export function composeForRequest(
  binding: ConsoleCookieBinding,
  target: URL,
  browserHeader?: string,
): string | undefined {
  const { origin, loginCookieName, cookieHeader } = binding
  if (origin !== target.origin || target.username || target.password) return
  const saved = parseCookiePairs(cookieHeader)
  const logins = new Set(
    saved
      .filter(([name]) => name === loginCookieName)
      .map(([, value]) => value),
  )
  if (logins.size > 1) return
  if (browserHeader === undefined) return cookieHeader

  const merged = new Map(
    parseCookiePairs(browserHeader).filter(
      ([name]) => !isSessionCookieName(name) && !isLoginField(binding, name),
    ),
  )
  for (const [name, value] of saved) merged.set(name, value)
  return stringifyCookieHeader(merged)
}

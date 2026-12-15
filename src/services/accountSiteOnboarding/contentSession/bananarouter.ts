import {
  BANANAROUTER_WEB_ORIGIN,
  SITE_TYPES,
} from "~/services/accountSiteDefinitions/identifiers"
import {
  BANANAROUTER_ACCESS_TOKEN_COOKIE,
  BANANAROUTER_ENDPOINTS,
} from "~/services/apiService/bananarouter/constants"
import { parseBananaRouterIdentity } from "~/services/apiService/bananarouter/identity"
import { isRecord } from "~/utils/core/object"

import type { ContentSessionExtractor } from "../contracts"
import { matchesContentSessionOrigin } from "./origin"

/** Reads one JS-visible cookie value the console wrote. */
function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null
  const prefix = `${name}=`
  for (const entry of document.cookie.split("; ")) {
    if (entry.startsWith(prefix))
      return decodeURIComponent(entry.slice(prefix.length))
  }
  return null
}

/**
 * The console persists its 30-day JWT in the JS-readable `nbp_access_token`
 * cookie and replays it as `Authorization: Bearer`; the cookie alone is
 * rejected by every `/api/*` route. The stored value is not identity evidence
 * by itself, so extraction verifies it against the live profile route before
 * returning it as the account's saved credential.
 */
export const bananaRouterContentSessionExtractor: ContentSessionExtractor = {
  id: "bananarouter",
  canExtract: (context) =>
    context.siteTypeHint === SITE_TYPES.BANANAROUTER &&
    matchesContentSessionOrigin(context.url, BANANAROUTER_WEB_ORIGIN) &&
    Boolean(readCookie(BANANAROUTER_ACCESS_TOKEN_COOKIE)?.trim()),
  async extract(context) {
    if (
      !bananaRouterContentSessionExtractor.canExtract(context) ||
      location.origin !== BANANAROUTER_WEB_ORIGIN
    )
      return null
    const token = readCookie(BANANAROUTER_ACCESS_TOKEN_COOKIE)?.trim()
    if (!token) return null
    let body: unknown
    try {
      const response = await fetch(
        new URL(BANANAROUTER_ENDPOINTS.Profile, BANANAROUTER_WEB_ORIGIN),
        {
          method: "GET",
          cache: "no-store",
          credentials: "omit",
          headers: { Authorization: `Bearer ${token}` },
        },
      )
      if (response.status >= 500 || response.status === 429) return null
      if (!response.ok) return null
      body = await response.json()
    } catch {
      return null
    }
    if (!isRecord(body)) return null
    let identity
    try {
      identity = parseBananaRouterIdentity(body)
    } catch {
      return null
    }
    // A website account switch may have replaced the cookie mid-flight; only
    // extract the identity the verified token still belongs to.
    if (readCookie(BANANAROUTER_ACCESS_TOKEN_COOKIE)?.trim() !== token)
      return null
    return {
      userId: String(identity.id),
      user: { id: String(identity.id), username: identity.username },
      accessToken: token,
      siteTypeHint: SITE_TYPES.BANANAROUTER,
    }
  },
}

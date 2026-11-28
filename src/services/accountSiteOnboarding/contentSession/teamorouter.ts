import {
  isCanonicalTeamorouterUrl,
  SITE_TYPES,
} from "~/services/accountSiteDefinitions/identifiers"
import {
  TEAMO_ROUTER_ENDPOINTS,
  TEAMO_ROUTER_TOKEN_STORAGE_KEY,
} from "~/services/apiService/teamorouter/constants"
import { encodeTeamorouterCredentials } from "~/services/apiService/teamorouter/credentials"
import { parseTeamorouterIdentity } from "~/services/apiService/teamorouter/parsing"

import {
  ContentSessionProtocolError,
  type ContentSessionExtractor,
} from "../contracts"

/**
 * The signed-in console stores a 30-day Bearer session in localStorage after the
 * site login (Google, email code or SMS code). The stored string is not proof of
 * a live session by itself, so extraction verifies it against `/api/user/me` and
 * returns it only for the identity that token still belongs to.
 */
export const teamRouterContentSessionExtractor: ContentSessionExtractor = {
  id: SITE_TYPES.TEAMO_ROUTER,
  canExtract: (context) =>
    context.siteTypeHint === SITE_TYPES.TEAMO_ROUTER &&
    isCanonicalTeamorouterUrl(context.url ?? "") &&
    Boolean(localStorage.getItem(TEAMO_ROUTER_TOKEN_STORAGE_KEY)?.trim()),
  async extract() {
    if (!isCanonicalTeamorouterUrl(location.href))
      throw new ContentSessionProtocolError(
        "TeamoRouter console identity is unavailable",
      )
    const token = localStorage.getItem(TEAMO_ROUTER_TOKEN_STORAGE_KEY)?.trim()
    if (!token) return null
    let body: unknown
    try {
      const response = await fetch(
        new URL(TEAMO_ROUTER_ENDPOINTS.Identity, location.origin),
        {
          method: "GET",
          cache: "no-store",
          credentials: "omit",
          headers: { Authorization: `Bearer ${token}` },
        },
      )
      if (response.status >= 500 || response.status === 429)
        throw new Error("TeamoRouter session probe unavailable")
      if (!response.ok) return null
      body = await response.json()
    } catch (error) {
      if (error instanceof ContentSessionProtocolError) throw error
      // A transport failure does not establish that another protocol owns the
      // page, and must not be hidden by a cached generic user fallback.
      throw new Error("TeamoRouter session probe request failed", {
        cause: error,
      })
    }
    let identity
    try {
      identity = parseTeamorouterIdentity(body)
    } catch {
      return null
    }
    // A website account switch may have replaced the stored session mid-flight.
    if (localStorage.getItem(TEAMO_ROUTER_TOKEN_STORAGE_KEY)?.trim() !== token)
      return null
    return {
      userId: identity.userId,
      user: { id: identity.userId, username: identity.username },
      accessToken: encodeTeamorouterCredentials({
        apiKey: "",
        consoleToken: token,
      }),
      siteTypeHint: SITE_TYPES.TEAMO_ROUTER,
    }
  },
}

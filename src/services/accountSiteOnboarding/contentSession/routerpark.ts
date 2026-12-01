import {
  ROUTERPARK_WEB_ORIGIN,
  SITE_TYPES,
} from "~/services/accountSiteDefinitions/identifiers"
import { ROUTERPARK_ENDPOINTS } from "~/services/apiService/routerpark/constants"
import { parseRouterParkIdentity } from "~/services/apiService/routerpark/identityPayload"
import { fetchSameOriginSession } from "~/services/apiTransport/browserSessionRequest"

import type { ContentSessionExtractor } from "../contracts"
import { matchesContentSessionOrigin } from "./origin"

/**
 * The console's NextAuth session is HttpOnly, so the page's own `/api/auth/session`
 * route is the only readable identity source. Verified 2026-10-28.
 */
export const routerParkContentSessionExtractor: ContentSessionExtractor = {
  id: SITE_TYPES.ROUTERPARK,
  canExtract: ({ siteTypeHint, url }) =>
    siteTypeHint === SITE_TYPES.ROUTERPARK &&
    matchesContentSessionOrigin(url, ROUTERPARK_WEB_ORIGIN),
  async extract(context) {
    if (!routerParkContentSessionExtractor.canExtract(context)) return null
    try {
      const response = await fetchSameOriginSession(
        ROUTERPARK_WEB_ORIGIN,
        ROUTERPARK_ENDPOINTS.Identity,
        { signal: context.abortSignal },
      )
      if (!response.ok) return null
      const user = parseRouterParkIdentity(await response.json())
      return user
        ? {
            userId: user.id,
            user: { id: user.id, username: user.username },
            siteTypeHint: SITE_TYPES.ROUTERPARK,
          }
        : null
    } catch {
      return null
    }
  },
}

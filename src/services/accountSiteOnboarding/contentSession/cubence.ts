import { SITE_TYPES } from "~/constants/siteType"
import { CUBENCE_WEB_ORIGIN } from "~/services/accountSiteDefinitions/identifiers"
import {
  CUBENCE_ME_ENDPOINT,
  parseActiveCubenceUser,
} from "~/services/apiService/cubence/userPayload"
import { fetchSameOriginSession } from "~/services/apiTransport/browserSessionRequest"

import type { ContentSessionExtractor } from "../contracts"
import { matchesContentSessionOrigin } from "./origin"

/** Cached auth-user only drives native UI; the cookie-authenticated endpoint proves identity. */
export const cubenceContentSessionExtractor: ContentSessionExtractor = {
  id: SITE_TYPES.CUBENCE,
  canExtract: ({ siteTypeHint, url }) =>
    siteTypeHint === SITE_TYPES.CUBENCE &&
    matchesContentSessionOrigin(url, CUBENCE_WEB_ORIGIN),
  async extract() {
    try {
      const response = await fetchSameOriginSession(
        CUBENCE_WEB_ORIGIN,
        CUBENCE_ME_ENDPOINT,
      )
      if (!response.ok) return null
      const user = parseActiveCubenceUser(await response.json())
      if (typeof user?.username !== "string") return null
      return { userId: user.id, user, siteTypeHint: SITE_TYPES.CUBENCE }
    } catch {
      return null
    }
  },
}

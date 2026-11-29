import {
  SITE_TYPES,
  XIAOEN_WEB_ORIGIN,
} from "~/services/accountSiteDefinitions/identifiers"
import { XIAOEN_ENDPOINTS } from "~/services/apiService/xiaoen/constants"
import { parseXiaoenIdentity } from "~/services/apiService/xiaoen/identity"
import { fetchSameOriginSession } from "~/services/apiTransport/browserSessionRequest"

import type { ContentSessionExtractor } from "../contracts"
import { matchesContentSessionOrigin } from "./origin"

export const xiaoenContentSessionExtractor: ContentSessionExtractor = {
  id: SITE_TYPES.XIAOEN,
  canExtract: ({ siteTypeHint, url }) =>
    siteTypeHint === SITE_TYPES.XIAOEN &&
    matchesContentSessionOrigin(url, XIAOEN_WEB_ORIGIN),
  async extract() {
    try {
      const response = await fetchSameOriginSession(
        XIAOEN_WEB_ORIGIN,
        XIAOEN_ENDPOINTS.Identity,
      )
      if (!response.ok) return null
      const user = parseXiaoenIdentity(await response.json())
      return user
        ? {
            userId: user.id,
            user: { id: user.id, username: user.username },
            siteTypeHint: SITE_TYPES.XIAOEN,
          }
        : null
    } catch {
      return null
    }
  },
}

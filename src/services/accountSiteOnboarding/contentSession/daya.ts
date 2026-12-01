import {
  DAYA_WEB_ORIGIN,
  SITE_TYPES,
} from "~/services/accountSiteDefinitions/identifiers"
import { DAYA_ENDPOINTS } from "~/services/apiService/daya/constants"
import { parseDayaIdentity } from "~/services/apiService/daya/identity"
import { fetchSameOriginSession } from "~/services/apiTransport/browserSessionRequest"

import type { ContentSessionExtractor } from "../contracts"
import { matchesContentSessionOrigin } from "./origin"

export const dayaContentSessionExtractor: ContentSessionExtractor = {
  id: SITE_TYPES.DAYA,
  canExtract: ({ siteTypeHint, url }) =>
    siteTypeHint === SITE_TYPES.DAYA &&
    matchesContentSessionOrigin(url, DAYA_WEB_ORIGIN),
  async extract() {
    try {
      const response = await fetchSameOriginSession(
        DAYA_WEB_ORIGIN,
        DAYA_ENDPOINTS.Identity,
      )
      if (!response.ok) return null
      const user = parseDayaIdentity(await response.json())
      return {
        userId: String(user.id),
        user: { id: String(user.id), username: user.username },
        siteTypeHint: SITE_TYPES.DAYA,
      }
    } catch {
      return null
    }
  },
}

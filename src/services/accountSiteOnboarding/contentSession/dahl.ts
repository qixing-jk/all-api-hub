import { SITE_TYPES } from "~/constants/siteType"
import { DAHL_WEB_ORIGIN } from "~/services/accountSiteDefinitions/identifiers"
import { DAHL_ACCOUNT_ENDPOINT } from "~/services/apiService/dahl/constants"
import { parseDahlIdentity } from "~/services/apiService/dahl/identity"
import { fetchSameOriginSession } from "~/services/apiTransport/browserSessionRequest"

import type { ContentSessionExtractor } from "../contracts"
import { matchesContentSessionOrigin } from "./origin"

export const dahlContentSessionExtractor: ContentSessionExtractor = {
  id: SITE_TYPES.DAHL,
  canExtract: ({ siteTypeHint, url }) =>
    siteTypeHint === SITE_TYPES.DAHL &&
    matchesContentSessionOrigin(url, DAHL_WEB_ORIGIN),
  async extract() {
    try {
      const response = await fetchSameOriginSession(
        DAHL_WEB_ORIGIN,
        DAHL_ACCOUNT_ENDPOINT,
      )
      if (!response.ok) return null
      const user = parseDahlIdentity(await response.json())
      return user
        ? {
            userId: user.id,
            user: { id: user.id, username: user.username },
            siteTypeHint: SITE_TYPES.DAHL,
          }
        : null
    } catch {
      return null
    }
  },
}

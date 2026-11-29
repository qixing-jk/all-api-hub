import {
  FOXCODE_WEB_ORIGIN,
  SITE_TYPES,
} from "~/services/accountSiteDefinitions/identifiers"
import { FOXCODE_ENDPOINTS } from "~/services/apiService/foxcode/constants"
import { parseFoxCodeIdentity } from "~/services/apiService/foxcode/identity"
import { fetchSameOriginSession } from "~/services/apiTransport/browserSessionRequest"

import type { ContentSessionExtractor } from "../contracts"
import { matchesContentSessionOrigin } from "./origin"

export const foxCodeContentSessionExtractor: ContentSessionExtractor = {
  id: SITE_TYPES.FOXCODE,
  canExtract: ({ siteTypeHint, url }) =>
    siteTypeHint === SITE_TYPES.FOXCODE &&
    matchesContentSessionOrigin(url, FOXCODE_WEB_ORIGIN),
  async extract() {
    try {
      const response = await fetchSameOriginSession(
        FOXCODE_WEB_ORIGIN,
        FOXCODE_ENDPOINTS.Identity,
      )
      if (!response.ok) return null
      const user = parseFoxCodeIdentity(await response.json())
      return user
        ? {
            userId: user.id,
            user: { id: user.id, username: user.username },
            siteTypeHint: SITE_TYPES.FOXCODE,
          }
        : null
    } catch {
      return null
    }
  },
}

import {
  SITE_TYPES,
  WEIWAN_HOSTNAMES,
} from "~/services/accountSiteDefinitions/identifiers"
import { WEIWAN_ENDPOINTS } from "~/services/apiService/weiwan/constants"
import { parseWeiwanSession } from "~/services/apiService/weiwan/parsers"
import { fetchSameOriginSession } from "~/services/apiTransport/browserSessionRequest"

import type { ContentSessionExtractor } from "../contracts"

export const weiwanContentSessionExtractor: ContentSessionExtractor = {
  id: SITE_TYPES.WEIWAN,
  canExtract: ({ siteTypeHint, url }) => {
    if (siteTypeHint !== SITE_TYPES.WEIWAN) return false
    if (!url) return false
    try {
      return WEIWAN_HOSTNAMES.includes(new URL(url).hostname as never)
    } catch {
      return false
    }
  },
  async extract(context) {
    try {
      if (!context.url) return null
      const pageUrl = context.url
      const origin = new URL(pageUrl).origin
      if (!WEIWAN_HOSTNAMES.includes(new URL(pageUrl).hostname as never))
        return null
      const response = await fetchSameOriginSession(
        origin,
        WEIWAN_ENDPOINTS.Session,
      )
      if (!response.ok) return null
      const user = parseWeiwanSession(await response.json())
      return user
        ? {
            userId: user.id,
            user: { id: user.id, username: user.username },
            siteTypeHint: SITE_TYPES.WEIWAN,
          }
        : null
    } catch {
      return null
    }
  },
}

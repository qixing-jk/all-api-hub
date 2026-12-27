import { parseConsoleCookieUrl } from "~/services/accountSiteDefinitions/cookieSessions"
import { SITE_TYPES } from "~/services/accountSiteDefinitions/identifiers"
import { XIAOEN_ENDPOINTS } from "~/services/apiService/xiaoen/constants"
import { parseXiaoenIdentity } from "~/services/apiService/xiaoen/identity"
import { fetchSameOriginSession } from "~/services/apiTransport/browserSessionRequest"

import type { ContentSessionExtractor } from "../contracts"

export const xiaoenContentSessionExtractor: ContentSessionExtractor = {
  id: SITE_TYPES.XIAOEN,
  canExtract: ({ siteTypeHint, url }) =>
    siteTypeHint === SITE_TYPES.XIAOEN && !!parseConsoleCookieUrl(url),
  async extract({ url }) {
    const origin = parseConsoleCookieUrl(url)?.origin
    if (!origin) return null
    try {
      const response = await fetchSameOriginSession(
        origin,
        XIAOEN_ENDPOINTS.Identity,
        { redirect: "error" },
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

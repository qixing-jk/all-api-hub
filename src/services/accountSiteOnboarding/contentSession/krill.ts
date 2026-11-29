import {
  KRILL_HOSTNAMES,
  KRILL_WEB_ORIGIN,
  SITE_TYPES,
} from "~/services/accountSiteDefinitions/identifiers"
import { KRILL_ENDPOINTS } from "~/services/apiService/krill/constants"
import { parseKrillIdentity } from "~/services/apiService/krill/identity"
import { fetchSameOriginSession } from "~/services/apiTransport/browserSessionRequest"

import type { ContentSessionExtractor } from "../contracts"

export const krillContentSessionExtractor: ContentSessionExtractor = {
  id: SITE_TYPES.KRILL,
  canExtract({ siteTypeHint, url }) {
    if (siteTypeHint !== SITE_TYPES.KRILL || !url) return false
    try {
      const parsed = new URL(url)
      return (
        parsed.protocol === "https:" &&
        parsed.port === "" &&
        KRILL_HOSTNAMES.some((hostname) => hostname === parsed.hostname)
      )
    } catch {
      return false
    }
  },
  async extract() {
    try {
      const response = await fetchSameOriginSession(
        KRILL_WEB_ORIGIN,
        KRILL_ENDPOINTS.Identity,
      )
      if (!response.ok) return null
      const user = parseKrillIdentity(await response.json())
      return user
        ? {
            userId: String(user.id),
            user: { id: String(user.id), username: user.email },
            siteTypeHint: SITE_TYPES.KRILL,
          }
        : null
    } catch {
      return null
    }
  },
}

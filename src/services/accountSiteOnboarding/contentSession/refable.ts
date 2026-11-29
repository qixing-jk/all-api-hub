import { SITE_TYPES } from "~/constants/siteType"
import { REFABLE_WEB_ORIGIN } from "~/services/accountSiteDefinitions/identifiers"
import { readRefablePageAccessToken } from "~/services/apiAdapters/refable/browserIdentity"
import { REFABLE_ENDPOINTS } from "~/services/apiService/refable/constants"
import { parseRefableIdentity } from "~/services/apiService/refable/identity"

import type { ContentSessionExtractor } from "../contracts"

/**
 * Verify the console's existing bearer without rotating its cookie. A missing
 * or expired bearer lets account detection use its API bootstrap fallback,
 * which coordinates refresh with other extension operations.
 */
export const refableContentSessionExtractor: ContentSessionExtractor = {
  id: SITE_TYPES.REFABLE,
  canExtract(context) {
    if (context.siteTypeHint !== SITE_TYPES.REFABLE || !context.url)
      return false
    try {
      return new URL(context.url).origin === REFABLE_WEB_ORIGIN
    } catch {
      return false
    }
  },
  async extract() {
    const accessToken = readRefablePageAccessToken()
    if (!accessToken) return null
    try {
      const response = await fetch(REFABLE_ENDPOINTS.AuthMe, {
        credentials: "include",
        cache: "no-store",
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      if (!response.ok) return null
      const identity = parseRefableIdentity(await response.json())
      return {
        userId: String(identity.id),
        user: { id: String(identity.id), username: identity.username },
        siteTypeHint: SITE_TYPES.REFABLE,
      }
    } catch {
      return null
    }
  },
}

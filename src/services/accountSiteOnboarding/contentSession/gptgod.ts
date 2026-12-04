import {
  GPTGOD_HOSTNAMES,
  GPTGOD_WEB_ORIGIN,
  SITE_TYPES,
} from "~/services/accountSiteDefinitions/identifiers"
import { GPTGOD_ENDPOINTS } from "~/services/apiService/gptgod/constants"
import { parseGptGodIdentity } from "~/services/apiService/gptgod/identity"

import type { ContentSessionExtractor } from "../contracts"

/**
 * GPT-GOD's console session is the HttpOnly `EGG_SESS` cookie pair, which the
 * page cannot read. Reading it back through the console's own identity route is
 * the only same-origin way to prove the browser is signed in.
 */
export const gptGodContentSessionExtractor: ContentSessionExtractor = {
  id: "gptgod",
  canExtract({ siteTypeHint, url }) {
    if (siteTypeHint !== SITE_TYPES.GPTGOD || !url) return false
    try {
      const parsed = new URL(url)
      return (
        parsed.origin === GPTGOD_WEB_ORIGIN &&
        GPTGOD_HOSTNAMES.includes(
          parsed.hostname as (typeof GPTGOD_HOSTNAMES)[number],
        )
      )
    } catch {
      return false
    }
  },
  async extract() {
    try {
      const response = await fetch(
        `${GPTGOD_WEB_ORIGIN}${GPTGOD_ENDPOINTS.Info}?lite=1`,
        { credentials: "include", cache: "no-store" },
      )
      if (!response.ok) return null
      const user = parseGptGodIdentity(await response.json())
      return user
        ? {
            userId: user.id,
            user: { id: user.id, username: user.username },
            siteTypeHint: SITE_TYPES.GPTGOD,
          }
        : null
    } catch {
      return null
    }
  },
}

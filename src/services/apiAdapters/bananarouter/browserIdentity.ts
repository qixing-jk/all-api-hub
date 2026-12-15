import { SITE_TYPES } from "~/constants/siteType"
import { BANANAROUTER_WEB_ORIGIN } from "~/services/accountSiteDefinitions/identifiers"
import type { AccountBrowserIdentityCapability } from "~/services/apiAdapters/contracts/accountBrowserIdentity"
import {
  BANANAROUTER_ACCESS_TOKEN_COOKIE,
  BANANAROUTER_ENDPOINTS,
} from "~/services/apiService/bananarouter/constants"
import { isRecord } from "~/utils/core/object"

/** Reads one JS-visible cookie value the console wrote. */
function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null
  const prefix = `${name}=`
  for (const entry of document.cookie.split("; ")) {
    if (entry.startsWith(prefix))
      return decodeURIComponent(entry.slice(prefix.length))
  }
  return null
}

/**
 * BananaRouter stores its 30-day JWT in the JS-readable `nbp_access_token`
 * cookie but every `/api/*` route requires it as a Bearer header, so the
 * cookie's own value is the account credential. The cookie cannot invalidate a
 * document-cookie-based cache, so identity is rechecked after settlement.
 */
export const bananaRouterBrowserIdentity: AccountBrowserIdentityCapability = {
  canObserve: ({ siteType, origin }) =>
    siteType === SITE_TYPES.BANANAROUTER && origin === BANANAROUTER_WEB_ORIGIN,
  observe: ({ origin }) => {
    const token = readCookie(BANANAROUTER_ACCESS_TOKEN_COOKIE)?.trim()
    if (!token) return null
    return {
      sessionKey: token,
      cacheResult: false,
      async verify(read) {
        try {
          const body = await read({
            url: `${origin}${BANANAROUTER_ENDPOINTS.Profile}`,
            headers: { Authorization: `Bearer ${token}` },
          })
          return isRecord(body) &&
            typeof body.id === "number" &&
            Number.isSafeInteger(body.id) &&
            body.id > 0
            ? body.id
            : null
        } catch {
          return null
        }
      },
    }
  },
}

import { SITE_TYPES } from "~/services/accountSiteDefinitions/identifiers"
import type { AccountBrowserIdentityCapability } from "~/services/apiAdapters/contracts/accountBrowserIdentity"
import {
  TEAMO_ROUTER_ENDPOINTS,
  TEAMO_ROUTER_TOKEN_STORAGE_KEY,
} from "~/services/apiService/teamorouter/constants"
import { isRecord } from "~/utils/core/object"

/**
 * The signed-in console keeps a 30-day Bearer session in localStorage. The
 * passive identity check verifies it against `/api/user/me` and returns only the
 * account id, so a saved API-key account can be correlated with the browser
 * session without ever returning the session credential.
 */
export const teamRouterBrowserIdentity: AccountBrowserIdentityCapability = {
  canObserve: ({ siteType }) => siteType === SITE_TYPES.TEAMO_ROUTER,
  observe() {
    const token = localStorage.getItem(TEAMO_ROUTER_TOKEN_STORAGE_KEY)?.trim()
    if (!token) return null
    return {
      sessionKey: token,
      cacheResult: false,
      async verify(read) {
        try {
          const body = await read({
            url: `${location.origin}${TEAMO_ROUTER_ENDPOINTS.Identity}`,
            headers: { Authorization: `Bearer ${token}` },
          })
          if (!isRecord(body)) return null
          const userId = body.user_id
          return typeof userId === "string" && userId.trim()
            ? userId.trim()
            : null
        } catch {
          return null
        }
      },
    }
  },
}

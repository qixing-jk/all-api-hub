import { SITE_TYPES } from "~/constants/siteType"
import { readIdentityCookie } from "~/services/accountBrowserSession/localIdentityState"
import { BANANAROUTER_WEB_ORIGIN } from "~/services/accountSiteDefinitions/identifiers"
import type { AccountBrowserIdentityCapability } from "~/services/apiAdapters/contracts/accountBrowserIdentity"
import {
  BANANAROUTER_ACCESS_TOKEN_COOKIE,
  BANANAROUTER_ENDPOINTS,
} from "~/services/apiService/bananarouter/constants"
import { isRecord } from "~/utils/core/object"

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
    const token = readIdentityCookie(BANANAROUTER_ACCESS_TOKEN_COOKIE)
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

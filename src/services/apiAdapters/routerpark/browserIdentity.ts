import { SITE_TYPES } from "~/constants/siteType"
import { readIdentityCookieState } from "~/services/accountBrowserSession/localIdentityState"
import { ROUTERPARK_WEB_ORIGIN } from "~/services/accountSiteDefinitions/identifiers"
import type { AccountBrowserIdentityCapability } from "~/services/apiAdapters/contracts/accountBrowserIdentity"
import { ROUTERPARK_ENDPOINTS } from "~/services/apiService/routerpark/constants"
import { parseRouterParkIdentity } from "~/services/apiService/routerpark/identityPayload"

export const routerParkBrowserIdentity: AccountBrowserIdentityCapability = {
  canObserve: ({ siteType, origin }) =>
    siteType === SITE_TYPES.ROUTERPARK && origin === ROUTERPARK_WEB_ORIGIN,
  observe: ({ origin }) => ({
    sessionKey: readIdentityCookieState(),
    // The NextAuth session Cookie is HttpOnly, so `document.cookie` cannot
    // invalidate the cache; every verification re-reads the live session.
    cacheResult: false,
    async verify(read) {
      const user = parseRouterParkIdentity(
        await read({ url: `${origin}${ROUTERPARK_ENDPOINTS.Identity}` }),
      )
      return user?.id ?? null
    },
  }),
}

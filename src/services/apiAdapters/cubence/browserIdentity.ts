import { SITE_TYPES } from "~/constants/siteType"
import { readIdentityCookieState } from "~/services/accountBrowserSession/localIdentityState"
import { CUBENCE_WEB_ORIGIN } from "~/services/accountSiteDefinitions/identifiers"
import type { AccountBrowserIdentityCapability } from "~/services/apiAdapters/contracts/accountBrowserIdentity"
import {
  CUBENCE_ME_ENDPOINT,
  parseActiveCubenceUser,
} from "~/services/apiService/cubence/userPayload"

export const cubenceBrowserIdentity: AccountBrowserIdentityCapability = {
  canObserve: ({ siteType, origin }) =>
    siteType === SITE_TYPES.CUBENCE && origin === CUBENCE_WEB_ORIGIN,
  observe: ({ origin }) => ({
    sessionKey: readIdentityCookieState(),
    // The HttpOnly token cannot invalidate document.cookie-based identity caches.
    cacheResult: false,
    async verify(read) {
      const body = await read({ url: `${origin}${CUBENCE_ME_ENDPOINT}` })
      return parseActiveCubenceUser(body)?.id ?? null
    },
  }),
}

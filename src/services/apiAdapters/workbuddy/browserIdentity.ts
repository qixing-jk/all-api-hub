import { SITE_TYPES } from "~/constants/siteType"
import { readIdentityCookieState } from "~/services/accountBrowserSession/localIdentityState"
import { WORKBUDDY_WEB_ORIGIN } from "~/services/accountSiteDefinitions/identifiers"
import type { AccountBrowserIdentityCapability } from "~/services/apiAdapters/contracts/accountBrowserIdentity"
import { WORKBUDDY_ENDPOINTS } from "~/services/apiService/workbuddy/constants"
import { parseWorkBuddyIdentity } from "~/services/apiService/workbuddy/identity"

export const workBuddyBrowserIdentity: AccountBrowserIdentityCapability = {
  canObserve: ({ siteType, origin }) =>
    siteType === SITE_TYPES.WORKBUDDY && origin === WORKBUDDY_WEB_ORIGIN,
  observe: ({ origin }) => ({
    sessionKey: readIdentityCookieState(),
    cacheResult: false,
    async verify(read) {
      return (
        parseWorkBuddyIdentity(
          await read({ url: origin + WORKBUDDY_ENDPOINTS.Identity }),
        )?.id ?? null
      )
    },
  }),
}

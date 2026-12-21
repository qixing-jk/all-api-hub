import { SITE_TYPES } from "~/constants/siteType"
import { readIdentityCookieState } from "~/services/accountBrowserSession/localIdentityState"
import { NOFXONE_WEB_ORIGIN } from "~/services/accountSiteDefinitions/identifiers"
import type { AccountBrowserIdentityCapability } from "~/services/apiAdapters/contracts/accountBrowserIdentity"
import {
  NOFXONE_ENDPOINTS,
  parseNofxoneIdentity,
} from "~/services/apiService/nofxone"

export const nofxoneBrowserIdentity: AccountBrowserIdentityCapability = {
  canObserve: ({ siteType, origin }) =>
    siteType === SITE_TYPES.NOFXONE && origin === NOFXONE_WEB_ORIGIN,
  observe: ({ origin }) => ({
    sessionKey: readIdentityCookieState(),
    cacheResult: false,
    async verify(read) {
      return (
        parseNofxoneIdentity(
          await read({ url: `${origin}${NOFXONE_ENDPOINTS.Identity}` }),
        )?.id ?? null
      )
    },
  }),
}

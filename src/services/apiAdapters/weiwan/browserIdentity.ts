import { readIdentityCookieState } from "~/services/accountBrowserSession/localIdentityState"
import {
  SITE_TYPES,
  WEIWAN_HOSTNAMES,
} from "~/services/accountSiteDefinitions/identifiers"
import type { AccountBrowserIdentityCapability } from "~/services/apiAdapters/contracts/accountBrowserIdentity"
import { WEIWAN_ENDPOINTS } from "~/services/apiService/weiwan/constants"
import { parseWeiwanSession } from "~/services/apiService/weiwan/parsers"

export const weiwanBrowserIdentity: AccountBrowserIdentityCapability = {
  canObserve: ({ siteType, origin }) =>
    siteType === SITE_TYPES.WEIWAN &&
    WEIWAN_HOSTNAMES.includes(new URL(origin).hostname as never),
  observe: ({ origin }) => ({
    sessionKey: readIdentityCookieState(),
    cacheResult: false,
    async verify(read) {
      return (
        parseWeiwanSession(
          await read({ url: `${origin}${WEIWAN_ENDPOINTS.Session}` }),
        )?.id ?? null
      )
    },
  }),
}

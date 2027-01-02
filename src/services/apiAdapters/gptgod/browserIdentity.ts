import { readIdentityCookieState } from "~/services/accountBrowserSession/localIdentityState"
import {
  getGptGodConsoleOrigin,
  SITE_TYPES,
} from "~/services/accountSiteDefinitions/identifiers"
import type { AccountBrowserIdentityCapability } from "~/services/apiAdapters/contracts/accountBrowserIdentity"
import { GPTGOD_ENDPOINTS } from "~/services/apiService/gptgod/constants"
import { parseGptGodIdentity } from "~/services/apiService/gptgod/identity"

export const gptGodBrowserIdentity: AccountBrowserIdentityCapability = {
  canObserve: ({ siteType, origin }) =>
    siteType === SITE_TYPES.GPTGOD && getGptGodConsoleOrigin(origin) === origin,
  observe: ({ origin }) => ({
    sessionKey: readIdentityCookieState(),
    cacheResult: false,
    async verify(read) {
      return (
        parseGptGodIdentity(
          await read({ url: `${origin}${GPTGOD_ENDPOINTS.Info}?lite=1` }),
        )?.id ?? null
      )
    },
  }),
}

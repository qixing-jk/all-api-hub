import { SITE_TYPES } from "~/constants/siteType"
import {
  readIdentityCookieState,
  readIdentityStorageRecord,
} from "~/services/accountBrowserSession/localIdentityState"
import { REFABLE_WEB_ORIGIN } from "~/services/accountSiteDefinitions/identifiers"
import type { AccountBrowserIdentityCapability } from "~/services/apiAdapters/contracts/accountBrowserIdentity"
import {
  REFABLE_AUTH_STORAGE_KEY,
  REFABLE_ENDPOINTS,
} from "~/services/apiService/refable/constants"
import { parseRefableIdentity } from "~/services/apiService/refable/identity"

/**
 * The console session is HttpOnly, so page state cannot invalidate the check.
 * The page does expose the current short-lived access token in
 * `refable-auth`, which this passive check reuses: it must never rotate the
 * single-use refresh cookie the website itself depends on.
 */
export function readRefablePageAccessToken(): string | null {
  const token = readIdentityStorageRecord(REFABLE_AUTH_STORAGE_KEY)?.accessToken
  return typeof token === "string" ? token.trim() || null : null
}

export const refableBrowserIdentity: AccountBrowserIdentityCapability = {
  canObserve: ({ siteType, origin }) =>
    siteType === SITE_TYPES.REFABLE && origin === REFABLE_WEB_ORIGIN,
  observe: ({ origin }) => {
    const accessToken = readRefablePageAccessToken()
    if (!accessToken) return null
    return {
      sessionKey: `${readIdentityCookieState()}::${accessToken}`,
      async verify(read) {
        try {
          const body = await read({
            url: `${origin}${REFABLE_ENDPOINTS.AuthMe}`,
            headers: { Authorization: `Bearer ${accessToken}` },
          })
          return String(parseRefableIdentity(body).id)
        } catch {
          return null
        }
      },
    }
  },
}

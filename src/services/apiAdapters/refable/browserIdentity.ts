import { SITE_TYPES } from "~/constants/siteType"
import { readIdentityCookieState } from "~/services/accountBrowserSession/localIdentityState"
import { REFABLE_WEB_ORIGIN } from "~/services/accountSiteDefinitions/identifiers"
import type { AccountBrowserIdentityCapability } from "~/services/apiAdapters/contracts/accountBrowserIdentity"
import {
  REFABLE_AUTH_STORAGE_KEY,
  REFABLE_ENDPOINTS,
} from "~/services/apiService/refable/constants"
import { parseRefableIdentity } from "~/services/apiService/refable/identity"
import { isRecord } from "~/utils/core/object"

/**
 * The console session is HttpOnly, so page state cannot invalidate the check.
 * The page does expose the current short-lived access token in
 * `refable-auth`, which this passive check reuses: it must never rotate the
 * single-use refresh cookie the website itself depends on.
 */
const readPageAccessToken = (): string | null => {
  try {
    const raw = localStorage.getItem(REFABLE_AUTH_STORAGE_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed)) return null
    const token = parsed.accessToken
    return typeof token === "string" && token.trim() ? token.trim() : null
  } catch {
    return null
  }
}

export const refableBrowserIdentity: AccountBrowserIdentityCapability = {
  canObserve: ({ siteType, origin }) =>
    siteType === SITE_TYPES.REFABLE && origin === REFABLE_WEB_ORIGIN,
  observe: ({ origin }) => {
    const accessToken = readPageAccessToken()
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

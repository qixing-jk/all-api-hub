import { SITE_TYPES } from "~/services/accountSiteDefinitions/identifiers"
import type { AccountBrowserIdentityCapability } from "~/services/apiAdapters/contracts/accountBrowserIdentity"
import {
  MIDCODE_ENDPOINTS,
  MIDCODE_TOKEN_STORAGE_KEY,
} from "~/services/apiService/midcode/constants"
import { parseMidcodeProfile } from "~/services/apiService/midcode/identity"

/**
 * The console keeps its Bearer JWT in localStorage (`token`); the passive
 * identity check verifies it against `/api/user/profile` without persisting or
 * logging the token.
 */
export const midcodeBrowserIdentity: AccountBrowserIdentityCapability = {
  canObserve: ({ siteType }) => siteType === SITE_TYPES.MIDCODE,
  observe() {
    const token = localStorage.getItem(MIDCODE_TOKEN_STORAGE_KEY)?.trim()
    if (!token) return null
    return {
      sessionKey: token,
      cacheResult: false,
      async verify(read) {
        try {
          const body = await read({
            url: `${location.origin}${MIDCODE_ENDPOINTS.Profile}`,
            headers: { Authorization: `Bearer ${token}` },
          })
          return String(parseMidcodeProfile(body).id)
        } catch {
          return null
        }
      },
    }
  },
}

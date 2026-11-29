import {
  isCanonicalMidcodeUrl,
  SITE_TYPES,
} from "~/services/accountSiteDefinitions/identifiers"
import {
  MIDCODE_ENDPOINTS,
  MIDCODE_TOKEN_STORAGE_KEY,
} from "~/services/apiService/midcode/constants"
import { parseMidcodeProfile } from "~/services/apiService/midcode/identity"

import type { ContentSessionExtractor } from "../contracts"

/**
 * MidCode keeps its console JWT in localStorage (`token`) after the site login,
 * and that JWT authenticates the same `/api/user/*` routes an inference API key
 * does. The stored value is not a signature of the protocol by itself, so
 * extraction verifies the live identity through `/api/user/profile` first.
 *
 * The JWT is short-lived (the deployment's `jwt_expire_hours`, observed ≈ 26 h,
 * with no refresh route), so onboarding treats it as the session half of the
 * credential bundle; the durable half is an inference API key.
 */
export const midcodeContentSessionExtractor: ContentSessionExtractor = {
  id: SITE_TYPES.MIDCODE,
  canExtract: (context) =>
    context.siteTypeHint === SITE_TYPES.MIDCODE &&
    isCanonicalMidcodeUrl(context.url ?? "") &&
    Boolean(localStorage.getItem(MIDCODE_TOKEN_STORAGE_KEY)?.trim()),
  async extract() {
    const token = localStorage.getItem(MIDCODE_TOKEN_STORAGE_KEY)?.trim()
    if (!token) return null
    let body: unknown
    try {
      const response = await fetch(
        new URL(MIDCODE_ENDPOINTS.Profile, location.origin),
        {
          method: "GET",
          cache: "no-store",
          credentials: "omit",
          headers: { Authorization: `Bearer ${token}` },
        },
      )
      if (response.status >= 500 || response.status === 429)
        throw new Error("MidCode session probe unavailable")
      if (!response.ok) return null
      body = await response.json()
    } catch {
      // A transport/body failure does not establish that another protocol owns
      // the page, and must not be hidden by a cached generic user fallback.
      throw new Error("MidCode session probe request failed")
    }
    let identity
    try {
      identity = parseMidcodeProfile(body)
    } catch {
      return null
    }
    // A website account switch may have replaced the storage key mid-flight;
    // only extract the identity the verified token still belongs to.
    if (localStorage.getItem(MIDCODE_TOKEN_STORAGE_KEY)?.trim() !== token)
      return null
    return {
      userId: String(identity.id),
      user: { id: String(identity.id), username: identity.username },
      accessToken: token,
      siteTypeHint: SITE_TYPES.MIDCODE,
    }
  },
}

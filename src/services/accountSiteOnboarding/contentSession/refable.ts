import { SITE_TYPES } from "~/constants/siteType"
import { REFABLE_WEB_ORIGIN } from "~/services/accountSiteDefinitions/identifiers"
import {
  REFABLE_ENDPOINTS,
  REFABLE_RESPONSE_CODES,
} from "~/services/apiService/refable/constants"
import { parseRefableIdentity } from "~/services/apiService/refable/identity"
import { isRefableReusedRefresh } from "~/services/apiService/refable/responseError"
import { isRecord } from "~/utils/core/object"

import type { ContentSessionExtractor } from "../contracts"

const refreshConsoleSession = () =>
  fetch(REFABLE_ENDPOINTS.AuthRefresh, {
    method: "POST",
    credentials: "include",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  })

/**
 * Detection verifies the ambient console session. The console requires an
 * access bearer on `/api/auth/me` and keeps only the single-use refresh token
 * in the HttpOnly `tg_refable_refresh` cookie, so detection first mints one
 * short-lived access token through `/api/auth/refresh`. Posting an empty body
 * with credentials lets the browser store the rotated cookie, keeping the
 * website's own session valid. Nothing here is persisted: the saved account is
 * a Cookie-session account and later operations mint their own tokens.
 */
export const refableContentSessionExtractor: ContentSessionExtractor = {
  id: SITE_TYPES.REFABLE,
  canExtract(context) {
    if (context.siteTypeHint !== SITE_TYPES.REFABLE || !context.url)
      return false
    try {
      return new URL(context.url).origin === REFABLE_WEB_ORIGIN
    } catch {
      return false
    }
  },
  async extract() {
    try {
      let refresh = await refreshConsoleSession()
      if (refresh.status === 401) {
        const rejection: unknown = await refresh.json()
        if (
          isRecord(rejection) &&
          rejection.code === REFABLE_RESPONSE_CODES.Failure &&
          isRefableReusedRefresh(refresh.status, rejection.message)
        )
          refresh = await refreshConsoleSession()
      }
      if (!refresh.ok) return null
      const refreshed: unknown = await refresh.json()
      if (
        !isRecord(refreshed) ||
        refreshed.code !== REFABLE_RESPONSE_CODES.Success
      )
        return null
      const data = refreshed.data
      const accessToken =
        isRecord(data) && typeof data.access_token === "string"
          ? data.access_token.trim()
          : ""
      if (!accessToken) return null

      const response = await fetch(REFABLE_ENDPOINTS.AuthMe, {
        credentials: "include",
        cache: "no-store",
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      if (!response.ok) return null
      const identity = parseRefableIdentity(await response.json())
      return {
        userId: String(identity.id),
        user: { id: String(identity.id), username: identity.username },
        siteTypeHint: SITE_TYPES.REFABLE,
      }
    } catch {
      return null
    }
  },
}

import { SITE_TYPES } from "~/constants/siteType"
import { SHAREDCHAT_GETME_ENDPOINT } from "~/services/apiService/sharedchat/constants"
import { fetchSameOriginSession } from "~/services/apiTransport/browserSessionRequest"
import { isRecord } from "~/utils/core/object"

import type { ContentSessionExtractor } from "../contracts"

const getString = (value: unknown): string =>
  typeof value === "string" ? value.trim() : ""

/**
 * Reads SharedChat's logged-in web session from the page origin.
 */
export const sharedChatContentSessionExtractor: ContentSessionExtractor = {
  id: SITE_TYPES.SHAREDCHAT,
  canExtract: (context) => context.siteTypeHint === SITE_TYPES.SHAREDCHAT,
  async extract() {
    let body: unknown

    try {
      const response = await fetchSameOriginSession(
        location.origin,
        SHAREDCHAT_GETME_ENDPOINT,
      )
      if (!response.ok) return null

      body = await response.json()
    } catch {
      return null
    }

    if (!isRecord(body) || body.code !== 1 || !isRecord(body.data)) {
      return null
    }

    const userId = getString(body.data.id)
    if (!userId) return null

    const accessToken = getString(body.data.userToken)

    return {
      userId,
      user: body.data,
      ...(accessToken ? { accessToken } : {}),
      siteTypeHint: SITE_TYPES.SHAREDCHAT,
    }
  },
}

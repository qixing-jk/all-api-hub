import { SITE_TYPES } from "~/constants/siteType"
import { FREEMODEL_WEB_ORIGIN } from "~/services/accountSiteDefinitions/identifiers"
import { FREEMODEL_ME_ENDPOINT } from "~/services/apiService/freemodel/constants"
import { fetchSameOriginSession } from "~/services/apiTransport/browserSessionRequest"
import { isRecord } from "~/utils/core/object"

import type { ContentSessionExtractor } from "../contracts"
import { matchesContentSessionOrigin } from "./origin"

/** Read the authenticated endpoint; bm_user is only a stale UI cache. */
export const freeModelContentSessionExtractor: ContentSessionExtractor = {
  id: SITE_TYPES.FREEMODEL,
  canExtract: ({ siteTypeHint, url }) =>
    siteTypeHint === SITE_TYPES.FREEMODEL &&
    matchesContentSessionOrigin(url, FREEMODEL_WEB_ORIGIN),
  async extract() {
    try {
      const response = await fetchSameOriginSession(
        FREEMODEL_WEB_ORIGIN,
        FREEMODEL_ME_ENDPOINT,
      )
      if (!response.ok) return null
      const body: unknown = await response.json()
      if (
        !isRecord(body) ||
        !isRecord(body.user) ||
        typeof body.user.id !== "number" ||
        !Number.isSafeInteger(body.user.id) ||
        body.user.id <= 0
      )
        return null
      return {
        userId: body.user.id,
        user: body.user,
        siteTypeHint: SITE_TYPES.FREEMODEL,
      }
    } catch {
      return null
    }
  },
}

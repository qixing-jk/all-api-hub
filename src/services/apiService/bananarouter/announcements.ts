import { BANANAROUTER_ENDPOINTS } from "~/services/apiService/bananarouter/constants"
import {
  fetchBananaRouterData,
  invalidBananaRouterResponse,
} from "~/services/apiService/bananarouter/transport"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import type { SiteAnnouncement } from "~/types/siteAnnouncements"
import { isRecord } from "~/utils/core/object"

import { fetchBananaRouterIdentity } from "./identity"

/**
 * Reads the account-scoped announcement feed. The console renders the same
 * rows from `/api/user/announcements`; rows without a title are not shown,
 * matching the console's own feed.
 */
export async function fetchBananaRouterAnnouncements(
  request: ApiServiceRequest,
): Promise<SiteAnnouncement[]> {
  const endpoint = BANANAROUTER_ENDPOINTS.UserAnnouncements
  await fetchBananaRouterIdentity(request)
  const body = await fetchBananaRouterData(
    request,
    `${endpoint}?page=1&pageSize=50`,
  )
  if (!isRecord(body) || !Array.isArray(body.items))
    return invalidBananaRouterResponse(endpoint)
  const items: SiteAnnouncement[] = []
  for (const value of body.items) {
    if (!isRecord(value) || typeof value.id !== "number") continue
    if (typeof value.title !== "string" || !value.title.trim()) continue
    // The console prefers rendered HTML and falls back to plain text; the
    // extension's announcement view takes plain text only.
    const content =
      (typeof value.contentRaw === "string" && value.contentRaw) ||
      (typeof value.summary === "string" && value.summary) ||
      ""
    items.push({
      id: String(value.id),
      title: value.title.trim(),
      content,
      createdAt:
        typeof value.publishedAt === "string"
          ? new Date(value.publishedAt).getTime() || undefined
          : typeof value.createdAt === "string"
            ? new Date(value.createdAt).getTime() || undefined
            : undefined,
      // `effectiveStatus` only says whether the announcement is active or
      // scheduled. The deployment publishes no per-account read state, so the
      // flag stays absent and the extension tracks reads locally.
    })
  }
  return items
}

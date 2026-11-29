import type { ApiServiceRequest } from "~/services/apiTransport/type"
import type { SiteAnnouncement } from "~/types/siteAnnouncements"
import { isRecord } from "~/utils/core/object"

import { REFABLE_ENDPOINTS } from "./constants"
import { fetchRefableIdentity } from "./identity"
import { withRefableSession } from "./session"
import { fetchRefableData, invalidRefableResponse } from "./transport"

/**
 * Site-wide notices. The console renders a priority badge and acknowledges
 * reads through `/api/notifications/notices/read` from its own page; the
 * extension keeps only the shared announcement facts and its local read state,
 * so it never marks the user's console notices read on their behalf.
 */
export async function fetchRefableAnnouncements(
  request: ApiServiceRequest,
): Promise<SiteAnnouncement[]> {
  return withRefableSession(request, async (scoped) => {
    await fetchRefableIdentity(scoped)
    const endpoint = `${REFABLE_ENDPOINTS.Notices}?page=1&size=20`
    const data = await fetchRefableData(scoped, endpoint)
    if (!isRecord(data) || !Array.isArray(data.list))
      return invalidRefableResponse(endpoint)
    return data.list.flatMap((value): SiteAnnouncement[] => {
      if (
        !isRecord(value) ||
        typeof value.id !== "number" ||
        !Number.isSafeInteger(value.id) ||
        typeof value.title !== "string" ||
        !value.title.trim()
      )
        return []
      const publishedAt =
        typeof value.starts_at === "string" && value.starts_at.trim()
          ? Date.parse(value.starts_at)
          : typeof value.created_at === "string"
            ? Date.parse(value.created_at)
            : NaN
      return [
        {
          id: String(value.id),
          title: value.title.trim(),
          content: typeof value.content === "string" ? value.content : "",
          ...(Number.isFinite(publishedAt) ? { createdAt: publishedAt } : {}),
        },
      ]
    })
  })
}

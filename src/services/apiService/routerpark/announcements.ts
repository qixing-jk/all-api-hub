import type { ApiServiceRequest } from "~/services/apiTransport/type"
import type { SiteAnnouncement } from "~/types/siteAnnouncements"
import { isRecord } from "~/utils/core/object"

import { ROUTERPARK_ENDPOINTS } from "./constants"
import {
  invalidRouterParkResponse,
  readRouterPark,
  routerParkEnvelopeData,
} from "./transport"

/**
 * The forum's official announcement list. `/api/posts?type=announcement` is
 * public and returns Markdown bodies. Parse optional timestamps for the UI.
 * Verified 2026-10-28.
 */
export async function fetchAnnouncements(
  request: ApiServiceRequest,
): Promise<SiteAnnouncement[]> {
  const endpoint = `${ROUTERPARK_ENDPOINTS.Announcements}?type=announcement`
  const data = routerParkEnvelopeData(
    await readRouterPark(request, endpoint),
    endpoint,
  )
  if (!Array.isArray(data)) return invalidRouterParkResponse(endpoint)
  return data.flatMap((value) => {
    if (
      !isRecord(value) ||
      typeof value.id !== "string" ||
      typeof value.name !== "string" ||
      typeof value.content !== "string"
    )
      return []
    const createdAt =
      typeof value.createdAt === "string" ? Date.parse(value.createdAt) : NaN
    return [
      {
        id: value.id,
        title: value.name,
        content: value.content,
        ...(Number.isFinite(createdAt) ? { createdAt } : {}),
      },
    ]
  })
}

import { APIONE_ORIGIN } from "~/services/accountSiteDefinitions/identifiers"
import { ApiError } from "~/services/apiTransport/errors"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import type { SiteAnnouncement } from "~/types/siteAnnouncements"

import { personalRequest } from "./personal"

/** The console supplies a relative query and falls back to its referral code. */
export async function fetchInviteLink({
  request,
}: {
  request: ApiServiceRequest
}) {
  const { summary } = await personalRequest<{
    summary: { link?: string; code?: string }
  }>(request, { path: "/referral" })
  const link =
    summary.link?.trim() ||
    (summary.code && "?ref=" + encodeURIComponent(summary.code))
  if (!link) throw new ApiError("APIONE referral unavailable")
  const url = new URL(link, APIONE_ORIGIN)
  if (url.origin !== APIONE_ORIGIN)
    throw new ApiError("Invalid APIONE referral")
  return url.href
}

/** Map site notices without changing their read state. */
export async function fetchAnnouncements(
  request: ApiServiceRequest,
): Promise<SiteAnnouncement[]> {
  const { items } = await personalRequest<{
    items: {
      id: number
      title: string
      body: string
      startsAt: string
      createdAt: string
    }[]
  }>(request, { path: "/announcements" })
  return items.map((item) => ({
    id: String(item.id),
    title: item.title,
    content: item.body,
    createdAt: Date.parse(item.startsAt || item.createdAt),
  }))
}

import type { ApiServiceRequest } from "~/services/apiTransport/type"
import type { SiteAnnouncement } from "~/types/siteAnnouncements"
import { isRecord } from "~/utils/core/object"

import { TEAMO_ROUTER_ENDPOINTS } from "./constants"
import { parseOptionalTimestamp, pickLocalizedText } from "./parsing"
import { fetchTeamorouterPayload } from "./transport"

/**
 * Locale candidates for the feed's language maps. The feed publishes whole
 * language codes (`en`, `zh`, `ru`, `id`), so a regional tag falls back to its
 * base language and then to any published language.
 */
function announcementLocaleCandidates(locale: string | undefined): string[] {
  const normalized = locale?.trim().toLowerCase().replace(/_/g, "-")
  if (!normalized) return []
  const base = normalized.split("-")[0]!
  return base === normalized ? [normalized] : [normalized, base]
}

/**
 * Reads the site-wide announcement feed.
 *
 * The payload is enveloped (`{code,data}`) and every item carries title/body
 * maps keyed by language. Rows without a readable title are skipped, matching
 * the console's own notice list.
 */
export async function fetchAnnouncementCenterFeed(
  request: ApiServiceRequest,
  locale?: string,
): Promise<SiteAnnouncement[]> {
  const data = await fetchTeamorouterPayload(
    request,
    TEAMO_ROUTER_ENDPOINTS.Announcements,
  )
  const items = isRecord(data) && Array.isArray(data.items) ? data.items : []
  const locales = announcementLocaleCandidates(locale)
  const announcements: SiteAnnouncement[] = []
  for (const value of items) {
    if (!isRecord(value)) continue
    const title = pickLocalizedText(value.title, locales)
    if (!title) continue
    const id =
      typeof value.id === "string" && value.id.trim() ? value.id.trim() : null
    if (!id) continue
    const content = pickLocalizedText(value.body, locales) ?? ""
    const publishedAt = parseOptionalTimestamp(value.publishedAt)
    announcements.push({
      id,
      title,
      content,
      ...(publishedAt !== null ? { createdAt: publishedAt } : {}),
      read: false,
    })
  }
  return announcements
}

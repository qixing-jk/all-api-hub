import type { SiteAnnouncementsCapability } from "~/services/apiAdapters/contracts/siteAnnouncements"
import { fetchMidcodeAnnouncements } from "~/services/apiService/midcode/announcements"

/** The console's standing public notice; it has no per-account read state. */
export const midcodeAnnouncements: SiteAnnouncementsCapability = {
  fetch: async (request) => fetchMidcodeAnnouncements(request),
}

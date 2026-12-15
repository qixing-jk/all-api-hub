import type { SiteAnnouncementsCapability } from "~/services/apiAdapters/contracts/siteAnnouncements"
import { fetchBananaRouterAnnouncements } from "~/services/apiService/bananarouter/announcements"

/** Account-scoped notices; the console keeps its own read state per account. */
export const bananaRouterAnnouncements: SiteAnnouncementsCapability = {
  fetch: async (request) => fetchBananaRouterAnnouncements(request),
}

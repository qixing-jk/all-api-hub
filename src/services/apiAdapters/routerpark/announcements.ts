import type { SiteAnnouncementsCapability } from "~/services/apiAdapters/contracts/siteAnnouncements"
import { fetchAnnouncements } from "~/services/apiService/routerpark/announcements"

export const routerParkAnnouncements: SiteAnnouncementsCapability = {
  fetch: (request) => fetchAnnouncements(request),
}

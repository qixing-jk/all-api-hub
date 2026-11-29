import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import type { SiteAnnouncement } from "~/types/siteAnnouncements"
import { isRecord } from "~/utils/core/object"

import { MIDCODE_ENDPOINTS } from "./constants"
import { fetchMidcodeObject } from "./transport"

/**
 * MidCode publishes a single standing notice (`notice_title` + `notice_content`)
 * in its unauthenticated public settings; the console has no announcement list
 * and no read state to synchronize.
 */
export async function fetchMidcodeAnnouncements(
  request: ApiServiceRequest,
): Promise<SiteAnnouncement[]> {
  const body = await fetchMidcodeObject(
    { ...request, auth: { authType: AuthTypeEnum.None } },
    MIDCODE_ENDPOINTS.PublicSettings,
  )
  const settings = body.settings
  if (!isRecord(settings)) return []
  const content =
    typeof settings.notice_content === "string"
      ? settings.notice_content.trim()
      : ""
  if (!content) return []
  const title =
    typeof settings.notice_title === "string" && settings.notice_title.trim()
      ? settings.notice_title.trim()
      : "notice"
  return [{ id: "notice", title, content }]
}

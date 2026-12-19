import { getSub2ApiBrowserSessionPolicy } from "~/services/accountSiteDefinitions/sub2apiBrowserSessions"
import type { ApiServiceRequest } from "~/services/apiTransport/type"

/** Cookie accounts only use this protocol on a registered deployment. */
export const isSub2ApiCookieBearerRequest = (
  request: ApiServiceRequest,
): boolean =>
  getSub2ApiBrowserSessionPolicy({
    url: request.baseUrl,
    siteType: request.siteType,
    authType: request.auth.authType,
  })?.browserOwnedCookieSession === true

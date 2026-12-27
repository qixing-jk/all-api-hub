import { CONSOLE_COOKIE_SESSIONS } from "~/services/accountSiteDefinitions/cookieSessions"
import { SITE_TYPES } from "~/services/accountSiteDefinitions/identifiers"
import { createCookieOperationSession } from "~/services/apiTransport/cookieOperationSession"
import type { ApiServiceRequest } from "~/services/apiTransport/type"

// Verified console cookie and non-rotating CRUD; retain Firefox's existing transport.
export const cubenceSession = createCookieOperationSession(
  CONSOLE_COOKIE_SESSIONS.cubence,
)
export const getCubenceCookieSession = cubenceSession.getSession
/** Keep the verified Chromium operation binding and the existing Firefox transport. */
export async function withCubenceSession<TRequest extends ApiServiceRequest, T>(
  request: TRequest,
  run: (request: TRequest & ApiServiceRequest) => Promise<T>,
): Promise<T> {
  if (import.meta.env.BROWSER === "firefox") {
    // Page transport bypasses the operation snapshot, but still uses saved headers.
    const cookieHeader = cubenceSession.checkedSavedHeader(request)
    if (!cookieHeader) return run(request)
    return run({
      ...request,
      siteType: SITE_TYPES.CUBENCE,
      auth: { ...request.auth, cookie: cookieHeader },
      firefoxCookieBinding: {
        ...CONSOLE_COOKIE_SESSIONS.cubence,
        cookieHeader,
        storeId: request.fetchContext?.cookieStoreId,
      },
    })
  }
  return cubenceSession.withSession(request, run)
}

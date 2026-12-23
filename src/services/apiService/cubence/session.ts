import { CONSOLE_COOKIE_SESSIONS } from "~/services/accountSiteDefinitions/cookieSessions"
import { createCookieOperationSession } from "~/services/apiTransport/cookieOperationSession"
import type { ApiServiceRequest } from "~/services/apiTransport/type"

// Verified console cookie and non-rotating CRUD; retain Firefox's existing transport.
const session = createCookieOperationSession(CONSOLE_COOKIE_SESSIONS.cubence)
export const getCubenceCookieSession = session.getSession
/** Keep the verified Chromium operation binding and the existing Firefox transport. */
export async function withCubenceSession<T>(
  request: ApiServiceRequest,
  run: (request: ApiServiceRequest) => Promise<T>,
): Promise<T> {
  if (import.meta.env.BROWSER === "firefox") {
    // Page transport bypasses the operation snapshot, but still uses saved headers.
    session.checkedSavedHeader(request)
    return run(request)
  }
  return session.withSession(request, run)
}

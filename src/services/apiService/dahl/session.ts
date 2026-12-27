import { CONSOLE_COOKIE_SESSIONS } from "~/services/accountSiteDefinitions/cookieSessions"
import { createCookieOperationSession } from "~/services/apiTransport/cookieOperationSession"

// Dahl's HttpOnly console session is distinct from inference keys. Bind it across
// UUID verification, native writes and readback; never follow a changed browser login.
const session = createCookieOperationSession(CONSOLE_COOKIE_SESSIONS.dahl)
export const withDahlSession = session.withSession
export const prepareDahlRequest = session.prepareRequest
export const dahlSession = {
  withSession: session.withSession,
  forFollowUp: session.forFollowUp,
}

import { REFABLE_WEB_ORIGIN } from "../../../src/services/accountSiteDefinitions/identifiers.ts"
import {
  REFABLE_ENDPOINTS,
  REFABLE_RESPONSE_CODES,
} from "../../../src/services/apiService/refable/constants.ts"
import { withRefableCleanup } from "./cleanup.mjs"
import { REFABLE_SESSION_STATUSES } from "./constants.mjs"

/** Console session helpers shared by the Refable live suites. */
export const REFABLE_SITE_ORIGIN = REFABLE_WEB_ORIGIN

/** An owned console tab; a failed close cannot turn into successful acceptance. */
export async function withConsolePage(context, work) {
  const page = await context.newPage()
  return withRefableCleanup(
    async () => {
      await page.goto(`${REFABLE_SITE_ORIGIN}/signin`, {
        waitUntil: "domcontentloaded",
        timeout: 30000,
      })
      return work(page)
    },
    () => page.close(),
  )
}

/**
 * Keep one minted bearer inside a browser closure for this operation. Neither
 * the runner nor site storage receives it. Cookie rotation stays in the browser
 * jar. All consumers use this same authenticated requester and identity check.
 */
export async function withConsoleSession(page, { expectedUserId } = {}, work) {
  const handle = await page.evaluateHandle(
    async ({ origin, expectedUserId, statuses, endpoints, responseCodes }) => {
      const read = async (path, options = {}) => {
        const response = await fetch(`${origin}${path}`, {
          credentials: "include",
          cache: "no-store",
          signal: AbortSignal.timeout(20000),
          ...options,
        })
        const text = await response.text()
        let body = null
        try {
          body = text ? JSON.parse(text) : null
        } catch {
          /* Keep protocol evidence. */
        }
        return {
          status: response.status,
          body,
          bodyStartedWith: text.slice(0, 40),
        }
      }
      try {
        const refresh = await read(endpoints.AuthRefresh, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        })
        if (refresh.status === 400 || refresh.status === 401)
          return { status: statuses.Unauthenticated }
        const token = refresh.body?.data?.access_token
        if (
          refresh.status !== 200 ||
          refresh.body?.code !== responseCodes.Success ||
          typeof token !== "string" ||
          !token.trim()
        )
          return { status: statuses.Error, reason: `refresh-${refresh.status}` }
        const headers = {
          accept: "application/json",
          Authorization: `Bearer ${token.trim()}`,
        }
        const me = await read(endpoints.AuthMe, { headers })
        if (me.status === 401) return { status: statuses.Unauthenticated }
        if (me.status !== 200 || me.body?.code !== responseCodes.Success)
          return { status: statuses.Error, reason: `me-${me.status}` }
        const id = me.body?.data?.id
        if (!Number.isSafeInteger(id) || id <= 0)
          return { status: statuses.Error, reason: "invalid-identity" }
        const identity = String(id)
        if (expectedUserId && identity !== expectedUserId)
          return { status: statuses.IdentityMismatch, identity }
        return {
          status: statuses.Authenticated,
          identity,
          request: (path, method) => {
            // This requester supports protocol reads and exact-ID emergency key
            // deletion only. It cannot expose auth tokens or create resources.
            if (
              !/^\/api\//.test(path) ||
              (path.startsWith("/api/auth/") && path !== endpoints.AuthMe) ||
              !["GET", "DELETE"].includes(method) ||
              (method === "DELETE" && !/^\/api\/keys\/[1-9]\d*$/.test(path))
            )
              throw new Error("Unsupported Refable verification request")
            return read(path, { method, headers })
          },
        }
      } catch {
        return { status: statuses.Error, reason: "request-failed" }
      }
    },
    {
      origin: REFABLE_SITE_ORIGIN,
      expectedUserId,
      statuses: REFABLE_SESSION_STATUSES,
      endpoints: REFABLE_ENDPOINTS,
      responseCodes: REFABLE_RESPONSE_CODES,
    },
  )
  return withRefableCleanup(
    async () => {
      const session = await handle.evaluate(({ status, identity, reason }) => ({
        status,
        identity,
        reason,
      }))
      const request = (path, method = "GET") =>
        handle.evaluate(
          (session, { path, method, authenticatedStatus }) => {
            if (session.status !== authenticatedStatus)
              throw new Error(
                "Refable verification requires an authenticated session",
              )
            return session.request(path, method)
          },
          {
            path,
            method,
            authenticatedStatus: REFABLE_SESSION_STATUSES.Authenticated,
          },
        )
      return work({ ...session, request })
    },
    () => handle.dispose(),
  )
}

/** Read only public session identity, then dispose the credential and owned tab. */
export async function readConsoleSession(context, options = {}) {
  return withConsolePage(context, (page) =>
    withConsoleSession(page, options, ({ status, identity, reason }) => ({
      status,
      identity,
      reason,
    })),
  )
}

/** Explain why an authenticated suite cannot run in this profile. */
export function sessionBlocker(session) {
  if (session.status === REFABLE_SESSION_STATUSES.Unauthenticated)
    return "debug profile has no Refable console session; sign in to refable.ai in the debug browser"
  if (session.status === REFABLE_SESSION_STATUSES.IdentityMismatch)
    return `console session belongs to a different account than REFABLE_USER_ID (${session.identity})`
  return `console session probe failed (${session.reason ?? session.status})`
}

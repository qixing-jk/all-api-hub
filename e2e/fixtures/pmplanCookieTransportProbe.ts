import { completeAutoDetectedAccount } from "~/services/accounts/autoDetectCompletion/completion"
import {
  CONSOLE_COOKIE_SESSIONS,
  PMPLAN_SESSION_COOKIE_NAME,
} from "~/services/accountSiteDefinitions/cookieSessions"
import { fetchUserInfo } from "~/services/apiService/pmplan"
import { createCookieOperationSession } from "~/services/apiTransport/cookieOperationSession"
import { ApiError } from "~/services/apiTransport/errors"
import { fetchApi } from "~/services/apiTransport/request"
import {
  API_DIRECT_REQUEST_REASONS,
  API_TRANSPORT_FETCH_CONTEXT_KINDS,
} from "~/services/apiTransport/type"
import { createAutoCheckinMethodRegistry } from "~/services/checkin/autoCheckin/providers/registry"
import { createUserCommandProtectionBypassExecution } from "~/services/protectionBypass/client"
import {
  PROTECTION_BYPASS_SURFACES,
  PROTECTION_BYPASS_USER_COMMANDS,
} from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types"
import type { CONSOLE_COOKIE_CASES } from "~~/e2e/fixtures/consoleCookieServer"

/** Exercise onboarding's actual identity request without parallel check-in probes. */
async function completePmplanProbe(
  port: number,
  cookie: string,
  cookieStoreId?: string,
) {
  try {
    const result = await completeAutoDetectedAccount(
      {
        url: `http://127.0.0.1:${port}`,
        detected: {
          siteType: "pmplan",
          userId: "42",
          fetchContext: {
            kind: API_TRANSPORT_FETCH_CONTEXT_KINDS.BROWSER_CONTEXT,
            cookieStoreId,
          },
        },
        requestedAuthType: AuthTypeEnum.Cookie,
        cookieAuthSessionCookie: cookie,
        protectionBypassExecution: createUserCommandProtectionBypassExecution(
          PROTECTION_BYPASS_USER_COMMANDS.DetectAccount,
          PROTECTION_BYPASS_SURFACES.Options,
        ),
      },
      { registry: createAutoCheckinMethodRegistry([]) },
    )
    return result.userId
  } catch (error) {
    return error instanceof ApiError ? error.code : "UNEXPECTED_ERROR"
  }
}

/** Exercise the packaged provider transport without exposing response credentials. */
async function pmplanCookieTransportProbe(baseUrl: string, cookie?: string) {
  try {
    const user = await fetchUserInfo({
      baseUrl,
      directRequestReason: API_DIRECT_REQUEST_REASONS.CallerManaged,
      auth: { authType: AuthTypeEnum.Cookie, userId: "42", cookie },
    })
    return { success: true, userId: user.id }
  } catch (error) {
    return {
      success: false,
      errorCode: error instanceof ApiError ? error.code : "UNEXPECTED_ERROR",
    }
  }
}

/** Exercise private console reads against the Firefox loopback fixture. */
async function privateCookieTransportProbe(port: number, account: "a" | "b") {
  const baseUrl = `http://127.0.0.1:${port}`
  const result = await fetchApi<{ user: { id: number } }>(
    {
      baseUrl,
      directRequestReason: API_DIRECT_REQUEST_REASONS.CallerManaged,
      auth: { authType: AuthTypeEnum.Cookie },
      cookieSession: {
        origin: baseUrl,
        cookieHeader: `private_session=${account}`,
      },
    },
    { endpoint: "/api/me", options: { cache: "no-store" } },
    true,
  )
  return result.user.id
}

/** Exercise a page-first onboarding read with a saved login and a selected container. */
async function profileCookieProbe(port: number, cookieStoreId: string) {
  const result = await fetchApi<{ user: { id: number } }>(
    {
      baseUrl: `http://127.0.0.1:${port}`,
      siteType: "pmplan",
      auth: { authType: AuthTypeEnum.Cookie, cookie: "pmplan_session=a" },
      protectionBypassExecution: createUserCommandProtectionBypassExecution(
        PROTECTION_BYPASS_USER_COMMANDS.DetectAccount,
        PROTECTION_BYPASS_SURFACES.Options,
      ),
      fetchContext: {
        kind: API_TRANSPORT_FETCH_CONTEXT_KINDS.BROWSER_CONTEXT,
        cookieStoreId,
      },
    },
    { endpoint: "/api/me", options: { cache: "no-store" } },
    true,
  )
  return result.user.id
}

/** Run a write and readback through the console transport, restricted to loopback. */
async function consoleCookieProbe(
  port: number,
  site: (typeof CONSOLE_COOKIE_CASES)[number]["site"],
  cookie?: string,
  page = false,
) {
  const baseUrl = `http://127.0.0.1:${port}`
  const binding =
    site === "pmplan"
      ? { siteType: site, loginCookieName: PMPLAN_SESSION_COOKIE_NAME }
      : CONSOLE_COOKIE_SESSIONS.gptgod
  const session = createCookieOperationSession({ ...binding, origin: baseUrl })
  return session.withSession(
    {
      baseUrl,
      directRequestReason: API_DIRECT_REQUEST_REASONS.CallerManaged,
      auth: { authType: AuthTypeEnum.Cookie, cookie },
    },
    async (request) => {
      const endpoint = `/fixture/${site}`
      const send = async (method: string) => {
        const prepared = page
          ? {
              request: {
                baseUrl,
                siteType: site,
                protectionBypassExecution:
                  createUserCommandProtectionBypassExecution(
                    PROTECTION_BYPASS_USER_COMMANDS.ManageApiKeys,
                    PROTECTION_BYPASS_SURFACES.Options,
                  ),
                auth: { authType: AuthTypeEnum.Cookie },
                cookieAuthSessionCookie: cookie,
                forceTempWindow: true,
              },
              transport: {},
            }
          : await session.prepareRequest(request, new URL(endpoint, baseUrl))
        const result = await fetchApi<{ identity: string }>(
          prepared.request,
          {
            ...prepared.transport,
            endpoint,
            options: { method, cache: "no-store" },
          },
          true,
        )
        return result.identity
      }
      return [await send("POST"), await send("GET")]
    },
  )
}

declare global {
  interface Window {
    completePmplanProbe: typeof completePmplanProbe
    consoleCookieProbe: typeof consoleCookieProbe
    pmplanCookieTransportProbe: typeof pmplanCookieTransportProbe
    privateCookieTransportProbe: typeof privateCookieTransportProbe
    profileCookieProbe: typeof profileCookieProbe
  }
}

window.pmplanCookieTransportProbe = pmplanCookieTransportProbe
window.completePmplanProbe = completePmplanProbe
window.privateCookieTransportProbe = privateCookieTransportProbe
window.profileCookieProbe = profileCookieProbe

window.consoleCookieProbe = consoleCookieProbe

import { fetchUserInfo } from "~/services/apiService/pmplan"
import { ApiError } from "~/services/apiTransport/errors"
import { fetchApi } from "~/services/apiTransport/request"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"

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

declare global {
  interface Window {
    pmplanCookieTransportProbe: typeof pmplanCookieTransportProbe
    privateCookieTransportProbe: typeof privateCookieTransportProbe
  }
}

window.pmplanCookieTransportProbe = pmplanCookieTransportProbe
window.privateCookieTransportProbe = privateCookieTransportProbe

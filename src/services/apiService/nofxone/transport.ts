import { NOFXONE_WEB_ORIGIN } from "~/services/accountSiteDefinitions/identifiers"
import { createCookieOperationSession } from "~/services/apiTransport/cookieOperationSession"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { fetchApi } from "~/services/apiTransport/request"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { hasCookieInterceptorPermissions } from "~/services/permissions/permissionManager"
import { AuthTypeEnum } from "~/types"
import {
  AUTH_MODE,
  COOKIE_AUTH_HEADER_NAME,
} from "~/utils/browser/cookieHelper"
import { isRecord } from "~/utils/core/object"

import { NOFXONE_ENDPOINTS, NOFXONE_SESSION_COOKIE_NAME } from "./constants"

const session = createCookieOperationSession({
  origin: NOFXONE_WEB_ORIGIN,
  loginCookieName: NOFXONE_SESSION_COOKIE_NAME,
})

export const withNofxoneSession = session.withSession

/** Read JSON endpoints or the dedicated HTML dashboard with the captured session. */
async function readConsole(
  request: ApiServiceRequest,
  endpoint: string,
): Promise<unknown> {
  const dashboard = endpoint === NOFXONE_ENDPOINTS.Dashboard
  return session.withSession(request, async (scoped) => {
    if (
      new URL(scoped.baseUrl).origin !== NOFXONE_WEB_ORIGIN ||
      scoped.auth.authType !== AuthTypeEnum.Cookie ||
      (!dashboard && !endpoint.startsWith("/api/"))
    )
      throw new ApiError(
        "NofxOne requires its console cookie session",
        undefined,
        endpoint,
        API_ERROR_CODES.FEATURE_UNSUPPORTED,
      )
    const cookieSession = session.getSession(
      scoped,
      new URL(endpoint, NOFXONE_WEB_ORIGIN),
    )
    const firefox = import.meta.env.BROWSER === "firefox"
    if (firefox && !(await hasCookieInterceptorPermissions()))
      throw new ApiError(
        "NofxOne requires Cookie interceptor permissions",
        undefined,
        endpoint,
        API_ERROR_CODES.COOKIE_PERMISSION_REQUIRED,
      )
    return fetchApi<unknown>(
      {
        ...scoped,
        auth: {
          ...scoped.auth,
          accessToken: undefined,
          ...(firefox ? { cookie: cookieSession.cookieHeader } : {}),
        },
        ...(firefox
          ? {
              cookieSession: undefined,
              fetchContext: undefined,
              forceTempWindow: false,
            }
          : { cookieSession }),
      },
      {
        endpoint,
        ...(dashboard ? { responseType: "text" as const } : {}),
        options: {
          cache: "no-store",
          ...(firefox
            ? {
                headers: {
                  [COOKIE_AUTH_HEADER_NAME]: AUTH_MODE.COOKIE_SNAPSHOT,
                },
              }
            : {}),
        },
        currentTabTransport: "disabled",
        ...(firefox ? { tempWindowFallback: {} } : {}),
      },
      false,
    )
  })
}

/** Read the server-rendered English overview without executing page scripts. */
export async function readNofxoneDashboard(request: ApiServiceRequest) {
  const body = await readConsole(request, NOFXONE_ENDPOINTS.Dashboard)
  return typeof body === "string" ? body : ""
}

/** Validate the console JSON envelope while preserving Better Auth's signed-out null. */
export async function readNofxone(
  request: ApiServiceRequest,
  endpoint: string,
): Promise<Record<string, unknown> | null> {
  const body = await readConsole(request, endpoint)
  // Better Auth answers an unauthenticated session check with HTTP 200 and a
  // JSON null body. Preserve that protocol result for identity classification;
  // every other malformed body remains a transport parse error.
  if (body === null) return null
  if (!isRecord(body))
    throw new ApiError(
      "Invalid NofxOne response",
      undefined,
      endpoint,
      API_ERROR_CODES.JSON_PARSE_ERROR,
    )
  return body
}

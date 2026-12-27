import { CONSOLE_COOKIE_SESSIONS } from "~/services/accountSiteDefinitions/cookieSessions"
import { NOFXONE_WEB_ORIGIN } from "~/services/accountSiteDefinitions/identifiers"
import { mapCompatibilityResponse } from "~/services/apiTransport/compatibilityResponse"
import { createCookieOperationSession } from "~/services/apiTransport/cookieOperationSession"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { fetchApi, fetchApiResponse } from "~/services/apiTransport/request"
import type {
  ApiServiceRequest,
  FetchApiOptions,
} from "~/services/apiTransport/type"
import { hasCookieInterceptorPermissions } from "~/services/permissions/permissionManager"
import { AuthTypeEnum } from "~/types"
import { TEMP_WINDOW_RESPONSE_TYPES } from "~/types/tempWindowFetch"
import { isRecord } from "~/utils/core/object"

import { NOFXONE_ENDPOINTS, NOFXONE_SESSION_HTTP } from "./constants"

export const nofxoneSession = createCookieOperationSession(
  CONSOLE_COOKIE_SESSIONS.nofxone,
)

export const withNofxoneSession = nofxoneSession.withSession

/** Only HTTP 200 with a JSON null body confirms that Better Auth signed out. */
async function readSessionResponse(
  request: ApiServiceRequest,
  options: FetchApiOptions,
): Promise<unknown> {
  const response = await fetchApiResponse(request, options).catch(
    (error: unknown) => {
      // Empty HTTP errors fail raw JSON decoding. Restore the HTTP status so the
      // compatibility mapper keeps the same unattributed error as fetchApi.
      if (
        error instanceof ApiError &&
        error.code === API_ERROR_CODES.JSON_PARSE_ERROR &&
        error.statusCode !== undefined &&
        error.statusCode >= NOFXONE_SESSION_HTTP.BadRequest
      )
        return {
          ok: false,
          status: error.statusCode,
          headers: {},
          body: undefined,
        }
      throw error
    },
  )
  const body = mapCompatibilityResponse(response, {
    endpoint: options.endpoint,
    responseType: TEMP_WINDOW_RESPONSE_TYPES.Json,
    onlyData: false,
    decodeApplicationError: false,
  })
  if (body === null && response.status !== NOFXONE_SESSION_HTTP.Ok)
    throw new ApiError(
      "Unexpected NofxOne session response",
      response.status,
      options.endpoint,
      API_ERROR_CODES.JSON_PARSE_ERROR,
    )
  return body
}

/** Read JSON endpoints or the dedicated HTML dashboard with the captured session. */
async function readConsole(
  request: ApiServiceRequest,
  endpoint: string,
): Promise<unknown> {
  const dashboard = endpoint === NOFXONE_ENDPOINTS.Dashboard
  return nofxoneSession.withSession(request, async (scoped) => {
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
    const cookieSession = nofxoneSession.getSession(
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
    const bound = {
      ...scoped,
      auth: {
        ...scoped.auth,
        accessToken: undefined,
        cookie: undefined,
      },
      cookieSession,
      ...(firefox ? { fetchContext: undefined, forceTempWindow: false } : {}),
    }
    const options = {
      endpoint,
      ...(dashboard ? { responseType: TEMP_WINDOW_RESPONSE_TYPES.Text } : {}),
      options: { cache: "no-store" },
      currentTabTransport: "disabled",
    } as const
    return endpoint === NOFXONE_ENDPOINTS.Identity
      ? readSessionResponse(bound, options)
      : fetchApi<unknown>(bound, options, false)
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

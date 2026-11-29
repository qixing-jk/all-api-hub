import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { isSafeHttpMethod } from "~/services/apiTransport/httpMethods"
import { fetchApi } from "~/services/apiTransport/request"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { isRecord } from "~/utils/core/object"
import { t } from "~/utils/i18n/core"

import { REFABLE_ENDPOINTS, REFABLE_RESPONSE_CODES } from "./constants"
import { refableResponseErrorDecoder } from "./responseError"

/** Malformed console payloads are protocol errors, never partial data. */
export function invalidRefableResponse(endpoint: string): never {
  throw new ApiError(
    "Invalid Refable response",
    undefined,
    endpoint,
    API_ERROR_CODES.JSON_PARSE_ERROR,
  )
}

/**
 * Refable's console answers `{code:1, message, data, result_key?}` and codes
 * failures with `code:0` plus `error_key` (HTTP 400/401/403/404). Cloudflare
 * sits in front of the origin and answers bursts with HTML 403 pages, so a
 * non-JSON body is a transport failure, not a console envelope.
 */
export async function fetchRefableData(
  request: ApiServiceRequest,
  endpoint: string,
  options: RequestInit = {},
): Promise<unknown> {
  requireRefableConsoleRequest(request, endpoint)
  const method = (options.method ?? "GET").toUpperCase()
  const isResourceMutation =
    !isSafeHttpMethod(method) && endpoint !== REFABLE_ENDPOINTS.AuthRefresh
  // The compatibility layer decodes the console's own failure envelope (for
  // example `未登录` or `该功能当前未开放`) through the response decoder, so its
  // ApiError is rethrown unchanged; a Cloudflare HTML block page has no
  // envelope and stays unattributed at this layer.
  const body = await fetchApi<unknown>(
    {
      ...request,
      // Authentication and reads do not establish that a resource write was sent.
      observer: isResourceMutation ? request.observer : undefined,
    },
    {
      endpoint,
      options: { cache: "no-store", ...options },
      currentTabTransport: "disabled",
      errorResponseDecoder: refableResponseErrorDecoder,
    },
    false,
  )
  if (!isRecord(body) || typeof body.code !== "number")
    return invalidRefableResponse(endpoint)
  if (body.code !== REFABLE_RESPONSE_CODES.Success) {
    const message = typeof body.message === "string" ? body.message : ""
    throw new ApiError(
      message || "Refable request failed",
      undefined,
      endpoint,
      API_ERROR_CODES.BUSINESS_ERROR,
    )
  }
  // Refresh rotates authentication, not the native resource being edited.
  // Record accepted resource writes before parsing/readback can fail or a
  // subsequent write can be rejected.
  if (isResourceMutation) request.observer?.onMutationAccepted?.()
  return body.data
}

/**
 * The console session is the ambient HttpOnly `tg_refable_refresh` cookie.
 * Requests run with `credentials: include` so the browser stores each rotated
 * cookie; an explicit Cookie header with `credentials: omit` (the Cubence DNR
 * pattern) would consume the single-use token without updating the browser jar
 * and silently log the website out. Reject copied credentials even when they
 * came from an old saved account or a caller bypassing the account form.
 */
export function requireRefableConsoleRequest(
  request: ApiServiceRequest,
  endpoint: string,
): ApiServiceRequest {
  if (request.auth.authType !== AuthTypeEnum.Cookie)
    throw new ApiError(
      "Refable requires its console cookie session",
      undefined,
      endpoint,
      API_ERROR_CODES.FEATURE_UNSUPPORTED,
    )
  if (
    request.auth.cookie?.trim() ||
    request.cookieAuthSessionCookie?.trim() ||
    request.cookieSession ||
    Object.keys(request.requestHeaders ?? {}).some(
      (name) => name.toLowerCase() === "cookie",
    )
  )
    throw new ApiError(
      t("accountDialog:siteInfo.browserCookieSessionOnly"),
      undefined,
      endpoint,
      API_ERROR_CODES.FEATURE_UNSUPPORTED,
    )
  return request
}

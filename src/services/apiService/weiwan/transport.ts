import {
  WEIWAN_SITE_IDS,
  weiwanLoginCookieName,
  type WeiwanOrigin,
} from "~/services/accountSiteDefinitions/cookieSessions"
import {
  SITE_TYPES,
  WEIWAN_ORIGINS,
} from "~/services/accountSiteDefinitions/identifiers"
import { createCookieOperationSession } from "~/services/apiTransport/cookieOperationSession"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { isSafeHttpMethod } from "~/services/apiTransport/httpMethods"
import { fetchApi } from "~/services/apiTransport/request"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"

/** Resolve one of the explicitly supported storefront deployments. */
export function resolveWeiwanOrigin(
  request: Pick<ApiServiceRequest, "baseUrl">,
): WeiwanOrigin {
  const authority = request.baseUrl
    .trim()
    .match(/^[a-z][a-z\d+.-]*:\/\/([^/?#]*)/i)?.[1]
  let url: URL
  try {
    url = new URL(request.baseUrl)
  } catch {
    throw new ApiError(
      "Unsupported Weiwan storefront origin",
      undefined,
      undefined,
      API_ERROR_CODES.FEATURE_UNSUPPORTED,
    )
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    authority?.includes(":") ||
    !WEIWAN_ORIGINS.some((origin) => origin === url.origin)
  ) {
    throw new ApiError(
      "Unsupported Weiwan storefront origin",
      undefined,
      undefined,
      API_ERROR_CODES.FEATURE_UNSUPPORTED,
    )
  }
  return url.origin as WeiwanOrigin
}

/** Map a validated origin to its storefront identity without a second account read. */
export function resolveWeiwanSiteId(
  request: Pick<ApiServiceRequest, "baseUrl">,
) {
  return WEIWAN_SITE_IDS[resolveWeiwanOrigin(request)]
}

const session = createCookieOperationSession({
  siteType: SITE_TYPES.WEIWAN,
  origin: resolveWeiwanOrigin,
  // Each verified deployment uses its own storefront customer-cookie name.
  loginCookieName: (request) =>
    weiwanLoginCookieName(resolveWeiwanOrigin(request)),
})

export const invalidWeiwanResponse = (endpoint: string) =>
  new ApiError(
    "Invalid Weiwan storefront response",
    undefined,
    endpoint,
    API_ERROR_CODES.JSON_PARSE_ERROR,
  )

/** Capture one origin-scoped browser cookie session for a storefront operation. */
export async function withWeiwanSession<TRequest extends ApiServiceRequest, T>(
  request: TRequest,
  run: (request: TRequest) => Promise<T>,
  rejectedHeader?: string,
): Promise<T> {
  return session.withSession(request, run, rejectedHeader)
}

export const weiwanSavedSession = {
  withSession: withWeiwanSession,
  forFollowUp: session.forFollowUp,
}

/** Pin the verified login to the page fetch using its URL-scoped Cookie override. */
export function prepareWeiwanPageRequest(
  scoped: ApiServiceRequest,
  endpoint: string,
): ApiServiceRequest {
  const origin = resolveWeiwanOrigin(scoped)
  const { cookieHeader } = session.getSession(scoped, new URL(endpoint, origin))
  return {
    ...scoped,
    baseUrl: origin,
    siteType: SITE_TYPES.WEIWAN,
    managementApiBaseUrl: undefined,
    // The background applies this override to the tab. Keep it out of page headers.
    auth: { ...scoped.auth, accessToken: undefined, cookie: undefined },
    cookieAuthSessionCookie: cookieHeader,
    forceTempWindow: true,
  }
}

/** Fetch one storefront endpoint with the saved cookie transport. */
async function fetchWeiwanRaw(
  request: ApiServiceRequest,
  endpoint: string,
  options: RequestInit = {},
) {
  return withWeiwanSession(request, async (scoped) => {
    const origin = resolveWeiwanOrigin(scoped)
    const prepared = await session.prepareRequest(
      scoped,
      new URL(endpoint, `${origin}/`),
    )
    const method = (options.method ?? "GET").toUpperCase()
    return fetchApi<unknown>(
      {
        ...prepared.request,
        baseUrl: origin,
        observer: isSafeHttpMethod(method) ? undefined : scoped.observer,
      },
      {
        endpoint,
        options: { cache: "no-store", ...options },
        ...prepared.transport,
      },
      false,
    )
  })
}

/** Validate the storefront success envelope and surface business failures. */
export async function fetchWeiwanEnvelope(
  request: ApiServiceRequest,
  endpoint: string,
  options: RequestInit = {},
) {
  const body = await fetchWeiwanRaw(request, endpoint, options)
  if (!isRecord(body) || typeof body.success !== "boolean")
    throw invalidWeiwanResponse(endpoint)
  if (!body.success) {
    const message =
      typeof body.message === "string" ? body.message : "Weiwan request failed"
    throw new ApiError(
      message,
      undefined,
      endpoint,
      API_ERROR_CODES.BUSINESS_ERROR,
    )
  }
  return body
}

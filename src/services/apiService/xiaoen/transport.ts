import {
  parseConsoleCookieUrl,
  XIAOEN_SESSION_COOKIE_NAME,
} from "~/services/accountSiteDefinitions/cookieSessions"
import { SITE_TYPES } from "~/services/accountSiteDefinitions/identifiers"
import { createCookieOperationSession } from "~/services/apiTransport/cookieOperationSession"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import {
  HTTP_METHODS,
  isSafeHttpMethod,
} from "~/services/apiTransport/httpMethods"
import { fetchApi } from "~/services/apiTransport/request"
import type {
  ApiResponseErrorDecoder,
  ApiServiceRequest,
} from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"

import { XIAOEN_ENDPOINTS } from "./constants"

const SIGNED_OUT = { status: 401, message: "未登录" } as const

/** Only the console's signed-out identity envelope establishes an HTTP login failure. */
const decodeXiaoenLoginError: ApiResponseErrorDecoder = (
  { status, body },
  { endpoint },
) =>
  endpoint === XIAOEN_ENDPOINTS.Identity &&
  status === SIGNED_OUT.status &&
  isRecord(body) &&
  body.success === false &&
  body.message === SIGNED_OUT.message
    ? { kind: "http", message: body.message }
    : null

const session = createCookieOperationSession({
  siteType: SITE_TYPES.XIAOEN,
  origin: ({ baseUrl }) => {
    const origin = parseConsoleCookieUrl(baseUrl)?.origin
    if (!origin)
      throw new ApiError(
        "Unsupported Xiaoen console",
        undefined,
        undefined,
        API_ERROR_CODES.FEATURE_UNSUPPORTED,
      )
    return origin
  },
  loginCookieName: XIAOEN_SESSION_COOKIE_NAME,
})
export const xiaoenSession = {
  withSession: session.withSession,
  forFollowUp: session.forFollowUp,
}
const operationReads = new WeakMap<
  ApiServiceRequest,
  Map<string, Promise<Record<string, unknown>>>
>()
const reusableEndpoints = new Set<string>([
  XIAOEN_ENDPOINTS.Identity,
  XIAOEN_ENDPOINTS.Config,
])

/** Nested reads share facts only while the same captured Cookie operation is active. */
export async function withXiaoenSession<TRequest extends ApiServiceRequest, T>(
  request: TRequest,
  run: (request: TRequest) => Promise<T>,
): Promise<T> {
  return session.withSession(request, async (scoped) => {
    if (operationReads.has(scoped)) return run(scoped)
    operationReads.set(scoped, new Map())
    try {
      return await run(scoped)
    } finally {
      operationReads.delete(scoped)
    }
  })
}

export const invalidXiaoenResponse = (endpoint: string) =>
  new ApiError(
    "Invalid Xiaoen response",
    undefined,
    endpoint,
    API_ERROR_CODES.JSON_PARSE_ERROR,
  )

/** Bind the HttpOnly console login across identity checks, native writes and readback. */
export async function fetchXiaoenRaw(
  request: ApiServiceRequest,
  endpoint: string,
  options: RequestInit = {},
): Promise<unknown> {
  return withXiaoenSession(request, async (request) => {
    const prepared = await session.prepareRequest(
      request,
      new URL(endpoint, request.baseUrl),
    )
    const method = (options.method ?? HTTP_METHODS.Get).toUpperCase()
    return fetchApi<unknown>(
      {
        ...prepared.request,
        observer: isSafeHttpMethod(method) ? undefined : request.observer,
      },
      {
        endpoint,
        options: { cache: "no-store", ...options },
        errorResponseDecoder: decodeXiaoenLoginError,
        ...prepared.transport,
      },
      false,
    )
  })
}

/** Most console endpoints use envelopes; the message list is a native array. */
export async function fetchXiaoenEnvelope(
  request: ApiServiceRequest,
  endpoint: string,
  options: RequestInit = {},
): Promise<Record<string, unknown>> {
  const body = await fetchXiaoenRaw(request, endpoint, options)
  if (!isRecord(body) || typeof body.success !== "boolean")
    throw invalidXiaoenResponse(endpoint)
  if (!body.success) {
    const message =
      typeof body.message === "string" ? body.message : "肖恩 AI request failed"
    const signedOut = message === SIGNED_OUT.message
    throw new ApiError(
      message,
      signedOut ? SIGNED_OUT.status : undefined,
      endpoint,
      signedOut ? API_ERROR_CODES.HTTP_401 : API_ERROR_CODES.BUSINESS_ERROR,
    )
  }
  return body
}

/** Read a successful object payload without reusing prior operation facts. */
async function readXiaoenUncached(
  request: ApiServiceRequest,
  endpoint: string,
  options: RequestInit = {},
) {
  const body = await fetchXiaoenEnvelope(request, endpoint, options)
  if (!isRecord(body.data)) throw invalidXiaoenResponse(endpoint)
  return body.data
}

/** Identity and public configuration are stable within one fixed-Cookie operation. */
export async function readXiaoen(
  request: ApiServiceRequest,
  endpoint: string,
  options: RequestInit = {},
): Promise<Record<string, unknown>> {
  return withXiaoenSession(request, async (scoped) => {
    const reusable =
      (options.method ?? HTTP_METHODS.Get).toUpperCase() === HTTP_METHODS.Get &&
      options.cache !== "no-store" &&
      reusableEndpoints.has(endpoint)
    if (!reusable) return readXiaoenUncached(scoped, endpoint, options)
    const reads = operationReads.get(scoped)!
    let pending = reads.get(endpoint)
    if (!pending) {
      pending = readXiaoenUncached(scoped, endpoint, options)
      reads.set(endpoint, pending)
    }
    return pending
  })
}

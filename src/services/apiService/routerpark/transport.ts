import { CONSOLE_COOKIE_SESSIONS } from "~/services/accountSiteDefinitions/cookieSessions"
import { ROUTERPARK_WEB_ORIGIN } from "~/services/accountSiteDefinitions/identifiers"
import { createCookieOperationSession } from "~/services/apiTransport/cookieOperationSession"
import {
  API_ERROR_CODES,
  ApiError,
  type ApiErrorCode,
} from "~/services/apiTransport/errors"
import { isSafeHttpMethod } from "~/services/apiTransport/httpMethods"
import { fetchApiResponse } from "~/services/apiTransport/request"
import { notifyApiTransportObserver } from "~/services/apiTransport/requestExecution"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { isRecord } from "~/utils/core/object"

import { ROUTERPARK_ENDPOINTS } from "./constants"

/**
 * `__Secure-authjs.session-token` is the NextAuth (Auth.js) console session:
 * an HttpOnly `Path=/` Cookie with a 30-day expiry. It is the only credential
 * that serves the account API; console-issued `sk-…` keys answer 401 on every
 * route except `/api/user/balance`. Verified 2026-10-28.
 */
const session = createCookieOperationSession(CONSOLE_COOKIE_SESSIONS.routerpark)
const operationReads = new WeakMap<
  ApiServiceRequest,
  Map<string, Promise<unknown>>
>()
/** Identity and the account balance are stable within one Cookie operation. */
const reusableEndpoints = new Set<string>([
  ROUTERPARK_ENDPOINTS.Identity,
  ROUTERPARK_ENDPOINTS.Balance,
])

/** Reject a response whose shape does not match the console's contract. */
export function invalidRouterParkResponse(endpoint: string): never {
  throw new ApiError(
    "Invalid Router Park response",
    undefined,
    endpoint,
    API_ERROR_CODES.JSON_PARSE_ERROR,
  )
}

/** Nested reads share facts only while the same captured Cookie operation is active. */
export async function withRouterParkSession<
  TRequest extends ApiServiceRequest,
  T,
>(request: TRequest, run: (request: TRequest) => Promise<T>): Promise<T> {
  return session.withSession(request, run)
}

export const routerparkSavedSession = {
  withSession: session.withSession,
  forFollowUp: session.forFollowUp,
}

/** Integer cents; a missing or fractional value is not read as zero. */
export function routerParkCents(value: unknown, endpoint: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    return invalidRouterParkResponse(endpoint)
  return value
}

const httpErrorCode = (status: number): ApiErrorCode =>
  status === 401
    ? API_ERROR_CODES.HTTP_401
    : status === 403
      ? API_ERROR_CODES.HTTP_403
      : status === 429
        ? API_ERROR_CODES.HTTP_429
        : // Other 4xx answers are business rejections (duplicate names,
          // missing resources); the mutation layer uses that to prove the
          // write was not applied instead of guessing.
          status >= 400 && status < 500 && status !== 408 && status !== 499
          ? API_ERROR_CODES.BUSINESS_ERROR
          : API_ERROR_CODES.HTTP_OTHER

/** The console answers `{error: string}` or `{error: {message, code}}`. */
function readErrorMessage(body: unknown): { message?: string; code?: string } {
  if (!isRecord(body)) return {}
  const error = body.error
  if (typeof error === "string" && error.trim()) return { message: error }
  if (!isRecord(error)) return {}
  return {
    ...(typeof error.message === "string" && error.message.trim()
      ? { message: error.message }
      : {}),
    ...(typeof error.code === "string" && error.code.trim()
      ? { code: error.code }
      : {}),
  }
}

/**
 * Read one console route over the bound session Cookie. Bodies differ per
 * route (bare objects, arrays, `{success, data}` envelopes and the console
 * page's own HTML), so the transport returns the parsed JSON or the raw page
 * text and each caller owns its own shape check.
 */
async function readRouterParkUncached(
  scoped: ApiServiceRequest,
  endpoint: string,
  options: RequestInit,
): Promise<unknown> {
  const method = (options.method ?? "GET").toUpperCase()
  const isRead = isSafeHttpMethod(method)
  if (
    new URL(scoped.baseUrl).origin !== ROUTERPARK_WEB_ORIGIN ||
    scoped.auth.authType !== AuthTypeEnum.Cookie ||
    // The console's own pages are read for their render-time token; every
    // account operation lives under `/api/`.
    (!endpoint.startsWith("/api/") &&
      !(method === "GET" && endpoint.startsWith("/user/")))
  )
    throw new ApiError(
      "Router Park requires its console cookie session",
      undefined,
      endpoint,
      API_ERROR_CODES.FEATURE_UNSUPPORTED,
    )
  const prepared = await session.prepareRequest(
    scoped,
    new URL(endpoint, ROUTERPARK_WEB_ORIGIN),
  )
  const response = await fetchApiResponse<string>(
    {
      ...prepared.request,
      // Reads do not establish that a mutation was sent.
      observer: isRead ? undefined : scoped.observer,
    },
    {
      endpoint,
      responseType: "text",
      options: { cache: "no-store", ...options },
      ...prepared.transport,
    },
  )
  let parsed: unknown
  try {
    parsed = parseBody(response.body, endpoint)
  } catch (error) {
    // Preserve the HTTP status when an outage returns an HTML or malformed
    // body. The caller can then apply its retry policy instead of treating
    // the transport failure as an unreadable challenge.
    if (!response.ok) {
      throw Object.assign(
        new ApiError(
          `Router Park request failed: ${response.status}`,
          response.status,
          endpoint,
          httpErrorCode(response.status),
          undefined,
          error,
        ),
        { unattributedMessage: true },
      )
    }
    throw error
  }
  if (!response.ok) {
    const { message, code } = readErrorMessage(parsed)
    const error = new ApiError(
      message || `Router Park request failed: ${response.status}`,
      response.status,
      endpoint,
      httpErrorCode(response.status),
      code,
    )
    if (!response.body?.trim()) error.unattributedMessage = true
    throw error
  }
  if (!isRead) notifyApiTransportObserver(scoped.observer, "onMutationAccepted")
  return parsed
}

/** Empty answers carry no fields; non-JSON answers are rejected except HTML pages. */
function parseBody(body: unknown, endpoint: string): unknown {
  if (typeof body !== "string" || !body.trim()) return {}
  const trimmed = body.trimStart()
  // The console's own page is read for its render-time token, not parsed.
  if (endpoint.startsWith("/user/") && /^</.test(trimmed)) return body
  try {
    return JSON.parse(body)
  } catch {
    return invalidRouterParkResponse(endpoint)
  }
}

/** Identity and the balance are reused only within one fixed-Cookie operation. */
export async function readRouterPark(
  request: ApiServiceRequest,
  endpoint: string,
  options: RequestInit = {},
): Promise<unknown> {
  return session.withSession(request, async (scoped) => {
    const path = endpoint.split("?")[0] ?? endpoint
    const reusable =
      (options.method ?? "GET").toUpperCase() === "GET" &&
      reusableEndpoints.has(path)
    if (!reusable) return readRouterParkUncached(scoped, endpoint, options)
    let reads = operationReads.get(scoped)
    if (!reads) {
      reads = new Map()
      operationReads.set(scoped, reads)
    }
    let pending = reads.get(endpoint)
    if (!pending) {
      pending = readRouterParkUncached(scoped, endpoint, options).catch(
        (error) => {
          reads.delete(endpoint)
          throw error
        },
      )
      reads.set(endpoint, pending)
    }
    return pending
  })
}

/** Unwrap the `{success, data}` envelope used by most account routes. */
export function routerParkEnvelopeData(
  body: unknown,
  endpoint: string,
): unknown {
  if (!isRecord(body) || body.success !== true || !("data" in body))
    return invalidRouterParkResponse(endpoint)
  return body.data
}

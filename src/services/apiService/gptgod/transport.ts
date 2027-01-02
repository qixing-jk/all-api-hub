import { CONSOLE_COOKIE_SESSIONS } from "~/services/accountSiteDefinitions/cookieSessions"
import {
  getGptGodConsoleOrigin,
  GPTGOD_WEB_ORIGIN,
} from "~/services/accountSiteDefinitions/identifiers"
import {
  createCookieOperationSession,
  UnchangedRejectedCookieError,
} from "~/services/apiTransport/cookieOperationSession"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { fetchApi } from "~/services/apiTransport/request"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"

import { GPTGOD_ENDPOINTS, GPTGOD_RESPONSE_CODES } from "./constants"

/**
 * GPT-GOD's only console credential is the HttpOnly `EGG_SESS` + `EGG_SESS.sig`
 * cookie pair (egg.js session, 30-day expiry observed 2026-10-28). The console
 * client exposes no personal access token: `POST /api/user/app-auth-token`
 * mints a single-use app login ticket that cannot call console routes.
 */
export const gptgodSession = createCookieOperationSession({
  ...CONSOLE_COOKIE_SESSIONS.gptgod,
  origin: (request) =>
    getGptGodConsoleOrigin(request.baseUrl) ?? GPTGOD_WEB_ORIGIN,
})

const operationReads = new WeakMap<
  ApiServiceRequest,
  Map<string, Promise<unknown>>
>()
/** Facts that stay valid for the whole captured-Cookie operation. */
const reusableEndpoints = new Set<string>([GPTGOD_ENDPOINTS.Info])

/** Bind the console Cookie across identity checks, native writes and readback. */
export async function withGptGodSession<TRequest extends ApiServiceRequest, T>(
  request: TRequest,
  run: (request: TRequest) => Promise<T>,
): Promise<T> {
  return gptgodSession.withSession(request, async (scoped) => {
    if (operationReads.has(scoped)) return run(scoped)
    operationReads.set(scoped, new Map())
    try {
      return await run(scoped)
    } finally {
      operationReads.delete(scoped)
    }
  })
}

/** Only provider sign-out evidence qualifies for saved refresh recovery. */
export class GptGodSignedOutError extends ApiError {}

export const invalidGptGodResponse = (endpoint: string) =>
  new ApiError(
    "Invalid GPT-GOD response",
    undefined,
    endpoint,
    API_ERROR_CODES.JSON_PARSE_ERROR,
  )

/** Reads the raw JSON body; envelope interpretation belongs to the caller. */
async function fetchGptGodRaw(
  request: ApiServiceRequest,
  endpoint: string,
  options: RequestInit = {},
): Promise<unknown> {
  return withGptGodSession(request, async (request) => {
    const prepared = await gptgodSession.prepareRequest(
      request,
      new URL(
        endpoint,
        getGptGodConsoleOrigin(request.baseUrl) ?? GPTGOD_WEB_ORIGIN,
      ),
    )
    const method = (options.method ?? "GET").toUpperCase()
    const body = await fetchApi<unknown>(
      {
        ...prepared.request,
        // Identity reads do not establish that a mutation was dispatched.
        observer: ["GET", "HEAD", "OPTIONS"].includes(method)
          ? undefined
          : request.observer,
      },
      {
        endpoint,
        errorResponseDecoder: ({ status, body }) =>
          status === 401 &&
          isRecord(body) &&
          body.code === GPTGOD_RESPONSE_CODES.Unauthenticated
            ? {
                kind: "http",
                message: "GPT-GOD console session expired",
                upstreamCode: String(body.code),
              }
            : null,
        options: { cache: "no-store", ...options },
        ...prepared.transport,
      },
      false,
    )
    return body
  })
}

/**
 * Console routes answer `{code, msg, trace_id, data?}`; `code === 0` is success
 * and mutating routes may omit `data`. Only a native `-4` on a successful
 * response or HTTP 401 establishes sign-out for browser recovery.
 */
export async function fetchGptGodEnvelope(
  request: ApiServiceRequest,
  endpoint: string,
  options: RequestInit = {},
): Promise<{ code: number; msg: string; data: unknown }> {
  let body: unknown
  try {
    body = await fetchGptGodRaw(request, endpoint, options)
  } catch (error) {
    if (error instanceof UnchangedRejectedCookieError) throw error
    if (error instanceof ApiError && error.statusCode === 401) {
      const SessionError =
        error.upstreamCode === String(GPTGOD_RESPONSE_CODES.Unauthenticated)
          ? GptGodSignedOutError
          : ApiError
      throw new SessionError(
        "GPT-GOD console session expired",
        401,
        endpoint,
        API_ERROR_CODES.HTTP_401,
      )
    }
    throw error
  }
  if (!isRecord(body) || typeof body.code !== "number")
    throw invalidGptGodResponse(endpoint)
  const msg = typeof body.msg === "string" ? body.msg : ""
  if (body.code === GPTGOD_RESPONSE_CODES.Unauthenticated)
    throw new GptGodSignedOutError(
      msg || "GPT-GOD console session expired",
      401,
      endpoint,
      API_ERROR_CODES.HTTP_401,
    )
  if (body.code !== 0)
    throw new ApiError(
      msg || "GPT-GOD request failed",
      undefined,
      endpoint,
      API_ERROR_CODES.BUSINESS_ERROR,
      String(body.code),
    )
  return { code: body.code, msg, data: body.data }
}

/** Reads a payload without reusing prior operation facts. */
async function readGptGodUncached(
  request: ApiServiceRequest,
  endpoint: string,
  options: RequestInit = {},
) {
  return (await fetchGptGodEnvelope(request, endpoint, options)).data
}

/** Identity and balance are stable within one fixed-Cookie operation. */
export async function readGptGod(
  request: ApiServiceRequest,
  endpoint: string,
  options: RequestInit = {},
): Promise<unknown> {
  return withGptGodSession(request, async (scoped) => {
    const reusable =
      (options.method ?? "GET").toUpperCase() === "GET" &&
      reusableEndpoints.has(endpoint)
    if (!reusable) return readGptGodUncached(scoped, endpoint, options)
    const reads = operationReads.get(scoped)!
    let pending = reads.get(endpoint)
    if (!pending) {
      pending = readGptGodUncached(scoped, endpoint, options)
      reads.set(endpoint, pending)
    }
    return pending
  })
}

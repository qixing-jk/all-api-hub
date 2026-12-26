import { runAbortableTask } from "~/services/apiTransport/abortableTask"
import { ApiError } from "~/services/apiTransport/errors"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { STORAGE_LOCKS } from "~/services/core/storageKeys"
import { withExtensionStorageWriteLock } from "~/services/core/storageWriteLock"
import { isRecord } from "~/utils/core/object"

import { REFABLE_ENDPOINTS } from "./constants"
import {
  fetchRefableData,
  invalidRefableResponse,
  requireRefableConsoleRequest,
} from "./transport"

/**
 * The console keeps its single-use refresh token in the HttpOnly
 * `tg_refable_refresh` cookie, and the page-visible part (`refable-auth` in
 * localStorage) carries only the short-lived access token. Every refresh
 * rotates the cookie and the website consumes the same token, so the extension
 * must:
 *
 * 1. always post an **empty** body and let the browser store the rotated
 *    cookie (an explicit Cookie header with `credentials: "omit"` — the
 *    Cubence DNR pattern — would consume the website's token without updating
 *    the jar and silently log the user out);
 * 2. mint at most one access token per operation, sharing it across that
 *    operation's nested reads and writes, and coalesce concurrent mints for the
 *    same browser cookie jar and serialize rotations across extension contexts;
 * 3. retry a "token already used" rejection exactly once, because the website
 *    may have rotated the cookie between our read and our request.
 *
 * A minted token lives only as long as the operations it served: the console
 * session can be replaced at any time, and a cached bearer would then describe
 * a stale account instead of the real session state.
 */

const REFABLE_REFRESH_TIMEOUT_MS = 15_000

const isReusedRefreshToken = (error: unknown): boolean =>
  error instanceof ApiError &&
  !error.unattributedMessage &&
  error.statusCode === 401 &&
  /已被使用或失效|already used/i.test(error.message)

/** One cookie-backed refresh; the browser stores the rotated cookie itself. */
async function mintAccessToken(request: ApiServiceRequest): Promise<string> {
  // The ambient cookie identifies this shared operation. Each subscriber can
  // stop waiting without interrupting the browser's cookie rotation.
  const refreshRequest = {
    ...request,
    auth: { ...request.auth, userId: undefined },
    abortSignal: undefined,
    abortDeadline: undefined,
    fetchObserver: undefined,
    requestTimeoutMs: REFABLE_REFRESH_TIMEOUT_MS,
  }
  const data = await fetchRefableData(
    refreshRequest,
    REFABLE_ENDPOINTS.AuthRefresh,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    },
  )
  if (!isRecord(data))
    return invalidRefableResponse(REFABLE_ENDPOINTS.AuthRefresh)
  const accessToken = data.access_token
  if (typeof accessToken !== "string" || !accessToken.trim())
    return invalidRefableResponse(REFABLE_ENDPOINTS.AuthRefresh)
  return accessToken.trim()
}

const inFlightMints = new Map<string, Promise<string>>()
/** One operation's minted token, reused by its nested calls. */
const operationTokens = new WeakMap<ApiServiceRequest, string>()

/** Mints, or joins, one refresh for this console session. */
async function acquireAccessToken(request: ApiServiceRequest): Promise<string> {
  const origin = new URL(request.baseUrl).origin
  const key = JSON.stringify([
    origin,
    request.fetchContext?.incognito === true,
    request.fetchContext?.cookieStoreId ?? null,
  ])
  const existing = inFlightMints.get(key)
  if (existing) return await existing

  const mint = withExtensionStorageWriteLock(
    `${STORAGE_LOCKS.REFABLE_SESSION_REFRESH}:${origin}`,
    async () => {
      try {
        return await mintAccessToken(request)
      } catch (error) {
        if (!isReusedRefreshToken(error)) throw error
        // The website can still rotate its own cookie. Retry once so the
        // browser can send the updated value.
        return await mintAccessToken(request)
      }
    },
  ).finally(() => {
    inFlightMints.delete(key)
  })

  inFlightMints.set(key, mint)
  return await mint
}

/**
 * Runs one console operation with a single access token shared by its nested
 * calls. A caller-supplied bearer (a stored credential) is always used as-is.
 */
export async function withRefableSession<TRequest extends ApiServiceRequest, T>(
  request: TRequest,
  run: (request: TRequest) => Promise<T>,
): Promise<T> {
  requireRefableConsoleRequest(request, REFABLE_ENDPOINTS.AuthMe)
  const supplied = request.auth.accessToken?.trim()
  if (supplied) return run(request)
  const fromOperation = operationTokens.get(request)
  const accessToken =
    fromOperation ??
    (await runAbortableTask(
      () => {
        request.abortDeadline?.start()
        return acquireAccessToken(request)
      },
      {
        signals: [request.abortSignal, request.abortDeadline?.signal],
        timeoutMs: request.abortDeadline ? undefined : request.requestTimeoutMs,
      },
    ))
  operationTokens.set(request, accessToken)
  return run({
    ...request,
    auth: { ...request.auth, accessToken },
  } as TRequest)
}

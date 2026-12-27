import { SITE_TYPES } from "~/constants/siteType"
import { APIONE_ORIGIN } from "~/services/accountSiteDefinitions/identifiers"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import {
  reportSiteRateLimit,
  reserveSiteRequestTokenInLease,
  resolveSiteRequestLimitKey,
  withSiteApiRequestTask,
} from "~/services/apiTransport/siteRequestLimiter"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { executeIsolatedFunction } from "~/utils/browser/scripting"

import { withApioneConsole } from "./console"

type Operation<Body = Record<string, unknown>> = {
  path:
    | "/pricing-groups"
    | "/api-keys"
    | "/announcements"
    | "/referral"
    | `/api-keys/${number}`
  method?: "POST" | "PATCH" | "DELETE"
  body?: Body
}

type PersonalResult = {
  status: number
  retryAfter?: string
  dispatched?: boolean
  data?: unknown
}

// Each operation owns a fresh temporary tab. Only that document's isolated
// world can consume its pending request, once. Navigation drops the callback.
type IsolatedConsole = typeof globalThis & {
  [key: string]: (() => Promise<PersonalResult>) | undefined
}

/** Keep the verified session inside the isolated world while the extension checks admission. */
async function preparePersonalOperation(
  origin: string,
  email: string,
  operation: Operation<string>,
  dispatchId: string,
): Promise<PersonalResult> {
  if (location.origin !== origin || !email) return { status: 401 }
  const session = localStorage.getItem("apione.memberAccessToken")
  if (!session) return { status: 401 }
  const headers = { Authorization: "Bearer " + session }
  const options = {
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    headers,
  } as const
  const status = (response: Response) => ({
    status: response.status,
    retryAfter:
      response.status === 429
        ? (response.headers.get("retry-after") ?? undefined)
        : undefined,
  })
  const identity = await fetch("/maxx-api/auth/session", options).catch(
    () => null,
  )
  if (!identity) return { status: 503 }
  if (!identity.ok) return status(identity)
  // An interrupted identity response precedes any key write. Keep the editor retryable.
  const identityBody = await identity.json().catch(() => null)
  if (!identityBody) return { status: 503 }
  const user = identityBody.data?.user
  if (user?.email !== email) return { status: 401 }
  const isolated = globalThis as IsolatedConsole
  isolated[dispatchId] = async () => {
    if (localStorage.getItem("apione.memberAccessToken") !== session)
      return { status: 401 }
    // Personal is workspace zero. Never inherit a selected team's project.
    const workspace = localStorage.getItem(
      "apione.current-organization-id:" + user.id,
    )
    if (workspace && workspace !== "0") return { status: 403 }
    const { method, body, path } = operation
    const response = await fetch("/maxx-api" + path, {
      ...options,
      method: method ?? "GET",
      headers: {
        ...headers,
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(method === "POST"
          ? { "Idempotency-Key": crypto.randomUUID() }
          : {}),
      },
      body,
    })
    if (!response.ok || method === "DELETE")
      return { dispatched: true, ...status(response) }
    return {
      dispatched: true,
      status: response.status,
      data: (await response.json().catch(() => null))?.data,
    }
  }
  return { status: 200 }
}

/** Consume the pending action only in the same temporary document. */
async function dispatchPersonalOperation(
  dispatchId: string,
): Promise<PersonalResult> {
  const isolated = globalThis as IsolatedConsole
  const dispatch = isolated[dispatchId]
  delete isolated[dispatchId]
  return dispatch ? dispatch() : { status: 401 }
}

/** Charge and revalidate the shared lease across both network requests. */
function runPersonalOperation(
  request: ApiServiceRequest,
  operation: Operation,
) {
  return withApioneConsole(async (id) => {
    // The outer lease covers the operation. Charge auth/session separately
    // without taking a second slot or admitting a queued background write.
    const current = await reserveSiteRequestTokenInLease(
      APIONE_ORIGIN,
      request.abortSignal,
      request.requestScheduling,
    )
    const checkAdmission = () => {
      request.abortSignal?.throwIfAborted()
      if (!current())
        throw new ApiError("APIONE request paused before dispatch")
    }
    checkAdmission()
    const dispatchId = crypto.randomUUID()
    const identity = await executeIsolatedFunction(
      id,
      preparePersonalOperation,
      [
        APIONE_ORIGIN,
        String(request.auth.userId ?? ""),
        // Chromium can drop null properties from injected arguments. APIONE
        // requires an explicit expiresAt: null to clear a fixed deadline.
        { ...operation, body: JSON.stringify(operation.body) },
        dispatchId,
      ],
    )
    if (!identity || identity.status !== 200) {
      if (identity?.status === 429)
        reportSiteRateLimit(
          resolveSiteRequestLimitKey(APIONE_ORIGIN),
          identity.retryAfter,
        )
      return identity
    }
    checkAdmission()
    // Keep background creation queued and stoppable during the identity read.
    // Only claim the write once the console and request budget are ready.
    if (operation.method && request.beforeMutationDispatch) {
      await request.beforeMutationDispatch()
      checkAdmission()
    }
    const result = await executeIsolatedFunction(
      id,
      dispatchPersonalOperation,
      [dispatchId],
    ).catch((error) => {
      if (operation.method) request.observer?.onDispatch()
      throw error
    })
    if (result?.status === 429)
      reportSiteRateLimit(
        resolveSiteRequestLimitKey(APIONE_ORIGIN),
        result.retryAfter,
      )
    if (!operation.method || !request.observer) return result
    // The isolated script cannot call extension callbacks. Relay its evidence;
    // a lost bridge response cannot prove the write never reached APIONE.
    const observer = request.observer
    if (!result || result.dispatched) {
      observer.onDispatch()
      if (result) {
        observer.onResponse()
        if (result.status >= 200 && result.status < 300)
          observer.onMutationAccepted?.()
      }
    }
    return result
  })
}

/** Bind each action to the saved owner, including after an editor was opened. */
export async function personalRequest<T>(
  request: ApiServiceRequest,
  operation: Operation,
): Promise<T> {
  if (new URL(request.baseUrl).origin !== APIONE_ORIGIN)
    throw new ApiError("Invalid APIONE console origin")
  const result = await withSiteApiRequestTask(
    APIONE_ORIGIN,
    () => runPersonalOperation(request, operation),
    request.abortSignal,
    request.requestScheduling,
    SITE_TYPES.APIONE,
  )
  if (result?.status === 401)
    throw new ApiError(
      "Sign in to the saved APIONE account",
      401,
      operation.path,
      API_ERROR_CODES.HTTP_401,
    )
  if (!result || result.status >= 400)
    throw new ApiError(
      "APIONE personal workspace request failed",
      result?.status,
      operation.path,
    )
  if (operation.method !== "DELETE" && !result.data)
    throw new ApiError("Invalid APIONE response")
  return result.data as T
}

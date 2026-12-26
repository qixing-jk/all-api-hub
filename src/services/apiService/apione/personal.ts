import { APIONE_ORIGIN } from "~/services/accountSiteDefinitions/identifiers"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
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

/** Executed in the isolated world. Console authorization stays on the website. */
async function personalOperation(
  origin: string,
  email: string,
  operation: Operation<string>,
) {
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
  const identity = await fetch("/maxx-api/auth/session", options).catch(
    () => null,
  )
  if (!identity) return { status: 503 }
  if (!identity.ok) return { status: identity.status }
  // An interrupted identity response precedes any key write. Keep the editor retryable.
  const identityBody = await identity.json().catch(() => null)
  if (!identityBody) return { status: 503 }
  const user = identityBody.data?.user
  if (user?.email !== email) return { status: 401 }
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
      ...(method === "POST" ? { "Idempotency-Key": crypto.randomUUID() } : {}),
    },
    body,
  })
  if (!response.ok || method === "DELETE")
    return { dispatched: true, status: response.status }
  return {
    dispatched: true,
    status: response.status,
    data: (await response.json().catch(() => null))?.data,
  }
}

/** Bind each action to the saved owner, including after an editor was opened. */
export async function personalRequest<T>(
  request: ApiServiceRequest,
  operation: Operation,
): Promise<T> {
  if (new URL(request.baseUrl).origin !== APIONE_ORIGIN)
    throw new ApiError("Invalid APIONE console origin")
  const result = await withApioneConsole(async (id) => {
    request.abortSignal?.throwIfAborted()
    // The isolated operation dispatches outside the shared transport. Admit
    // writes here so the background job can capture the one-time response.
    if (operation.method) await request.beforeMutationDispatch?.()
    const result = await executeIsolatedFunction(id, personalOperation, [
      APIONE_ORIGIN,
      String(request.auth.userId ?? ""),
      // Chromium can drop null properties from injected arguments. APIONE
      // requires an explicit expiresAt: null to clear a fixed deadline.
      { ...operation, body: JSON.stringify(operation.body) },
    ]).catch((error) => {
      if (operation.method) request.observer?.onDispatch()
      throw error
    })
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

import {
  NEW_API_DASHBOARD_AUTH_REFRESH_PATH,
  parseNewApiDashboardAuthBundleResponse,
} from "~/services/apiService/newApi/dashboardAuth"
import { resolveNewApiFamilyEndpoint } from "~/services/apiService/newApiFamily/dialect"
import {
  readNewApiDashboardSessionAuth,
  rememberVerifiedNewApiDashboardSession,
} from "~/services/apiService/newApiFamily/passwordUi"
import { decodeNewApiResponseError } from "~/services/apiService/newApiFamily/responseError"
import { composeAbortSignals } from "~/services/apiTransport/abortableTask"
import { mapCompatibilityResponse } from "~/services/apiTransport/compatibilityResponse"
import {
  ApiError,
  hasUnattributedMessage,
} from "~/services/apiTransport/errors"
import { isRecord } from "~/utils/core/object"

import {
  NEW_API_TOKEN_ENDPOINTS as ENDPOINTS,
  NEW_API_TOKEN_VERIFICATION_ERRORS as VERIFICATION_ERRORS,
} from "./protocol"
import {
  isTokenSessionChallenge,
  isTokenSessionRejected,
  NewApiTokenSessionError,
  NEW_API_TOKEN_SESSION_ERRORS as SESSION_ERRORS,
} from "./sessionError"

const SESSION_REQUEST_TIMEOUT_MS = 15_000
const PASSKEY_PROMPT_TIMEOUT_MS = 120_000

/** A proxy or challenge response does not establish that the user signed out. */
async function readSessionResponse(response: Response) {
  const text = await response.text()
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    body = text
  }
  return mapCompatibilityResponse(
    {
      ok: response.ok,
      body,
      status: response.status,
      headers: Object.fromEntries(response.headers),
    },
    {
      endpoint: response.url,
      responseType: "json",
      onlyData: false,
      decodeApplicationError: false,
      errorResponseDecoder: decodeNewApiResponseError,
    },
  )
}

const sessionRequests = new Map<string, AbortController>()

/** Stop this recovery attempt without affecting an immediate retry on the same page. */
export function cancelNewApiTokenSession(
  expectedOrigin: unknown,
  requestId: unknown,
) {
  if (expectedOrigin === location.origin && typeof requestId === "string")
    sessionRequests.get(requestId)?.abort()
}

/** Acquire only a modern session from this exact website, never a saved PAT or another identity. */
export async function prepareNewApiTokenSession(
  expectedOrigin: unknown,
  expectedIdentity: unknown,
  requestId?: unknown,
  reconnect = false,
) {
  if (
    expectedOrigin !== location.origin ||
    typeof expectedIdentity !== "string" ||
    !expectedIdentity
  )
    throw new Error(VERIFICATION_ERRORS.INVALID_CONTEXT)
  let controller: AbortController | undefined
  if (typeof requestId === "string") {
    controller = new AbortController()
    sessionRequests.set(requestId, controller)
  }
  try {
    return await acquireSession(expectedIdentity, reconnect, controller?.signal)
  } catch (error) {
    if (!(error instanceof ApiError)) throw error
    if (isTokenSessionChallenge(error))
      throw new NewApiTokenSessionError(SESSION_ERRORS.CHALLENGE)
    throw new NewApiTokenSessionError(
      isTokenSessionRejected(error)
        ? SESSION_ERRORS.LOGIN_REQUIRED
        : SESSION_ERRORS.UNAVAILABLE,
    )
  } finally {
    if (typeof requestId === "string") sessionRequests.delete(requestId)
  }
}

/** Recheck the cached identity or refresh once, retaining only a verified, active result. */
async function acquireSession(
  expectedIdentity: string,
  reconnect: boolean,
  signal?: AbortSignal,
) {
  const request = async (url: string, options: RequestInit) => {
    signal?.throwIfAborted()
    const abort = composeAbortSignals([
      signal,
      AbortSignal.timeout(SESSION_REQUEST_TIMEOUT_MS),
    ])
    try {
      const response = await fetch(url, { ...options, signal: abort.signal })
      if (
        options.method === "POST" &&
        (response.status === 404 || response.status === 405)
      )
        throw new NewApiTokenSessionError(SESSION_ERRORS.UNSUPPORTED)
      return await readSessionResponse(response)
    } finally {
      abort.dispose()
    }
  }
  const remembered = readNewApiDashboardSessionAuth(location.origin)
  const cached =
    remembered && String(remembered.data.user.id) === expectedIdentity
      ? remembered
      : null
  const refresh = () =>
    request(
      resolveNewApiFamilyEndpoint(
        location.origin,
        NEW_API_DASHBOARD_AUTH_REFRESH_PATH,
        "POST",
      ),
      {
        method: "POST",
        credentials: "include",
        redirect: "error",
      },
    )
  const readBundle = (envelope: unknown) => {
    const parsed = parseNewApiDashboardAuthBundleResponse(envelope)
    if (parsed.kind !== "valid" || parsed.bundle.user.id == null)
      throw new NewApiTokenSessionError(SESSION_ERRORS.UNAVAILABLE)
    if (String(parsed.bundle.user.id) !== expectedIdentity)
      throw new NewApiTokenSessionError(SESSION_ERRORS.IDENTITY_MISMATCH)
    return parsed.bundle
  }
  let session = readBundle(cached ?? (await refresh()))
  const readIdentity = (token: string) =>
    request(ENDPOINTS.SELF, {
      credentials: "omit",
      redirect: "error",
      headers: { Authorization: `Bearer ${token}` },
    })
  let self: unknown
  try {
    self = await readIdentity(session.token)
  } catch (error) {
    if (
      !cached ||
      !(error instanceof ApiError) ||
      isTokenSessionChallenge(error)
    )
      throw error
    // A missing code or a verbatim echo of the HTTP status adds no reason
    // for the rejection. Only manual reconnect may refresh on that evidence.
    const retryUnconfirmed =
      reconnect &&
      error.statusCode === 401 &&
      hasUnattributedMessage(error) &&
      (!error.upstreamCode || error.upstreamCode === String(error.statusCode))
    if (!isTokenSessionRejected(error) && !retryUnconfirmed) throw error
    session = readBundle(await refresh())
    self = await readIdentity(session.token)
  }
  if (
    !isRecord(self) ||
    self.success !== true ||
    !isRecord(self.data) ||
    self.data.id == null
  )
    throw new NewApiTokenSessionError(SESSION_ERRORS.UNAVAILABLE)
  if (String(self.data.id) !== expectedIdentity)
    throw new NewApiTokenSessionError(SESSION_ERRORS.IDENTITY_MISMATCH)
  signal?.throwIfAborted()
  rememberVerifiedNewApiDashboardSession(session)
  return session
}

const passkeyRequests = new Map<string, AbortController>()

/** Release only this operation's native WebAuthn prompt. */
export function cancelNewApiTokenPasskey(
  expectedOrigin: unknown,
  requestId: unknown,
) {
  if (expectedOrigin === location.origin && typeof requestId === "string")
    passkeyRequests.get(requestId)?.abort()
}

/** WebAuthn executes in the relying party's document, not in the extension origin. */
export async function requestNewApiTokenPasskey(
  expectedOrigin: unknown,
  raw: unknown,
  requestId: unknown,
) {
  if (
    expectedOrigin !== location.origin ||
    !raw ||
    typeof raw !== "object" ||
    typeof requestId !== "string" ||
    !requestId
  )
    throw new Error("INVALID_PASSKEY_CONTEXT")
  if (passkeyRequests.size) throw new Error("PASSKEY_REQUEST_BUSY")
  const options = raw as { publicKey?: Record<string, unknown> } & Record<
    string,
    unknown
  >
  const value = options.publicKey ?? options
  const decode = (input: string) =>
    Uint8Array.from(atob(input.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
      c.charCodeAt(0),
    )
  const encode = (input: ArrayBuffer | null) =>
    input
      ? btoa(
          Array.from(new Uint8Array(input), (c) => String.fromCharCode(c)).join(
            "",
          ),
        )
          .replace(/\+/g, "-")
          .replace(/\//g, "_")
          .replace(/=+$/g, "")
      : null
  const publicKey = {
    ...value,
    challenge: decode(String(value.challenge)),
    allowCredentials: Array.isArray(value.allowCredentials)
      ? value.allowCredentials.map((credential) => ({
          ...credential,
          id: decode(credential.id),
        }))
      : undefined,
  } as PublicKeyCredentialRequestOptions
  const controller = new AbortController()
  const abort = composeAbortSignals([
    controller.signal,
    AbortSignal.timeout(PASSKEY_PROMPT_TIMEOUT_MS),
  ])
  passkeyRequests.set(requestId, controller)
  let credential: PublicKeyCredential | null
  try {
    credential = (await navigator.credentials.get({
      publicKey,
      signal: abort.signal,
    })) as PublicKeyCredential | null
  } catch (error) {
    if (
      !abort.signal?.aborted &&
      error instanceof DOMException &&
      error.name === "NotAllowedError"
    )
      return null
    throw error
  } finally {
    abort.dispose()
    passkeyRequests.delete(requestId)
  }
  if (!credential) return null
  const assertion = credential.response as AuthenticatorAssertionResponse
  return {
    id: credential.id,
    rawId: encode(credential.rawId),
    type: credential.type,
    authenticatorAttachment: credential.authenticatorAttachment,
    response: {
      clientDataJSON: encode(assertion.clientDataJSON),
      authenticatorData: encode(assertion.authenticatorData),
      signature: encode(assertion.signature),
      userHandle: encode(assertion.userHandle),
    },
    clientExtensionResults: credential.getClientExtensionResults(),
  }
}

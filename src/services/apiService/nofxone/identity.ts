import type { UserInfo } from "~/services/apiAdapters/contracts/accountBootstrap"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"

import { NOFXONE_ENDPOINTS, NOFXONE_SESSION_HTTP } from "./constants"
import { readNofxone } from "./transport"

export type NofxoneIdentity = {
  id: string
  username: string
}

/** Better Auth returns both objects only for an authenticated session. */
export function parseNofxoneIdentity(body: unknown): NofxoneIdentity | null {
  if (!isRecord(body) || !isRecord(body.session) || !isRecord(body.user))
    return null
  const session = body.session
  const user = body.user
  if (typeof user.id !== "string" || !user.id.trim()) return null
  if (
    typeof session.userId !== "string" ||
    session.userId.trim() !== user.id.trim()
  )
    return null
  const username =
    typeof user.name === "string" && user.name.trim()
      ? user.name.trim()
      : typeof user.email === "string" && user.email.trim()
        ? user.email.trim()
        : ""
  if (!username) return null
  return { id: user.id.trim(), username }
}

/** Only Better Auth's explicit null is evidence that the session ended. */
export class NofxoneSignedOutError extends ApiError {}

/** Reads and verifies the live Better Auth identity against the saved account. */
export async function fetchNofxoneIdentity(
  request: ApiServiceRequest,
): Promise<NofxoneIdentity> {
  const body = await readNofxone(request, NOFXONE_ENDPOINTS.Identity)
  const identity = parseNofxoneIdentity(body)
  if (!identity) {
    // Preserve the existing public 401 for incomplete identities.
    const SessionError = body === null ? NofxoneSignedOutError : ApiError
    throw new SessionError(
      "NofxOne console session unavailable",
      NOFXONE_SESSION_HTTP.Unauthorized,
      NOFXONE_ENDPOINTS.Identity,
      API_ERROR_CODES.HTTP_401,
    )
  }
  if (
    request.auth.userId !== undefined &&
    String(request.auth.userId) !== identity.id
  )
    throw new ApiError(
      "NofxOne account identity mismatch",
      undefined,
      NOFXONE_ENDPOINTS.Identity,
      API_ERROR_CODES.ACCOUNT_IDENTITY_MISMATCH,
    )
  return identity
}

/** Adapts the verified console identity to the account bootstrap contract. */
export async function fetchNofxoneUserInfo(
  request: ApiServiceRequest,
): Promise<UserInfo> {
  const identity = await fetchNofxoneIdentity(request)
  return { id: identity.id, username: identity.username, access_token: null }
}

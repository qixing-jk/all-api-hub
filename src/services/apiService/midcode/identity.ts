import type { UserInfo } from "~/services/apiAdapters/contracts/accountBootstrap"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"

import { MIDCODE_ENDPOINTS } from "./constants"
import { fetchMidcodeObject, invalidMidcodeResponse } from "./transport"

export type MidcodeIdentity = {
  id: number
  username: string
  email: string
  role: string
  group: string
}

/** `/api/user/profile` answers the identity fields without an envelope. */
export function parseMidcodeProfile(body: unknown): MidcodeIdentity {
  const endpoint = MIDCODE_ENDPOINTS.Profile
  if (!isRecord(body)) return invalidMidcodeResponse(endpoint)
  if (
    typeof body.id !== "number" ||
    !Number.isSafeInteger(body.id) ||
    body.id <= 0 ||
    typeof body.username !== "string" ||
    !body.username.trim()
  )
    return invalidMidcodeResponse(endpoint)
  return {
    id: body.id,
    username: body.username.trim(),
    email: typeof body.email === "string" ? body.email.trim() : "",
    role: typeof body.role === "string" ? body.role : "",
    group: typeof body.group === "string" ? body.group : "",
  }
}

/** Verifies the live console identity and rejects a mismatched saved account. */
export async function fetchMidcodeIdentity(
  request: ApiServiceRequest,
): Promise<MidcodeIdentity> {
  const identity = parseMidcodeProfile(
    await fetchMidcodeObject(request, MIDCODE_ENDPOINTS.Profile),
  )
  if (
    request.auth.userId !== undefined &&
    String(request.auth.userId) !== String(identity.id)
  )
    throw new ApiError(
      "MidCode account identity mismatch",
      undefined,
      MIDCODE_ENDPOINTS.Profile,
      API_ERROR_CODES.ACCOUNT_IDENTITY_MISMATCH,
    )
  return identity
}

/** Normalizes only verified live identity into the onboarding contract. */
export async function fetchMidcodeUserInfo(
  request: ApiServiceRequest,
): Promise<UserInfo> {
  const identity = await fetchMidcodeIdentity(request)
  return {
    id: String(identity.id),
    username: identity.username,
    access_token: null,
  }
}

/** Reads the non-negative finite credit amount of a balance/statistics payload. */
function readMidcodeCredits(
  body: Record<string, unknown>,
  key: string,
  endpoint: string,
): number {
  const value = body[key]
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0)
    return invalidMidcodeResponse(endpoint)
  return value
}

/**
 * Reads the stored credit and its CNY rendering from `/api/user/balance`.
 */
export async function fetchMidcodeBalance(request: ApiServiceRequest) {
  const body = await fetchMidcodeObject(request, MIDCODE_ENDPOINTS.Balance)
  return {
    credits: readMidcodeCredits(
      body,
      "balance_credits",
      MIDCODE_ENDPOINTS.Balance,
    ),
    /**
     * The site's own CNY rendering of the same credit. It is kept as a
     * cross-check only; it is never added to the credit amount.
     */
    cny:
      typeof body.balance_cny === "number" && Number.isFinite(body.balance_cny)
        ? body.balance_cny
        : null,
  }
}

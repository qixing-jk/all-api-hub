import { parseDecimal } from "~/services/amounts/decimal"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { toOptionalFiniteNumber } from "~/utils/core/number"
import { isRecord } from "~/utils/core/object"

import { REFABLE_ENDPOINTS } from "./constants"
import { withRefableSession } from "./session"
import { fetchRefableData, invalidRefableResponse } from "./transport"

export type RefableIdentity = {
  id: number
  /** Provider-owned UUID; secondary evidence that is never the primary key. */
  uuid: string
  username: string
  email: string
  /** Stored cash balance as a decimal USD string. */
  balanceUsd: string
  usedAmountUsd: number
  status: number
}

/**
 * The console identifies an account by its numeric user id. Amounts arrive as
 * decimal USD strings (`"0.000000"`), so coercion keeps the native meaning.
 * Accepts either the envelope or its unwrapped `data` object.
 */
export function parseRefableIdentity(body: unknown): RefableIdentity {
  const endpoint = REFABLE_ENDPOINTS.AuthMe
  const user = isRecord(body) && isRecord(body.data) ? body.data : body
  if (!isRecord(user)) return invalidRefableResponse(endpoint)
  const balanceUsd = parseDecimal(user.balance)
  const usedAmountUsd = toOptionalFiniteNumber(user.used_amount)
  if (
    typeof user.id !== "number" ||
    !Number.isSafeInteger(user.id) ||
    user.id <= 0 ||
    typeof user.username !== "string" ||
    !user.username.trim() ||
    (user.uuid !== undefined && typeof user.uuid !== "string") ||
    (user.email !== undefined && typeof user.email !== "string") ||
    balanceUsd === undefined ||
    usedAmountUsd === undefined ||
    (user.status !== undefined && typeof user.status !== "number")
  )
    return invalidRefableResponse(endpoint)
  return {
    id: user.id,
    uuid: typeof user.uuid === "string" ? user.uuid : "",
    username: user.username.trim(),
    email: typeof user.email === "string" ? user.email : "",
    balanceUsd,
    usedAmountUsd,
    status: typeof user.status === "number" ? user.status : 1,
  }
}

/** Verify the live endpoint before any account read or mutation. */
export async function fetchRefableIdentity(
  request: ApiServiceRequest,
): Promise<RefableIdentity> {
  return withRefableSession(request, async (scoped) => {
    const user = parseRefableIdentity(
      await fetchRefableData(scoped, REFABLE_ENDPOINTS.AuthMe),
    )
    if (
      scoped.auth.userId !== undefined &&
      String(scoped.auth.userId) !== String(user.id)
    )
      throw new ApiError(
        "Refable account identity mismatch",
        undefined,
        REFABLE_ENDPOINTS.AuthMe,
        API_ERROR_CODES.ACCOUNT_IDENTITY_MISMATCH,
      )
    return user
  })
}

/** Normalize only verified live identity into the onboarding contract. */
export async function fetchRefableUserInfo(
  request: ApiServiceRequest,
): Promise<{ id: string; username: string; access_token: null }> {
  const user = await fetchRefableIdentity(request)
  return { id: String(user.id), username: user.username, access_token: null }
}

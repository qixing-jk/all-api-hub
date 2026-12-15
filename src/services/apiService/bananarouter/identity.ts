import type { UserInfo } from "~/services/apiAdapters/contracts/accountBootstrap"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"

import { BANANAROUTER_ENDPOINTS } from "./constants"
import { fetchBananaRouterData, invalidBananaRouterResponse } from "./transport"

export type BananaRouterIdentity = {
  id: number
  username: string
  email: string
  /** Stored CNY credit; the console renders it with `¥`. */
  balance: number
  creditLimit: number
  role: string
  status: number
  createdAt: string
  lastLoginAt: string | null
}

/**
 * Reads `/api/user/profile`. `balance` is the account's **stored credit** in
 * CNY (payments are denominated in CNY cents); it is not an expiring bonus and
 * not a USD wallet, so no unit conversion happens here.
 */
export function parseBananaRouterIdentity(body: unknown): BananaRouterIdentity {
  const endpoint = BANANAROUTER_ENDPOINTS.Profile
  if (!isRecord(body)) return invalidBananaRouterResponse(endpoint)
  if (
    typeof body.id !== "number" ||
    !Number.isSafeInteger(body.id) ||
    body.id <= 0 ||
    typeof body.username !== "string" ||
    !body.username.trim() ||
    typeof body.balance !== "number" ||
    !Number.isFinite(body.balance)
  )
    return invalidBananaRouterResponse(endpoint)

  const text = (value: unknown) => (typeof value === "string" ? value : "")
  return {
    id: body.id,
    username: body.username.trim(),
    email: text(body.email),
    balance: body.balance,
    creditLimit:
      typeof body.creditLimit === "number" && Number.isFinite(body.creditLimit)
        ? body.creditLimit
        : 0,
    role: text(body.role),
    status: typeof body.status === "number" ? body.status : 0,
    createdAt: text(body.createdAt),
    lastLoginAt: typeof body.lastLoginAt === "string" ? body.lastLoginAt : null,
  }
}

/** Verifies the live console identity before any read or mutation. */
export async function fetchBananaRouterIdentity(
  request: ApiServiceRequest,
): Promise<BananaRouterIdentity> {
  const identity = parseBananaRouterIdentity(
    await fetchBananaRouterData(request, BANANAROUTER_ENDPOINTS.Profile),
  )
  if (
    request.auth.userId !== undefined &&
    String(request.auth.userId) !== String(identity.id)
  )
    throw new ApiError(
      "BananaRouter account identity mismatch",
      undefined,
      BANANAROUTER_ENDPOINTS.Profile,
      API_ERROR_CODES.ACCOUNT_IDENTITY_MISMATCH,
    )
  return identity
}

/** Normalizes verified live identity into the onboarding contract. */
export async function fetchBananaRouterUserInfo(
  request: ApiServiceRequest,
): Promise<UserInfo> {
  const identity = await fetchBananaRouterIdentity(request)
  return {
    id: String(identity.id),
    username: identity.username,
    access_token: null,
  }
}

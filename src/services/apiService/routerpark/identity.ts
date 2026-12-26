import type { UserInfo } from "~/services/apiAdapters/contracts/accountBootstrap"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import type { ApiServiceRequest } from "~/services/apiTransport/type"

import { ROUTERPARK_ENDPOINTS } from "./constants"
import {
  parseRouterParkIdentity,
  type RouterParkIdentity,
} from "./identityPayload"
import { readRouterPark, withRouterParkSession } from "./transport"

/** Verify the live session before any account read or mutation. */
export async function fetchRouterParkIdentity(
  request: ApiServiceRequest,
): Promise<RouterParkIdentity> {
  const user = parseRouterParkIdentity(
    await readRouterPark(request, ROUTERPARK_ENDPOINTS.Identity),
  )
  if (!user) {
    throw new ApiError(
      "Router Park console session unavailable",
      401,
      ROUTERPARK_ENDPOINTS.Identity,
      API_ERROR_CODES.HTTP_401,
    )
  }
  if (
    request.auth.userId !== undefined &&
    String(request.auth.userId) !== user.id
  )
    throw new ApiError(
      "Router Park account identity mismatch",
      undefined,
      ROUTERPARK_ENDPOINTS.Identity,
      API_ERROR_CODES.ACCOUNT_IDENTITY_MISMATCH,
    )
  return user
}

/** Verify identity with the same Cookie snapshot used by the account operation. */
export function withRouterParkAccountSession<
  TRequest extends ApiServiceRequest,
  TResult,
>(
  request: TRequest,
  run: (request: TRequest, identity: RouterParkIdentity) => Promise<TResult>,
): Promise<TResult> {
  return withRouterParkSession(request, async (scoped) =>
    run(scoped, await fetchRouterParkIdentity(scoped)),
  )
}

/** Normalize only verified live identity into the onboarding contract. */
export async function fetchRouterParkUserInfo(
  request: ApiServiceRequest,
): Promise<UserInfo> {
  const user = await fetchRouterParkIdentity(request)
  return {
    id: user.id,
    username: user.username,
    access_token: null,
  }
}

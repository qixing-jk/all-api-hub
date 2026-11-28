import type { UserInfo } from "~/services/apiAdapters/contracts/accountBootstrap"
import type { ApiServiceRequest } from "~/services/apiTransport/type"

import { TEAMO_ROUTER_ENDPOINTS } from "./constants"
import {
  encodeTeamorouterCredentials,
  parseTeamorouterCredentials,
} from "./credentials"
import {
  createTeamorouterIdentityMismatchError,
  parseTeamorouterIdentity,
  type TeamorouterIdentity,
} from "./parsing"
import { fetchTeamorouterPayload } from "./transport"

export type { TeamorouterIdentity } from "./parsing"

/** Reads identity and refuses a payload that belongs to another saved account. */
export async function fetchTeamorouterIdentity(
  request: ApiServiceRequest,
): Promise<TeamorouterIdentity> {
  const identity = parseTeamorouterIdentity(
    await fetchTeamorouterPayload(request, TEAMO_ROUTER_ENDPOINTS.Identity),
  )
  if (
    request.auth.userId !== undefined &&
    String(request.auth.userId) !== identity.userId
  )
    throw createTeamorouterIdentityMismatchError(
      TEAMO_ROUTER_ENDPOINTS.Identity,
    )
  return identity
}

/** Normalizes only verified live identity into the onboarding contract. */
export async function fetchTeamorouterUserInfo(
  request: ApiServiceRequest,
): Promise<UserInfo> {
  const identity = await fetchTeamorouterIdentity(request)
  return {
    id: identity.userId,
    username: identity.username,
    access_token: null,
  }
}

/** Admits a supplied pair only when each credential resolves to the same account. */
export async function verifyTeamorouterCredentials(
  request: ApiServiceRequest,
): Promise<TeamorouterIdentity> {
  const { apiKey, consoleToken } = parseTeamorouterCredentials(
    request.auth.accessToken,
  )
  const identity = await fetchTeamorouterIdentity(
    apiKey
      ? { ...request, auth: { ...request.auth, accessToken: apiKey } }
      : request,
  )
  if (apiKey && consoleToken) {
    await fetchTeamorouterIdentity({
      ...request,
      auth: {
        ...request.auth,
        userId: identity.userId,
        accessToken: encodeTeamorouterCredentials({ apiKey: "", consoleToken }),
      },
    })
  }
  return identity
}

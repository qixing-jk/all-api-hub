import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"

import { REFABLE_ENDPOINTS } from "./constants"
import { fetchRefableIdentity } from "./identity"
import { withRefableSession } from "./session"
import { fetchRefableData, invalidRefableResponse } from "./transport"

export type RefableInvite = {
  code: string
  /** The console's own canonical invite URL; returned as published. */
  inviteUrl: string
  registered: number
}

/** Read the account's referral code and the console's own share URL. */
export async function fetchRefableInvite(
  request: ApiServiceRequest,
): Promise<RefableInvite> {
  return withRefableSession(request, async (scoped) => {
    await fetchRefableIdentity(scoped)
    const endpoint = REFABLE_ENDPOINTS.Invite
    const data = await fetchRefableData(scoped, endpoint)
    if (
      !isRecord(data) ||
      typeof data.code !== "string" ||
      !data.code.trim() ||
      typeof data.invite_url !== "string" ||
      !data.invite_url.trim()
    )
      return invalidRefableResponse(endpoint)
    const stats = isRecord(data.stats) ? data.stats : {}
    return {
      code: data.code.trim(),
      inviteUrl: data.invite_url.trim(),
      registered:
        typeof stats.registered === "number" &&
        Number.isFinite(stats.registered)
          ? stats.registered
          : 0,
    }
  })
}

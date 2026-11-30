import {
  ROUTERPARK_LOGIN_PATH,
  ROUTERPARK_WEB_ORIGIN,
} from "~/services/accountSiteDefinitions/identifiers"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"

import { ROUTERPARK_ENDPOINTS } from "./constants"
import { withRouterParkAccountSession } from "./identity"
import {
  invalidRouterParkResponse,
  readRouterPark,
  routerParkEnvelopeData,
} from "./transport"

/**
 * The console's own invite card: `/api/user/invite-stats` answers the account's
 * `inviteCode` and the page builds `${origin}/login?aff=<code>` from it.
 */
export async function fetchInviteLink(
  request: ApiServiceRequest,
): Promise<string> {
  return withRouterParkAccountSession(request, async (scoped, user) => {
    const endpoint = `${ROUTERPARK_ENDPOINTS.InviteStats}?userId=${encodeURIComponent(user.id)}`
    const body = await readRouterPark(scoped, endpoint)
    if (
      !isRecord(body) ||
      typeof body.inviteCode !== "string" ||
      !body.inviteCode.trim()
    )
      return invalidRouterParkResponse(endpoint)
    const url = new URL(ROUTERPARK_LOGIN_PATH, ROUTERPARK_WEB_ORIGIN)
    url.searchParams.set("aff", body.inviteCode.trim())
    return url.toString()
  })
}

export type RouterParkCheckInState = {
  totalCheckIns: number
  hasCheckedInToday: boolean
}

/**
 * Read-only check-in status. `/api/user/check-in` is the console's own gate
 * and reports the current account's state without submitting a claim.
 */
export async function fetchCheckInState(
  request: ApiServiceRequest,
): Promise<RouterParkCheckInState> {
  return withRouterParkAccountSession(request, async (scoped) => {
    const endpoint = ROUTERPARK_ENDPOINTS.CheckIn
    const data = routerParkEnvelopeData(
      await readRouterPark(scoped, endpoint),
      endpoint,
    )
    if (
      !isRecord(data) ||
      typeof data.totalCheckIns !== "number" ||
      !Number.isSafeInteger(data.totalCheckIns) ||
      data.totalCheckIns < 0 ||
      typeof data.hasCheckedInToday !== "boolean"
    )
      return invalidRouterParkResponse(endpoint)
    return {
      totalCheckIns: data.totalCheckIns,
      hasCheckedInToday: data.hasCheckedInToday,
    }
  })
}

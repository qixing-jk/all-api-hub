import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"

import { REFABLE_ENDPOINTS } from "./constants"
import { fetchRefableData, invalidRefableResponse } from "./transport"

export type RefableCheckInStatus = {
  enabled: boolean
  checkedInToday: boolean
  streak: number
  /** Reward for today's claim; `null` when the deployment offers none. */
  todayReward: unknown
}

/**
 * The deployment gates its daily grant behind `features.checkin`; the live
 * configuration answers `enabled:false`, so no automated claim is offered.
 * The status route answers without an account bearer, which lets onboarding
 * probe support before a credential is saved.
 */
async function fetchRefableCheckInStatus(
  request: ApiServiceRequest,
): Promise<RefableCheckInStatus> {
  const endpoint = REFABLE_ENDPOINTS.CheckInStatus
  const data = await fetchRefableData(request, endpoint)
  if (!isRecord(data)) return invalidRefableResponse(endpoint)
  return {
    enabled: data.enabled === true,
    checkedInToday: data.checked_in_today === true,
    streak: typeof data.streak === "number" ? data.streak : 0,
    todayReward: data.today_reward ?? null,
  }
}

/** Automated check-in support; false on the live deployment. */
export async function fetchRefableCheckInSupport(
  request: ApiServiceRequest,
): Promise<boolean> {
  return (await fetchRefableCheckInStatus(request)).enabled
}

import { compareDecimal, parseDecimal } from "~/services/amounts/decimal"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"

import {
  WORKBUDDY_CHECK_IN as activity,
  WORKBUDDY_ACTIVITY_RESULTS as results,
  WORKBUDDY_CONSOLE,
} from "./constants"
import {
  postWorkBuddyActivity,
  type WorkBuddyActivityRequest,
  type WorkBuddyClaimAdmission,
} from "./index"
import { readWorkBuddyData } from "./response"

/** Business codes also arrive in HTTP 400 responses. A bare 400 never proves completion. */
async function requestActivity(
  request: ApiServiceRequest,
  operation: WorkBuddyActivityRequest,
) {
  const { ok, body, status } = await postWorkBuddyActivity(request, operation)
  const code = isRecord(body) ? body.code : undefined
  if (ok || status === WORKBUDDY_CONSOLE.BadRequest) {
    if (code === activity.AlreadyChecked)
      return { kind: results.Duplicate } as const
    if (code === activity.Inactive) return { kind: results.Inactive } as const
    if (code === activity.Ineligible)
      return { kind: results.Restricted } as const
  }
  if (status === WORKBUDDY_CONSOLE.Forbidden)
    return { kind: results.Restricted } as const
  if (!ok || (typeof code === "number" && code !== WORKBUDDY_CONSOLE.Success)) {
    throw new ApiError(
      isRecord(body) && typeof body.msg === "string" ? body.msg : "",
      status,
      operation.endpoint,
      ok ? API_ERROR_CODES.BUSINESS_ERROR : API_ERROR_CODES.HTTP_OTHER,
    )
  }
  return { kind: results.Data, data: readWorkBuddyData(body) } as const
}

/** The web menu's checkin-status can be off during an active season. */
export async function fetchWorkBuddyCheckInStatus(request: ApiServiceRequest) {
  const response = await requestActivity(request, { endpoint: activity.Status })
  if (response.kind === results.Duplicate)
    return { active: true, checked: true }
  if (response.kind === results.Inactive) return { active: false }
  if (response.kind === results.Restricted)
    throw new ApiError(
      "WorkBuddy activity restricted",
      WORKBUDDY_CONSOLE.Forbidden,
      activity.Status,
      API_ERROR_CODES.HTTP_403,
    )
  const { data } = response
  if (data?.active === false && typeof data.today_checked_in !== "boolean")
    return { active: false }
  if (
    typeof data?.active !== "boolean" ||
    typeof data.today_checked_in !== "boolean"
  )
    throw new ApiError(
      "Invalid WorkBuddy activity",
      undefined,
      activity.Status,
      API_ERROR_CODES.JSON_PARSE_ERROR,
    )
  return { active: data.active, checked: data.today_checked_in }
}

/** credit includes any bonus. The activity's today_credit is a preview, even before a claim. */
export async function claimWorkBuddyCredits(
  request: ApiServiceRequest,
  admission: WorkBuddyClaimAdmission,
) {
  const response = await requestActivity(request, {
    endpoint: activity.Claim,
    admission,
  })
  if (response.kind !== results.Data) return response
  const { data } = response
  if (data?.credit_delayed === true) return { kind: results.Delayed } as const
  const credit = parseDecimal(data?.credit)
  if (!credit || compareDecimal(credit, "0") <= 0)
    return { kind: results.Unconfirmed } as const
  return { kind: results.Credited, credit } as const
}

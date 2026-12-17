import { fetchApiResponse } from "~/services/apiTransport/request"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { parseDayKey } from "~/utils/core/dayKey"

import { createCheckInCodeEnvelopeParser } from "./codeEnvelope"
import {
  GOGOGO_CHECK_IN_ENDPOINT,
  GOGOGO_CHECK_IN_SOURCE,
  GOGOGO_CHECK_IN_STATUS_ENDPOINT,
  GOGOGO_REWARD_FIELD,
} from "./gogogoCheckInProtocol"
import { postSub2ApiCheckIn } from "./mutationRequest"
import {
  readAuthenticatedCheckInStatus,
  type Sub2ApiCheckInStatusAuth,
} from "./statusAuthentication"
import { executeSub2ApiCheckInWithRecovery } from "./unauthorizedRecovery"

const { parseEnvelopeData, invalidResponse } = createCheckInCodeEnvelopeParser(
  GOGOGO_CHECK_IN_SOURCE,
)

/** The server reports its own day but no reset timezone. Read the status without a timezone override. */
export function fetchGogogoCheckInStatus(
  request: ApiServiceRequest,
  auth?: Sub2ApiCheckInStatusAuth,
) {
  const endpoint = GOGOGO_CHECK_IN_STATUS_ENDPOINT
  return readAuthenticatedCheckInStatus(
    request,
    endpoint,
    async (authenticated) => {
      const response = await fetchApiResponse(authenticated, {
        endpoint,
        options: { method: "GET", cache: "no-store" },
      })
      const data = parseEnvelopeData(response, endpoint)
      // Linxi has the same path but a different challenge and claim contract.
      if (
        typeof data.enabled !== "boolean" ||
        typeof data.checked_in_today !== "boolean" ||
        typeof data.streak_broken !== "boolean" ||
        typeof data.makeup_enabled !== "boolean" ||
        Object.hasOwn(data, "turnstile_required") ||
        typeof data.check_in_date !== "string" ||
        !parseDayKey(data.check_in_date)
      )
        throw invalidResponse(endpoint)
      return {
        enabled: data.enabled,
        checkedInToday: data.checked_in_today,
        periodKey: data.check_in_date,
      }
    },
    auth,
  )
}

/** Only the admission GET may renew authentication. The executor reconciles an ambiguous receipt by GET. */
export function performGogogoCheckIn(
  request: ApiServiceRequest,
  day: string,
  beforeRecoveredMutation?: () => Promise<boolean>,
) {
  const endpoint = GOGOGO_CHECK_IN_ENDPOINT
  return executeSub2ApiCheckInWithRecovery(
    request,
    endpoint,
    async (authenticated) => {
      const response = await postSub2ApiCheckIn(authenticated, endpoint)
      // A duplicate can be returned as just { code: 0, data }.
      const data = parseEnvelopeData(response, endpoint, {
        allowMissingSuccessMessage: true,
      })
      if (
        data.check_in_date !== day ||
        data.checked_in_today !== true ||
        typeof data.already_checked_in !== "boolean"
      )
        throw invalidResponse(endpoint)
      return {
        alreadyChecked: data.already_checked_in,
        rewardAmount: data[GOGOGO_REWARD_FIELD],
      }
    },
    fetchGogogoCheckInStatus,
    { allowAuthenticationRecovery: false, beforeRecoveredMutation },
  )
}

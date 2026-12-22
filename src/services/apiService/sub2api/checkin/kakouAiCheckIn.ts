import { fetchApiResponse } from "~/services/apiTransport/request"
import type { ApiServiceRequest } from "~/services/apiTransport/type"

import { createCheckInCodeEnvelopeParser } from "./codeEnvelope"
import { KAKOU_AI_CHECK_IN_STATUS } from "./kakouAiCheckInProtocol"
import {
  readAuthenticatedCheckInStatus,
  type Sub2ApiCheckInStatusAuth,
} from "./statusAuthentication"

const { parseEnvelopeData, invalidResponse } = createCheckInCodeEnvelopeParser(
  "Kakou AI",
  { preserveHttpStatusForUnknownEnvelope: true },
)

/**
 * Kakou AI serves reward configuration even without a session. Only the
 * account flag proves today's status. A device lock may belong to another user.
 */
export function fetchKakouAiCheckInStatus(
  request: ApiServiceRequest,
  auth?: Sub2ApiCheckInStatusAuth,
) {
  return readAuthenticatedCheckInStatus(
    request,
    KAKOU_AI_CHECK_IN_STATUS,
    async (authenticated) => {
      const response = await fetchApiResponse(authenticated, {
        endpoint: KAKOU_AI_CHECK_IN_STATUS,
        options: { method: "GET", cache: "no-store" },
      })
      const data = parseEnvelopeData(response, KAKOU_AI_CHECK_IN_STATUS)
      if (
        typeof data.checked_in_today !== "boolean" ||
        (data.device_claimed_today !== undefined &&
          typeof data.device_claimed_today !== "boolean")
      )
        throw invalidResponse(KAKOU_AI_CHECK_IN_STATUS)
      return {
        enabled: true,
        deviceClaimedToday:
          !data.checked_in_today && data.device_claimed_today === true,
        checkedInToday: data.checked_in_today,
      }
    },
    auth,
  )
}

import { fetchApiResponse } from "~/services/apiTransport/request"
import type { ApiServiceRequest } from "~/services/apiTransport/type"

import { createCheckInCodeEnvelopeParser } from "./codeEnvelope"
import {
  readAuthenticatedCheckInStatus,
  type Sub2ApiCheckInStatusAuth,
} from "./statusAuthentication"
import { SUIXIANG_CHECK_IN_STATUS } from "./suixiangCheckInProtocol"

const { parseEnvelopeData, invalidResponse } = createCheckInCodeEnvelopeParser(
  "Suixiang",
  { preserveHttpStatusForUnknownEnvelope: true },
)

/** The dashboard shows today_reward both before and after the grant. */
export function fetchSuixiangCheckInStatus(
  request: ApiServiceRequest,
  auth?: Sub2ApiCheckInStatusAuth,
) {
  return readAuthenticatedCheckInStatus(
    request,
    SUIXIANG_CHECK_IN_STATUS,
    async (authenticated) => {
      const response = await fetchApiResponse(authenticated, {
        endpoint: SUIXIANG_CHECK_IN_STATUS,
        options: { method: "GET", cache: "no-store" },
      })
      const data = parseEnvelopeData(response, SUIXIANG_CHECK_IN_STATUS, {
        allowMissingSuccessMessage: true,
      })
      if (
        typeof data.today_signed !== "boolean" ||
        (data.eligible != null && typeof data.eligible !== "boolean")
      )
        throw invalidResponse(SUIXIANG_CHECK_IN_STATUS)
      // Mirror the native visibility rule: signed days remain visible even
      // after eligibility changes. The page defaults missing eligibility to true.
      return {
        enabled: data.today_signed || (data.eligible ?? true),
        checkedInToday: data.today_signed,
        todayReward:
          data.today_signed &&
          typeof data.today_reward === "number" &&
          Number.isFinite(data.today_reward) &&
          data.today_reward >= 0
            ? data.today_reward
            : undefined,
      }
    },
    auth,
  )
}

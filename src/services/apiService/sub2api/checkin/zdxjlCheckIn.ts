import { parseDecimal } from "~/services/amounts/decimal"
import { executeAuthenticatedSub2ApiRequest } from "~/services/apiService/sub2api/auth/authLifecycle"
import { readSub2ApiFailureEnvelope } from "~/services/apiService/sub2api/responseError"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import type {
  ApiServiceRequest,
  ApiTransportResponse,
} from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"

import { createCheckInCodeEnvelopeParser } from "./codeEnvelope"
import { postSub2ApiCheckIn } from "./mutationRequest"
import {
  PASSIVE_CHECK_IN_AUTH,
  readAuthenticatedCheckInStatus,
  type Sub2ApiCheckInStatusAuth,
} from "./statusAuthentication"
import { getCheckInStatusResponse } from "./statusRequest"
import { resolveUserCheckInTimezone } from "./userCheckInProtocol"
import {
  ZDXJL_ACTIVITY_STATUS,
  ZDXJL_CHECK_IN,
  zdxjlStatusRoute,
} from "./zdxjlCheckInProtocol"

const { parseEnvelopeData, invalidResponse } = createCheckInCodeEnvelopeParser(
  "ZDXJL",
  { preserveHttpStatusForUnknownEnvelope: true },
)

/** The site unwraps numeric code 0 and passes uncoded JSON through. */
function readActivity(
  response: ApiTransportResponse<unknown>,
  endpoint: string,
) {
  const { body } = response
  return response.ok && isRecord(body) && !("code" in body)
    ? body
    : parseEnvelopeData(response, endpoint, {
        allowMissingSuccessMessage: true,
      })
}

/** Tickets, spending and the daily draw cap do not govern ordinary check-in. */
export function fetchZdxjlStatus(
  request: ApiServiceRequest,
  auth?: Sub2ApiCheckInStatusAuth,
) {
  return readAuthenticatedCheckInStatus(
    request,
    ZDXJL_ACTIVITY_STATUS,
    async (authenticated) => {
      const resetTimeZone = resolveUserCheckInTimezone()
      const response = await getCheckInStatusResponse(
        authenticated,
        zdxjlStatusRoute(resetTimeZone),
      )
      const data = readActivity(response, ZDXJL_ACTIVITY_STATUS)
      if (typeof data.checked_in_today !== "boolean")
        throw invalidResponse(ZDXJL_ACTIVITY_STATUS)
      return {
        enabled: true,
        checkedInToday: data.checked_in_today,
        resetTimeZone,
      }
    },
    auth,
  )
}

/** Admission owns credential recovery. Never replay a POST to obtain a clearer receipt. */
export function performZdxjlCheckIn(
  request: ApiServiceRequest,
  guard: { beforeDispatch: () => Promise<void>; dispatchDeadlineAt: number },
) {
  return executeAuthenticatedSub2ApiRequest(
    request,
    ZDXJL_CHECK_IN,
    async (authenticated) => {
      const response = await postSub2ApiCheckIn(authenticated, ZDXJL_CHECK_IN, {
        body: "{}",
        ...guard,
      })
      // An intermediary can answer after submission. Only the activity's own
      // rejection can release the claim or invalidate the selected method.
      if (
        (response.status === 404 || response.status === 405) &&
        readSub2ApiFailureEnvelope(response.body)?.upstreamCode !==
          String(response.status)
      )
        throw invalidResponse(ZDXJL_CHECK_IN)
      if (response.status === 403) {
        if (!isRecord(response.body) || response.body.code !== 403)
          throw invalidResponse(ZDXJL_CHECK_IN)
        throw new ApiError(
          "ZDXJL check-in denied",
          403,
          ZDXJL_CHECK_IN,
          API_ERROR_CODES.HTTP_403,
          "403",
        )
      }
      const data = readActivity(response, ZDXJL_CHECK_IN)
      if (data.already_checked_in === true) return { alreadyChecked: true }
      // The native UI displays amount on a fresh receipt. Its asset and conversion are unverified.
      const amount = parseDecimal(data.amount)
      if (
        (data.already_checked_in !== undefined &&
          data.already_checked_in !== false) ||
        amount === undefined ||
        amount.startsWith("-")
      )
        throw invalidResponse(ZDXJL_CHECK_IN)
      return { alreadyChecked: false }
    },
    PASSIVE_CHECK_IN_AUTH,
  )
}

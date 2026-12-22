import { compareDecimal, parseDecimal } from "~/services/amounts/decimal"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { fetchApiResponse } from "~/services/apiTransport/request"
import type {
  ApiServiceRequest,
  ApiTransportResponse,
} from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"

import { postSub2ApiCheckIn } from "./mutationRequest"
import {
  OPEN_MINDS_CLAIM_ENDPOINT,
  OPEN_MINDS_MINIMUM_CLAIM_USD,
  OPEN_MINDS_STATUS_ENDPOINT,
} from "./openMindsCheckInProtocol"
import {
  readAuthenticatedCheckInStatus,
  type Sub2ApiCheckInStatusAuth,
} from "./statusAuthentication"
import {
  executeSub2ApiCheckInWithRecovery,
  type Sub2ApiCheckInRecoveryOptions,
} from "./unauthorizedRecovery"

/** An unexpected body cannot establish eligibility or confirm a claim. */
function invalidResponse(endpoint: string) {
  return new ApiError(
    "Invalid OpenMinds claim response",
    undefined,
    endpoint,
    API_ERROR_CODES.JSON_PARSE_ERROR,
  )
}

/** Both operations return plain JSON. A native error is never a grant. */
function readBody(response: ApiTransportResponse<unknown>, endpoint: string) {
  if (!response.ok)
    throw new ApiError(
      "OpenMinds claim request failed",
      response.status,
      endpoint,
      response.status === 401
        ? API_ERROR_CODES.HTTP_401
        : API_ERROR_CODES.HTTP_OTHER,
    )
  if (!isRecord(response.body) || response.body.error)
    throw invalidResponse(endpoint)
  return response.body
}

/** Read the native daily button state without consuming the claim. */
export function fetchOpenMindsStatus(
  request: ApiServiceRequest,
  auth?: Sub2ApiCheckInStatusAuth,
) {
  return readAuthenticatedCheckInStatus(
    request,
    OPEN_MINDS_STATUS_ENDPOINT,
    async (authenticated) => {
      const response = await fetchApiResponse<unknown>(authenticated, {
        endpoint: OPEN_MINDS_STATUS_ENDPOINT,
        options: { method: "GET", cache: "no-store" },
      })
      const body = readBody(response, OPEN_MINDS_STATUS_ENDPOINT)
      const { enabled, claimed_today: checkedInToday } = body
      if (typeof enabled !== "boolean" || typeof checkedInToday !== "boolean")
        throw invalidResponse(OPEN_MINDS_STATUS_ENDPOINT)
      // The button becomes usable again after spending. Full is not a completed day.
      if (!enabled || checkedInToday)
        return { enabled, checkedInToday, full: false }
      const available = parseDecimal(body.available)
      if (available === undefined)
        throw invalidResponse(OPEN_MINDS_STATUS_ENDPOINT)
      const full = compareDecimal(available, OPEN_MINDS_MINIMUM_CLAIM_USD) < 0
      return { enabled, checkedInToday, full }
    },
    auth,
  )
}

/** Only the daily top-up is in scope. The separate invitation grant uses /rewards. */
export function claimOpenMindsDaily(
  request: ApiServiceRequest,
  options: Sub2ApiCheckInRecoveryOptions & { dispatchDeadlineAt: number },
) {
  return executeSub2ApiCheckInWithRecovery(
    request,
    OPEN_MINDS_CLAIM_ENDPOINT,
    async (authenticated) => {
      const response = await postSub2ApiCheckIn(
        authenticated,
        OPEN_MINDS_CLAIM_ENDPOINT,
        {
          dispatchDeadlineAt: options.dispatchDeadlineAt,
          // The claim app returns a lone error instead of the console envelope.
          isNativeLoginRejection: (body) =>
            Object.keys(body).length === 1 &&
            typeof body.error === "string" &&
            !!body.error.trim(),
        },
      )
      const amount = parseDecimal(
        readBody(response, OPEN_MINDS_CLAIM_ENDPOINT).amount,
      )
      if (amount === undefined || compareDecimal(amount, "0") < 0)
        throw invalidResponse(OPEN_MINDS_CLAIM_ENDPOINT)
      return amount
    },
    async (authenticated) => {
      const status = await fetchOpenMindsStatus(authenticated)
      return {
        enabled: status.enabled && !status.full,
        checkedInToday: status.checkedInToday,
      }
    },
    options,
  )
}

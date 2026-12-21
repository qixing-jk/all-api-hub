import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { compareDecimal, parseDecimal } from "~/services/amounts/decimal"
import type { ApiTransportResponse } from "~/services/apiTransport/type"
import { resolveDatedCheckInObservation } from "~/services/checkin/statusObservation"
import { isRecord } from "~/utils/core/object"

import { createCheckInCodeEnvelopeParser } from "./codeEnvelope"
import {
  createDatedCheckIn,
  DATED_CHECK_IN_RESULT_KINDS,
  type DatedReceipt,
} from "./datedCheckIn"
import { assertCompatibleSiblingStatusDto } from "./siblingStatusContracts"
import {
  TOKEN_FUTURE_CHECK_IN_ENDPOINT,
  TOKEN_FUTURE_CHECK_IN_RESET_TIME_ZONE,
  tokenFutureStatusRoute,
} from "./tokenFutureCheckInProtocol"

const { parseEnvelopeData, invalidResponse } = createCheckInCodeEnvelopeParser(
  "TokenFuture",
  {
    preserveHttpStatusForUnknownEnvelope: true,
  },
)

/** Match the native server date to an instant covered by the request. */
function readNativeDay(day: unknown, requestedAt: number) {
  const observation = resolveDatedCheckInObservation(
    day,
    TOKEN_FUTURE_CHECK_IN_RESET_TIME_ZONE,
    requestedAt,
  )
  if (!observation) throw invalidResponse(TOKEN_FUTURE_CHECK_IN_ENDPOINT)
  return observation
}

/** Observed at tokenfuture.si/custom/public-benefits on 2026-11-29. */
export function parseTokenFutureStatus(
  response: ApiTransportResponse<unknown>,
  requestedAt = Date.now(),
) {
  const data = parseEnvelopeData(response, TOKEN_FUTURE_CHECK_IN_ENDPOINT)
  assertCompatibleSiblingStatusDto(
    AUTO_CHECKIN_METHOD_IDS.TokenFutureDailyCheckIn,
    data,
    invalidResponse,
  )
  if (
    typeof data.enabled !== "boolean" ||
    typeof data.checked_in !== "boolean" ||
    data.timezone !== TOKEN_FUTURE_CHECK_IN_RESET_TIME_ZONE
  )
    throw invalidResponse(TOKEN_FUTURE_CHECK_IN_ENDPOINT)
  return {
    enabled: data.enabled,
    checkedInToday: data.checked_in,
    ...readNativeDay(data.server_date, requestedAt),
  }
}

/** The native UI distinguishes a duplicate receipt from a newly credited record. */
export function parseTokenFutureClaim(
  response: ApiTransportResponse<unknown>,
  requestedAt = Date.now(),
): DatedReceipt {
  const data = parseEnvelopeData(response, TOKEN_FUTURE_CHECK_IN_ENDPOINT)
  if (typeof data.already_checked_in !== "boolean" || !isRecord(data.record))
    throw invalidResponse(TOKEN_FUTURE_CHECK_IN_ENDPOINT)
  const { observedAt: completedAt, ...date } = readNativeDay(
    data.record.date,
    requestedAt,
  )
  if (data.already_checked_in)
    return {
      kind: DATED_CHECK_IN_RESULT_KINDS.AlreadyChecked,
      completedAt,
      ...date,
    }
  const amount = data.record.amount
  const parsed = parseDecimal(amount)
  if (
    parsed === undefined ||
    compareDecimal(parsed, "0") < 0 ||
    (typeof amount === "string" && !/^\d+(?:\.\d+)?$/.test(amount))
  )
    throw invalidResponse(TOKEN_FUTURE_CHECK_IN_ENDPOINT)
  return {
    kind: DATED_CHECK_IN_RESULT_KINDS.Applied,
    amount: amount as string | number,
    completedAt,
    ...date,
  }
}

export const tokenFutureCheckIn = createDatedCheckIn({
  endpoint: TOKEN_FUTURE_CHECK_IN_ENDPOINT,
  resetTimeZone: TOKEN_FUTURE_CHECK_IN_RESET_TIME_ZONE,
  statusRoute: tokenFutureStatusRoute,
  invalidResponse,
  parseStatus: parseTokenFutureStatus,
  parseClaim: parseTokenFutureClaim,
})

export const {
  fetchStatus: fetchTokenFutureStatus,
  performClaim: performTokenFutureClaim,
} = tokenFutureCheckIn

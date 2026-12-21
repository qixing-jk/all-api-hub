import { scaleDecimal } from "~/services/amounts/decimal"
import type { ApiTransportResponse } from "~/services/apiTransport/type"
import { resolveDatedCheckInObservation } from "~/services/checkin/statusObservation"
import { isRecord } from "~/utils/core/object"

import { createCheckInCodeEnvelopeParser } from "./codeEnvelope"
import { createDatedCheckIn, DATED_CHECK_IN_RESULT_KINDS } from "./datedCheckIn"
import { ForeignCheckInContractError } from "./foreignCheckInContract"
import {
  ROOT_CHECK_IN_ENDPOINT as endpoint,
  YBO_CHECK_IN_RESET_TIME_ZONE as resetTimeZone,
  rootCheckInStatusRoute,
} from "./rootCheckInProtocol"
import { isHiyoStatus, isYboStatus } from "./rootCheckInStatus"

const { parseEnvelopeData, invalidResponse } = createCheckInCodeEnvelopeParser(
  "YBO",
  { preserveHttpStatusForUnknownEnvelope: true },
)

/** The YBO client only checks code and data on success. */
function readData(response: ApiTransportResponse<unknown>) {
  return parseEnvelopeData(response, endpoint, {
    allowMissingSuccessMessage: true,
  })
}

/**
 * https://ybo50.cloud/checkin, CheckinView-FfuRo8vi.js, 2026-12-22.
 * This is a free daily wallet credit. The wheel displays the server's receipt.
 */
export const yboCheckIn = createDatedCheckIn({
  endpoint,
  resetTimeZone,
  statusRoute: rootCheckInStatusRoute,
  invalidResponse,
  parseStatus(response, requestedAt) {
    const data = readData(response)
    if (isHiyoStatus(data))
      throw new ForeignCheckInContractError(endpoint, data)
    if (!isYboStatus(data)) throw invalidResponse(endpoint)
    const date = resolveDatedCheckInObservation(
      data.server_date,
      resetTimeZone,
      requestedAt,
    )
    // As in the native lost-response path, only today's matching receipt
    // can prove completion. Contradictory evidence cannot authorize a POST.
    const hasConsistentRecord = data.claimed_today
      ? isRecord(data.today) && data.today.biz_date === data.server_date
      : data.today == null
    if (!date || !hasConsistentRecord) throw invalidResponse(endpoint)
    return {
      enabled: data.enabled && (data.eligible || data.claimed_today),
      checkedInToday: data.claimed_today,
      ...date,
    }
  },
  parseClaim(response, requestedAt) {
    const { record, replayed, server_date } = readData(response)
    const date = resolveDatedCheckInObservation(
      server_date,
      resetTimeZone,
      requestedAt,
    )
    if (
      !date ||
      typeof replayed !== "boolean" ||
      !isRecord(record) ||
      record.biz_date !== server_date
    )
      throw invalidResponse(endpoint)
    const cents = record.reward_cents
    if (typeof cents !== "number" || !Number.isSafeInteger(cents) || cents <= 0)
      throw invalidResponse(endpoint)
    const confirmation = { completedAt: date.observedAt, resetTimeZone }
    return replayed
      ? { kind: DATED_CHECK_IN_RESULT_KINDS.AlreadyChecked, ...confirmation }
      : {
          kind: DATED_CHECK_IN_RESULT_KINDS.Applied,
          amount: scaleDecimal(String(cents), -2),
          ...confirmation,
        }
  },
})

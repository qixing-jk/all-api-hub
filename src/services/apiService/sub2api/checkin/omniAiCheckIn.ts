import { compareDecimal, parseDecimal } from "~/services/amounts/decimal"
import { executeAuthenticatedSub2ApiRequest } from "~/services/apiService/sub2api/auth/authLifecycle"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"

import { createCheckInCodeEnvelopeParser } from "./codeEnvelope"
import { postSub2ApiCheckIn } from "./mutationRequest"
import {
  STANDALONE_CHECK_IN_ENDPOINT as claim,
  STANDALONE_CLAIM_KINDS as claims,
  STANDALONE_CHECK_IN_CODES as codes,
  hasStandaloneTimestampZone,
  readStandaloneClaimAmount,
  STANDALONE_CALENDARS,
} from "./standaloneCheckInProtocol"
import { createStandaloneStatusReader } from "./standaloneStatus"
import { PASSIVE_CHECK_IN_AUTH } from "./statusAuthentication"

const { parseEnvelopeData, invalidResponse } = createCheckInCodeEnvelopeParser(
  "OmniAi",
  { preserveHttpStatusForUnknownEnvelope: true },
)

// Exact upstream response used by calendar.js to distinguish a pause from denial.
const OMNIAI_PAUSED_MESSAGE = "每日签到已暂停"

/** The calendar's initial load requests the current month without a query. */
export const fetchOmniAiCheckInStatus = createStandaloneStatusReader(
  STANDALONE_CALENDARS.OmniAi,
  "OmniAi",
)

/** Match a grant only against today's dated history entry, never tomorrow's preview. */
export function confirmedOmniAiCredit(
  observation: Awaited<ReturnType<typeof fetchOmniAiCheckInStatus>>,
  amount: string,
) {
  const { record, periodKey, observedAt } = observation
  const at = record?.at
  if (!hasStandaloneTimestampZone(at)) return
  const timestamp = Date.parse(at)
  const value = parseDecimal(record?.amount)
  if (
    timestamp >= Date.parse(periodKey + "T00:00:00+08:00") &&
    timestamp <= observedAt &&
    value !== undefined &&
    compareDecimal(value, amount) === 0
  )
    return timestamp
}

/** Only an admitted claim can post. The native page sends no request body. */
export function performOmniAiCheckIn(
  request: ApiServiceRequest,
  dispatchDeadlineAt: number,
  beforeDispatch: () => Promise<void>,
) {
  return executeAuthenticatedSub2ApiRequest(
    request,
    claim,
    async (authenticated) => {
      const response = await postSub2ApiCheckIn(authenticated, claim, {
        dispatchDeadlineAt,
        beforeDispatch,
      })
      if (response.status === codes.Conflict)
        return { kind: claims.Duplicate } as const
      if (response.status === codes.Forbidden && isRecord(response.body))
        return response.body.message === OMNIAI_PAUSED_MESSAGE
          ? ({ kind: claims.Paused } as const)
          : ({ kind: claims.Denied } as const)
      const data = parseEnvelopeData(response, claim, {
        allowMissingSuccessMessage: true,
      })
      const amount = readStandaloneClaimAmount(data.amount)
      if (!amount) throw invalidResponse(claim)
      return { kind: claims.Applied, amount: amount.normalized } as const
    },
    PASSIVE_CHECK_IN_AUTH,
  )
}

import { executeAuthenticatedSub2ApiRequest } from "~/services/apiService/sub2api/auth/authLifecycle"
import type { ApiServiceRequest } from "~/services/apiTransport/type"

import { createCheckInCodeEnvelopeParser } from "./codeEnvelope"
import { postSub2ApiCheckIn } from "./mutationRequest"
import {
  STANDALONE_CHECK_IN_ENDPOINT as claim,
  readStandaloneClaimAmount,
  STANDALONE_CALENDARS,
} from "./standaloneCheckInProtocol"
import {
  createStandaloneStatusReader,
  normalizeStandaloneSuccess,
} from "./standaloneStatus"
import { PASSIVE_CHECK_IN_AUTH } from "./statusAuthentication"

const source = "华强北AI"

export const fetchHqbCheckInStatus = createStandaloneStatusReader(
  STANDALONE_CALENDARS.Hqb,
  source,
)
const { parseEnvelopeData, invalidResponse } =
  createCheckInCodeEnvelopeParser(source)

/** The profile widget sends no body and applies the returned wallet balance. */
export function performHqbCheckIn(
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
      const data = parseEnvelopeData(
        normalizeStandaloneSuccess(response),
        claim,
      )
      const amount = readStandaloneClaimAmount(data.amount)
      if (!amount || !Number.isFinite(data.balance))
        throw invalidResponse(claim)
      return amount.normalized
    },
    PASSIVE_CHECK_IN_AUTH,
  )
}

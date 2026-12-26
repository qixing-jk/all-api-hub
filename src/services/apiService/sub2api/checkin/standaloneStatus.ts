import type {
  ApiServiceRequest,
  ApiTransportResponse,
} from "~/services/apiTransport/type"
import { isCheckInObservationCurrent } from "~/services/checkin/statusObservation"
import { isRecord } from "~/utils/core/object"

import { createCheckInCodeEnvelopeParser } from "./codeEnvelope"
import { ForeignCheckInContractError } from "./foreignCheckInContract"
import {
  readStandaloneCheckInPeriod,
  STANDALONE_CALENDARS,
  STANDALONE_CHECK_IN_CODES,
  STANDALONE_CHECK_IN_STATUS_ENDPOINT as status,
  withStandaloneCheckInMessage,
} from "./standaloneCheckInProtocol"
import {
  readAuthenticatedCheckInStatus,
  type Sub2ApiCheckInStatusAuth,
} from "./statusAuthentication"
import {
  getCheckInStatusResponse,
  type CheckInDiscoveryReads,
} from "./statusRequest"

/** The widget permits a missing or null message on a successful claim too. */
export function normalizeStandaloneSuccess(
  response: ApiTransportResponse<unknown>,
) {
  const { body } = response
  return response.ok &&
    isRecord(body) &&
    body.code === STANDALONE_CHECK_IN_CODES.Success
    ? { ...response, body: withStandaloneCheckInMessage(body) }
    : response
}

/** Both deployments accept the same envelope and reject foreign statuses. */
export function createStandaloneStatusReader<
  K extends
    typeof STANDALONE_CALENDARS.OmniAi | typeof STANDALONE_CALENDARS.Hqb,
>(kind: K, source: string) {
  const { parseEnvelopeData, invalidResponse } =
    createCheckInCodeEnvelopeParser(source, {
      preserveHttpStatusForUnknownEnvelope: true,
    })
  return function fetchStatus(
    request: ApiServiceRequest,
    auth?: Sub2ApiCheckInStatusAuth,
    reads?: CheckInDiscoveryReads,
  ) {
    return readAuthenticatedCheckInStatus(
      request,
      status,
      async (authenticated) => {
        const requestedAt = reads?.get(status)?.requestedAt ?? Date.now()
        const response = await getCheckInStatusResponse(
          authenticated,
          status,
          reads,
        )
        const data = parseEnvelopeData(
          normalizeStandaloneSuccess(response),
          status,
        )
        const period = readStandaloneCheckInPeriod(data)
        if (!period) throw invalidResponse(status)
        if (period.kind !== kind)
          throw new ForeignCheckInContractError(status, data)
        // The undated widget cannot establish which day a midnight-spanning GET describes.
        if (
          period.kind === STANDALONE_CALENDARS.Hqb &&
          !isCheckInObservationCurrent(
            requestedAt,
            undefined,
            period.observedAt,
          )
        )
          throw invalidResponse(status)
        return period as Extract<typeof period, { kind: K }>
      },
      auth,
    )
  }
}

import { createCheckInCodeEnvelopeParser } from "~/services/apiService/sub2api/checkin/codeEnvelope"
import {
  STANDALONE_CLAIM_KINDS as claims,
  STANDALONE_CHECK_IN_CODES as codes,
  hasStandaloneTimestampZone,
  readStandaloneCheckInPeriod,
  readStandaloneClaimAmount,
  STANDALONE_CALENDARS,
  STANDALONE_CHECK_IN_ENDPOINT,
  STANDALONE_CHECK_IN_STATUS_ENDPOINT,
  withStandaloneCheckInMessage,
} from "~/services/apiService/sub2api/checkin/standaloneCheckInProtocol"
import {
  readAuthenticatedCheckInStatus,
  type Sub2ApiCheckInStatusAuth,
} from "~/services/apiService/sub2api/checkin/statusAuthentication"
import {
  executeSub2ApiCheckInWithRecovery,
  type Sub2ApiCheckInRecoveryOptions,
} from "~/services/apiService/sub2api/checkin/unauthorizedRecovery"
import { fetchApiResponse } from "~/services/apiTransport/request"
import type {
  ApiServiceRequest,
  ApiTransportResponse,
} from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"

import { ForeignCheckInContractError } from "./foreignCheckInContract"
import {
  getCheckInStatusResponse,
  type CheckInDiscoveryReads,
} from "./statusRequest"

const { parseEnvelopeData, invalidResponse } =
  createCheckInCodeEnvelopeParser("ChatflowsAI")

/** The standalone page checks numeric code and allows an absent message. */
function parseData(response: ApiTransportResponse<unknown>, endpoint: string) {
  const envelope = isRecord(response.body) ? response.body : undefined
  return parseEnvelopeData(
    {
      ...response,
      ...(response.ok && envelope?.code === codes.Unauthorized
        ? { ok: false, status: codes.Unauthorized }
        : {}),
      body: envelope ? withStandaloneCheckInMessage(envelope) : response.body,
    },
    endpoint,
  )
}

/**
 * Public /checkin/ inline script, observed 2026-11-24: can_checkin describes
 * the current noon-to-noon period, not the reader's calendar day. There is no
 * enablement flag. Keep the server period and reject an expired status rather
 * than projecting yesterday's completed period onto a new one.
 */
export function parseChatflowsCheckInStatusResponse(
  response: ApiTransportResponse<unknown>,
) {
  const data = parseData(response, STANDALONE_CHECK_IN_STATUS_ENDPOINT)
  const period = readStandaloneCheckInPeriod(data)
  if (!period) throw invalidResponse(STANDALONE_CHECK_IN_STATUS_ENDPOINT)
  if (period.kind !== STANDALONE_CALENDARS.Chatflows)
    throw new ForeignCheckInContractError(
      STANDALONE_CHECK_IN_STATUS_ENDPOINT,
      data,
    )
  const checkedInAtValue = data.checked_in_at
  const checkedInAt = hasStandaloneTimestampZone(checkedInAtValue)
    ? Date.parse(checkedInAtValue)
    : Number.NaN
  return {
    enabled: period.enabled,
    checkedInToday: period.checkedInToday,
    observedAt: period.observedAt,
    periodKey: period.periodKey,
    nextResetAt: period.nextResetAt,
    checkedInAt: Number.isFinite(checkedInAt) ? checkedInAt : undefined,
  }
}

/** HTTP/envelope 409 is a duplicate; only a valid returned amount is a grant. */
export function parseChatflowsCheckInMutationResponse(
  response: ApiTransportResponse<unknown>,
) {
  // The page's API wrapper handles authentication before the click handler
  // interprets duplicates, including mixed HTTP/envelope errors.
  const code = isRecord(response.body) ? response.body.code : undefined
  if (response.status === codes.Unauthorized || code === codes.Unauthorized) {
    parseData(response, STANDALONE_CHECK_IN_ENDPOINT)
  }
  if (response.status === codes.Conflict || code === codes.Conflict) {
    return { kind: claims.AlreadyChecked } as const
  }
  const data = parseData(response, STANDALONE_CHECK_IN_ENDPOINT)
  const amount = readStandaloneClaimAmount(data.amount)
  if (!amount) throw invalidResponse(STANDALONE_CHECK_IN_ENDPOINT)
  return { kind: claims.Applied, amount: amount.raw } as const
}

/** Passive by default; only admitted execution reads may renew credentials. */
export async function fetchChatflowsCheckInStatus(
  request: ApiServiceRequest,
  authentication?: Sub2ApiCheckInStatusAuth,
  discoveryReads?: CheckInDiscoveryReads,
) {
  return readAuthenticatedCheckInStatus(
    request,
    STANDALONE_CHECK_IN_STATUS_ENDPOINT,
    async (authenticated) => {
      const response = await getCheckInStatusResponse(
        authenticated,
        STANDALONE_CHECK_IN_STATUS_ENDPOINT,
        discoveryReads,
      )
      return parseChatflowsCheckInStatusResponse(response)
    },
    authentication,
  )
}

/** Match the page's empty-body POST; only guarded middleware-401 may recover. */
export async function performChatflowsCheckIn(
  request: ApiServiceRequest,
  options: Sub2ApiCheckInRecoveryOptions = {},
) {
  return executeSub2ApiCheckInWithRecovery(
    request,
    STANDALONE_CHECK_IN_ENDPOINT,
    async (authenticated) => {
      const response = await fetchApiResponse<unknown>(authenticated, {
        endpoint: STANDALONE_CHECK_IN_ENDPOINT,
        options: { method: "POST", cache: "no-store" },
      })
      return parseChatflowsCheckInMutationResponse(response)
    },
    fetchChatflowsCheckInStatus,
    options,
  )
}

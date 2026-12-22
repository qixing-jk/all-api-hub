import { parseDecimal } from "~/services/amounts/decimal"
import { fetchApiResponse } from "~/services/apiTransport/request"
import type {
  ApiServiceRequest,
  ApiTransportResponse,
} from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"

import { createCheckInCodeEnvelopeParser } from "./codeEnvelope"
import { postSub2ApiCheckIn } from "./mutationRequest"
import {
  readAuthenticatedCheckInStatus,
  type Sub2ApiCheckInStatusAuth,
} from "./statusAuthentication"
import {
  executeSub2ApiCheckInWithRecovery,
  type Sub2ApiCheckInRecoveryOptions,
} from "./unauthorizedRecovery"
import {
  createUserDailyCheckInStatusEndpoint,
  USER_DAILY_CHECK_IN_ENDPOINT as endpoint,
} from "./userCheckInProtocol"

const { parseEnvelopeData, invalidResponse } = createCheckInCodeEnvelopeParser(
  "无限可能",
  { preserveHttpStatusForUnknownEnvelope: true },
)

/** The native client unwraps code-0 responses and passes uncoded JSON through. */
function readCampaign(response: ApiTransportResponse<unknown>) {
  const { body } = response
  const data =
    response.ok && isRecord(body) && !("code" in body)
      ? body
      : parseEnvelopeData(response, endpoint, {
          allowMissingSuccessMessage: true,
        })
  switch (data.state) {
    case "available":
    case "claimed":
    case "completed":
    case "missed":
      return {
        state: data.state,
        credited: data.credited,
        cents: data.amount_cents,
      }
    default:
      throw invalidResponse(endpoint)
  }
}

/**
 * DailyCheckinView enables the claim only while available. A completed streak
 * remains over on subsequent days, so completion alone cannot prove a grant today.
 */
export function fetchWuxiankenengStatus(
  request: ApiServiceRequest,
  auth?: Sub2ApiCheckInStatusAuth,
) {
  return readAuthenticatedCheckInStatus(
    request,
    endpoint,
    async (authenticated) => {
      const response = await fetchApiResponse(authenticated, {
        endpoint: createUserDailyCheckInStatusEndpoint(),
        options: { method: "GET", cache: "no-store" },
      })
      const { state } = readCampaign(response)
      return {
        state,
        enabled: state === "available" || state === "claimed",
        checkedInToday: state === "claimed",
      }
    },
    auth,
  )
}

/** A non-crediting receipt can report an existing claim without a new award. */
export function performWuxiankenengCheckIn(
  request: ApiServiceRequest,
  options: Sub2ApiCheckInRecoveryOptions,
) {
  return executeSub2ApiCheckInWithRecovery(
    request,
    endpoint,
    async (authenticated) => {
      const { state, credited, cents } = readCampaign(
        await postSub2ApiCheckIn(authenticated, endpoint, { body: "{}" }),
      )
      if (state === "claimed" && credited === false)
        return { credited: false } as const
      if (credited !== true || (state !== "claimed" && state !== "completed"))
        throw invalidResponse(endpoint)
      const amount = parseDecimal(cents)
      return {
        credited: true,
        cents: amount && /^\d+$/.test(amount) ? amount : undefined,
      } as const
    },
    fetchWuxiankenengStatus,
    options,
  )
}

import { LUNA_AI_CHECK_IN_ENDPOINT } from "~/services/accountSiteDefinitions/sub2apiBrowserSessions"
import { parseDecimal } from "~/services/amounts/decimal"
import { createCheckInCodeEnvelopeParser } from "~/services/apiService/sub2api/checkin/codeEnvelope"
import { LUNA_AI_POINTS_ENDPOINT } from "~/services/apiService/sub2api/checkin/lunaAiCheckInProtocol"
import { postSub2ApiCheckIn } from "~/services/apiService/sub2api/checkin/mutationRequest"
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
import { applyTurnstileTokenToRequest } from "~/services/browsingContext/tempPage/turnstileReplay"
import { TURNSTILE_TOKEN_PLACEMENTS } from "~/types/tempWindowFetch"

export { LUNA_AI_CHECK_IN_ENDPOINT, LUNA_AI_POINTS_ENDPOINT }

const { parseEnvelopeData, invalidResponse } =
  createCheckInCodeEnvelopeParser("Luna AI")

const record = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

/** Parse the authenticated points overview used by Luna's `/points` page. */
export function parseLunaAiPointsResponse(
  response: ApiTransportResponse<unknown>,
) {
  const data = parseEnvelopeData(response, LUNA_AI_POINTS_ENDPOINT)
  if (
    typeof data.checked_in_today !== "boolean" ||
    (data.checkin_turnstile_enabled !== undefined &&
      typeof data.checkin_turnstile_enabled !== "boolean")
  ) {
    throw invalidResponse(LUNA_AI_POINTS_ENDPOINT)
  }
  return {
    enabled: true,
    checkedInToday: data.checked_in_today,
    turnstileEnabled: data.checkin_turnstile_enabled,
  }
}

/** Parse the points awarded by Luna's daily check-in mutation. */
export function parseLunaAiCheckInResponse(
  response: ApiTransportResponse<unknown>,
) {
  const data = parseEnvelopeData(response, LUNA_AI_CHECK_IN_ENDPOINT)
  const attendance = record(data.attendance)
  const awardedPoints = parseDecimal(attendance?.awarded_points)
  if (awardedPoints === undefined || Number(awardedPoints) < 0) {
    throw invalidResponse(LUNA_AI_CHECK_IN_ENDPOINT)
  }
  return {
    awardedPoints: attendance?.awarded_points as number | string,
    data,
  }
}

/** Read today's Luna check-in state without mutating points. */
export async function fetchLunaAiPointsStatus(
  request: ApiServiceRequest,
  auth?: Sub2ApiCheckInStatusAuth,
) {
  return readAuthenticatedCheckInStatus(
    request,
    LUNA_AI_POINTS_ENDPOINT,
    async (authenticatedRequest) => {
      const response = await fetchApiResponse<unknown>(authenticatedRequest, {
        endpoint: LUNA_AI_POINTS_ENDPOINT,
        options: { method: "GET", cache: "no-store" },
      })
      return parseLunaAiPointsResponse(response)
    },
    auth,
  )
}

/** The same JSON contract applies to the document-bound and direct submissions. */
export function postLunaAiCheckIn(
  request: ApiServiceRequest,
  token: string,
  beforeDispatch?: () => Promise<void>,
) {
  const { fetchOptions } = applyTurnstileTokenToRequest({
    fetchUrl: LUNA_AI_CHECK_IN_ENDPOINT,
    fetchOptions: { method: "POST", body: "{}" },
    token,
    placement: TURNSTILE_TOKEN_PLACEMENTS.JsonBody,
    paramName: "turnstile_token",
  })
  return postSub2ApiCheckIn(request, LUNA_AI_CHECK_IN_ENDPOINT, {
    beforeDispatch,
    body: String(fetchOptions.body),
  })
}

/** Execute Luna's daily points claim with standard Sub2API recovery. */
export async function performLunaAiCheckIn(
  request: ApiServiceRequest,
  turnstileToken?: string,
  options: Sub2ApiCheckInRecoveryOptions = {},
) {
  const token = turnstileToken?.trim()
  if (!token) throw new Error("Turnstile verification is required")
  return await executeSub2ApiCheckInWithRecovery(
    request,
    LUNA_AI_CHECK_IN_ENDPOINT,
    async (authenticatedRequest) => {
      const response = await postLunaAiCheckIn(authenticatedRequest, token)
      return parseLunaAiCheckInResponse(response)
    },
    fetchLunaAiPointsStatus,
    options,
  )
}

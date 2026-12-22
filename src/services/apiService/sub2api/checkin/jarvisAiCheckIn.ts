import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { fetchApiResponse } from "~/services/apiTransport/request"
import type {
  ApiServiceRequest,
  ApiTransportResponse,
} from "~/services/apiTransport/type"
import { parseDayKey } from "~/utils/core/dayKey"
import { isRecord } from "~/utils/core/object"

import { getHttpErrorCode } from "./codeEnvelope"
import {
  JARVIS_AI_CHECK_IN_PATH,
  JARVIS_AI_STATUS_PATH,
} from "./jarvisAiCheckInProtocol"
import { postSub2ApiCheckIn } from "./mutationRequest"
import {
  readAuthenticatedCheckInStatus,
  type Sub2ApiCheckInStatusAuth,
} from "./statusAuthentication"
import {
  executeSub2ApiCheckInWithRecovery,
  SUB2API_CHECK_IN_RECOVERY_REASONS,
  Sub2ApiCheckInRecoveryBlockedError,
  type Sub2ApiCheckInRecoveryOptions,
} from "./unauthorizedRecovery"

export class JarvisAiOriginRejectedError extends ApiError {}

const invalidResponse = (path: string) =>
  new ApiError(
    "Invalid JarvisAI perks response",
    undefined,
    path,
    API_ERROR_CODES.JSON_PARSE_ERROR,
  )

/** The standalone /perks/ application returns bare JSON, including { error } on failure. */
function readPerks(response: ApiTransportResponse<unknown>, path: string) {
  if (!response.ok)
    throw new ApiError(
      "JarvisAI perks request failed",
      response.status,
      path,
      getHttpErrorCode(response.status),
    )
  if (!isRecord(response.body) || "error" in response.body)
    throw invalidResponse(path)
  return response.body
}

/** The calendar renders YYYYMMDD from the server. The site does not specify a reset zone for check-in. */
export function fetchJarvisAiCheckInStatus(
  request: ApiServiceRequest,
  auth?: Sub2ApiCheckInStatusAuth,
) {
  const endpoint = JARVIS_AI_STATUS_PATH
  return readAuthenticatedCheckInStatus(
    request,
    endpoint,
    async (authenticated) => {
      const response = await fetchApiResponse(authenticated, {
        endpoint,
        options: { method: "GET", cache: "no-store" },
      })
      const { user, checkin } = readPerks(response, endpoint)
      if (
        !isRecord(user) ||
        typeof user.banned !== "boolean" ||
        (user.id !== undefined &&
          String(user.id) !== String(authenticated.auth.userId)) ||
        !isRecord(checkin) ||
        typeof checkin.done !== "boolean" ||
        typeof checkin.today !== "string" ||
        !/^\d{8}$/.test(checkin.today)
      )
        throw invalidResponse(endpoint)
      const periodKey = checkin.today.replace(
        /^(\d{4})(\d{2})(\d{2})$/,
        "$1-$2-$3",
      )
      if (!parseDayKey(periodKey)) throw invalidResponse(endpoint)
      return { enabled: !user.banned, checkedInToday: checkin.done, periodKey }
    },
    auth,
  )
}

/** Only amount is credited. The ladder, status preview and full entitlement can exceed the cap. */
export function performJarvisAiCheckIn(
  request: ApiServiceRequest,
  options: Sub2ApiCheckInRecoveryOptions,
) {
  const endpoint = JARVIS_AI_CHECK_IN_PATH
  const { beforeRecoveredMutation } = options
  // Participation can change while the same-origin page loads.
  const beforeDispatch = beforeRecoveredMutation
    ? async () => {
        if (!(await beforeRecoveredMutation()))
          throw new Sub2ApiCheckInRecoveryBlockedError(
            SUB2API_CHECK_IN_RECOVERY_REASONS.PreconditionFailed,
          )
      }
    : undefined
  return executeSub2ApiCheckInWithRecovery(
    request,
    endpoint,
    async (authenticated) => {
      // Only the claim requires a same-origin page. Keep status reads in the admitted transport.
      const response = await postSub2ApiCheckIn(
        { ...authenticated, forceTempWindow: true },
        endpoint,
        { beforeDispatch },
      )
      if (
        response.status === 403 &&
        isRecord(response.body) &&
        response.body.error === "bad origin" &&
        !("amount" in response.body)
      )
        throw new JarvisAiOriginRejectedError(
          "JarvisAI rejected the check-in origin",
          403,
          endpoint,
          API_ERROR_CODES.HTTP_403,
        )
      const { amount, streak, capped } = readPerks(response, endpoint)
      if (
        typeof streak !== "number" ||
        !Number.isSafeInteger(streak) ||
        streak < 1 ||
        typeof amount !== "number" ||
        !Number.isFinite(amount) ||
        amount < 0
      )
        throw invalidResponse(endpoint)
      return { amount, capped: capped === true }
    },
    fetchJarvisAiCheckInStatus,
    options,
  )
}

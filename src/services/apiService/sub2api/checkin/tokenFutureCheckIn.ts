import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { compareDecimal, parseDecimal } from "~/services/amounts/decimal"
import { executeAuthenticatedSub2ApiRequest } from "~/services/apiService/sub2api/auth/authLifecycle"
import { createCheckInCodeEnvelopeParser } from "~/services/apiService/sub2api/checkin/codeEnvelope"
import { postSub2ApiCheckIn } from "~/services/apiService/sub2api/checkin/mutationRequest"
import { assertCompatibleSiblingStatusDto } from "~/services/apiService/sub2api/checkin/siblingStatusContracts"
import {
  PASSIVE_CHECK_IN_AUTH,
  readAuthenticatedCheckInStatus,
  type Sub2ApiCheckInStatusAuth,
} from "~/services/apiService/sub2api/checkin/statusAuthentication"
import {
  SUB2API_CHECK_IN_RECOVERY_REASONS,
  Sub2ApiCheckInRecoveryBlockedError,
} from "~/services/apiService/sub2api/checkin/unauthorizedRecovery"
import { fetchApiResponse } from "~/services/apiTransport/request"
import type {
  ApiServiceRequest,
  ApiTransportResponse,
} from "~/services/apiTransport/type"
import {
  getCheckInDayDispatchDeadline,
  isCheckInObservationCurrent,
  readCurrentDatedCheckInObservation,
  resolveDatedCheckInObservation,
} from "~/services/checkin/statusObservation"
import { getDayKeyFromUnixSeconds } from "~/utils/core/dayKey"
import { isRecord } from "~/utils/core/object"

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
) {
  const data = parseEnvelopeData(response, TOKEN_FUTURE_CHECK_IN_ENDPOINT)
  if (typeof data.already_checked_in !== "boolean" || !isRecord(data.record))
    throw invalidResponse(TOKEN_FUTURE_CHECK_IN_ENDPOINT)
  const { observedAt: completedAt, ...date } = readNativeDay(
    data.record.date,
    requestedAt,
  )
  if (data.already_checked_in)
    return { kind: "already" as const, completedAt, ...date }
  const amount = data.record.amount
  const parsed = parseDecimal(amount)
  if (
    parsed === undefined ||
    compareDecimal(parsed, "0") < 0 ||
    (typeof amount === "string" && !/^\d+(?:\.\d+)?$/.test(amount))
  )
    throw invalidResponse(TOKEN_FUTURE_CHECK_IN_ENDPOINT)
  return {
    kind: "applied" as const,
    amount: amount as string | number,
    completedAt,
    ...date,
  }
}

/** Retry only a status read that crossed Beijing midnight. */
async function readStatus(request: ApiServiceRequest) {
  const status = await readCurrentDatedCheckInObservation(
    async (requestedAt) => {
      const response = await fetchApiResponse(request, {
        endpoint: tokenFutureStatusRoute(),
        options: { method: "GET", cache: "no-store" },
      })
      return parseTokenFutureStatus(response, requestedAt)
    },
  )
  if (!status) throw invalidResponse(TOKEN_FUTURE_CHECK_IN_ENDPOINT)
  return status
}

/** Passive by default; selected execution owns any matching-account recovery. */
export function fetchTokenFutureStatus(
  request: ApiServiceRequest,
  auth?: Sub2ApiCheckInStatusAuth,
) {
  return readAuthenticatedCheckInStatus(
    request,
    TOKEN_FUTURE_CHECK_IN_ENDPOINT,
    readStatus,
    auth,
  )
}

/** Submit once, after current-day and current-account admission. Never replay a lost claim. */
export function performTokenFutureClaim(
  request: ApiServiceRequest,
  admission: ReturnType<typeof parseTokenFutureStatus>,
  options: {
    revalidateAccount?: () => Promise<boolean>
    onAdmitted?: (mutation: {
      startedAt: number
      resetTimeZone: string
    }) => void
  } = {},
) {
  return executeAuthenticatedSub2ApiRequest(
    request,
    TOKEN_FUTURE_CHECK_IN_ENDPOINT,
    async (authenticated) => {
      const revalidate = async () => {
        if (options.revalidateAccount && !(await options.revalidateAccount()))
          throw new Sub2ApiCheckInRecoveryBlockedError(
            SUB2API_CHECK_IN_RECOVERY_REASONS.PreconditionFailed,
          )
      }
      await revalidate()
      const status = isCheckInObservationCurrent(
        admission.observedAt,
        TOKEN_FUTURE_CHECK_IN_RESET_TIME_ZONE,
      )
        ? admission
        : await readStatus({ ...authenticated, observer: undefined })
      if (status.checkedInToday || !status.enabled)
        return { kind: "observed" as const, status }
      const requestedAt = Date.now()
      const dispatchDeadlineAt = getCheckInDayDispatchDeadline(
        getDayKeyFromUnixSeconds(
          status.observedAt / 1000,
          TOKEN_FUTURE_CHECK_IN_RESET_TIME_ZONE,
        ),
        TOKEN_FUTURE_CHECK_IN_RESET_TIME_ZONE,
        requestedAt,
      )
      if (dispatchDeadlineAt <= requestedAt)
        throw new Sub2ApiCheckInRecoveryBlockedError(
          SUB2API_CHECK_IN_RECOVERY_REASONS.StatusUnavailable,
        )
      const response = await postSub2ApiCheckIn(
        authenticated,
        TOKEN_FUTURE_CHECK_IN_ENDPOINT,
        {
          body: "{}",
          dispatchDeadlineAt,
          beforeDispatch: async () => {
            await revalidate()
            const startedAt = Date.now()
            if (startedAt >= dispatchDeadlineAt)
              throw new Sub2ApiCheckInRecoveryBlockedError(
                SUB2API_CHECK_IN_RECOVERY_REASONS.StatusUnavailable,
              )
            options.onAdmitted?.({
              startedAt,
              resetTimeZone: TOKEN_FUTURE_CHECK_IN_RESET_TIME_ZONE,
            })
          },
        },
      )
      return parseTokenFutureClaim(response, requestedAt)
    },
    PASSIVE_CHECK_IN_AUTH,
  )
}

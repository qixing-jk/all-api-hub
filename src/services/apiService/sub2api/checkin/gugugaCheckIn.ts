import { compareDecimal, parseDecimal } from "~/services/amounts/decimal"
import { fetchApiResponse } from "~/services/apiTransport/request"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import {
  getCheckInDayDispatchDeadline,
  resolveDatedCheckInObservation,
} from "~/services/checkin/statusObservation"
import { parseOptionalDate } from "~/utils/core/date"
import { getDayKeyFromUnixSeconds } from "~/utils/core/dayKey"
import { isRecord } from "~/utils/core/object"

import { createCheckInCodeEnvelopeParser } from "./codeEnvelope"
import {
  createGugugaCheckInStatusEndpoint,
  GUGUGA_CHECK_IN_STATUS_ENDPOINT,
  GUGUGA_CHECK_IN_TIME_ZONE,
} from "./gugugaCheckInProtocol"
import { postSub2ApiCheckIn } from "./mutationRequest"
import {
  readAuthenticatedCheckInStatus,
  type Sub2ApiCheckInStatusAuth,
} from "./statusAuthentication"
import {
  executeSub2ApiCheckInWithRecovery,
  type Sub2ApiCheckInRecoveryOptions,
} from "./unauthorizedRecovery"

const { parseEnvelopeData, invalidResponse } =
  createCheckInCodeEnvelopeParser("GuGuGa API")
const ENVELOPE_OPTIONS = { allowMissingSuccessMessage: true } as const
const DAILY_CHECK_IN_ACTIVITY_TYPE = "daily_checkin"

export interface GugugaActivity {
  id: number
  version: number
  day: string
}

/** Both today_result and participation describe an individual daily grant. */
function readParticipation(
  value: unknown,
  activity: GugugaActivity,
  endpoint: string,
) {
  if (
    !isRecord(value) ||
    value.participation_date !== activity.day ||
    (value.activity_id !== undefined && value.activity_id !== activity.id) ||
    !isRecord(value.outcome) ||
    !isRecord(value.outcome.checkin)
  )
    throw invalidResponse(endpoint)
  const amount = parseDecimal(value.outcome.reward_balance)
  const expiresAt = parseOptionalDate(value.outcome.checkin.expires_at)
  return {
    endpoint,
    field:
      endpoint === GUGUGA_CHECK_IN_STATUS_ENDPOINT
        ? "today_result.outcome.reward_balance"
        : "participation.outcome.reward_balance",
    amount:
      amount !== undefined && compareDecimal(amount, "0") >= 0
        ? amount
        : undefined,
    expiresAt: typeof expiresAt === "number" ? expiresAt : undefined,
  }
}

/** The participation endpoint serves other activities too. Only admit the daily activity returned by this GET. */
export function fetchGugugaCheckInStatus(
  request: ApiServiceRequest,
  auth?: Sub2ApiCheckInStatusAuth,
) {
  const endpoint = GUGUGA_CHECK_IN_STATUS_ENDPOINT
  return readAuthenticatedCheckInStatus(
    request,
    endpoint,
    async (authenticated) => {
      const requestedAt = Date.now()
      const response = await fetchApiResponse<unknown>(authenticated, {
        endpoint: createGugugaCheckInStatusEndpoint(),
        options: { method: "GET", cache: "no-store" },
      })
      const data = parseEnvelopeData(response, endpoint, ENVELOPE_OPTIONS)
      const serverTime = parseOptionalDate(data.server_time)
      const {
        id,
        configuration_version: version,
        enabled,
        can_participate,
        today_result,
      } = data
      if (
        (data.type !== undefined &&
          data.type !== DAILY_CHECK_IN_ACTIVITY_TYPE) ||
        !isRecord(data.checkin) ||
        !isRecord(data.checkin.rules) ||
        typeof id !== "number" ||
        !Number.isSafeInteger(id) ||
        id <= 0 ||
        typeof version !== "number" ||
        !Number.isSafeInteger(version) ||
        typeof enabled !== "boolean" ||
        typeof can_participate !== "boolean" ||
        typeof serverTime !== "number"
      )
        throw invalidResponse(endpoint)
      const day = getDayKeyFromUnixSeconds(
        serverTime / 1000,
        GUGUGA_CHECK_IN_TIME_ZONE,
      )
      // A pre-midnight response can arrive after reset. Admission owns the retry.
      const observation = resolveDatedCheckInObservation(
        day,
        GUGUGA_CHECK_IN_TIME_ZONE,
        requestedAt,
      )
      if (!observation) throw invalidResponse(endpoint)
      const activity = { id, version, day }
      const checkedInToday = today_result != null
      const grant = checkedInToday
        ? readParticipation(today_result, activity, endpoint)
        : undefined
      // A disabled action alone does not establish that today's grant exists.
      if (enabled && !checkedInToday && !can_participate)
        throw invalidResponse(endpoint)
      return {
        enabled,
        checkedInToday,
        activity,
        grant,
        observedAt: observation.observedAt,
      }
    },
    auth,
  )
}

/** Never reuse a different activity's configuration or replay a lost participation. */
export function performGugugaCheckIn(
  request: ApiServiceRequest,
  activity: GugugaActivity,
  options: Sub2ApiCheckInRecoveryOptions,
) {
  const endpoint = `/api/v1/activities/${activity.id}/participate`
  return executeSub2ApiCheckInWithRecovery(
    request,
    endpoint,
    async (authenticated) => {
      const submittedAt = Date.now()
      const response = await postSub2ApiCheckIn(authenticated, endpoint, {
        body: JSON.stringify({
          request_id: crypto.randomUUID(),
          configuration_version: activity.version,
        }),
        dispatchDeadlineAt: getCheckInDayDispatchDeadline(
          activity.day,
          GUGUGA_CHECK_IN_TIME_ZONE,
          submittedAt,
        ),
      })
      const data = parseEnvelopeData(response, endpoint, ENVELOPE_OPTIONS)
      return {
        grant: readParticipation(data.participation, activity, endpoint),
        submittedAt,
      }
    },
    fetchGugugaCheckInStatus,
    { ...options, allowAuthenticationRecovery: false },
  )
}

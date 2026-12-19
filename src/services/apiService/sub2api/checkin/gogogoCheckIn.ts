import { executeAuthenticatedSub2ApiRequest } from "~/services/apiService/sub2api/auth/authLifecycle"
import { fetchApiResponse } from "~/services/apiTransport/request"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import {
  isCheckInObservationCurrent,
  readDayStableCheckInObservation,
} from "~/services/checkin/statusObservation"
import { parseDayKey } from "~/utils/core/dayKey"

import { createCheckInCodeEnvelopeParser } from "./codeEnvelope"
import {
  GOGOGO_CHECK_IN_ENDPOINT,
  GOGOGO_CHECK_IN_SOURCE,
  GOGOGO_CHECK_IN_STATUS_ENDPOINT,
  GOGOGO_REWARD_FIELD,
} from "./gogogoCheckInProtocol"
import { postSub2ApiCheckIn } from "./mutationRequest"
import {
  PASSIVE_CHECK_IN_AUTH,
  readAuthenticatedCheckInStatus,
  type Sub2ApiCheckInStatusAuth,
} from "./statusAuthentication"
import {
  SUB2API_CHECK_IN_RECOVERY_REASONS,
  Sub2ApiCheckInRecoveryBlockedError,
} from "./unauthorizedRecovery"

const { parseEnvelopeData, invalidResponse } = createCheckInCodeEnvelopeParser(
  GOGOGO_CHECK_IN_SOURCE,
)

/** The server reports its own day but no reset timezone. Read the status without a timezone override. */
export function fetchGogogoCheckInStatus(
  request: ApiServiceRequest,
  auth?: Sub2ApiCheckInStatusAuth,
) {
  return readAuthenticatedCheckInStatus(
    request,
    GOGOGO_CHECK_IN_STATUS_ENDPOINT,
    readGogogoStatus,
    auth,
  )
}

/** Read with the caller's authenticated transport without starting another recovery. */
async function readGogogoStatus(authenticated: ApiServiceRequest) {
  const endpoint = GOGOGO_CHECK_IN_STATUS_ENDPOINT
  const response = await fetchApiResponse(authenticated, {
    endpoint,
    options: { method: "GET", cache: "no-store" },
  })
  const data = parseEnvelopeData(response, endpoint)
  // Linxi has the same path but a different challenge and claim contract.
  if (
    typeof data.enabled !== "boolean" ||
    typeof data.checked_in_today !== "boolean" ||
    typeof data.streak_broken !== "boolean" ||
    typeof data.makeup_enabled !== "boolean" ||
    Object.hasOwn(data, "turnstile_required") ||
    typeof data.check_in_date !== "string" ||
    !parseDayKey(data.check_in_date)
  )
    throw invalidResponse(endpoint)
  return {
    enabled: data.enabled,
    checkedInToday: data.checked_in_today,
    periodKey: data.check_in_date,
  }
}

/** Only the admission GET may renew authentication. The executor reconciles an ambiguous receipt by GET. */
export function performGogogoCheckIn(
  request: ApiServiceRequest,
  day: string,
  beforeRecoveredMutation?: () => Promise<boolean>,
) {
  const endpoint = GOGOGO_CHECK_IN_ENDPOINT
  return executeAuthenticatedSub2ApiRequest(
    request,
    endpoint,
    async (authenticated) => {
      // The bodyless claim has no known date precondition. Recheck on the
      // same transport and still verify the receipt across an in-flight reset.
      const observedAt = Date.now()
      const readStatus = () =>
        readGogogoStatus({ ...authenticated, observer: undefined })
      const status = await readStatus()
      if (!status.enabled || status.checkedInToday || status.periodKey !== day)
        return { kind: "observed" as const, status, observedAt }
      const response = await postSub2ApiCheckIn(authenticated, endpoint, {
        beforeDispatch: async () => {
          if (beforeRecoveredMutation && !(await beforeRecoveredMutation()))
            throw new Sub2ApiCheckInRecoveryBlockedError(
              SUB2API_CHECK_IN_RECOVERY_REASONS.PreconditionFailed,
            )
          // Expire queued evidence at the same device-day boundary as the status cache.
          if (!isCheckInObservationCurrent(observedAt))
            throw new Sub2ApiCheckInRecoveryBlockedError(
              SUB2API_CHECK_IN_RECOVERY_REASONS.StatusUnavailable,
            )
        },
      })
      // A duplicate can be returned as just { code: 0, data }.
      const data = parseEnvelopeData(response, endpoint, {
        allowMissingSuccessMessage: true,
      })
      if (
        data.check_in_date !== day ||
        data.checked_in_today !== true ||
        typeof data.already_checked_in !== "boolean"
      )
        throw invalidResponse(endpoint)
      // Without a reset timezone only the site can tell whether the receipt
      // still describes today. A stale same-day flag cannot undo a valid grant.
      const current = await readDayStableCheckInObservation(readStatus).catch(
        () => undefined,
      )
      const latest = current?.observation ?? status
      return {
        kind: "receipt" as const,
        statusReadFailed: !current,
        status:
          latest.periodKey === day
            ? { ...latest, checkedInToday: true }
            : latest,
        // If the read failed, anchor the checked period to the last dated GET.
        observedAt: current?.observedAt ?? observedAt,
        alreadyChecked: data.already_checked_in,
        rewardAmount: data[GOGOGO_REWARD_FIELD],
      }
    },
    PASSIVE_CHECK_IN_AUTH,
  )
}

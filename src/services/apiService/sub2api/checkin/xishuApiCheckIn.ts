import { compareDecimal, parseDecimal } from "~/services/amounts/decimal"
import { sanitizeHeaderOverrideError } from "~/services/apiTransport/headerOverrides"
import { fetchApiResponse } from "~/services/apiTransport/request"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { parseDayKey } from "~/utils/core/dayKey"
import { isRecord } from "~/utils/core/object"
import { trimToNull } from "~/utils/core/string"

import { createCheckInCodeEnvelopeParser } from "./codeEnvelope"
import { postSub2ApiCheckIn } from "./mutationRequest"
import {
  readAuthenticatedCheckInStatus,
  type Sub2ApiCheckInStatusAuth,
} from "./statusAuthentication"
import { executeSub2ApiCheckInWithRecovery } from "./unauthorizedRecovery"
import {
  createXishuApiStatusEndpoint,
  isXishuActivityRejection,
  XISHU_ACTIVITIES_ENDPOINT,
  XISHU_CHECK_IN_ENDPOINT,
  XISHU_MESSAGE_LIMIT,
  XISHU_SOURCE_NAME,
} from "./xishuApiCheckInProtocol"

const activityEnvelope = createCheckInCodeEnvelopeParser(XISHU_SOURCE_NAME)
const { invalidResponse } = activityEnvelope
// A proxy can return just { message } during an outage. Keep credential,
// route and mutation decisions on the existing stricter envelope contract.
const outageEnvelope = createCheckInCodeEnvelopeParser(XISHU_SOURCE_NAME, {
  preserveHttpStatusForUnknownEnvelope: true,
})

/** /activities has separate switches for the whole page, check-in, lottery and tasks. */
function readActivityStatus(data: unknown, endpoint: string) {
  if (
    !isRecord(data) ||
    !isRecord(data.config) ||
    typeof data.config.enabled !== "boolean" ||
    typeof data.config.checkin_enabled !== "boolean" ||
    typeof data.checked_in_today !== "boolean" ||
    (data.participation_blocked !== undefined &&
      typeof data.participation_blocked !== "boolean") ||
    typeof data.today !== "string" ||
    !parseDayKey(data.today)
  )
    throw invalidResponse(endpoint)
  const availabilityMessage = data.participation_blocked
    ? trimToNull(data.participation_notice)?.slice(0, XISHU_MESSAGE_LIMIT)
    : undefined
  return {
    enabled:
      data.config.enabled &&
      data.config.checkin_enabled &&
      !data.participation_blocked,
    checkedInToday: data.checked_in_today,
    periodKey: data.today,
    ...(availabilityMessage ? { availabilityMessage } : {}),
  }
}

/** Discovery and account refresh share the native read-only activity status. */
export function fetchXishuApiCheckInStatus(
  request: ApiServiceRequest,
  auth?: Sub2ApiCheckInStatusAuth,
) {
  return readAuthenticatedCheckInStatus(
    request,
    XISHU_ACTIVITIES_ENDPOINT,
    async (authenticated) => {
      const response = await fetchApiResponse(authenticated, {
        endpoint: createXishuApiStatusEndpoint(),
        options: { method: "GET", cache: "no-store" },
      })
      const envelope =
        response.status >= 500 ? outageEnvelope : activityEnvelope
      return readActivityStatus(
        envelope.parseEnvelopeData(response, XISHU_ACTIVITIES_ENDPOINT, {
          allowMissingSuccessMessage: true,
        }),
        XISHU_ACTIVITIES_ENDPOINT,
      )
    },
    auth,
  )
}

/** The native activity page submits a UUID and replaces its state from the returned status. */
export function performXishuApiCheckIn(
  request: ApiServiceRequest,
  day: string,
  {
    beforeRecoveredMutation,
    additionalSecrets = [],
  }: {
    beforeRecoveredMutation?: () => Promise<boolean>
    additionalSecrets?: readonly string[]
  } = {},
) {
  const endpoint = XISHU_CHECK_IN_ENDPOINT
  return executeSub2ApiCheckInWithRecovery(
    request,
    endpoint,
    async (authenticated) => {
      const response = await postSub2ApiCheckIn(authenticated, endpoint, {
        body: JSON.stringify({ request_id: crypto.randomUUID() }),
      })
      const data = activityEnvelope.parseEnvelopeData(response, endpoint, {
        allowMissingSuccessMessage: true,
        formatFailureMessage(message, code) {
          if (!isXishuActivityRejection(code)) return
          return sanitizeHeaderOverrideError(
            message,
            authenticated.requestHeaders,
            [
              request.auth.accessToken ?? "",
              ...additionalSecrets,
              authenticated.auth.accessToken ?? "",
              authenticated.auth.refreshToken ?? "",
            ],
          )
        },
      })
      const status = readActivityStatus(data.status, endpoint)
      if (!status.checkedInToday || status.periodKey !== day)
        throw invalidResponse(endpoint)
      const record = isRecord(data.record) ? data.record : undefined
      const amount = parseDecimal(record?.amount)
      const spins = record?.bonus_spins_delta
      return {
        status,
        amount:
          amount !== undefined && compareDecimal(amount, "0") >= 0
            ? amount
            : undefined,
        spins:
          typeof spins === "number" && Number.isSafeInteger(spins) && spins > 0
            ? spins
            : undefined,
      }
    },
    fetchXishuApiCheckInStatus,
    { allowAuthenticationRecovery: false, beforeRecoveredMutation },
  )
}

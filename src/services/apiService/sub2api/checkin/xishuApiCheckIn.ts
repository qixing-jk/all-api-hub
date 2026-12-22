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
import {
  executeSub2ApiCheckInWithRecovery,
  SUB2API_CHECK_IN_RECOVERY_REASONS,
  Sub2ApiCheckInRecoveryBlockedError,
} from "./unauthorizedRecovery"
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

/** Redact before truncating so the display limit cannot split a credential. */
function activityMessageSanitizer(
  request: ApiServiceRequest,
  authenticated: ApiServiceRequest,
  additionalSecrets: readonly string[],
) {
  return (message: string) =>
    sanitizeHeaderOverrideError(
      message,
      authenticated.requestHeaders,
      [
        ...additionalSecrets,
        request.auth.accessToken,
        request.auth.refreshToken,
        authenticated.auth.accessToken,
        authenticated.auth.refreshToken,
      ].filter((value) => typeof value === "string"),
    )
}

/** /activities has separate switches for the whole page, check-in, lottery and tasks. */
function readActivityStatus(
  data: unknown,
  endpoint: string,
  sanitize: (message: string) => string,
) {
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
  const notice =
    data.participation_blocked && trimToNull(data.participation_notice)
  return {
    enabled:
      data.config.enabled &&
      data.config.checkin_enabled &&
      !data.participation_blocked,
    checkedInToday: data.checked_in_today,
    periodKey: data.today,
    ...(notice
      ? { availabilityMessage: sanitize(notice).slice(0, XISHU_MESSAGE_LIMIT) }
      : {}),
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
        activityMessageSanitizer(
          request,
          authenticated,
          auth?.admissionSecrets ?? [],
        ),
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
        // The account can be disabled while the claim waits for an origin slot.
        beforeDispatch: async () => {
          if (beforeRecoveredMutation && !(await beforeRecoveredMutation()))
            throw new Sub2ApiCheckInRecoveryBlockedError(
              SUB2API_CHECK_IN_RECOVERY_REASONS.PreconditionFailed,
            )
        },
      })
      const sanitize = activityMessageSanitizer(
        request,
        authenticated,
        additionalSecrets,
      )
      const data = activityEnvelope.parseEnvelopeData(response, endpoint, {
        allowMissingSuccessMessage: true,
        formatFailureMessage(message, code) {
          if (!isXishuActivityRejection(code)) return
          return sanitize(message)
        },
      })
      const status = readActivityStatus(data.status, endpoint, sanitize)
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

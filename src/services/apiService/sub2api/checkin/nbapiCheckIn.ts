import { compareDecimal, parseDecimal } from "~/services/amounts/decimal"
import { fetchApiResponse } from "~/services/apiTransport/request"
import type {
  ApiServiceRequest,
  ApiTransportResponse,
} from "~/services/apiTransport/type"
import { isCheckInObservationCurrent } from "~/services/checkin/statusObservation"
import { parseDayKey } from "~/utils/core/dayKey"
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

/** Native DailyCheckinView claims with a bodyless POST to the sibling route. */
export const NBAPI_DAILY_CHECK_IN_CLAIM_ENDPOINT = `${endpoint}/claim`

export const NBAPI_DAILY_CHECK_IN_RESULT_KINDS = {
  Applied: "applied",
  AlreadyChecked: "already_checked",
} as const

export type NbapiDailyCheckInResult =
  | {
      kind: typeof NBAPI_DAILY_CHECK_IN_RESULT_KINDS.Applied
      rewardAmount?: number | string
      checkedInAt?: string
      day?: string
    }
  | {
      kind: typeof NBAPI_DAILY_CHECK_IN_RESULT_KINDS.AlreadyChecked
      day?: string
    }

const { parseEnvelopeData, invalidResponse } = createCheckInCodeEnvelopeParser(
  "NBAPI",
  { preserveHttpStatusForUnknownEnvelope: true },
)

/** DailyCheckinView reads checked_in; checkin_date names the site day once credited. */
export function fetchNbapiCheckInStatus(
  request: ApiServiceRequest,
  auth?: Sub2ApiCheckInStatusAuth,
) {
  return readAuthenticatedCheckInStatus(
    request,
    endpoint,
    async (authenticated) => {
      const response = await fetchApiResponse(authenticated, {
        endpoint: createUserDailyCheckInStatusEndpoint(),
        options: {
          method: "GET",
          cache: "no-store",
          headers: { "X-User-UI-Request": "1" },
        },
      })
      // The native client also passes through JSON without a code envelope.
      const data =
        response.ok && isRecord(response.body) && !("code" in response.body)
          ? response.body
          : parseEnvelopeData(response, endpoint, {
              allowMissingSuccessMessage: true,
            })
      if (
        typeof data.checked_in !== "boolean" ||
        data.success === false ||
        (isRecord(response.body) && response.body.success === false)
      )
        throw invalidResponse(endpoint)
      const checkinDate =
        typeof data.checkin_date === "string" &&
        parseDayKey(data.checkin_date) !== null
          ? data.checkin_date
          : undefined
      return {
        enabled: true,
        checkedInToday: data.checked_in,
        ...(checkinDate ? { checkinDate } : {}),
      }
    },
    auth,
  )
}

/** Keeps only a native non-negative decimal; missing or malformed stays unknown. */
const parseReward = (value: unknown): number | string | undefined => {
  if (typeof value === "number") {
    return Number.isFinite(value) &&
      value >= 0 &&
      parseDecimal(value) !== undefined
      ? value
      : undefined
  }
  if (typeof value !== "string") return undefined
  const text = value.trim()
  if (!/^\d+(?:\.\d+)?$/.test(text)) return undefined
  const amount = parseDecimal(text)
  return amount !== undefined && compareDecimal(amount, "0") >= 0
    ? text
    : undefined
}

type ParsedClaim =
  | {
      kind: typeof NBAPI_DAILY_CHECK_IN_RESULT_KINDS.Applied
      rewardAmount?: number | string
      checkedInAt?: string
    }
  | { kind: typeof NBAPI_DAILY_CHECK_IN_RESULT_KINDS.AlreadyChecked }

/**
 * The site answers `{ code, message, data }`; the claim result distinguishes a
 * new grant (`claimed: true`) from a day already credited. The reward is the
 * amount added to the USD balance shown by `balance`.
 */
function parseNbapiClaimResponse(
  response: ApiTransportResponse<unknown>,
): ParsedClaim {
  const body = response.body
  const data =
    response.ok && isRecord(body) && !("code" in body)
      ? body
      : parseEnvelopeData(response, NBAPI_DAILY_CHECK_IN_CLAIM_ENDPOINT, {
          allowMissingSuccessMessage: true,
        })
  if (data.success === false || (isRecord(body) && body.success === false))
    throw invalidResponse(NBAPI_DAILY_CHECK_IN_CLAIM_ENDPOINT)
  if (
    typeof data.claimed !== "boolean" ||
    (data.already_checked_in !== undefined &&
      typeof data.already_checked_in !== "boolean")
  )
    throw invalidResponse(NBAPI_DAILY_CHECK_IN_CLAIM_ENDPOINT)
  if (data.claimed && data.already_checked_in !== true) {
    const rewardAmount = parseReward(data.reward)
    const checkedInAt =
      typeof data.checked_in_at === "string" && data.checked_in_at.trim()
        ? data.checked_in_at.trim()
        : undefined
    return {
      kind: NBAPI_DAILY_CHECK_IN_RESULT_KINDS.Applied,
      ...(rewardAmount !== undefined ? { rewardAmount } : {}),
      ...(checkedInAt ? { checkedInAt } : {}),
    }
  }
  return { kind: NBAPI_DAILY_CHECK_IN_RESULT_KINDS.AlreadyChecked }
}

/**
 * Submit one bodyless claim with the saved access token, then read today's
 * status back so a grant is only reported when the site also shows the day as
 * checked. Middleware-401 recovery is owned by the caller's admission policy.
 */
export function performNbapiDailyCheckIn(
  request: ApiServiceRequest,
  options: Sub2ApiCheckInRecoveryOptions & {
    /** Retain the receipt for reconciliation if the following GET fails. */
    onReceipt?: (claim: ParsedClaim) => void
  } = {},
): Promise<NbapiDailyCheckInResult> {
  return executeSub2ApiCheckInWithRecovery(
    request,
    NBAPI_DAILY_CHECK_IN_CLAIM_ENDPOINT,
    async (authenticated) => {
      const startedAt = Date.now()
      const response = await postSub2ApiCheckIn<unknown>(
        authenticated,
        NBAPI_DAILY_CHECK_IN_CLAIM_ENDPOINT,
        { headers: { "X-User-UI-Request": "1" } },
      )
      const claim = parseNbapiClaimResponse(response)
      options.onReceipt?.(claim)
      // A failed GET after a receipt must never trigger recovery of the POST.
      // Let the caller reconcile the receipt just like an unchecked readback.
      const readback = await fetchNbapiCheckInStatus(
        { ...authenticated, observer: undefined },
        { allowAuthenticationRecovery: false },
      ).catch(() => undefined)
      // A separate check-in after Shanghai midnight cannot confirm this receipt.
      if (
        !readback?.checkedInToday ||
        !isCheckInObservationCurrent(startedAt, "Asia/Shanghai")
      )
        throw invalidResponse(NBAPI_DAILY_CHECK_IN_CLAIM_ENDPOINT)
      const day = readback.checkinDate
      if (claim.kind === NBAPI_DAILY_CHECK_IN_RESULT_KINDS.AlreadyChecked)
        return { kind: claim.kind, ...(day ? { day } : {}) }
      return { ...claim, ...(day ? { day } : {}) }
    },
    fetchNbapiCheckInStatus,
    options,
  )
}

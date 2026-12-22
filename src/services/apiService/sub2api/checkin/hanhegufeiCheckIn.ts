import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { compareDecimal, parseDecimal } from "~/services/amounts/decimal"
import { executeAuthenticatedSub2ApiRequest } from "~/services/apiService/sub2api/auth/authLifecycle"
import { fetchApiResponse } from "~/services/apiTransport/request"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import {
  getCheckInDayDispatchDeadline,
  readCurrentDatedCheckInObservation,
  resolveDatedCheckInObservation,
} from "~/services/checkin/statusObservation"
import { isRecord } from "~/utils/core/object"

import { createCheckInCodeEnvelopeParser } from "./codeEnvelope"
import { postSub2ApiCheckIn } from "./mutationRequest"
import {
  assertCompatibleSiblingStatusDto,
  isHanhegufeiStatusDto,
} from "./siblingStatusContracts"
import {
  PASSIVE_CHECK_IN_AUTH,
  readAuthenticatedCheckInStatus,
  type Sub2ApiCheckInStatusAuth,
} from "./statusAuthentication"
import {
  SUB2API_CHECK_IN_RECOVERY_REASONS,
  Sub2ApiCheckInRecoveryBlockedError,
} from "./unauthorizedRecovery"
import {
  createUserCheckInEndpoint,
  USER_CHECK_IN_ENDPOINT as endpoint,
  resolveUserCheckInTimezone,
} from "./userCheckInProtocol"

const { parseEnvelopeData, invalidResponse } =
  createCheckInCodeEnvelopeParser("Hanhegufei")
const headers = { "X-User-UI-Request": "1" }

/** Reasons returned by the member page's status and claim endpoints. */
export const HANHEGUFEI_CHECK_IN_REASONS = {
  Available: "available",
  Claimed: "claimed",
  LegacyClaimed: "legacy_claimed",
  MigrationPending: "migration_pending",
  AccountOnHold: "account_on_hold",
  AccountIneligible: "account_ineligible",
} as const
const reasons = Object.values(HANHEGUFEI_CHECK_IN_REASONS)
export type HanhegufeiCheckInReason = (typeof reasons)[number]

/** Both entry points share the same daily allowance. */
function isClaimed(reason: unknown) {
  return (
    reason === HANHEGUFEI_CHECK_IN_REASONS.Claimed ||
    reason === HANHEGUFEI_CHECK_IN_REASONS.LegacyClaimed
  )
}

/** Old-entry claims count toward today. Pending migration and account holds do not. */
function parseStatus(data: Record<string, unknown>, requestedAt: number) {
  assertCompatibleSiblingStatusDto(
    AUTO_CHECKIN_METHOD_IDS.HanhegufeiDailyCheckIn,
    data,
    invalidResponse,
  )
  if (!isHanhegufeiStatusDto(data)) throw invalidResponse(endpoint)
  const observation = resolveDatedCheckInObservation(
    data.day,
    data.timezone,
    requestedAt,
  )
  const reason = reasons.find((value) => value === data.reason)
  const available = reason === HANHEGUFEI_CHECK_IN_REASONS.Available
  const checkedInToday = isClaimed(reason)
  if (
    !observation ||
    Date.parse(data.next_refresh_at) <= observation.observedAt ||
    !reason ||
    (available && !data.eligible)
  )
    throw invalidResponse(endpoint)
  return {
    ...observation,
    periodKey: data.day,
    enabled: checkedInToday || available,
    checkedInToday,
    reason,
  }
}

/** The member page uses the browser zone for GET, but the response owns the claim day. */
export function fetchHanhegufeiStatus(
  request: ApiServiceRequest,
  auth?: Sub2ApiCheckInStatusAuth,
) {
  return readAuthenticatedCheckInStatus(
    request,
    endpoint,
    async (authenticated) => {
      const status = await readCurrentDatedCheckInObservation(
        async (requestedAt) => {
          const response = await fetchApiResponse(authenticated, {
            endpoint: createUserCheckInEndpoint(resolveUserCheckInTimezone()),
            options: { method: "GET", cache: "no-store", headers },
          })
          const data = parseEnvelopeData(response, endpoint, {
            allowMissingSuccessMessage: true,
          })
          return parseStatus(data, requestedAt)
        },
      )
      if (!status) throw invalidResponse(endpoint)
      return status
    },
    auth,
  )
}

/** Submit the GET's day once. Only a fresh, matching receipt establishes a USD grant. */
export function performHanhegufeiCheckIn(
  request: ApiServiceRequest,
  day: string,
  timeZone: string,
  revalidate?: () => Promise<boolean>,
) {
  return executeAuthenticatedSub2ApiRequest(
    request,
    endpoint,
    async (authenticated) => {
      const deadline = getCheckInDayDispatchDeadline(day, timeZone, Date.now())
      if (!deadline)
        throw new Sub2ApiCheckInRecoveryBlockedError(
          SUB2API_CHECK_IN_RECOVERY_REASONS.StatusUnavailable,
        )
      const response = await postSub2ApiCheckIn(authenticated, endpoint, {
        headers,
        body: JSON.stringify({ day }),
        dispatchDeadlineAt: deadline,
        beforeDispatch: async () => {
          if (revalidate && !(await revalidate()))
            throw new Sub2ApiCheckInRecoveryBlockedError(
              SUB2API_CHECK_IN_RECOVERY_REASONS.PreconditionFailed,
            )
        },
      })
      const data = parseEnvelopeData(response, endpoint, {
        allowMissingSuccessMessage: true,
      })
      if (data.day !== day || !isClaimed(data.reason))
        throw invalidResponse(endpoint)
      if (
        data.granted === false ||
        data.reason === HANHEGUFEI_CHECK_IN_REASONS.LegacyClaimed
      )
        return { alreadyChecked: true } as const
      if (
        data.granted !== true ||
        !isRecord(data.receipt) ||
        data.receipt.day !== day
      )
        throw invalidResponse(endpoint)
      const amount = parseDecimal(data.receipt.amount)
      return {
        alreadyChecked: false,
        amount:
          amount !== undefined && compareDecimal(amount, "0") >= 0
            ? amount
            : undefined,
      } as const
    },
    PASSIVE_CHECK_IN_AUTH,
  )
}

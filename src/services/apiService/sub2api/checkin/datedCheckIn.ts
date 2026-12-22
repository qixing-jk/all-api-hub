import { executeAuthenticatedSub2ApiRequest } from "~/services/apiService/sub2api/auth/authLifecycle"
import { postSub2ApiCheckIn } from "~/services/apiService/sub2api/checkin/mutationRequest"
import {
  PASSIVE_CHECK_IN_AUTH,
  readAuthenticatedCheckInStatus,
  type Sub2ApiCheckInStatusAuth,
} from "~/services/apiService/sub2api/checkin/statusAuthentication"
import {
  SUB2API_CHECK_IN_RECOVERY_REASONS,
  Sub2ApiCheckInRecoveryBlockedError,
} from "~/services/apiService/sub2api/checkin/unauthorizedRecovery"
import type {
  ApiServiceRequest,
  ApiTransportResponse,
} from "~/services/apiTransport/type"
import {
  getCheckInDayDispatchDeadline,
  isCheckInObservationCurrent,
  readCurrentDatedCheckInObservation,
} from "~/services/checkin/statusObservation"
import { getDayKeyFromUnixSeconds } from "~/utils/core/dayKey"

import {
  getCheckInStatusResponse,
  type CheckInDiscoveryReads,
} from "./statusRequest"

export const DATED_CHECK_IN_RESULT_KINDS = {
  Observed: "observed",
  AlreadyChecked: "already",
  Applied: "applied",
} as const

type DatedStatus = {
  enabled: boolean
  checkedInToday: boolean
  observedAt: number
  resetTimeZone: string
}

export type DatedReceipt = { completedAt: number; resetTimeZone: string } & (
  | { kind: typeof DATED_CHECK_IN_RESULT_KINDS.AlreadyChecked }
  | {
      kind: typeof DATED_CHECK_IN_RESULT_KINDS.Applied
      amount: string | number
    }
)

/** A date-stamped status and receipt with an empty JSON claim on the same route. */
export function createDatedCheckIn({
  endpoint,
  resetTimeZone,
  statusRoute,
  invalidResponse,
  parseStatus,
  parseClaim,
}: {
  endpoint: string
  resetTimeZone: string
  statusRoute: () => string
  invalidResponse: (endpoint: string) => Error
  parseStatus: (
    response: ApiTransportResponse<unknown>,
    requestedAt: number,
  ) => DatedStatus
  parseClaim: (
    response: ApiTransportResponse<unknown>,
    requestedAt: number,
  ) => DatedReceipt
}) {
  /** Retry only a status read that crossed Beijing midnight. */
  async function readStatus(
    request: ApiServiceRequest,
    discoveryReads?: CheckInDiscoveryReads,
  ) {
    const status = await readCurrentDatedCheckInObservation(
      async (requestedAt) => {
        const response = await getCheckInStatusResponse(
          request,
          statusRoute(),
          discoveryReads,
          resetTimeZone,
        )
        // A retry after midnight needs a new server date.
        discoveryReads = undefined
        return parseStatus(response, requestedAt)
      },
    )
    if (!status) throw invalidResponse(endpoint)
    return status
  }

  /** Passive by default; selected execution owns any matching-account recovery. */
  function fetchStatus(
    request: ApiServiceRequest,
    auth?: Sub2ApiCheckInStatusAuth,
    discoveryReads?: CheckInDiscoveryReads,
  ) {
    return readAuthenticatedCheckInStatus(
      request,
      endpoint,
      (authenticated) => readStatus(authenticated, discoveryReads),
      auth,
    )
  }

  /** Submit once, after current-day and current-account admission. Never replay a lost claim. */
  function performClaim(
    request: ApiServiceRequest,
    admission: DatedStatus,
    options: {
      revalidateAccount?: () => Promise<boolean>
      reserveClaim?: (mutation: {
        siteDay: string
        startedAt: number
        resetTimeZone: string
      }) => Promise<void>
      onAdmitted?: (mutation: {
        startedAt: number
        resetTimeZone: string
      }) => void | Promise<void>
    } = {},
  ): Promise<
    | DatedReceipt
    | { kind: typeof DATED_CHECK_IN_RESULT_KINDS.Observed; status: DatedStatus }
  > {
    return executeAuthenticatedSub2ApiRequest(
      request,
      endpoint,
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
          resetTimeZone,
        )
          ? admission
          : await readStatus({ ...authenticated, observer: undefined })
        if (status.checkedInToday || !status.enabled)
          return { kind: DATED_CHECK_IN_RESULT_KINDS.Observed, status }
        const requestedAt = Date.now()
        const siteDay = getDayKeyFromUnixSeconds(
          status.observedAt / 1000,
          resetTimeZone,
        )
        const dispatchDeadlineAt = getCheckInDayDispatchDeadline(
          siteDay,
          resetTimeZone,
          requestedAt,
        )
        if (dispatchDeadlineAt <= requestedAt)
          throw new Sub2ApiCheckInRecoveryBlockedError(
            SUB2API_CHECK_IN_RECOVERY_REASONS.StatusUnavailable,
          )
        const response = await postSub2ApiCheckIn(authenticated, endpoint, {
          body: "{}",
          dispatchDeadlineAt,
          beforeDispatch: async () => {
            await revalidate()
            const startedAt = Date.now()
            if (startedAt >= dispatchDeadlineAt)
              throw new Sub2ApiCheckInRecoveryBlockedError(
                SUB2API_CHECK_IN_RECOVERY_REASONS.StatusUnavailable,
              )
            const mutation = { startedAt, resetTimeZone }
            if (options.reserveClaim) {
              await options.reserveClaim({ ...mutation, siteDay })
              await revalidate()
            }
            await options.onAdmitted?.(mutation)
            if (Date.now() >= dispatchDeadlineAt)
              throw new Sub2ApiCheckInRecoveryBlockedError(
                SUB2API_CHECK_IN_RECOVERY_REASONS.StatusUnavailable,
              )
          },
        })
        return parseClaim(response, requestedAt)
      },
      PASSIVE_CHECK_IN_AUTH,
    )
  }

  return { endpoint, fetchStatus, performClaim }
}

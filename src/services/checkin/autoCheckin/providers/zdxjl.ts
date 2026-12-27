import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_TODAY_STATUSES,
} from "~/constants/checkIn"
import {
  SUB2API_CHECK_IN_RECOVERY_REASONS,
  Sub2ApiCheckInRecoveryBlockedError,
} from "~/services/apiService/sub2api/checkin/unauthorizedRecovery"
import {
  fetchZdxjlStatus,
  performZdxjlCheckIn,
} from "~/services/apiService/sub2api/checkin/zdxjlCheckIn"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import {
  CHECK_IN_CONFIRMATION_KINDS,
  withCheckInConfirmation,
} from "~/services/checkin/autoCheckin/confirmation"
import { createConfirmedCheckInResult } from "~/services/checkin/autoCheckin/resultReconciliation"
import { getCheckInDayDispatchDeadline } from "~/services/checkin/statusObservation"
import type { SiteAccount } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
} from "~/types/autoCheckin"
import { getDayKeyFromUnixSeconds } from "~/utils/core/dayKey"

import { AUTO_CHECKIN_METHOD_DEFINITIONS } from "./registry"
import { withSub2ApiCheckInExecution } from "./sub2apiExecution"
import {
  createSub2ApiCheckInMutationRequest,
  createSub2ApiCheckInReadRequest,
  failedSub2ApiCheckIn,
  getSub2ApiCheckInReadiness,
  mapSub2ApiCheckInMutationError,
  toSub2ApiCheckInStatus,
} from "./sub2apiShared"

export const zdxjlProvider = withSub2ApiCheckInExecution({
  requiresAuthoritativeStatusBeforeMutation: true,
  requiresPositiveReadback: true,
  getReadiness: getSub2ApiCheckInReadiness,
  async getStatus(context, auth) {
    const request = createSub2ApiCheckInReadRequest(context)
    const status = await fetchZdxjlStatus(
      { ...request, requestTimeoutMs: request.requestTimeoutMs ?? 15_000 },
      auth,
    )
    return {
      ...toSub2ApiCheckInStatus(status, context.observedAt),
      resetTimeZone: status.resetTimeZone,
    }
  },
  async checkIn(account, context, attempt) {
    const status = context.statusProof
    if (
      status?.availability !== CHECK_IN_METHOD_AVAILABILITIES.Enabled ||
      status.today !== CHECK_IN_METHOD_TODAY_STATUSES.NotChecked ||
      !("observedAt" in status.evidence)
    )
      return failedSub2ApiCheckIn(AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE)
    const site = account as SiteAccount
    const resetTimeZone =
      status.resetTimeZone ??
      AUTO_CHECKIN_METHOD_DEFINITIONS[AUTO_CHECKIN_METHOD_IDS.ZdxjlDailyCheckIn]
        .resetTimeZone
    const siteDay = getDayKeyFromUnixSeconds(
      status.evidence.observedAt / 1000,
      resetTimeZone,
    )
    const dispatchDeadlineAt = getCheckInDayDispatchDeadline(
      siteDay,
      resetTimeZone,
      Date.now(),
    )
    if (!dispatchDeadlineAt)
      return failedSub2ApiCheckIn(AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE)
    const lifecycle = context.mutationLifecycle
    try {
      const receipt = await performZdxjlCheckIn(
        attempt?.request ?? createSub2ApiCheckInMutationRequest(site, context),
        {
          dispatchDeadlineAt,
          beforeDispatch: async () => {
            const mutation = { startedAt: Date.now(), resetTimeZone }
            await lifecycle?.reserveClaim?.({ ...mutation, siteDay })
            if (
              context.beforeRecoveredMutation &&
              !(await context.beforeRecoveredMutation())
            )
              throw new Sub2ApiCheckInRecoveryBlockedError(
                SUB2API_CHECK_IN_RECOVERY_REASONS.PreconditionFailed,
              )
            if (lifecycle) lifecycle.admittedMutation = mutation
          },
        },
      )
      const response = withCheckInConfirmation(
        site,
        createConfirmedCheckInResult({
          status: receipt.alreadyChecked
            ? CHECKIN_RESULT_STATUS.ALREADY_CHECKED
            : CHECKIN_RESULT_STATUS.SUCCESS,
        }),
        { kind: CHECK_IN_CONFIRMATION_KINDS.Response, resetTimeZone },
      )
      // A late receipt confirms the outcome but cannot date the grant.
      if (response.confirmation.observedAt < dispatchDeadlineAt) return response
      return {
        ...response,
        grantDay: null,
        messageKey: receipt.alreadyChecked
          ? "autoCheckin:execution.status.alreadyChecked"
          : response.messageKey,
      }
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.statusCode === 403 && error.upstreamCode === "403")
          return failedSub2ApiCheckIn(
            AUTO_CHECKIN_SKIP_REASON.PERMISSION_DENIED,
          )
        if (error.code === API_ERROR_CODES.BUSINESS_ERROR)
          return failedSub2ApiCheckIn(AUTO_CHECKIN_SKIP_REASON.UPSTREAM_ERROR)
      }
      return mapSub2ApiCheckInMutationError(error, context, site)
    }
  },
})

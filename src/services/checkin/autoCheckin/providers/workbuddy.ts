import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_TODAY_STATUSES,
  CHECK_IN_METHOD_UNKNOWN_REASON_CODES,
} from "~/constants/checkIn"
import {
  AWARD_FULFILLMENT,
  AWARD_TARGETS,
} from "~/services/amounts/financialConstants"
import {
  claimWorkBuddyCredits,
  fetchWorkBuddyCheckInStatus,
} from "~/services/apiService/workbuddy/checkIn"
import {
  WORKBUDDY_ACTIVITY_RESULTS as results,
  WORKBUDDY_CHECK_IN,
  WORKBUDDY_CREDITS,
} from "~/services/apiService/workbuddy/constants"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { accountAward } from "~/services/checkin/autoCheckin/awards"
import { withCheckInResponseConfirmation } from "~/services/checkin/autoCheckin/confirmation"
import { getCheckInMethodUnknownReason } from "~/services/checkin/autoCheckin/errors"
import { createConfirmedCheckInResult } from "~/services/checkin/autoCheckin/resultReconciliation"
import { getCheckInDayDispatchDeadline } from "~/services/checkin/statusObservation"
import type { SiteAccount } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
  getAutoCheckinSkipReasonTranslationKey,
  type AutoCheckinSkipReason,
} from "~/types/autoCheckin"
import { getDayKeyFromUnixSeconds } from "~/utils/core/dayKey"

import {
  createAccountCheckInRequest,
  createAccountStatusReader,
} from "./accountRequest"
import type { AutoCheckinProvider } from "./contracts"
import { detectWithStatusReadback } from "./detection"
import { AUTO_CHECKIN_METHOD_DEFINITIONS } from "./registry"
import {
  getCookieAccountCheckinReadiness,
  resolveProviderErrorResult,
} from "./shared"
import type { AutoCheckinProviderOutcome } from "./types"

const getStatus = createAccountStatusReader(
  fetchWorkBuddyCheckInStatus,
  (state, observedAt) => ({
    outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
    availability: state.active
      ? CHECK_IN_METHOD_AVAILABILITIES.Enabled
      : CHECK_IN_METHOD_AVAILABILITIES.Disabled,
    today:
      state.checked === undefined
        ? undefined
        : state.checked
          ? CHECK_IN_METHOD_TODAY_STATUSES.Checked
          : CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
    evidence: {
      source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
      observedAt,
    },
  }),
  (error) =>
    error instanceof ApiError &&
    error.code === API_ERROR_CODES.ACCOUNT_IDENTITY_MISMATCH
      ? CHECK_IN_METHOD_UNKNOWN_REASON_CODES.IdentityMismatch
      : getCheckInMethodUnknownReason(error),
)

/** Translate an activity receipt without attributing an undated grant to a new day. */
function resolveClaimReceipt(
  account: SiteAccount,
  receipt: Awaited<ReturnType<typeof claimWorkBuddyCredits>>,
  dispatchDeadlineAt: number,
): AutoCheckinProviderOutcome {
  const confirmed = (
    result: ReturnType<typeof createConfirmedCheckInResult>,
  ) => {
    const response = withCheckInResponseConfirmation(account, result)
    return response.confirmation.observedAt < dispatchDeadlineAt
      ? response
      : { ...response, grantDay: null }
  }
  switch (receipt.kind) {
    case results.Duplicate:
      return confirmed(
        createConfirmedCheckInResult({
          status: CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
        }),
      )
    case results.Inactive:
      return {
        status: CHECKIN_RESULT_STATUS.FAILED,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.METHOD_DISABLED,
      }
    case results.Restricted:
      return {
        status: CHECKIN_RESULT_STATUS.FAILED,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.UPSTREAM_REJECTED,
        messageKey: "autoCheckin:providerFallback.checkinAppRequired",
      }
    case results.Delayed:
      return confirmed({
        status: CHECKIN_RESULT_STATUS.SUCCESS,
        messageKey: "autoCheckin:providerFallback.creditDelayed",
      })
    case results.Unconfirmed:
      return {
        status: CHECKIN_RESULT_STATUS.UNCERTAIN,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED,
      }
  }
  return confirmed(
    createConfirmedCheckInResult({
      status: CHECKIN_RESULT_STATUS.SUCCESS,
      awards: [
        accountAward(account, {
          id: "daily-checkin",
          operation: WORKBUDDY_CHECK_IN.Claim,
          field: "credit",
          value: receipt.credit,
          asset: WORKBUDDY_CREDITS,
          target: AWARD_TARGETS.Wallet,
          fulfillment: AWARD_FULFILLMENT.Credited,
        }),
      ],
    }),
  )
}

export const workBuddyProvider: AutoCheckinProvider = {
  requiresAuthoritativeStatusBeforeMutation: true,
  requiresPositiveReadback: true,
  revalidateDisabledStatusOnRun: true,
  getReadiness: getCookieAccountCheckinReadiness,
  detect: (context) => detectWithStatusReadback(context, getStatus),
  getStatus,
  async checkIn(input, context) {
    const account = input as SiteAccount
    const status =
      context.statusProof ??
      (await getStatus({ account, observedAt: Date.now() }))
    if (
      status?.outcome === CHECK_IN_METHOD_STATUS_OUTCOMES.Known &&
      status.today === CHECK_IN_METHOD_TODAY_STATUSES.Checked
    )
      return createConfirmedCheckInResult({
        status: CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
      })
    if (
      status?.outcome !== CHECK_IN_METHOD_STATUS_OUTCOMES.Known ||
      status.availability !== CHECK_IN_METHOD_AVAILABILITIES.Enabled ||
      status.today !== CHECK_IN_METHOD_TODAY_STATUSES.NotChecked ||
      !("observedAt" in status.evidence)
    ) {
      return {
        status: CHECKIN_RESULT_STATUS.FAILED,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED,
      }
    }
    const resetTimeZone =
      AUTO_CHECKIN_METHOD_DEFINITIONS[
        AUTO_CHECKIN_METHOD_IDS.WorkBuddyDailyCheckIn
      ].resetTimeZone
    const siteDay = getDayKeyFromUnixSeconds(
      status.evidence.observedAt / 1000,
      resetTimeZone,
    )
    const dispatchDeadlineAt = getCheckInDayDispatchDeadline(
      siteDay,
      resetTimeZone,
      Date.now(),
    )
    const lifecycle = context.mutationLifecycle
    let stopped: AutoCheckinSkipReason | undefined
    const stop = (reason: AutoCheckinSkipReason): never => {
      stopped = reason
      throw new Error(reason)
    }
    const beforeDispatch = async () => {
      const startedAt = Date.now()
      if (startedAt >= dispatchDeadlineAt)
        stop(AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE)
      const mutation = { startedAt, resetTimeZone }
      await lifecycle?.reserveClaim?.({ ...mutation, siteDay })
      // The identity GET and the reservation may have outlived the user's intent.
      if (
        context.beforeRecoveredMutation &&
        !(await context.beforeRecoveredMutation())
      )
        stop(AUTO_CHECKIN_SKIP_REASON.ACCOUNT_UNAVAILABLE)
      if (Date.now() >= dispatchDeadlineAt)
        stop(AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE)
      if (lifecycle) lifecycle.admittedMutation = mutation
    }
    try {
      const receipt = await claimWorkBuddyCredits(
        createAccountCheckInRequest(account, context),
        { dispatchDeadlineAt, beforeDispatch },
      )
      return resolveClaimReceipt(account, receipt, dispatchDeadlineAt)
    } catch (error) {
      if (error instanceof ApiError && error.code === API_ERROR_CODES.HTTP_401)
        return {
          status: CHECKIN_RESULT_STATUS.FAILED,
          reasonCode: AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED,
          messageKey: "messages:cookieTransport.sessionUnavailable",
        }
      if (stopped)
        return {
          status: CHECKIN_RESULT_STATUS.SKIPPED,
          reasonCode: stopped,
          messageKey: getAutoCheckinSkipReasonTranslationKey(stopped),
        }
      return resolveProviderErrorResult({
        error,
        isAlreadyChecked: () => false,
        mutationDispatched: context.mutationLifecycle?.dispatched,
      })
    }
  },
}

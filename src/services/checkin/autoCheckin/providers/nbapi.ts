import {
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_TODAY_STATUSES,
} from "~/constants/checkIn"
import {
  fetchNbapiCheckInStatus,
  NBAPI_DAILY_CHECK_IN_CLAIM_ENDPOINT,
  NBAPI_DAILY_CHECK_IN_RESULT_KINDS,
  performNbapiDailyCheckIn,
  type NbapiDailyCheckInResult,
} from "~/services/apiService/sub2api/checkin/nbapiCheckIn"
import {
  CHECK_IN_CONFIRMATION_KINDS,
  withCheckInConfirmation,
  withCheckInResponseConfirmation,
} from "~/services/checkin/autoCheckin/confirmation"
import { AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS } from "~/services/checkin/autoCheckin/providers/shared"
import type { SiteAccount } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
} from "~/types/autoCheckin"

import { withSub2ApiCheckInExecution } from "./sub2apiExecution"
import {
  createSub2ApiCheckInMutationRequest,
  createSub2ApiCheckInReadRequest,
  failedSub2ApiCheckIn,
  getSub2ApiCheckInReadiness,
  mapSub2ApiCheckInMutationError,
  readUsdAwards,
  toSub2ApiCheckInStatus,
} from "./sub2apiShared"

/** Map the claim identically whether the first read or reconciliation confirms it. */
function receiptOutcome(site: SiteAccount, result: NbapiDailyCheckInResult) {
  if (result.kind === NBAPI_DAILY_CHECK_IN_RESULT_KINDS.AlreadyChecked)
    return {
      status: CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
      messageKey:
        AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.alreadyCheckedToday,
    } as const
  return {
    status: CHECKIN_RESULT_STATUS.SUCCESS,
    ...(result.day ? { grantDay: result.day } : {}),
    messageKey: AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.checkinSuccessful,
    awards: readUsdAwards(site, result.rewardAmount, {
      operation: NBAPI_DAILY_CHECK_IN_CLAIM_ENDPOINT,
      field: "reward",
    }),
  } as const
}

export const nbapiProvider = withSub2ApiCheckInExecution(
  {
    requiresAuthoritativeStatusBeforeMutation: true,
    getReadiness: getSub2ApiCheckInReadiness,
    async getStatus(context, auth) {
      const status = await fetchNbapiCheckInStatus(
        createSub2ApiCheckInReadRequest(context),
        auth,
      )
      return toSub2ApiCheckInStatus(status, context.observedAt)
    },
    async checkIn(account, context, attempt) {
      const proof = context.statusProof
      if (
        proof?.availability !== CHECK_IN_METHOD_AVAILABILITIES.Enabled ||
        proof.today !== CHECK_IN_METHOD_TODAY_STATUSES.NotChecked
      ) {
        return failedSub2ApiCheckIn(AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE)
      }
      const site = account as SiteAccount
      let receipt: NbapiDailyCheckInResult | undefined
      let receivedAt: string | undefined
      try {
        const result = await performNbapiDailyCheckIn(
          attempt?.request ??
            createSub2ApiCheckInMutationRequest(site, context),
          {
            ...attempt?.recovery,
            beforeRecoveredMutation: context.beforeRecoveredMutation,
            onReceipt: (claim) => {
              receipt = claim
              receivedAt = new Date().toISOString()
            },
          },
        )
        return withCheckInResponseConfirmation(
          site,
          receiptOutcome(site, result),
          {
            ...(result.day ? { day: result.day } : {}),
            // Anchor undated status to receipt time, before the later readback.
            timestamp:
              ("checkedInAt" in result ? result.checkedInAt : undefined) ??
              receivedAt,
          },
        )
      } catch (error) {
        const failure = mapSub2ApiCheckInMutationError(error, context, site)
        if (failure.status !== CHECKIN_RESULT_STATUS.UNCERTAIN) return failure
        // A lost response can still mean a successful claim. Only recheck status.
        const pending = {
          ...failure,
          reasonCode: AUTO_CHECKIN_SKIP_REASON.MUTATION_OUTCOME_UNKNOWN,
        } as const
        if (!receipt) return pending
        return withCheckInConfirmation(site, pending, {
          kind: CHECK_IN_CONFIRMATION_KINDS.PendingReceipt,
          receipt: receiptOutcome(site, receipt),
        })
      }
    },
  },
  { bindInitialRead: true },
)

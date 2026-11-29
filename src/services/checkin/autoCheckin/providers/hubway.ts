import {
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_TODAY_STATUSES,
} from "~/constants/checkIn"
import {
  fetchHubwayCheckInStatus,
  performHubwayCheckIn,
} from "~/services/apiService/sub2api/checkin/hubwayCheckIn"
import {
  HUBWAY_CHECK_IN_ENDPOINT,
  HUBWAY_CHECK_IN_RESET_TIME_ZONE,
} from "~/services/apiService/sub2api/checkin/hubwayCheckInProtocol"
import type { Sub2ApiCheckInStatusAuth } from "~/services/apiService/sub2api/checkin/statusAuthentication"
import { withCheckInResponseConfirmation } from "~/services/checkin/autoCheckin/confirmation"
import { AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS } from "~/services/checkin/autoCheckin/providers/shared"
import { readDayStableCheckInObservation } from "~/services/checkin/statusObservation"
import type { SiteAccount } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
} from "~/types/autoCheckin"

import {
  CHECK_IN_STATUS_DAY_GUARD_OWNERS,
  type AutoCheckinProviderReadContext,
} from "./contracts"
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

const readStatus = async (
  context: AutoCheckinProviderReadContext,
  auth?: Sub2ApiCheckInStatusAuth,
) => {
  const read = () =>
    fetchHubwayCheckInStatus(createSub2ApiCheckInReadRequest(context), auth)
  if (
    context.dayBoundaryGuardOwner === CHECK_IN_STATUS_DAY_GUARD_OWNERS.Caller
  ) {
    return toSub2ApiCheckInStatus(await read(), Date.now())
  }
  const stable = await readDayStableCheckInObservation(
    () =>
      fetchHubwayCheckInStatus(createSub2ApiCheckInReadRequest(context), auth, {
        allowDayBoundaryRetry: true,
      }),
    HUBWAY_CHECK_IN_RESET_TIME_ZONE,
  )
  return stable && toSub2ApiCheckInStatus(stable.observation, stable.observedAt)
}

export const hubwayProvider = withSub2ApiCheckInExecution(
  {
    getStatus: readStatus,
    requiresAuthoritativeStatusBeforeMutation: true,
    getReadiness: getSub2ApiCheckInReadiness,
    async checkIn(account, context, attempt) {
      const proof = context.statusProof
      if (
        proof?.availability !== CHECK_IN_METHOD_AVAILABILITIES.Enabled ||
        proof.today !== CHECK_IN_METHOD_TODAY_STATUSES.NotChecked ||
        !("observedAt" in proof.evidence)
      ) {
        return failedSub2ApiCheckIn(AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE)
      }
      try {
        const result = await performHubwayCheckIn(
          attempt?.request ??
            createSub2ApiCheckInMutationRequest(
              account as SiteAccount,
              context,
            ),
          {
            ...attempt?.recovery,
            beforeRecoveredMutation: context.beforeRecoveredMutation,
            statusObservedAt: proof.evidence.observedAt,
          },
        )
        return withCheckInResponseConfirmation(
          account as SiteAccount,
          {
            status: result.alreadyClaimed
              ? CHECKIN_RESULT_STATUS.ALREADY_CHECKED
              : CHECKIN_RESULT_STATUS.SUCCESS,
            messageKey: result.alreadyClaimed
              ? AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.alreadyCheckedToday
              : AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.checkinSuccessful,
            awards: result.alreadyClaimed
              ? undefined
              : readUsdAwards(account as SiteAccount, result.rewardAmount, {
                  operation: HUBWAY_CHECK_IN_ENDPOINT,
                  field: "awardedCents",
                }),
          },
          { day: result.day },
        )
      } catch (error) {
        return mapSub2ApiCheckInMutationError(
          error,
          context,
          account as SiteAccount,
        )
      }
    },
  },
  { bindInitialRead: true },
)

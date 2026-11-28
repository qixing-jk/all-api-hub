import {
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_TODAY_STATUSES,
} from "~/constants/checkIn"
import {
  ASSET_KINDS,
  AWARD_FULFILLMENT,
  AWARD_TARGETS,
} from "~/services/amounts/financialConstants"
import { isForeignCheckInContract } from "~/services/apiService/sub2api/checkin/foreignCheckInContract"
import {
  fetchHuihuiCheckInStatus,
  HUIHUI_CHECK_IN_ENDPOINT,
  performHuihuiCheckIn,
} from "~/services/apiService/sub2api/checkin/huihuiCheckIn"
import type { Sub2ApiCheckInStatusAuth } from "~/services/apiService/sub2api/checkin/statusAuthentication"
import { accountAward } from "~/services/checkin/autoCheckin/awards"
import { withCheckInResponseConfirmation } from "~/services/checkin/autoCheckin/confirmation"
import type { SiteAccount } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
} from "~/types/autoCheckin"

import type { AutoCheckinProviderReadContext } from "./contracts"
import { AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS } from "./shared"
import {
  createSub2ApiStatusDetector,
  withSub2ApiCheckInExecution,
} from "./sub2apiExecution"
import {
  createSub2ApiCheckInMutationRequest,
  createSub2ApiCheckInReadRequest,
  failedSub2ApiCheckIn,
  getSub2ApiCheckInReadiness,
  mapSub2ApiCheckInMutationError,
  toSub2ApiCheckInStatus,
} from "./sub2apiShared"

const readStatus = async (
  context: AutoCheckinProviderReadContext,
  auth?: Sub2ApiCheckInStatusAuth,
) => {
  const status = await fetchHuihuiCheckInStatus(
    createSub2ApiCheckInReadRequest(context),
    auth,
  )
  return {
    ...toSub2ApiCheckInStatus(status, status.observedAt),
    resetTimeZone: status.resetTimeZone,
    ...(status.availabilityMessage
      ? { availabilityMessage: status.availabilityMessage }
      : {}),
  }
}

export const huihuiProvider = withSub2ApiCheckInExecution({
  requiresAuthoritativeStatusBeforeMutation: true,
  revalidateDisabledStatusOnRun: true,
  getReadiness: getSub2ApiCheckInReadiness,
  detect: createSub2ApiStatusDetector(readStatus, isForeignCheckInContract),
  getStatus: readStatus,
  async checkIn(account, context, attempt) {
    if (
      context.statusProof?.availability !==
        CHECK_IN_METHOD_AVAILABILITIES.Enabled ||
      context.statusProof.today !== CHECK_IN_METHOD_TODAY_STATUSES.NotChecked
    ) {
      return failedSub2ApiCheckIn(AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE)
    }
    const site = account as SiteAccount
    try {
      const result = await performHuihuiCheckIn(
        attempt?.request ?? createSub2ApiCheckInMutationRequest(site, context),
        {
          ...attempt?.recovery,
          beforeRecoveredMutation: context.beforeRecoveredMutation,
        },
      )
      return withCheckInResponseConfirmation(site, {
        status: CHECKIN_RESULT_STATUS.SUCCESS,
        messageKey:
          AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.checkinSuccessful,
        // The native page calls these yuan-denominated credits. No verified
        // conversion to the shared Sub2API USD wallet exists; keep them native.
        awards:
          result.rewardAmount === undefined
            ? undefined
            : [
                accountAward(site, {
                  id: "reward_amount",
                  operation: HUIHUI_CHECK_IN_ENDPOINT,
                  field: "reward_amount",
                  value: result.rewardAmount,
                  asset: {
                    kind: ASSET_KINDS.Quota,
                    id: "huihui:balance-credit",
                    label: "慧慧云额度",
                    displayLabel: "元额度",
                    displayScale: 1,
                  },
                  target: AWARD_TARGETS.Wallet,
                  fulfillment: AWARD_FULFILLMENT.Credited,
                }),
              ],
      })
    } catch (error) {
      return mapSub2ApiCheckInMutationError(error, context, site)
    }
  },
})

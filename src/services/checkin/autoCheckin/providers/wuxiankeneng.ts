import {
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_TODAY_STATUSES,
} from "~/constants/checkIn"
import {
  ASSET_KINDS,
  AWARD_FULFILLMENT,
  AWARD_RESTRICTIONS,
  AWARD_TARGETS,
} from "~/services/amounts/financialConstants"
import { USER_DAILY_CHECK_IN_ENDPOINT } from "~/services/apiService/sub2api/checkin/userCheckInProtocol"
import {
  fetchWuxiankenengStatus,
  performWuxiankenengCheckIn,
} from "~/services/apiService/sub2api/checkin/wuxiankenengCheckIn"
import {
  accountAward,
  WUXIANKENENG_CREDIT_ASSET_ID,
} from "~/services/checkin/autoCheckin/awards"
import { withCheckInResponseConfirmation } from "~/services/checkin/autoCheckin/confirmation"
import { createConfirmedCheckInResult } from "~/services/checkin/autoCheckin/resultReconciliation"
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
  toSub2ApiCheckInStatus,
} from "./sub2apiShared"

export const wuxiankenengProvider = withSub2ApiCheckInExecution({
  requiresAuthoritativeStatusBeforeMutation: true,
  getReadiness: getSub2ApiCheckInReadiness,
  async getStatus(context, auth) {
    const status = await fetchWuxiankenengStatus(
      createSub2ApiCheckInReadRequest(context),
      auth,
    )
    const { today, ...availability } = toSub2ApiCheckInStatus(
      status,
      context.observedAt,
    )
    // The terminal states describe the whole campaign, not the last claim date.
    if (status.enabled) return { ...availability, today }
    return {
      ...availability,
      campaignEnd: status.state === "completed" ? "completed" : "missed",
    }
  },
  async checkIn(account, context, attempt) {
    if (
      context.statusProof?.availability !==
        CHECK_IN_METHOD_AVAILABILITIES.Enabled ||
      context.statusProof.today !== CHECK_IN_METHOD_TODAY_STATUSES.NotChecked
    )
      return failedSub2ApiCheckIn(AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE)
    const site = account as SiteAccount
    try {
      const result = await performWuxiankenengCheckIn(
        attempt?.request ?? createSub2ApiCheckInMutationRequest(site, context),
        {
          ...attempt?.recovery,
          beforeRecoveredMutation: context.beforeRecoveredMutation,
        },
      )
      if (!result.credited)
        return withCheckInResponseConfirmation(
          site,
          createConfirmedCheckInResult({
            status: CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
          }),
        )
      // The site quotes non-withdrawable API credit in yuan, not the family's USD wallet.
      const awards =
        result.cents === undefined
          ? undefined
          : [
              accountAward(site, {
                id: "amount_cents",
                field: "amount_cents",
                operation: USER_DAILY_CHECK_IN_ENDPOINT,
                value: result.cents,
                nativeUnitsPerAsset: 100,
                asset: {
                  kind: ASSET_KINDS.Quota,
                  id: WUXIANKENENG_CREDIT_ASSET_ID,
                  label: "Wuxiankeneng (CNY)",
                  displayLabel: "CNY",
                  displayScale: 1,
                },
                target: AWARD_TARGETS.Wallet,
                restrictions: [AWARD_RESTRICTIONS.NonWithdrawable],
                fulfillment: AWARD_FULFILLMENT.Credited,
              }),
            ]
      return withCheckInResponseConfirmation(
        site,
        createConfirmedCheckInResult({
          status: CHECKIN_RESULT_STATUS.SUCCESS,
          awards,
        }),
      )
    } catch (error) {
      return mapSub2ApiCheckInMutationError(error, context, site)
    }
  },
})

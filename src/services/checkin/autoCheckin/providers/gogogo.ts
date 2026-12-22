import { ASSET_KINDS } from "~/services/amounts/financialConstants"
import {
  fetchGogogoCheckInStatus,
  performGogogoCheckIn,
} from "~/services/apiService/sub2api/checkin/gogogoCheckIn"
import {
  GOGOGO_CHECK_IN_ENDPOINT,
  GOGOGO_REWARD_FIELD,
} from "~/services/apiService/sub2api/checkin/gogogoCheckInProtocol"
import { accountAward } from "~/services/checkin/autoCheckin/awards"
import {
  CHECK_IN_CONFIRMATION_KINDS,
  withCheckInConfirmation,
} from "~/services/checkin/autoCheckin/confirmation"
import type { SiteAccount } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
  getAutoCheckinSkipReasonTranslationKey,
} from "~/types/autoCheckin"

import { AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS as messages } from "./shared"
import { withSub2ApiCheckInExecution } from "./sub2apiExecution"
import {
  admitSub2ApiCheckInDay,
  createSub2ApiCheckInMutationRequest,
  createSub2ApiCheckInReadRequest,
  failedSub2ApiCheckIn,
  getSub2ApiCheckInReadiness,
  mapSub2ApiCheckInMutationError,
  toSub2ApiCheckInStatus,
  unknownStatusAfterSub2ApiReceipt,
} from "./sub2apiShared"

export const gogogoProvider = withSub2ApiCheckInExecution({
  requiresAuthoritativeStatusBeforeMutation: true,
  getReadiness: getSub2ApiCheckInReadiness,
  async getStatus(context, auth) {
    const status = await fetchGogogoCheckInStatus(
      createSub2ApiCheckInReadRequest(context),
      auth,
    )
    return toSub2ApiCheckInStatus(status, context.observedAt)
  },
  async checkIn(account, context, attempt) {
    const admission = admitSub2ApiCheckInDay(context)
    if (!admission)
      return failedSub2ApiCheckIn(AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE)

    const site = account as SiteAccount
    const { day } = admission
    try {
      const result = await performGogogoCheckIn(
        attempt?.request ?? createSub2ApiCheckInMutationRequest(site, context),
        day,
        context.beforeRecoveredMutation,
      )
      const known = toSub2ApiCheckInStatus(result.status, result.observedAt)
      // A receipt proves the grant, but only a successful read proves the current period.
      const observation = {
        kind: CHECK_IN_CONFIRMATION_KINDS.Observed,
        status:
          result.kind === "receipt" && result.statusReadFailed
            ? unknownStatusAfterSub2ApiReceipt(known.evidence)
            : known,
      } as const
      if (result.kind === "observed") {
        const { status } = result
        if (status.periodKey !== day) {
          const reasonCode = AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE
          return withCheckInConfirmation(
            site,
            {
              status: CHECKIN_RESULT_STATUS.SKIPPED,
              reasonCode,
              messageKey: getAutoCheckinSkipReasonTranslationKey(reasonCode),
            },
            observation,
          )
        }
        if (!status.checkedInToday)
          return withCheckInConfirmation(
            site,
            failedSub2ApiCheckIn(AUTO_CHECKIN_SKIP_REASON.METHOD_DISABLED),
            observation,
          )
      }
      if (result.kind === "observed" || result.alreadyChecked)
        return withCheckInConfirmation(
          site,
          {
            status: CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
            messageKey: messages.alreadyCheckedToday,
          },
          observation,
        )
      return withCheckInConfirmation(
        site,
        {
          status: CHECKIN_RESULT_STATUS.SUCCESS,
          messageKey: messages.checkinSuccessful,
          awards: [
            accountAward(site, {
              id: GOGOGO_REWARD_FIELD,
              operation: GOGOGO_CHECK_IN_ENDPOINT,
              field: GOGOGO_REWARD_FIELD,
              value: result.rewardAmount,
              // The native unit and its conversion have not been verified.
              asset: { kind: ASSET_KINDS.Unknown },
            }),
          ],
        },
        observation,
      )
    } catch (error) {
      return mapSub2ApiCheckInMutationError(error, context, site)
    }
  },
})

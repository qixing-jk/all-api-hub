import { CHECK_IN_AVAILABILITY_MESSAGE_KEYS } from "~/constants/checkIn"
import { isForeignCheckInContract } from "~/services/apiService/sub2api/checkin/foreignCheckInContract"
import {
  fetchHanhegufeiStatus,
  HANHEGUFEI_CHECK_IN_REASONS,
  performHanhegufeiCheckIn,
  type HanhegufeiCheckInReason,
} from "~/services/apiService/sub2api/checkin/hanhegufeiCheckIn"
import type { Sub2ApiCheckInStatusAuth } from "~/services/apiService/sub2api/checkin/statusAuthentication"
import { USER_CHECK_IN_ENDPOINT } from "~/services/apiService/sub2api/checkin/userCheckInProtocol"
import {
  CHECK_IN_CONFIRMATION_KINDS,
  withCheckInConfirmation,
} from "~/services/checkin/autoCheckin/confirmation"
import type { SiteAccount } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
} from "~/types/autoCheckin"
import type { CheckInAvailabilityMessage } from "~/types/checkIn"

import type { AutoCheckinProviderReadContext } from "./contracts"
import { AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS as messages } from "./shared"
import {
  createSub2ApiStatusDetector,
  withSub2ApiCheckInExecution,
} from "./sub2apiExecution"
import {
  admitSub2ApiCheckInDay,
  createSub2ApiCheckInMutationRequest,
  createSub2ApiCheckInReadRequest,
  failedSub2ApiCheckIn,
  getSub2ApiCheckInReadiness,
  mapSub2ApiCheckInMutationError,
  readUsdAwards,
  toSub2ApiCheckInStatus,
} from "./sub2apiShared"

/** Explain a temporary restriction in the account editor and skipped result. */
function availabilityMessage(
  reason: HanhegufeiCheckInReason,
): CheckInAvailabilityMessage | undefined {
  switch (reason) {
    case HANHEGUFEI_CHECK_IN_REASONS.AccountOnHold:
      return { messageKey: CHECK_IN_AVAILABILITY_MESSAGE_KEYS.HanhegufeiHold }
    case HANHEGUFEI_CHECK_IN_REASONS.AccountIneligible:
      return {
        messageKey: CHECK_IN_AVAILABILITY_MESSAGE_KEYS.HanhegufeiIneligible,
      }
    case HANHEGUFEI_CHECK_IN_REASONS.MigrationPending:
      return {
        messageKey: CHECK_IN_AVAILABILITY_MESSAGE_KEYS.HanhegufeiMigration,
      }
  }
}

const readStatus = async (
  context: AutoCheckinProviderReadContext,
  auth?: Sub2ApiCheckInStatusAuth,
) => {
  const status = await fetchHanhegufeiStatus(
    createSub2ApiCheckInReadRequest(context),
    auth,
  )
  const message = availabilityMessage(status.reason)
  return {
    ...toSub2ApiCheckInStatus(status, status.observedAt),
    resetTimeZone: status.resetTimeZone,
    ...(message ? { availabilityMessage: message } : {}),
  }
}

export const hanhegufeiProvider = withSub2ApiCheckInExecution(
  {
    requiresAuthoritativeStatusBeforeMutation: true,
    revalidateDisabledStatusOnRun: true,
    getReadiness: getSub2ApiCheckInReadiness,
    detect: createSub2ApiStatusDetector(readStatus, isForeignCheckInContract),
    getStatus: readStatus,
    async checkIn(account, context, attempt) {
      const resetTimeZone = context.statusProof?.resetTimeZone
      const admission = resetTimeZone && admitSub2ApiCheckInDay(context)
      if (!admission || !resetTimeZone)
        return failedSub2ApiCheckIn(AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE)
      const site = account as SiteAccount
      const startedAt = Date.now()
      try {
        const result = await performHanhegufeiCheckIn(
          attempt?.request ??
            createSub2ApiCheckInMutationRequest(site, context),
          admission.day,
          resetTimeZone,
          context.beforeRecoveredMutation,
        )
        return withCheckInConfirmation(
          site,
          result.alreadyChecked
            ? {
                status: CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
                messageKey: messages.alreadyCheckedToday,
              }
            : {
                status: CHECKIN_RESULT_STATUS.SUCCESS,
                messageKey: messages.checkinSuccessful,
                awards: readUsdAwards(site, result.amount, {
                  operation: USER_CHECK_IN_ENDPOINT,
                  field: "receipt.amount",
                }),
              },
          {
            kind: CHECK_IN_CONFIRMATION_KINDS.Response,
            completedAt: startedAt,
            resetTimeZone,
          },
        )
      } catch (error) {
        return mapSub2ApiCheckInMutationError(error, context, site)
      }
    },
  },
  { bindInitialRead: true },
)

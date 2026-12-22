import {
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_TODAY_STATUSES,
} from "~/constants/checkIn"
import {
  claimOpenMindsDaily,
  fetchOpenMindsStatus,
} from "~/services/apiService/sub2api/checkin/openMindsCheckIn"
import {
  OPEN_MINDS_CLAIM_ENDPOINT,
  OPEN_MINDS_RESET_TIME_ZONE,
} from "~/services/apiService/sub2api/checkin/openMindsCheckInProtocol"
import type { Sub2ApiCheckInStatusAuth } from "~/services/apiService/sub2api/checkin/statusAuthentication"
import {
  CHECK_IN_CONFIRMATION_KINDS,
  withCheckInConfirmation,
  withCheckInResponseConfirmation,
} from "~/services/checkin/autoCheckin/confirmation"
import {
  getCheckInDayDispatchDeadline,
  readDayStableCheckInObservation,
} from "~/services/checkin/statusObservation"
import type { SiteAccount } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
  getAutoCheckinSkipReasonTranslationKey,
} from "~/types/autoCheckin"
import { getDayKeyFromUnixSeconds } from "~/utils/core/dayKey"

import type { AutoCheckinProviderReadContext } from "./contracts"
import { AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS } from "./shared"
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

/** Keep a full balance eligible for a fresh check after the user spends credit. */
async function readStatus(
  context: AutoCheckinProviderReadContext,
  auth?: Sub2ApiCheckInStatusAuth,
) {
  const status = await fetchOpenMindsStatus(
    createSub2ApiCheckInReadRequest(context),
    auth,
  )
  return {
    ...toSub2ApiCheckInStatus(status, context.observedAt),
    // Explicit false clears cached eligibility when account updates deep-merge.
    dailyBalanceFull: status.full,
  }
}

export const openMindsProvider = withSub2ApiCheckInExecution({
  requiresAuthoritativeStatusBeforeMutation: true,
  revalidateDisabledStatusOnRun: true,
  getReadiness: getSub2ApiCheckInReadiness,
  getStatus: readStatus,
  async checkIn(account, context, attempt) {
    if (
      context.statusProof?.availability !==
        CHECK_IN_METHOD_AVAILABILITIES.Enabled ||
      context.statusProof.dailyBalanceFull ||
      context.statusProof.today !== CHECK_IN_METHOD_TODAY_STATUSES.NotChecked ||
      !("observedAt" in context.statusProof.evidence)
    )
      return failedSub2ApiCheckIn(AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE)
    const site = account as SiteAccount
    const request =
      attempt?.request ?? createSub2ApiCheckInMutationRequest(site, context)
    try {
      // Account revalidation and transport setup can outlive the admitted day.
      const day = getDayKeyFromUnixSeconds(
        context.statusProof.evidence.observedAt / 1000,
        OPEN_MINDS_RESET_TIME_ZONE,
      )
      const dispatchDeadlineAt = getCheckInDayDispatchDeadline(
        day,
        OPEN_MINDS_RESET_TIME_ZONE,
        Date.now(),
      )
      const amount = await claimOpenMindsDaily(request, {
        dispatchDeadlineAt,
        allowAuthenticationRecovery: false,
        beforeRecoveredMutation: context.beforeRecoveredMutation,
      })
      const result = {
        status: CHECKIN_RESULT_STATUS.SUCCESS,
        // The receipt has no date. Only a response before reset proves the grant day.
        grantDay: Date.now() < dispatchDeadlineAt ? day : null,
        messageKey:
          AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.checkinSuccessful,
        awards: readUsdAwards(site, amount, {
          operation: OPEN_MINDS_CLAIM_ENDPOINT,
          field: "amount",
        }),
      } as const
      // The native page reloads after claiming. A failed read does not erase the receipt.
      const observed = await readDayStableCheckInObservation(
        () =>
          readStatus({
            request: { ...request, observer: undefined },
            observedAt: Date.now(),
          }),
        OPEN_MINDS_RESET_TIME_ZONE,
      ).catch(() => undefined)
      return observed
        ? withCheckInConfirmation(site, result, {
            kind: CHECK_IN_CONFIRMATION_KINDS.Observed,
            status: observed.observation,
          })
        : withCheckInResponseConfirmation(site, result)
    } catch (error) {
      const result = mapSub2ApiCheckInMutationError(error, context, site)
      return result.reasonCode ===
        AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED
        ? {
            ...result,
            messageKey: getAutoCheckinSkipReasonTranslationKey(
              result.reasonCode,
            ),
          }
        : result
    }
  },
})

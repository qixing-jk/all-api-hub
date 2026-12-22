import { JARVIS_AI_CHECK_IN_MESSAGE_KEYS } from "~/constants/checkIn"
import {
  fetchJarvisAiCheckInStatus,
  JarvisAiOriginRejectedError,
  performJarvisAiCheckIn,
} from "~/services/apiService/sub2api/checkin/jarvisAiCheckIn"
import { JARVIS_AI_CHECK_IN_PATH } from "~/services/apiService/sub2api/checkin/jarvisAiCheckInProtocol"
import { ApiError } from "~/services/apiTransport/errors"
import {
  CHECK_IN_CONFIRMATION_KINDS,
  withCheckInConfirmation,
} from "~/services/checkin/autoCheckin/confirmation"
import { readDayStableCheckInObservation } from "~/services/checkin/statusObservation"
import type { SiteAccount } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
  getAutoCheckinSkipReasonTranslationKey,
} from "~/types/autoCheckin"
import { isTempWindowUnavailableCode } from "~/utils/browser/tempWindowFetch"

import {
  createTerminalFailureResult,
  AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS as messages,
} from "./shared"
import { withSub2ApiCheckInExecution } from "./sub2apiExecution"
import {
  admitSub2ApiCheckInDay,
  createSub2ApiCheckInMutationRequest,
  createSub2ApiCheckInReadRequest,
  failedSub2ApiCheckIn,
  getSub2ApiCheckInReadiness,
  mapSub2ApiCheckInMutationError,
  readUsdAwards,
  toSub2ApiCheckInStatus,
  unknownStatusAfterSub2ApiReceipt,
} from "./sub2apiShared"

export const jarvisAiProvider = withSub2ApiCheckInExecution({
  requiresAuthoritativeStatusBeforeMutation: true,
  revalidateDisabledStatusOnRun: true,
  getReadiness: getSub2ApiCheckInReadiness,
  async getStatus(context, auth) {
    const status = await fetchJarvisAiCheckInStatus(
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
    try {
      const request =
        attempt?.request ?? createSub2ApiCheckInMutationRequest(site, context)
      const receipt = await performJarvisAiCheckIn(request, {
        ...attempt?.recovery,
        beforeRecoveredMutation: context.beforeRecoveredMutation,
      })
      // Receipt time proves when we saw the grant, not which site day it belongs to.
      const receivedAt = Date.now()
      const current = await readDayStableCheckInObservation(() =>
        fetchJarvisAiCheckInStatus({ ...request, observer: undefined }),
      ).catch(() => undefined)
      return withCheckInConfirmation(
        site,
        {
          status: CHECKIN_RESULT_STATUS.SUCCESS,
          // A checked day after reset could belong to a separate claim on the site.
          grantDay:
            current?.observation.periodKey === admission.day
              ? admission.day
              : null,
          messageKey: !receipt.capped
            ? messages.checkinSuccessful
            : receipt.amount === 0
              ? JARVIS_AI_CHECK_IN_MESSAGE_KEYS.Capped
              : JARVIS_AI_CHECK_IN_MESSAGE_KEYS.Partial,
          awards: readUsdAwards(site, receipt.amount, {
            operation: JARVIS_AI_CHECK_IN_PATH,
            field: "amount",
          }),
        },
        {
          kind: CHECK_IN_CONFIRMATION_KINDS.Observed,
          status: current
            ? toSub2ApiCheckInStatus(current.observation, current.observedAt)
            : unknownStatusAfterSub2ApiReceipt({ observedAt: receivedAt }),
        },
      )
    } catch (error) {
      if (error instanceof JarvisAiOriginRejectedError)
        return createTerminalFailureResult({
          reasonCode: AUTO_CHECKIN_SKIP_REASON.ORIGIN_REJECTED,
        })
      if (
        !context.mutationLifecycle?.dispatched &&
        error instanceof ApiError &&
        isTempWindowUnavailableCode(error.code)
      )
        return createTerminalFailureResult({
          reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_PAGE_UNAVAILABLE,
        })
      const result = mapSub2ApiCheckInMutationError(error, context, site)
      if (result.status !== CHECKIN_RESULT_STATUS.UNCERTAIN) return result
      const reasonCode = AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED
      return {
        ...result,
        reasonCode,
        messageKey: getAutoCheckinSkipReasonTranslationKey(reasonCode),
      }
    }
  },
})

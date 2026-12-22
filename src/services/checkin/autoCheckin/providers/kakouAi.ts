import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_TODAY_STATUSES,
} from "~/constants/checkIn"
import { KAKOU_AI_CHECK_IN_PAGE } from "~/services/accountSiteDefinitions/identifiers"
import { fetchKakouAiCheckInStatus } from "~/services/apiService/sub2api/checkin/kakouAiCheckIn"
import { getCheckInDayDispatchDeadline } from "~/services/checkin/statusObservation"
import type { SiteAccount } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECK_IN_RESULT_MESSAGE_KEYS,
} from "~/types/autoCheckin"
import { getDayKeyFromUnixSeconds } from "~/utils/core/dayKey"

import {
  clickNativeCheckInPageAction,
  deviceClaimedTodayResult,
} from "./nativeCheckInPageAction"
import { AUTO_CHECKIN_METHOD_DEFINITIONS } from "./registry"
import {
  getBoundCheckInPageHandoff,
  withSub2ApiCheckInExecution,
} from "./sub2apiExecution"
import {
  createSub2ApiCheckInReadRequest,
  failedSub2ApiCheckIn,
  getSub2ApiCheckInReadiness,
  toSub2ApiCheckInStatus,
} from "./sub2apiShared"
import { getVerificationAssistanceBlock } from "./verificationContinuationPreference"

export const kakouAiProvider = withSub2ApiCheckInExecution({
  requiresAuthoritativeStatusBeforeMutation: true,
  getReadiness: getSub2ApiCheckInReadiness,
  async getStatus(context, auth) {
    const status = await fetchKakouAiCheckInStatus(
      createSub2ApiCheckInReadRequest(context),
      auth,
    )
    return {
      ...toSub2ApiCheckInStatus(status, context.observedAt),
      ...(status.deviceClaimedToday ? { deviceClaimedToday: true } : {}),
    }
  },
  async checkIn(account, context, attempt) {
    if (
      context.statusProof?.availability !==
        CHECK_IN_METHOD_AVAILABILITIES.Enabled ||
      context.statusProof.today !== CHECK_IN_METHOD_TODAY_STATUSES.NotChecked ||
      !("observedAt" in context.statusProof.evidence)
    )
      return failedSub2ApiCheckIn(AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE)
    if (context.statusProof.deviceClaimedToday)
      return deviceClaimedTodayResult()
    const site = account as SiteAccount
    const handoff = getBoundCheckInPageHandoff(
      attempt?.request,
      new URL(KAKOU_AI_CHECK_IN_PAGE, site.site_url).href,
    )
    if (handoff) return handoff
    const blocked = await getVerificationAssistanceBlock(site)
    if (blocked)
      return {
        ...blocked,
        messageKey: CHECK_IN_RESULT_MESSAGE_KEYS.KakouAiAssistanceOff,
      }
    const { resetTimeZone } =
      AUTO_CHECKIN_METHOD_DEFINITIONS[
        AUTO_CHECKIN_METHOD_IDS.KakouAiDailyCheckIn
      ]
    const startedAt = Date.now()
    const dispatchDeadlineAt = getCheckInDayDispatchDeadline(
      getDayKeyFromUnixSeconds(
        context.statusProof.evidence.observedAt / 1000,
        resetTimeZone,
      ),
      resetTimeZone,
      startedAt,
    )
    if (!dispatchDeadlineAt)
      return failedSub2ApiCheckIn(AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE)
    const admission = { startedAt, resetTimeZone }
    if (context.mutationLifecycle)
      context.mutationLifecycle.admittedMutation = admission
    // The site owns device verification and POST /client/checkin. Its configured
    // web amount is not evidence of an actual credit or its wallet destination.
    return clickNativeCheckInPageAction(site, context, {
      request: attempt?.request,
      confirmByStatusOnly: true,
      webAssistance: {
        disabledMessageKey: CHECK_IN_RESULT_MESSAGE_KEYS.KakouAiAssistanceOff,
        dispatchDeadlineAt,
        attempt: admission,
      },
      requestIdPrefix: "kakouai-checkin",
      selector: 'button[data-testid="welfare-checkin-submit"]:not(:disabled)',
      readStatus: fetchKakouAiCheckInStatus,
    })
  },
})

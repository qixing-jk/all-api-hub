import {
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_TODAY_STATUSES,
  type AUTO_CHECKIN_METHOD_IDS,
} from "~/constants/checkIn"
import type { Sub2ApiCheckInStatusAuth } from "~/services/apiService/sub2api/checkin/statusAuthentication"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { getCheckInDayDispatchDeadline } from "~/services/checkin/statusObservation"
import type { SiteAccount } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  type CHECK_IN_RESULT_MESSAGE_KEYS,
} from "~/types/autoCheckin"
import { getDayKeyFromUnixSeconds } from "~/utils/core/dayKey"

import {
  clickNativeCheckInPageAction,
  deviceClaimedTodayResult,
} from "./nativeCheckInPageAction"
import { AUTO_CHECKIN_METHOD_DEFINITIONS } from "./registry"
import type { AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS } from "./shared"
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
import type { AutoCheckinProviderOutcome } from "./types"
import { getVerificationAssistanceBlock } from "./verificationContinuationPreference"

/** The native page owns verification and submission. Only server readback confirms a claim. */
export function createSub2ApiNativePageProvider<
  T extends {
    enabled: boolean
    checkedInToday: boolean
    deviceClaimedToday?: boolean
  },
>(protocol: {
  methodId:
    | typeof AUTO_CHECKIN_METHOD_IDS.KakouAiDailyCheckIn
    | typeof AUTO_CHECKIN_METHOD_IDS.SuixiangDailyCheckIn
  selector: string
  requestIdPrefix: string
  disabledMessageKey:
    | typeof CHECK_IN_RESULT_MESSAGE_KEYS.KakouAiAssistanceOff
    | typeof AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.verificationAssistanceDisabled
  reportPendingVerification?: boolean
  readStatus(
    request: ApiServiceRequest,
    auth?: Sub2ApiCheckInStatusAuth,
  ): Promise<T>
  readAwards?(
    account: SiteAccount,
    status: T,
  ): AutoCheckinProviderOutcome["awards"]
}) {
  const { readAwards } = protocol
  const { resetTimeZone, nativePagePath } =
    AUTO_CHECKIN_METHOD_DEFINITIONS[protocol.methodId]
  return withSub2ApiCheckInExecution({
    requiresAuthoritativeStatusBeforeMutation: true,
    getReadiness: getSub2ApiCheckInReadiness,
    async getStatus(context, auth) {
      const status = await protocol.readStatus(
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
        context.statusProof.today !==
          CHECK_IN_METHOD_TODAY_STATUSES.NotChecked ||
        !("observedAt" in context.statusProof.evidence)
      )
        return failedSub2ApiCheckIn(AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE)
      if (context.statusProof.deviceClaimedToday)
        return deviceClaimedTodayResult()
      const site = account as SiteAccount
      const handoff = getBoundCheckInPageHandoff(
        attempt?.request,
        new URL(nativePagePath, site.site_url).href,
      )
      if (handoff) return handoff
      const blocked = await getVerificationAssistanceBlock(site)
      if (blocked)
        return {
          ...blocked,
          messageKey: protocol.disabledMessageKey,
        }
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
      return clickNativeCheckInPageAction(site, context, {
        request: attempt?.request,
        webAssistance: {
          reportPendingVerification: protocol.reportPendingVerification,
          disabledMessageKey: protocol.disabledMessageKey,
          dispatchDeadlineAt,
          attempt: admission,
        },
        requestIdPrefix: protocol.requestIdPrefix,
        selector: protocol.selector,
        readStatus: protocol.readStatus,
        readAwards: readAwards
          ? (status) => readAwards(site, status)
          : undefined,
      })
    },
  })
}

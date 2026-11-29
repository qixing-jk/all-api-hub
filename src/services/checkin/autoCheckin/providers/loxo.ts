import {
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_TODAY_STATUSES,
} from "~/constants/checkIn"
import {
  resolveAccountSiteRouteUrl,
  SITE_ROUTE_KINDS,
} from "~/services/accounts/utils/siteRouteResolver"
import {
  fetchLoxoCheckInStatus,
  performLoxoCheckIn,
} from "~/services/apiService/sub2api/checkin/loxoCheckIn"
import {
  LOXO_CHECK_IN_ENDPOINT,
  LOXO_CHECK_IN_ERROR_CODES,
} from "~/services/apiService/sub2api/checkin/loxoCheckInProtocol"
import type { Sub2ApiCheckInStatusAuth } from "~/services/apiService/sub2api/checkin/statusAuthentication"
import { ApiError } from "~/services/apiTransport/errors"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import type { SiteAccount } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
  getAutoCheckinSkipReasonTranslationKey,
} from "~/types/autoCheckin"

import type {
  AutoCheckinProvider,
  AutoCheckinProviderContext,
  AutoCheckinProviderReadContext,
} from "./contracts"
import { clickNativeCheckInPageAction } from "./nativeCheckInPageAction"
import { AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS as messages } from "./shared"
import {
  getBoundCheckInPageHandoff,
  withSub2ApiCheckInExecution,
} from "./sub2apiExecution"
import {
  createSub2ApiCheckInMutationRequest,
  createSub2ApiCheckInReadRequest,
  failedSub2ApiCheckIn,
  getSub2ApiCheckInReadiness,
  mapSub2ApiCheckInMutationError,
  readUsdAwards,
  toSub2ApiCheckInStatus,
} from "./sub2apiShared"
import { resolveVerificationContinuation } from "./verificationContinuationPreference"

const readStatus = async (
  context: AutoCheckinProviderReadContext,
  auth?: Sub2ApiCheckInStatusAuth,
) => {
  const status = await fetchLoxoCheckInStatus(
    createSub2ApiCheckInReadRequest(context),
    auth,
  )
  return {
    ...toSub2ApiCheckInStatus(status, context.observedAt),
    requiresManualVerification: status.requiresManualVerification,
  }
}

/** Continue this attempt through the shared preference, native page and reminders. */
async function continueVerification(
  account: SiteAccount,
  context: AutoCheckinProviderContext,
  request?: ApiServiceRequest,
) {
  const checkInUrl = await resolveAccountSiteRouteUrl(
    {
      baseUrl: account.site_url,
      siteType: account.site_type,
      checkIn: account.checkIn,
    },
    SITE_ROUTE_KINDS.CheckIn,
  )
  if (!(await resolveVerificationContinuation(account.checkIn)))
    return {
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
      messageKey: getAutoCheckinSkipReasonTranslationKey(
        AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
      ),
      messageParams: { checkInUrl },
    }
  const handoff = getBoundCheckInPageHandoff(request, checkInUrl ?? "")
  if (handoff) return handoff
  return clickNativeCheckInPageAction(account, context, {
    selector: 'button[data-testid="check-in-button"]',
    requestIdPrefix: "loxo-checkin",
    waitForVerificationBeforeClick: true,
    request,
    readStatus: fetchLoxoCheckInStatus,
    readAwards: (status) =>
      readUsdAwards(account, status.todayReward, {
        operation: LOXO_CHECK_IN_ENDPOINT,
        field: "today_reward",
      }),
  })
}

export const loxoProvider: AutoCheckinProvider = withSub2ApiCheckInExecution({
  requiresAuthoritativeStatusBeforeMutation: true,
  getReadiness: getSub2ApiCheckInReadiness,
  getStatus: readStatus,
  async checkIn(account, context, attempt) {
    const status = context.statusProof
    if (
      status?.availability !== CHECK_IN_METHOD_AVAILABILITIES.Enabled ||
      status.today !== CHECK_IN_METHOD_TODAY_STATUSES.NotChecked ||
      typeof status.requiresManualVerification !== "boolean"
    )
      return failedSub2ApiCheckIn(AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE)
    const site = account as SiteAccount
    if (status.requiresManualVerification)
      return continueVerification(site, context, attempt?.request)
    try {
      if (
        context.beforeRecoveredMutation &&
        !(await context.beforeRecoveredMutation())
      )
        return failedSub2ApiCheckIn(
          AUTO_CHECKIN_SKIP_REASON.ACCOUNT_UNAVAILABLE,
        )
      const data = await performLoxoCheckIn(
        attempt?.request ?? createSub2ApiCheckInMutationRequest(site, context),
      )
      // The native page displays this grant as USD balance; it supplies no claim date.
      return {
        status: CHECKIN_RESULT_STATUS.SUCCESS,
        messageKey: messages.checkinSuccessful,
        awards: readUsdAwards(site, data.reward, {
          operation: LOXO_CHECK_IN_ENDPOINT,
          field: "reward",
        }),
        data,
      }
    } catch (error) {
      if (error instanceof ApiError && !error.unattributedMessage) {
        switch (error.upstreamCode) {
          case LOXO_CHECK_IN_ERROR_CODES.AlreadyDone:
            return {
              status: CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
              messageKey: messages.alreadyCheckedToday,
            }
          case LOXO_CHECK_IN_ERROR_CODES.CaptchaRequired:
            return continueVerification(site, context, attempt?.request)
          case LOXO_CHECK_IN_ERROR_CODES.Disabled:
            return failedSub2ApiCheckIn(
              AUTO_CHECKIN_SKIP_REASON.METHOD_DISABLED,
            )
        }
      }
      return mapSub2ApiCheckInMutationError(error, context, site)
    }
  },
})

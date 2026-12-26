import {
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_TODAY_STATUSES,
} from "~/constants/checkIn"
import { XMIAOM_REWARD_REFUSALS } from "~/services/apiService/newApiFamily/variants/xmiaomCheckInProtocol"
import {
  claimXmiaomReward,
  type XmiaomRewardResponse,
  type XmiaomRule,
} from "~/services/apiService/newApiFamily/variants/xmiaomRewardRequests"
import {
  type ApiServiceRequest,
  type ApiTransportRequestObserver,
} from "~/services/apiTransport/type"
import {
  type AutoCheckinProviderContext,
  type KnownCheckInMethodStatus,
} from "~/services/checkin/autoCheckin/providers/contracts"
import {
  createCheckInRequest,
  isRateLimitedMessage,
  readClaimStatus,
  resolveCheckInUrl,
  resolveNewApiCheckInReadback,
  usesDashboardTokenAccount,
  type DailyStatus,
} from "~/services/checkin/autoCheckin/providers/newApiProtocol"
import {
  createTerminalFailureResult,
  normalizeCheckinMessage,
} from "~/services/checkin/autoCheckin/providers/shared"
import type { AutoCheckinProviderOutcome } from "~/services/checkin/autoCheckin/providers/types"
import {
  confirmCheckInRule,
  isDashboardHttpRefusal,
  requireCheckInRuleConfirmation,
  requireDailyLogin,
  submitDashboardMutation,
} from "~/services/checkin/autoCheckin/providers/xmiaom/mutation"
import type { SiteAccount } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
} from "~/types/autoCheckin"
import type { TempWindowRequestSource } from "~/types/tempWindowFetch"

import { reconcileDashboardReceipt } from "./receipt"

type CheckinResult = AutoCheckinProviderOutcome

/** Ephemeral proof. No rule version is persisted, shared by account or recovered from storage. */
export interface XmiaomCalendarProof {
  status: KnownCheckInMethodStatus
  rule?: XmiaomRule
}

/** One confirmation budget covers direct submission, late refusal and native page recovery. */
export function createXmiaomClaim(
  account: SiteAccount,
  context: AutoCheckinProviderContext,
  tempWindowRequestSource: TempWindowRequestSource,
  configuredLogin: boolean,
  proof?: XmiaomCalendarProof,
) {
  let ruleAttempted = false
  const confirmRule = async (rule: XmiaomRule, request?: ApiServiceRequest) => {
    if (ruleAttempted)
      return requireCheckInRuleConfirmation(await resolveCheckInUrl(account))
    ruleAttempted = true
    return confirmCheckInRule(
      account,
      request ??
        createCheckInRequest(
          account,
          tempWindowRequestSource,
          context.protectionBypassExecution,
        ),
      rule,
      context.beforeRecoveredMutation,
    )
  }

  const prepare = async (loginStatus: DailyStatus) => {
    if (
      !configuredLogin &&
      (!proof ||
        proof.status !== context.statusProof ||
        proof.status.availability !== CHECK_IN_METHOD_AVAILABILITIES.Enabled ||
        proof.status.today !== CHECK_IN_METHOD_TODAY_STATUSES.NotChecked)
    )
      return createTerminalFailureResult({
        reasonCode: AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE,
      })
    const rule = configuredLogin ? loginStatus?.rule : proof?.rule
    if (rule?.requires_confirmation === true) return confirmRule(rule)
  }

  let dispatchedAt: number | undefined
  const observer: ApiTransportRequestObserver = {
    ...context.mutationLifecycle,
    onDispatch() {
      dispatchedAt = Date.now()
      context.mutationLifecycle?.onDispatch()
    },
    onResponse: () => context.mutationLifecycle?.onResponse(),
  }
  const reconcileDashboardClaim = () =>
    reconcileDashboardReceipt(
      account,
      dispatchedAt,
      tempWindowRequestSource,
      context.protectionBypassExecution,
    )

  const post = async (): Promise<XmiaomRewardResponse> => {
    const request = createCheckInRequest(
      account,
      tempWindowRequestSource,
      context.protectionBypassExecution,
      observer,
    )
    try {
      return await submitDashboardMutation(
        account,
        request,
        context.beforeRecoveredMutation,
        claimXmiaomReward,
      )
    } catch (error) {
      if (!isDashboardHttpRefusal(error)) throw error
      return {
        success: false,
        error_code: error.upstreamCode,
        message: error.message,
      }
    }
  }
  const submit = async () => {
    const checkinResponse = await post()
    if (typeof checkinResponse?.success !== "boolean") return undefined
    const statusAfterFailure = checkinResponse.success
      ? undefined
      : await readClaimStatus(
          account,
          tempWindowRequestSource,
          context.protectionBypassExecution,
        ).catch((error: unknown) => {
          // Failed attribution invalidates the calendar, not a definite refusal.
          if (
            checkinResponse.error_code === XMIAOM_REWARD_REFUSALS.LoginRequired
          )
            return undefined
          throw error
        })
    return { checkinResponse, statusAfterFailure }
  }
  const claim = async () => {
    let attempt = await submit()
    // A rule can change between the monthly read and the first submission.
    // Only a definite rejection plus a new, actionable read permits a continuation.
    if (
      attempt?.checkinResponse.success === false &&
      attempt.checkinResponse.error_code ===
        XMIAOM_REWARD_REFUSALS.RuleConfirmationRequired &&
      !isRateLimitedMessage(
        normalizeCheckinMessage(attempt.checkinResponse.message),
      ) &&
      attempt.statusAfterFailure?.enabled === true &&
      attempt.statusAfterFailure.checkedInToday === false &&
      attempt.statusAfterFailure.rule?.requires_confirmation === true
    ) {
      const stopped = await confirmRule(attempt.statusAfterFailure.rule)
      if (stopped) return stopped
      attempt = await submit()
    }
    if (!attempt) return reconcileDashboardClaim()

    return attempt
  }
  const canRecover = (status: DailyStatus) =>
    configuredLogin ||
    (status?.enabled === true && status.checkedInToday === false)
  const resolveRefusal = async (
    checkinResponse: XmiaomRewardResponse,
    statusAfterFailure: DailyStatus,
    nativeFallback: (message: string) => Promise<CheckinResult>,
  ) => {
    const responseMessage = normalizeCheckinMessage(checkinResponse.message)
    const confirmed = resolveNewApiCheckInReadback(statusAfterFailure, {
      account,
    })
    if (confirmed) return confirmed
    if (checkinResponse.error_code === XMIAOM_REWARD_REFUSALS.LoginRequired)
      return requireDailyLogin()
    if (
      checkinResponse.error_code ===
        XMIAOM_REWARD_REFUSALS.RuleConfirmationRequired ||
      statusAfterFailure?.rule?.requires_confirmation === true
    )
      return requireCheckInRuleConfirmation(await resolveCheckInUrl(account))
    if (checkinResponse.error_code === XMIAOM_REWARD_REFUSALS.SessionRequired) {
      // Configured login rechecks status in the verified session. A browser
      // session alone needs a fresh negative read before attempting a click.
      if (configuredLogin) return nativeFallback(responseMessage)
      if (canRecover(statusAfterFailure)) {
        if (
          context.beforeRecoveredMutation &&
          !(await context.beforeRecoveredMutation())
        )
          return {
            status: CHECKIN_RESULT_STATUS.SKIPPED,
            reasonCode: AUTO_CHECKIN_SKIP_REASON.AUTO_CHECKIN_DISABLED,
          }
        return nativeFallback(responseMessage)
      }
      return createTerminalFailureResult({
        reasonCode: AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED,
        rawMessage: responseMessage,
      })
    }
  }
  return {
    prepare,
    confirmRule,
    claim,
    resolveRefusal,
    canRecover,
    reconcile: reconcileDashboardClaim,
    useLoginTab: configuredLogin && usesDashboardTokenAccount(account),
    get ruleAttempted() {
      return ruleAttempted
    },
  }
}

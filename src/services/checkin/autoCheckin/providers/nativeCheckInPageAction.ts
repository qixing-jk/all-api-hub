import {
  CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_TODAY_STATUSES,
} from "~/constants/checkIn"
import { CHECKIN_PAGE_ACTION_TARGET_MAX_WAIT_MS } from "~/constants/turnstile"
import { normalizeAccountIdentity } from "~/services/accounts/identity/accountIdentity"
import { createAccountApiRequestFromStoredAccount } from "~/services/accounts/utils/apiServiceRequest"
import {
  resolveAccountSiteRouteUrl,
  SITE_ROUTE_KINDS,
} from "~/services/accounts/utils/siteRouteResolver"
import { bindApiTransportRequest } from "~/services/apiTransport/recovery"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import type { TempContextTaskLocalHooks } from "~/services/browsingContext/tempPage/contracts"
import { normalizeCheckInPagePath } from "~/services/checkin/autoCheckin/configuration/nativePagePath"
import {
  CHECK_IN_CONFIRMATION_KINDS,
  withCheckInConfirmation,
} from "~/services/checkin/autoCheckin/confirmation"
import {
  readDayStableCheckInObservation,
  type CheckInStatusObservation,
} from "~/services/checkin/statusObservation"
import type { SiteAccount } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
  getAutoCheckinSkipReasonTranslationKey,
} from "~/types/autoCheckin"
import {
  TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS,
  type TempWindowCheckinPageAction,
} from "~/types/tempWindowFetch"
import {
  PAGE_VERIFICATION_STATUSES,
  TURNSTILE_PRE_TRIGGER_KINDS,
} from "~/types/turnstile"
import { tempWindowTriggerCheckinPageAction } from "~/utils/browser/tempWindowFetch"
import { safeRandomUUID } from "~/utils/core/identifier"

import type { AutoCheckinProviderContext } from "./contracts"
import {
  AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS as messages,
  resolveNativePageFailureResult,
} from "./shared"
import type { AutoCheckinProviderOutcome } from "./types"
import { resolveVerificationContinuation } from "./verificationContinuationPreference"

const STATUS_READBACK_TIMEOUT_MS = 8_000
const STATUS_READBACK_POLL_MS = 1_000

/** A device claim does not imply this account received a reward. */
export function deviceClaimedTodayResult() {
  const reasonCode = AUTO_CHECKIN_SKIP_REASON.DEVICE_CLAIMED_TODAY
  return {
    status: CHECKIN_RESULT_STATUS.SKIPPED,
    reasonCode,
    messageKey: getAutoCheckinSkipReasonTranslationKey(reasonCode),
  } as const
}

/** Preserve day-stable readback evidence independently of the click result. */
function nativePageConfirmation(
  observation:
    | CheckInStatusObservation<{
        checkedInToday: boolean
        requiresManualVerification?: boolean
        deviceClaimedToday?: boolean
      }>
    | undefined,
) {
  if (!observation)
    return { kind: CHECK_IN_CONFIRMATION_KINDS.Unavailable } as const
  return {
    kind: CHECK_IN_CONFIRMATION_KINDS.Observed,
    status: {
      outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
      ...(observation.observation.requiresManualVerification
        ? { requiresManualVerification: true }
        : {}),
      ...(observation.observation.deviceClaimedToday
        ? { deviceClaimedToday: true }
        : {}),
      today: observation.observation.checkedInToday
        ? CHECK_IN_METHOD_TODAY_STATUSES.Checked
        : CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
      evidence: {
        source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
        observedAt: observation.observedAt,
      },
    },
  } as const
}

/** Reuses identity checking, one-click dispatch and the existing verification reminder. */
export async function clickNativeCheckInPageAction<
  T extends { checkedInToday: boolean; deviceClaimedToday?: boolean },
>(
  account: SiteAccount,
  context: AutoCheckinProviderContext,
  protocol: {
    selector: string
    requestIdPrefix: string
    waitForVerificationBeforeClick?: boolean
    /** A page-only claim requires authorization even without an inline challenge. */
    webAssistance?: {
      disabledMessageKey: string
      reportPendingVerification?: boolean
      dispatchDeadlineAt: number
      attempt: { startedAt: number; resetTimeZone: string }
    }
    discoverCheckInPage?: boolean
    /** Preserve the admitted authentication transport during readback. */
    request?: ApiServiceRequest
    readStatus(request: ApiServiceRequest): Promise<T>
    readAwards?(status: T): AutoCheckinProviderOutcome["awards"]
  },
): Promise<AutoCheckinProviderOutcome> {
  let checkInUrl = await resolveAccountSiteRouteUrl(
    {
      baseUrl: account.site_url,
      siteType: account.site_type,
      checkIn: account.checkIn,
    },
    SITE_ROUTE_KINDS.CheckIn,
  )
  if (!checkInUrl)
    return {
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_PAGE_UNAVAILABLE,
      messageKey: messages.checkinFailed,
    }
  const expectedUserId = normalizeAccountIdentity(account.account_info.id)
  if (!expectedUserId)
    return resolveNativePageFailureResult({
      action: {
        success: false,
        reason: TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.IdentityMissing,
      },
      checkInUrl,
    })
  if (
    context.beforeRecoveredMutation &&
    !(await context.beforeRecoveredMutation())
  )
    return {
      status: CHECKIN_RESULT_STATUS.SKIPPED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE,
    }
  const requiresAssistance =
    protocol.waitForVerificationBeforeClick || !!protocol.webAssistance
  const beforeNativePageAction: NonNullable<
    TempContextTaskLocalHooks["beforeNativePageAction"]
  > = async () => {
    let currentAccount = account
    if (
      context.beforeRecoveredMutation &&
      !(await context.beforeRecoveredMutation((admittedAccount) => {
        currentAccount = admittedAccount
      }))
    )
      return TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.AccountUnavailable
    if (
      requiresAssistance &&
      !(await resolveVerificationContinuation(currentAccount.checkIn))
    )
      return TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.VerificationContinuationDisabled
  }
  let action: TempWindowCheckinPageAction | undefined
  try {
    const params = {
      originUrl: account.site_url,
      pageUrl: checkInUrl,
      ...(protocol.discoverCheckInPage
        ? {
            discoverCheckInPage: !normalizeCheckInPagePath(
              account.checkIn.nativePagePath,
            ),
          }
        : {}),
      requestId: safeRandomUUID(`${protocol.requestIdPrefix}-${account.id}`),
      accountId: account.id,
      authType: account.authType,
      cookieAuthSessionCookie: account.cookieAuth?.sessionCookie,
      siteType: account.site_type,
      expectedUserId,
      ...(protocol.waitForVerificationBeforeClick
        ? { waitForVerificationBeforeClick: true }
        : {}),
      trigger: {
        kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
        selector: protocol.selector,
        targetWaitMs: CHECKIN_PAGE_ACTION_TARGET_MAX_WAIT_MS,
        throttle: { maxAttempts: 1 },
      },
      tempWindowRequestSource: context.tempWindowRequestSource,
      protectionBypassExecution: context.protectionBypassExecution,
    }
    action =
      context.beforeRecoveredMutation || requiresAssistance
        ? await tempWindowTriggerCheckinPageAction(params, {
            beforeNativePageAction,
            ...(protocol.webAssistance
              ? {
                  waitForTargetBeforeGuard: true,
                  dispatchDeadlineAt: protocol.webAssistance.dispatchDeadlineAt,
                }
              : {}),
          })
        : await tempWindowTriggerCheckinPageAction(params)
  } catch {
    // A lost action response is not permission to click again.
  }
  if (action?.pageUrl) checkInUrl = action.pageUrl
  const recoverClick = !!protocol.webAssistance || !!protocol.readAwards
  const readbackOnly = !action || (!!action.clickUnconfirmed && recoverClick)
  const unconfirmed = {
    status: CHECKIN_RESULT_STATUS.FAILED,
    reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
    messageKey: readbackOnly
      ? messages.nativePageClickUnconfirmed
      : messages.nativePageStatusUnconfirmed,
    messageParams: { checkInUrl },
  } as const
  if (!action && !recoverClick) return unconfirmed
  if (
    action &&
    !readbackOnly &&
    (!action.success ||
      action.reason !== TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.Clicked)
  ) {
    if (action.reason === TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.DayExpired)
      return {
        status: CHECKIN_RESULT_STATUS.SKIPPED,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE,
      }
    const failure = resolveNativePageFailureResult({ action, checkInUrl })
    return action.reason ===
      TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.VerificationContinuationDisabled &&
      protocol.webAssistance
      ? { ...failure, messageKey: protocol.webAssistance.disabledMessageKey }
      : failure
  }
  const request = bindApiTransportRequest(
    {
      ...(protocol.request ??
        createAccountApiRequestFromStoredAccount(account).request),
      observer: undefined,
      tempWindowRequestSource: context.tempWindowRequestSource,
      protectionBypassExecution: context.protectionBypassExecution,
    },
    API_DIRECT_REQUEST_REASONS.CallerManaged,
  )
  const deadline = Date.now() + STATUS_READBACK_TIMEOUT_MS
  let observation: CheckInStatusObservation<T> | undefined
  const admission = protocol.webAssistance
  do {
    try {
      observation = await readDayStableCheckInObservation(
        () => protocol.readStatus(request),
        admission?.attempt.resetTimeZone,
      )
      if (admission && Date.now() >= admission.dispatchDeadlineAt) break
      if (observation?.observation.checkedInToday)
        return withCheckInConfirmation(
          account,
          {
            status: CHECKIN_RESULT_STATUS.SUCCESS,
            messageKey: messages.checkinSuccessful,
            awards: protocol.readAwards?.(observation.observation),
            data: action,
          },
          nativePageConfirmation(observation),
        )
      if (observation?.observation.deviceClaimedToday)
        return withCheckInConfirmation(
          account,
          deviceClaimedTodayResult(),
          nativePageConfirmation(observation),
        )
    } catch {
      // A failed read does not establish whether the page completed its claim.
      observation = undefined
    }
    // Without a click reply, read once to recover an authoritative result.
    if (readbackOnly || Date.now() >= deadline) break
    await new Promise((resolve) => setTimeout(resolve, STATUS_READBACK_POLL_MS))
  } while (Date.now() <= deadline)
  // A later day's status may refresh the account, but cannot settle this click.
  if (admission && Date.now() >= admission.dispatchDeadlineAt) {
    const reasonCode = AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED
    return withCheckInConfirmation(
      account,
      {
        status: CHECKIN_RESULT_STATUS.UNCERTAIN,
        reasonCode,
        messageKey: getAutoCheckinSkipReasonTranslationKey(reasonCode),
      },
      { ...nativePageConfirmation(observation), attempt: admission.attempt },
    )
  }
  // Closing a verification dialog does not prove a successful claim or a
  // blocked challenge. Only describe a timeout when the page reported one.
  const pendingVerification =
    admission?.reportPendingVerification &&
    action?.trigger?.verification?.status ===
      PAGE_VERIFICATION_STATUSES.Required
  if (readbackOnly || (admission && !pendingVerification))
    return withCheckInConfirmation(
      account,
      unconfirmed,
      nativePageConfirmation(observation),
    )
  return withCheckInConfirmation(
    account,
    {
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
      messageKey: messages.nativePageVerificationRequired,
      messageParams: { checkInUrl },
      data: action,
    },
    nativePageConfirmation(observation),
  )
}

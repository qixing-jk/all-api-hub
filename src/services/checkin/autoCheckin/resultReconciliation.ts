import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_CAMPAIGN_END_MESSAGES,
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_TODAY_STATUSES,
} from "~/constants/checkIn"
import {
  mergeConfirmedAwards,
  type ConfirmedAward,
} from "~/services/amounts/awards"
import { AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS } from "~/services/checkin/autoCheckin/providers/shared"
import type {
  AutoCheckinProviderOutcome,
  AutoCheckinProviderResult,
} from "~/services/checkin/autoCheckin/providers/types"
import {
  AUTO_CHECKIN_SKIP_CATEGORY,
  getCheckinSkipReasonCategory,
} from "~/services/checkin/autoCheckin/reasonCatalog"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RECONCILIATION_OUTCOME,
  CHECKIN_RESULT_STATUS,
  getAutoCheckinSkipReasonTranslationKey,
  type CheckInReward,
} from "~/types/autoCheckin"
import type {
  CheckInCampaignEnd,
  CheckInMethodId,
  CheckInMethodStatus,
} from "~/types/checkIn"

type ConfirmedCheckInResult = Extract<
  AutoCheckinProviderOutcome,
  {
    status:
      | typeof CHECKIN_RESULT_STATUS.SUCCESS
      | typeof CHECKIN_RESULT_STATUS.ALREADY_CHECKED
  }
>

/** These sites confirm the day's completion without identifying which request earned the grant. */
export function getObservedCompletionStatus(methodId?: CheckInMethodId) {
  return methodId === AUTO_CHECKIN_METHOD_IDS.WorkBuddyDailyCheckIn ||
    methodId === AUTO_CHECKIN_METHOD_IDS.OmniAiDailyCheckIn ||
    methodId === AUTO_CHECKIN_METHOD_IDS.HqbDailyCheckIn ||
    methodId === AUTO_CHECKIN_METHOD_IDS.XishuApiDailyCheckIn ||
    methodId === AUTO_CHECKIN_METHOD_IDS.ZdxjlDailyCheckIn ||
    methodId === AUTO_CHECKIN_METHOD_IDS.HanhegufeiDailyCheckIn ||
    methodId === AUTO_CHECKIN_METHOD_IDS.A6ApiFreeTokenCheckIn
    ? CHECKIN_RESULT_STATUS.ALREADY_CHECKED
    : CHECKIN_RESULT_STATUS.SUCCESS
}

/** Build a confirmed result without inheriting obsolete failure copy or reasons. */
export function createConfirmedCheckInResult(input: {
  status: ConfirmedCheckInResult["status"]
  reward?: CheckInReward
  awards?: ConfirmedAward[]
  data?: unknown
}): ConfirmedCheckInResult {
  return {
    status: input.status,
    messageKey:
      input.status === CHECKIN_RESULT_STATUS.SUCCESS
        ? AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.checkinSuccessful
        : AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.alreadyCheckedToday,
    ...(input.reward ? { reward: input.reward } : {}),
    ...(input.awards?.length ? { awards: input.awards } : {}),
    data: input.data,
  }
}

/**
 * Reconcile an attempt with its final authenticated observation. Querying the
 * provider, retaining its session and deciding retry eligibility belong to the
 * caller; this policy only interprets evidence and never performs I/O.
 */
export function reconcileCheckInResult<
  T extends AutoCheckinProviderResult,
>(input: {
  result: T
  methodId?: CheckInMethodId
  status: CheckInMethodStatus | undefined
  requiresPositiveReadback?: boolean
  campaignEnd?: CheckInCampaignEnd
  reward?: CheckInReward
  awards?: ConfirmedAward[]
}): T | AutoCheckinProviderOutcome {
  const { result, status } = input
  const uncertain = result.status === CHECKIN_RESULT_STATUS.UNCERTAIN
  const unresolved = (
    reconciliation: AutoCheckinProviderResult["reconciliation"],
  ) => (uncertain ? { ...result, reconciliation } : result)
  if (uncertain && !status && input.campaignEnd) {
    return {
      ...result,
      messageKey: CHECK_IN_CAMPAIGN_END_MESSAGES[input.campaignEnd],
      reconciliation: CHECKIN_RECONCILIATION_OUTCOME.UNAVAILABLE,
    }
  }
  if (status?.outcome !== CHECK_IN_METHOD_STATUS_OUTCOMES.Known) {
    return unresolved(
      status
        ? CHECKIN_RECONCILIATION_OUTCOME.UNKNOWN
        : CHECKIN_RECONCILIATION_OUTCOME.UNAVAILABLE,
    )
  }
  if (status.today === CHECK_IN_METHOD_TODAY_STATUSES.Checked) {
    const observedCompletionOnly =
      result.status === CHECKIN_RESULT_STATUS.FAILED &&
      getCheckinSkipReasonCategory(result.reasonCode) ===
        AUTO_CHECKIN_SKIP_CATEGORY.WAITING
    // Preserve grants and definitive authentication/account/persistence failures.
    if (
      !observedCompletionOnly &&
      !uncertain &&
      result.reasonCode !==
        AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED
    )
      return result
    return {
      ...createConfirmedCheckInResult({
        status: observedCompletionOnly
          ? CHECKIN_RESULT_STATUS.ALREADY_CHECKED
          : getObservedCompletionStatus(input.methodId),
        data: result.data,
        reward: input.reward,
        awards: mergeConfirmedAwards(result.awards ?? [], input.awards ?? []),
      }),
      reconciliation: CHECKIN_RECONCILIATION_OUTCOME.CHECKED,
    }
  }
  // An inconclusive or lagging read must not erase a confirmed provider grant.
  if (!uncertain) return result
  // A negative calendar observation cannot disprove a possibly applied claim.
  if (
    input.requiresPositiveReadback ||
    result.reasonCode === AUTO_CHECKIN_SKIP_REASON.MUTATION_OUTCOME_UNKNOWN
  )
    return unresolved(CHECKIN_RECONCILIATION_OUTCOME.UNKNOWN)
  if (status.campaignEnd && status.today === undefined) {
    return {
      ...result,
      messageKey: CHECK_IN_CAMPAIGN_END_MESSAGES[status.campaignEnd],
      reconciliation: CHECKIN_RECONCILIATION_OUTCOME.UNKNOWN,
    }
  }
  if (status.availability === CHECK_IN_METHOD_AVAILABILITIES.Disabled) {
    return {
      ...result,
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.METHOD_DISABLED,
      messageKey: getAutoCheckinSkipReasonTranslationKey(
        AUTO_CHECKIN_SKIP_REASON.METHOD_DISABLED,
      ),
      reconciliation: CHECKIN_RECONCILIATION_OUTCOME.NOT_CHECKED,
    }
  }
  if (status.today === CHECK_IN_METHOD_TODAY_STATUSES.NotChecked) {
    const reasonCode =
      result.reasonCode ?? AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED
    return {
      ...result,
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode,
      messageKey: result.reasonCode
        ? result.messageKey
        : getAutoCheckinSkipReasonTranslationKey(reasonCode),
      reconciliation: CHECKIN_RECONCILIATION_OUTCOME.NOT_CHECKED,
    }
  }
  return unresolved(CHECKIN_RECONCILIATION_OUTCOME.UNKNOWN)
}

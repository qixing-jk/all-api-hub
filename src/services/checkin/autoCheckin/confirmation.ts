import {
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_TODAY_STATUSES,
} from "~/constants/checkIn"
import type { ConfirmedAward } from "~/services/amounts/awards"
import type { AutoCheckinProviderOutcome } from "~/services/checkin/autoCheckin/providers/types"
import { reconcileCheckInResult } from "~/services/checkin/autoCheckin/resultReconciliation"
import {
  isCheckInObservationCurrent,
  readDayStableCheckInObservation,
} from "~/services/checkin/statusObservation"
import type { SiteAccount } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RECONCILIATION_OUTCOME,
  CHECKIN_RESULT_STATUS,
  getAutoCheckinSkipReasonTranslationKey,
  type CheckInReward,
} from "~/types/autoCheckin"
import type { CheckInMethodId, CheckInMethodStatus } from "~/types/checkIn"
import { parseOptionalDate } from "~/utils/core/date"
import { formatLocalDayKey, parseDayKey } from "~/utils/core/dayKey"

export const CHECK_IN_CONFIRMATION_KINDS = {
  PendingReceipt: "pending_receipt",
  Response: "response",
  Observed: "observed",
  Unavailable: "unavailable",
  Unsupported: "unsupported",
  NotRequired: "not_required",
} as const

type ConfirmationScope = {
  accountId: string
  siteUrl: string
  userId: string
  observedAt: number
}

const getConfirmationScope = (account: SiteAccount): ConfirmationScope => ({
  accountId: account.id,
  siteUrl: account.site_url,
  userId: String(account.account_info.id),
  observedAt: Date.now(),
})

/** Only observations obtained during this execution can confirm its outcome. */
function isCurrentStatus(
  status: CheckInMethodStatus,
  startedAt: number,
): boolean {
  if (status.outcome === CHECK_IN_METHOD_STATUS_OUTCOMES.Known) {
    return (
      "observedAt" in status.evidence &&
      status.evidence.observedAt >= startedAt &&
      status.evidence.observedAt <= Date.now()
    )
  }
  return status.attemptedAt >= startedAt && status.attemptedAt <= Date.now()
}

/** Process-local evidence; it is removed before an execution result is persisted. */
type ConfirmationEvidence = (
  | {
      kind: typeof CHECK_IN_CONFIRMATION_KINDS.PendingReceipt
      receipt: Pick<AutoCheckinProviderOutcome, "messageKey" | "awards"> & {
        status:
          | typeof CHECKIN_RESULT_STATUS.SUCCESS
          | typeof CHECKIN_RESULT_STATUS.ALREADY_CHECKED
      }
    }
  | {
      kind: typeof CHECK_IN_CONFIRMATION_KINDS.Observed
      status: CheckInMethodStatus
      /** Site clock for day attribution only. Local receipt time determines freshness. */
      serverTime?: number
      reward?: CheckInReward
      awards?: ConfirmedAward[]
    }
  | {
      kind: typeof CHECK_IN_CONFIRMATION_KINDS.Response
      /** Protocol date attribution, independent of when the response arrived. */
      completedAt?: number
      resetTimeZone?: string
    }
  | {
      kind: typeof CHECK_IN_CONFIRMATION_KINDS.Unavailable
    }
  | {
      kind:
        | typeof CHECK_IN_CONFIRMATION_KINDS.Unsupported
        | typeof CHECK_IN_CONFIRMATION_KINDS.NotRequired
    }
) & {
  /** A lost claim belongs to the attempted day, even when readback is on a later day. */
  attempt?: { startedAt: number; resetTimeZone: string }
}

export type CheckInConfirmation = ConfirmationScope & ConfirmationEvidence

/** The claim can belong to an earlier period than the response or readback. */
export function getCheckInGrantTiming(
  confirmation: CheckInConfirmation | undefined,
  fallbackTime: number,
) {
  if (confirmation?.attempt)
    return {
      timestamp: confirmation.attempt.startedAt,
      resetTimeZone: confirmation.attempt.resetTimeZone,
    }
  if (confirmation?.kind === CHECK_IN_CONFIRMATION_KINDS.Response)
    return {
      timestamp: confirmation.completedAt ?? fallbackTime,
      resetTimeZone: confirmation.resetTimeZone,
    }
  if (
    confirmation?.kind === CHECK_IN_CONFIRMATION_KINDS.Observed &&
    confirmation.status.outcome === CHECK_IN_METHOD_STATUS_OUTCOMES.Known
  ) {
    const { evidence, resetTimeZone } = confirmation.status
    return {
      timestamp:
        confirmation.serverTime ??
        ("observedAt" in evidence ? evidence.observedAt : fallbackTime),
      resetTimeZone,
    }
  }
  return undefined
}

/** Only a matching server day can confirm an attempt with an explicit date. */
export function matchesCheckInSiteDay(
  status: CheckInMethodStatus,
  day?: string,
) {
  return (
    day === undefined ||
    (status.outcome === CHECK_IN_METHOD_STATUS_OUTCOMES.Known &&
      "periodKey" in status.evidence &&
      status.evidence.periodKey === day)
  )
}

export type AutoCheckinProviderExecution = AutoCheckinProviderOutcome & {
  confirmation: CheckInConfirmation
}

/** Attach account-scoped, process-local evidence to a provider outcome. */
export function withCheckInConfirmation<T extends AutoCheckinProviderOutcome>(
  account: SiteAccount,
  result: T,
  evidence: ConfirmationEvidence,
): T & { confirmation: CheckInConfirmation } {
  return {
    ...result,
    confirmation: {
      ...evidence,
      ...getConfirmationScope(account),
      ...(evidence.kind === CHECK_IN_CONFIRMATION_KINDS.Observed
        ? {
            observedAt:
              evidence.status.outcome ===
                CHECK_IN_METHOD_STATUS_OUTCOMES.Known &&
              "observedAt" in evidence.status.evidence
                ? evidence.status.evidence.observedAt
                : evidence.status.outcome ===
                    CHECK_IN_METHOD_STATUS_OUTCOMES.Unknown
                  ? evidence.status.attemptedAt
                  : Date.now(),
          }
        : {}),
    },
  }
}

/** Preserve uncertainty after a provider's final status read is unavailable. */
export function createUnconfirmedCheckInResult(
  account: SiteAccount,
  details: Pick<AutoCheckinProviderOutcome, "data"> = {},
): AutoCheckinProviderExecution {
  return withCheckInConfirmation(
    account,
    {
      status: CHECKIN_RESULT_STATUS.UNCERTAIN,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED,
      messageKey: getAutoCheckinSkipReasonTranslationKey(
        AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED,
      ),
      ...details,
    },
    { kind: CHECK_IN_CONFIRMATION_KINDS.Unavailable },
  )
}

/** Attribute a dated grant independently of response receipt and session cleanup. */
export function withCheckInResponseConfirmation<
  T extends AutoCheckinProviderOutcome,
>(
  account: SiteAccount,
  result: T,
  completion: { day?: string; timestamp?: string } = {},
): T & { confirmation: CheckInConfirmation } {
  const observedAt = Date.now()
  const timestamp = parseOptionalDate(completion.timestamp)
  const day = completion.day
  const date = day ? parseDayKey(day) : null
  const completedAt =
    typeof timestamp === "number" &&
    timestamp <= observedAt &&
    completion.timestamp &&
    parseDayKey(completion.timestamp.slice(0, 10))
      ? timestamp
      : date && day && day <= formatLocalDayKey(new Date(observedAt))
        ? Math.min(
            observedAt,
            new Date(date.year, date.month - 1, date.day + 1).getTime() - 1,
          )
        : undefined
  return withCheckInConfirmation(account, result, {
    kind: CHECK_IN_CONFIRMATION_KINDS.Response,
    ...(completedAt === undefined ? {} : { completedAt }),
  })
}

/** A closed session cannot hand a live reader to the outer executor. */
export function completeSessionCheckIn(
  account: SiteAccount,
  result: AutoCheckinProviderOutcome,
): AutoCheckinProviderExecution {
  if (result.confirmation)
    return { ...result, confirmation: result.confirmation }
  return withCheckInConfirmation(account, result, {
    kind:
      result.status === CHECKIN_RESULT_STATUS.SUCCESS ||
      result.status === CHECKIN_RESULT_STATUS.ALREADY_CHECKED
        ? CHECK_IN_CONFIRMATION_KINDS.Response
        : result.status === CHECKIN_RESULT_STATUS.SKIPPED
          ? CHECK_IN_CONFIRMATION_KINDS.NotRequired
          : CHECK_IN_CONFIRMATION_KINDS.Unavailable,
  })
}

/** Read while a provider-owned session is alive, or reuse evidence it already obtained. */
export async function confirmCheckInAttempt(input: {
  methodId?: CheckInMethodId
  timeZone?: string
  requiresPositiveReadback?: boolean
  account: SiteAccount
  result: AutoCheckinProviderOutcome
  startedAt: number
  mutationStartedAt?: number
  admittedSiteDay?: string
  readStatus?: () => Promise<
    | {
        status: CheckInMethodStatus
        reward?: CheckInReward
        awards?: ConfirmedAward[]
      }
    | undefined
  >
}): Promise<{
  result: AutoCheckinProviderOutcome
  confirmation: CheckInConfirmation
}> {
  const { confirmation: supplied, ...attempt } = input.result
  let result: AutoCheckinProviderOutcome = attempt
  const fresh =
    supplied?.accountId === input.account.id &&
    supplied.siteUrl === input.account.site_url &&
    supplied.userId === String(input.account.account_info.id) &&
    supplied.observedAt >= input.startedAt &&
    supplied.observedAt <= Date.now() &&
    (supplied.kind !== CHECK_IN_CONFIRMATION_KINDS.Observed ||
      isCurrentStatus(supplied.status, input.startedAt))
  // A duplicate without a date can describe a later day than the one admitted.
  const undatedDuplicate =
    !supplied &&
    input.admittedSiteDay !== undefined &&
    result.status === CHECKIN_RESULT_STATUS.ALREADY_CHECKED
  const staleObservation =
    supplied?.kind === CHECK_IN_CONFIRMATION_KINDS.Observed &&
    !fresh &&
    (result.status === CHECKIN_RESULT_STATUS.SUCCESS ||
      result.status === CHECKIN_RESULT_STATUS.ALREADY_CHECKED)
  if (undatedDuplicate || staleObservation) {
    result = {
      status: CHECKIN_RESULT_STATUS.UNCERTAIN,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED,
      messageKey: getAutoCheckinSkipReasonTranslationKey(
        AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED,
      ),
      data: result.data,
    }
  }
  const confirmedResponse =
    result.status === CHECKIN_RESULT_STATUS.SUCCESS ||
    result.status === CHECKIN_RESULT_STATUS.ALREADY_CHECKED
  // A receipt awaiting readback cannot itself confirm the attempt.
  const pendingReceipt =
    fresh && supplied?.kind === CHECK_IN_CONFIRMATION_KINDS.PendingReceipt
      ? supplied.receipt
      : undefined
  let confirmation = fresh && !pendingReceipt ? supplied : undefined
  // An undated grant proves success but cannot identify today's status across a site reset.
  const needsDayReadback =
    confirmedResponse &&
    confirmation?.kind === CHECK_IN_CONFIRMATION_KINDS.Response &&
    confirmation.completedAt === undefined &&
    input.timeZone !== undefined &&
    !isCheckInObservationCurrent(
      input.startedAt,
      input.timeZone,
      confirmation.observedAt,
    )
  if (
    confirmation?.kind === CHECK_IN_CONFIRMATION_KINDS.Response &&
    !confirmedResponse
  )
    confirmation = undefined
  // A manual failure alone does not rule out a claim. The provider must
  // explicitly signal that nothing was submitted during this attempt.
  const manualHandoff =
    result.status === CHECKIN_RESULT_STATUS.FAILED &&
    result.reasonCode === AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED
  if (
    confirmation?.kind === CHECK_IN_CONFIRMATION_KINDS.NotRequired &&
    result.status !== CHECKIN_RESULT_STATUS.SKIPPED &&
    !manualHandoff
  )
    confirmation = undefined
  if (!confirmation || needsDayReadback) {
    const scope = getConfirmationScope(input.account)
    if (confirmedResponse && !needsDayReadback) {
      confirmation = { ...scope, kind: CHECK_IN_CONFIRMATION_KINDS.Response }
    } else if (result.status === CHECKIN_RESULT_STATUS.SKIPPED) {
      confirmation = { ...scope, kind: CHECK_IN_CONFIRMATION_KINDS.NotRequired }
    } else if (!input.readStatus) {
      confirmation = { ...scope, kind: CHECK_IN_CONFIRMATION_KINDS.Unsupported }
    } else {
      try {
        const stable = await readDayStableCheckInObservation(
          input.readStatus,
          input.timeZone,
        )
        const observation = stable?.observation
        confirmation = observation
          ? {
              ...scope,
              observedAt: stable!.observedAt,
              kind: CHECK_IN_CONFIRMATION_KINDS.Observed,
              ...observation,
            }
          : {
              ...scope,
              observedAt: Date.now(),
              kind: CHECK_IN_CONFIRMATION_KINDS.Unavailable,
            }
      } catch {
        confirmation = {
          ...scope,
          observedAt: Date.now(),
          kind: CHECK_IN_CONFIRMATION_KINDS.Unavailable,
        }
      }
    }
  }
  // Keep a new day's observation for persistence, but never use it to settle an older claim.
  const observation =
    confirmation.kind === CHECK_IN_CONFIRMATION_KINDS.Observed &&
    matchesCheckInSiteDay(confirmation.status, input.admittedSiteDay) &&
    (result.status !== CHECKIN_RESULT_STATUS.UNCERTAIN ||
      !input.timeZone ||
      isCheckInObservationCurrent(
        input.mutationStartedAt ?? input.startedAt,
        input.timeZone,
        confirmation.observedAt,
      ))
      ? confirmation
      : undefined
  // Campaign completion is independent of the day. Only the original day's
  // observation can supply a claim status or awards.
  const campaignEnd =
    !observation &&
    confirmation.kind === CHECK_IN_CONFIRMATION_KINDS.Observed &&
    confirmation.status.outcome === CHECK_IN_METHOD_STATUS_OUTCOMES.Known &&
    confirmation.status.today === undefined
      ? confirmation.status.campaignEnd
      : undefined
  // A matching read confirms prior completion, not a grant from this attempt.
  if (
    undatedDuplicate &&
    observation?.status.outcome === CHECK_IN_METHOD_STATUS_OUTCOMES.Known &&
    observation.status.today === CHECK_IN_METHOD_TODAY_STATUSES.Checked
  )
    return { result: attempt, confirmation }
  const reconciled = reconcileCheckInResult({
    result,
    campaignEnd,
    methodId: input.methodId,
    requiresPositiveReadback: input.requiresPositiveReadback,
    status: observation?.status,
    reward: observation?.reward,
    awards: observation?.awards,
  })
  if (
    pendingReceipt &&
    result.status === CHECKIN_RESULT_STATUS.UNCERTAIN &&
    reconciled.reconciliation === CHECKIN_RECONCILIATION_OUTCOME.CHECKED
  )
    return {
      result: { ...pendingReceipt, reconciliation: reconciled.reconciliation },
      confirmation,
    }
  return {
    result: reconciled,
    confirmation:
      input.requiresPositiveReadback &&
      reconciled.status === CHECKIN_RESULT_STATUS.UNCERTAIN &&
      input.mutationStartedAt !== undefined &&
      input.timeZone
        ? {
            ...confirmation,
            attempt: {
              startedAt: input.mutationStartedAt,
              resetTimeZone: input.timeZone,
            },
          }
        : confirmation,
  }
}

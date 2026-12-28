import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_EXECUTION_SKIP_REASONS,
  CHECK_IN_METHOD_EXECUTION_RESULT_KINDS,
  CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_TODAY_STATUSES,
} from "~/constants/checkIn"
import { getLoginProviderClaimedByAnother } from "~/services/accountLogin/providerClaims"
import { accountCheckInState } from "~/services/accounts/accountStorage/accountCheckInState"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { hasSameAccountRequestIdentity } from "~/services/accounts/identity/accountIdentity"
import {
  CHECK_IN_CONFIRMATION_KINDS,
  getCheckInGrantTiming,
  matchesCheckInSiteDay,
} from "~/services/checkin/autoCheckin/confirmation"
import { logger } from "~/services/checkin/autoCheckin/diagnostics"
import { prepareAutomaticCheckIn } from "~/services/checkin/autoCheckin/discovery/automaticDiscovery"
import {
  getAccountCheckInAttribution,
  resolveSelectedCheckInMethod,
} from "~/services/checkin/autoCheckin/discovery/inspection"
import { getCheckInSiteAttribution } from "~/services/checkin/autoCheckin/domain"
import { CheckInExecutionError } from "~/services/checkin/autoCheckin/errors"
import { canAutomaticallyRetryCheckinResult } from "~/services/checkin/autoCheckin/execution/resultPolicy"
import { executeSelectedCheckIn } from "~/services/checkin/autoCheckin/methods"
import {
  getCheckInMethodStatusPeriodKey,
  getCheckInResetTimeZone,
  isCheckInMethodId,
} from "~/services/checkin/autoCheckin/providers/registry"
import { resolveProviderErrorResult } from "~/services/checkin/autoCheckin/providers/shared"
import { toAutoCheckinSkipReason as toSchedulerSkipReason } from "~/services/checkin/autoCheckin/skipReasons"
import { isCheckInObservationCurrent } from "~/services/checkin/statusObservation"
import type { KeyedTaskQueue } from "~/services/core/keyedTaskQueue"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import { userPreferences } from "~/services/preferences/userPreferences"
import { type ProtectionBypassExecution } from "~/services/protectionBypass/contracts"
import { type SiteAccount } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECK_IN_RESULT_MESSAGE_KEYS,
  CHECKIN_ACCOUNT_STATE_DURABILITY,
  CHECKIN_RECONCILIATION_OUTCOME,
  CHECKIN_RESULT_STATUS,
  getAutoCheckinSkipReasonTranslationKey,
  type CheckinAccountResult,
  type CheckinResultStatus,
} from "~/types/autoCheckin"
import type { CheckInMethodId } from "~/types/checkIn"
import { type TempWindowRequestSource } from "~/types/tempWindowFetch"
import { getErrorMessage } from "~/utils/core/error"
import { tryParseOrigin } from "~/utils/core/urlParsing"

export interface RunAccountCheckinOptions {
  batchQueue?: KeyedTaskQueue
  requireStatusConfirmationBeforeMutation?: boolean
  allowAutomaticDiscovery?: boolean
  requireAutomaticExecution?: boolean
  confirmAfterDiscovery?: CheckInMethodId
  expectedMethodId?: CheckInMethodId
  /**
   * Provider ownership resolved over the full stored account list. Absent means
   * the guard could not be evaluated and the run stays unblocked.
   */
  loginProviderOwners?: ReadonlyMap<string, SiteAccount>
}

/** One observation, with reuse kept out of persisted account results. */
export type AccountCheckinExecutionOutcome = {
  result: CheckinAccountResult
  reused?: true
  /** Binds a delayed balance refresh to the account that actually checked in. */
  matchesRefreshAccount?: (current: SiteAccount) => boolean
  /** Transient only. Recovery can replace the account before the grant. */
  matchesGrantSubject?: (current: SiteAccount) => boolean
}

export type VerifiedCheckinGrants = {
  outcomes: AccountCheckinExecutionOutcome[]
  changedSubjects: ReadonlySet<string>
}

/**
 * Serialize subject-bound receipts with identity edits. Acquire the account
 * lock before the status lock and release both before refresh or notification.
 */
export function withVerifiedCheckinGrants<T>(
  accounts: readonly SiteAccount[],
  outcomes: AccountCheckinExecutionOutcome[],
  publish: (verified: VerifiedCheckinGrants) => Promise<T>,
): Promise<T> {
  const changedSubjects = new Set<string>()
  // A deletion during the admission read can produce a skip without a grant.
  if (
    !outcomes.some(
      ({ matchesGrantSubject, result }) =>
        matchesGrantSubject ||
        result.methodId === AUTO_CHECKIN_METHOD_IDS.ZdxjlDailyCheckIn,
    )
  )
    return publish({ outcomes, changedSubjects })
  const original = new Map(accounts.map((account) => [account.id, account]))
  return accountCheckInState.withLockedCheckInAccounts((rows, isDeleted) => {
    const latest = new Map(rows.map((account) => [account.id, account]))
    // Only a deletion record proves a missing account was deliberately removed.
    const retained = outcomes.filter(
      ({ result }) =>
        result.methodId !== AUTO_CHECKIN_METHOD_IDS.ZdxjlDailyCheckIn ||
        latest.has(result.accountId) ||
        !isDeleted?.(result.accountId),
    )
    const verified = retained.map((outcome): AccountCheckinExecutionOutcome => {
      if (!outcome.matchesGrantSubject) return outcome
      const { accountId, accountName, timestamp } = outcome.result
      const before = original.get(accountId)
      const current = latest.get(accountId)
      if (before && !outcome.matchesGrantSubject(before))
        changedSubjects.add(accountId)
      // A storage read failure alone must not erase a confirmed grant.
      if (!current || outcome.matchesGrantSubject(current)) return outcome
      changedSubjects.add(accountId)
      const reasonCode = AUTO_CHECKIN_SKIP_REASON.ACCOUNT_UNAVAILABLE
      return {
        ...outcome,
        result: {
          accountId,
          accountName,
          timestamp,
          status: CHECKIN_RESULT_STATUS.SKIPPED,
          reasonCode,
          messageKey: getAutoCheckinSkipReasonTranslationKey(reasonCode),
        },
      }
    })
    return publish({ outcomes: verified, changedSubjects })
  })
}

/** Executes the selected method and preserves mutation certainty, discovery, and persistence outcomes. */
export async function executeAccountCheckin(
  account: SiteAccount,
  accountName: string,
  tempWindowRequestSource: TempWindowRequestSource,
  protectionBypassExecution: ProtectionBypassExecution,
  {
    batchQueue,
    requireStatusConfirmationBeforeMutation = false,
    allowAutomaticDiscovery = false,
    requireAutomaticExecution = false,
    confirmAfterDiscovery,
    expectedMethodId,
    loginProviderOwners,
  }: RunAccountCheckinOptions = {},
): Promise<AccountCheckinExecutionOutcome> {
  const buildResult = (
    status: CheckinResultStatus,
    partial?: Partial<
      Pick<
        CheckinAccountResult,
        | "message"
        | "messageKey"
        | "messageParams"
        | "rawMessage"
        | "requestFailure"
        | "reasonCode"
        | "retryable"
        | "methodId"
        | "executionReceiptId"
        | "awardExecutionReceiptIds"
        | "reconciliation"
        | "accountStateDurability"
        | "reward"
        | "awards"
        | "siteDay"
        | "resetTimeZone"
        | "timestamp"
      >
    >,
  ): CheckinAccountResult => {
    const timestamp = partial?.timestamp ?? Date.now()
    return {
      accountId: account.id,
      accountName,
      status,
      timestamp,
      ...(partial?.siteDay === undefined
        ? getAccountCheckInAttribution(
            account,
            timestamp,
            isCheckInMethodId(partial?.methodId) ? partial.methodId : undefined,
          )
        : {}),
      ...(Number.isFinite(partial?.messageParams?.siteRetryAt)
        ? { siteRetryOrigin: tryParseOrigin(account.site_url) ?? undefined }
        : {}),
      ...(partial ?? {}),
    } as CheckinAccountResult
  }

  // One shared browser login context per provider: only the owning account may
  // run, so stale or imported duplicates are skipped before any network or
  // browser work instead of driving a second OAuth identity. The eligibility
  // inspection carries the guard, so this skips with the same reason code as
  // the snapshot path. Callers that already filtered the account out through
  // its snapshot never reach this.
  try {
    const context = { tempWindowRequestSource, protectionBypassExecution }
    const execute = async () =>
      executeSelectedCheckIn({
        batchQueue,
        account,
        globalAutomaticExecutionEnabled:
          !(allowAutomaticDiscovery || requireAutomaticExecution) ||
          (await isAutomaticExecutionEnabled()),
        loginProviderClaimedByAnother:
          getLoginProviderClaimedByAnother(
            account,
            loginProviderOwners,
            "checkIn",
          ) !== null,
        ...(allowAutomaticDiscovery || requireAutomaticExecution
          ? {
              isAutomaticExecutionEnabled: () => isAutomaticExecutionEnabled(),
            }
          : {}),
        context,
        confirmAfterDiscovery,
        ...(expectedMethodId ? { expectedMethodId } : {}),
        revalidateAccount: (refreshedConfig) =>
          accountCheckInState.prepareAccountForSelectedCheckIn(
            account.id,
            refreshedConfig,
            account,
          ),
        requireStatusConfirmationBeforeMutation,
      })

    let execution = await execute()
    if (
      allowAutomaticDiscovery &&
      !expectedMethodId &&
      !requireStatusConfirmationBeforeMutation &&
      execution.kind === CHECK_IN_METHOD_EXECUTION_RESULT_KINDS.Skipped &&
      execution.reason === CHECK_IN_EXECUTION_SKIP_REASONS.MethodUnsupported
    ) {
      // This result proves the old method stopped before POST. Recover at most
      // once; failed or uncertain mutation results never enter this path.
      // Recovery starts with the current subject. Do not switch it again
      // while waiting for capacity or discovering a replacement method.
      const subject = await accountQueries.getAccountById(account.id)
      const recover = async () => {
        const latest =
          batchQueue && subject
            ? await accountQueries.getAccountById(account.id)
            : subject
        return subject &&
          latest &&
          hasSameAccountRequestIdentity(latest, subject)
          ? prepareAutomaticCheckIn({
              account: latest,
              context,
              isAutomaticExecutionEnabled: () => isAutomaticExecutionEnabled(),
            })
          : { account: null, discovered: false }
      }
      const prepared = await (batchQueue
        ? batchQueue.run(account.id, recover)
        : recover())
      if (
        !subject ||
        !prepared.account ||
        !hasSameAccountRequestIdentity(prepared.account, subject)
      ) {
        execution = {
          kind: CHECK_IN_METHOD_EXECUTION_RESULT_KINDS.Blocked,
          reason: CHECK_IN_EXECUTION_SKIP_REASONS.AccountUnavailable,
          retryable: false,
        }
      } else if (prepared.discovered) {
        account = prepared.account
        execution = await execute()
      }
    }
    if (execution.kind === CHECK_IN_METHOD_EXECUTION_RESULT_KINDS.Pending)
      return { result: execution.result, reused: true }
    if (execution.kind !== CHECK_IN_METHOD_EXECUTION_RESULT_KINDS.Executed) {
      const reasonCode = toSchedulerSkipReason(execution.reason)
      const skipped =
        execution.kind === CHECK_IN_METHOD_EXECUTION_RESULT_KINDS.Skipped
          ? execution
          : undefined
      return {
        result: buildResult(
          skipped
            ? CHECKIN_RESULT_STATUS.SKIPPED
            : CHECKIN_RESULT_STATUS.FAILED,
          {
            ...(skipped?.rawMessage
              ? { rawMessage: skipped.rawMessage }
              : {
                  messageKey:
                    skipped?.messageKey ??
                    getAutoCheckinSkipReasonTranslationKey(reasonCode),
                }),
            reasonCode,
            ...(skipped?.siteDay
              ? {
                  methodId: skipped.methodId,
                  siteDay: skipped.siteDay,
                  resetTimeZone: skipped.resetTimeZone,
                }
              : {}),
            ...(execution.kind ===
            CHECK_IN_METHOD_EXECUTION_RESULT_KINDS.Blocked
              ? {
                  retryable: execution.retryable,
                  ...(execution.retryAt
                    ? {
                        messageKey: CHECK_IN_RESULT_MESSAGE_KEYS.RequestUnsent,
                        messageParams: { siteRetryAt: execution.retryAt },
                      }
                    : {}),
                  ...(execution.executionReceiptId
                    ? { executionReceiptId: execution.executionReceiptId }
                    : {}),
                  timestamp: execution.completedAt ?? Date.now(),
                }
              : {}),
          },
        ),
        ...(execution.kind === CHECK_IN_METHOD_EXECUTION_RESULT_KINDS.Blocked &&
        execution.reused
          ? { reused: true }
          : {}),
      }
    }
    const providerResult = execution.result
    const confirmation = execution.confirmation
    const timestamp =
      confirmation?.observedAt ?? execution.completedAt ?? Date.now()
    const grant = getCheckInGrantTiming(confirmation, timestamp)
    const attribution = execution.siteDay
      ? {
          siteDay: execution.siteDay,
          ...(execution.resetTimeZone
            ? { resetTimeZone: execution.resetTimeZone }
            : {}),
        }
      : grant
        ? getCheckInSiteAttribution(
            execution.methodId,
            grant.timestamp,
            grant.resetTimeZone,
          )
        : {}
    // History compares observation freshness; a grant may belong to an earlier day.
    const result = buildResult(providerResult.status, {
      messageKey: providerResult.messageKey,
      messageParams: providerResult.messageParams,
      rawMessage: providerResult.rawMessage,
      ...(providerResult.requestFailure
        ? { requestFailure: providerResult.requestFailure }
        : {}),
      reasonCode: providerResult.reasonCode,
      methodId: execution.methodId,
      executionReceiptId: execution.executionReceiptId,
      ...(providerResult.awards?.length && execution.executionReceiptId
        ? { awardExecutionReceiptIds: [execution.executionReceiptId] }
        : {}),
      reconciliation: providerResult.reconciliation,
      reward: providerResult.reward,
      awards: providerResult.awards,
      timestamp,
      ...attribution,
      ...(providerResult.grantDay !== undefined
        ? { siteDay: providerResult.grantDay }
        : {}),
      ...(providerResult.status === CHECKIN_RESULT_STATUS.FAILED ||
      providerResult.status === CHECKIN_RESULT_STATUS.UNCERTAIN
        ? { retryable: execution.retryable === true }
        : {}),
    })

    if (execution.pendingClaimIdentity)
      result.pendingClaimIdentity = execution.pendingClaimIdentity
    const matchesSubject = (current: SiteAccount) =>
      hasSameAccountRequestIdentity(current, account)
    const completed =
      providerResult.status === CHECKIN_RESULT_STATUS.SUCCESS ||
      providerResult.status === CHECKIN_RESULT_STATUS.ALREADY_CHECKED
    // ZDXJL submissions and completed Infistar claims can lack a reward amount.
    const verifySubject =
      result.awards?.length ||
      execution.methodId === AUTO_CHECKIN_METHOD_IDS.ZdxjlDailyCheckIn ||
      (completed &&
        execution.methodId === AUTO_CHECKIN_METHOD_IDS.InfistarDailyCheckIn)
    const outcome: AccountCheckinExecutionOutcome = {
      result,
      ...(execution.reused ? { reused: true } : {}),
      ...(verifySubject ? { matchesGrantSubject: matchesSubject } : {}),
      ...(result.status === CHECKIN_RESULT_STATUS.SUCCESS
        ? { matchesRefreshAccount: matchesSubject }
        : {}),
    }
    // A new day's status is independent of an uncertain or stopped claim.
    const observedStatus =
      (providerResult.status === CHECKIN_RESULT_STATUS.UNCERTAIN ||
        providerResult.reasonCode ===
          AUTO_CHECKIN_SKIP_REASON.DEVICE_CLAIMED_TODAY ||
        (execution.siteDay &&
          providerResult.status === CHECKIN_RESULT_STATUS.SKIPPED)) &&
      confirmation?.kind === CHECK_IN_CONFIRMATION_KINDS.Observed &&
      confirmation.status.outcome === CHECK_IN_METHOD_STATUS_OUTCOMES.Known &&
      (confirmation.status.today !== undefined ||
        confirmation.status.campaignEnd !== undefined)
    if (completed || observedStatus) {
      const completedAt = execution.completedAt ?? result.timestamp
      if (
        confirmation?.kind === CHECK_IN_CONFIRMATION_KINDS.Unavailable ||
        confirmation?.kind === CHECK_IN_CONFIRMATION_KINDS.Unsupported
      )
        return outcome
      let persisted: boolean
      if (confirmation?.kind === CHECK_IN_CONFIRMATION_KINDS.Observed) {
        const observed = confirmation.status
        // Checked execution evidence wins a same-millisecond admission probe.
        const status =
          completed &&
          matchesCheckInSiteDay(observed, execution.siteDay) &&
          observed.outcome === CHECK_IN_METHOD_STATUS_OUTCOMES.Known &&
          observed.today === CHECK_IN_METHOD_TODAY_STATUSES.Checked
            ? {
                ...observed,
                evidence: {
                  source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Execution,
                  observedAt: confirmation.observedAt,
                  ...(execution.siteDay
                    ? { periodKey: execution.siteDay }
                    : {}),
                },
              }
            : observed
        persisted =
          (await accountCheckInState.prepareAccountForSelectedCheckIn(
            account.id,
            { methodId: execution.methodId, status },
            account,
          )) !== null
      } else {
        // A dated grant may precede its observation. Preserve its actual reset day.
        const resetTimeZone =
          confirmation?.kind === CHECK_IN_CONFIRMATION_KINDS.Response
            ? confirmation.resetTimeZone
            : undefined
        const completedPeriodKey = getCheckInMethodStatusPeriodKey(
          execution.methodId,
          completedAt,
        )
        const observedPeriodKey = getCheckInMethodStatusPeriodKey(
          execution.methodId,
          result.timestamp,
        )
        const observationBelongsToGrantPeriod =
          completedPeriodKey !== undefined && observedPeriodKey !== undefined
            ? completedPeriodKey === observedPeriodKey
            : isCheckInObservationCurrent(
                completedAt,
                getCheckInResetTimeZone(execution.methodId, resetTimeZone),
                result.timestamp,
              )
        const observedAt = observationBelongsToGrantPeriod
          ? result.timestamp
          : completedAt
        persisted = await accountCheckInState.markAccountAsSiteCheckedIn(
          account.id,
          observedAt,
          {
            account,
            methodId: execution.methodId,
            ...(resetTimeZone ? { resetTimeZone } : {}),
          },
        )
      }
      result.accountStateDurability =
        persisted === false
          ? CHECKIN_ACCOUNT_STATE_DURABILITY.FAILED
          : CHECKIN_ACCOUNT_STATE_DURABILITY.PERSISTED
      logger.info("Check-in result recorded", {
        accountId: account.id,
        siteName: account.site_name,
        status: providerResult.status,
        message: providerResult.rawMessage ?? providerResult.messageKey ?? "",
      })
      return outcome
    }

    logger.warn("Check-in failed", {
      accountId: account.id,
      siteName: account.site_name,
      status: providerResult.status,
      message: providerResult.rawMessage ?? providerResult.messageKey ?? "",
    })
    return outcome
  } catch (error) {
    const executionFailure =
      error instanceof CheckInExecutionError ? error : null
    const cause = executionFailure ? executionFailure.cause : error
    const errorMessage = getErrorMessage(cause)
    const normalizedError = resolveProviderErrorResult({ error: cause })
    logger.error("Check-in error", {
      accountId: account.id,
      siteName: account.site_name,
      error: errorMessage,
    })
    // The provider graph crashed instead of reporting an outcome, so this
    // result is produced here instead of by the execution layer. It still
    // goes through the shared retry authority: the same reason codes that
    // admit a reported failure admit this one, and a dead end stays refused.
    const methodId = resolveSelectedCheckInMethod({
      config: account.checkIn,
      siteType: account.site_type,
      siteUrl: account.site_url,
      authType: account.authType,
    })
    const retryable = canAutomaticallyRetryCheckinResult(
      normalizedError,
      methodId ?? undefined,
    )
    return {
      result: buildResult(normalizedError.status, {
        ...(executionFailure
          ? { timestamp: executionFailure.completedAt }
          : {}),
        // Every other produced result names its method. Naming it here too
        // keeps capability gating (status readback, the not-repeat-safe set)
        // working for a row that came from a crash.
        ...(methodId ? { methodId } : {}),
        messageKey: normalizedError.messageKey,
        messageParams: normalizedError.messageParams,
        rawMessage: normalizedError.rawMessage,
        reasonCode: normalizedError.reasonCode,
        ...(normalizedError.status === CHECKIN_RESULT_STATUS.FAILED ||
        normalizedError.status === CHECKIN_RESULT_STATUS.UNCERTAIN
          ? { retryable }
          : {}),
        ...(normalizedError.status === CHECKIN_RESULT_STATUS.UNCERTAIN
          ? {
              reconciliation: CHECKIN_RECONCILIATION_OUTCOME.UNAVAILABLE,
            }
          : {}),
      }),
      ...(executionFailure?.reused ? { reused: true } : {}),
    }
  }
}

/** Reads the latest global switch before automatic discovery or execution. */
export async function isAutomaticExecutionEnabled(): Promise<boolean> {
  const preferences = await userPreferences.getPreferences()
  return (preferences.autoCheckin ?? DEFAULT_PREFERENCES.autoCheckin!)
    .globalEnabled
}

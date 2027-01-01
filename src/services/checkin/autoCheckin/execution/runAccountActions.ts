import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_TODAY_STATUSES,
  CHECK_IN_STATUS_REFRESH_OUTCOMES,
} from "~/constants/checkIn"
import { accountCheckInState } from "~/services/accounts/accountStorage/accountCheckInState"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { hasSameAccountRequestIdentity } from "~/services/accounts/identity/accountIdentity"
import { buildAccountDisplayNameMap } from "~/services/accounts/utils/accountDisplayName"
import { preserveCheckinAwards } from "~/services/checkin/autoCheckin/awards"
import {
  getAccountCheckInAttribution,
  getSelectedCheckInStatus,
  resolveSelectedCheckInMethod,
} from "~/services/checkin/autoCheckin/discovery/inspection"
import {
  getCheckInSiteAttribution,
  getReportedCheckInDay,
  isCheckInMethodStatusCurrent,
} from "~/services/checkin/autoCheckin/domain"
import {
  withVerifiedCheckinGrants,
  type AccountCheckinExecutionOutcome,
  type VerifiedCheckinGrants,
} from "~/services/checkin/autoCheckin/execution/accountExecution"
import { checkInAccountIdentity } from "~/services/checkin/autoCheckin/execution/checkInMutationAdmission"
import {
  canAutomaticallyRetryCheckinResult,
  isWebsiteCheckInRequired,
} from "~/services/checkin/autoCheckin/execution/resultPolicy"
import { accountCheckinRunWorkflow } from "~/services/checkin/autoCheckin/execution/runAccountWorkflow"
import type { AutoCheckinRetryScheduling } from "~/services/checkin/autoCheckin/execution/runContracts"
import {
  isSuccessfulCheckinStatus,
  matchesCheckInClaimDay,
  recalculateSummaryFromResults,
  remainingPendingClaims,
  selectCurrentRunResults,
  updateSnapshotWithResult,
} from "~/services/checkin/autoCheckin/execution/runResults"
import { autoCheckinMethodRegistry } from "~/services/checkin/autoCheckin/providers"
import { usesDeviceCheckInCalendar } from "~/services/checkin/autoCheckin/providers/registry"
import {
  createConfirmedCheckInResult,
  getObservedCompletionStatus,
} from "~/services/checkin/autoCheckin/resultReconciliation"
import { refreshSelectedStatus } from "~/services/checkin/autoCheckin/scheduling/refresh"
import { mergeRunResults } from "~/services/checkin/autoCheckin/scheduling/retryQueue"
import {
  autoCheckinStorage,
  type AutoCheckinStatusUpdate,
} from "~/services/checkin/autoCheckin/storage"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import { userPreferences } from "~/services/preferences/userPreferences"
import { type ProtectionBypassExecution } from "~/services/protectionBypass/contracts"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RECONCILIATION_OUTCOME,
  CHECKIN_RESULT_STATUS,
  getAutoCheckinRunResultFromSummary,
  getAutoCheckinSkipReasonTranslationKey,
  type AutoCheckinRunSummary,
  type CheckinAccountResult,
} from "~/types/autoCheckin"
import { type TempWindowRequestSource } from "~/types/tempWindowFetch"
import { formatLocalDayKey } from "~/utils/core/dayKey"
import { t } from "~/utils/i18n/core"

/**
 * Manual retry for a single account.
 *
 * If this account is currently in today's retry queue, a successful manual retry removes it
 * from the pending list (and may clear the retry alarm if nothing else remains).
 */
export async function retryAccount(
  accountId: string,
  tempWindowRequestSource: TempWindowRequestSource,
  protectionBypassExecution: ProtectionBypassExecution,
  retryScheduling: AutoCheckinRetryScheduling,
) {
  const today = formatLocalDayKey()
  const allAccounts = await accountQueries.getAllAccounts()
  const account = allAccounts.find((item) => item.id === accountId)
  const accountDisplayNameById = buildAccountDisplayNameMap(allAccounts)
  const loginProviderOwners =
    await accountCheckinRunWorkflow.resolveLoginProviderOwners(allAccounts)

  if (!account) {
    throw new Error(t("messages:storage.accountNotFound", { id: accountId }))
  }

  const timestamp = Date.now()
  const outcome: AccountCheckinExecutionOutcome =
    account.disabled === true
      ? {
          result: {
            accountId: account.id,
            accountName: accountDisplayNameById.get(account.id) ?? account.id,
            status: CHECKIN_RESULT_STATUS.SKIPPED,
            messageKey: getAutoCheckinSkipReasonTranslationKey(
              AUTO_CHECKIN_SKIP_REASON.ACCOUNT_DISABLED,
            ),
            reasonCode: AUTO_CHECKIN_SKIP_REASON.ACCOUNT_DISABLED,
            timestamp,
            ...getAccountCheckInAttribution(account, timestamp),
          },
        }
      : await accountCheckinRunWorkflow.runAccountCheckin(
          account,
          accountDisplayNameById.get(account.id) ?? account.id,
          tempWindowRequestSource,
          protectionBypassExecution,
          { loginProviderOwners },
        )

  // Derived from the stored status inside the update so a run that persisted
  // while this one was executing is not reverted. The result carries what was
  // persisted back to the caller below.
  const retryPreferences = await userPreferences.getPreferences()
  const manualRetryConfig =
    retryPreferences.autoCheckin ?? DEFAULT_PREFERENCES.autoCheckin
  const manualRetryStrategy = manualRetryConfig?.retryStrategy
  const publish = async ({
    outcomes,
    changedSubjects,
  }: VerifiedCheckinGrants) => {
    // A deleted entry has no history to publish. The caller still gets the receipt.
    const result = outcomes[0]?.result
    if (!result) return { result: outcome.result, retryOutcome: null, outcomes }
    const { result: retryOutcome } = await autoCheckinStorage.updateStatus(
      (current) => {
        const currentResults = selectCurrentRunResults(
          current?.perAccount,
          {
            [result.accountId]: result,
          },
          changedSubjects,
          [account],
        )
        const selectedResult = currentResults[result.accountId]!
        const perAccount: Record<string, CheckinAccountResult> = {
          ...(current?.perAccount ?? {}),
          ...currentResults,
        }

        const summary = recalculateSummaryFromResults(
          perAccount,
          current?.summary,
        )

        const retryState = mergeRunResults({
          today,
          // One strategy reading for every path. A manual retry must not admit a
          // queue that the retry run and the alarm would then refuse to process.
          enabled:
            manualRetryConfig?.globalEnabled === true &&
            manualRetryStrategy?.enabled === true,
          maxAttempts: manualRetryStrategy?.maxAttemptsPerDay ?? 0,
          current: current?.retryState,
          results: currentResults,
          replacePendingWithResults: false,
        })

        const pendingRetry = Boolean(
          retryState?.day === today && retryState.pendingAccountIds.length > 0,
        )

        return {
          result: { summary, pendingRetry, selectedResult },
          patch: {
            lastRunAt: new Date().toISOString(),
            lastRunResult: getAutoCheckinRunResultFromSummary(summary),
            perAccount,
            pendingClaims: remainingPendingClaims(
              current?.pendingClaims,
              { [account.id]: result },
              [account],
            ),
            summary,
            retryState,
            pendingRetry,
            accountsSnapshot: updateSnapshotWithResult(
              current?.accountsSnapshot,
              selectedResult,
            ),
          },
        }
      },
    )

    return { result, retryOutcome, outcomes }
  }
  const { result, retryOutcome, outcomes } = await withVerifiedCheckinGrants(
    [account],
    [outcome],
    publish,
  )

  const published = outcomes.length > 0 && !outcome.reused
  if (published && isSuccessfulCheckinStatus(result.status)) {
    await accountCheckinRunWorkflow.recordStarPromotionCheckinSuccesses(1)
  }
  if (published && result.status === CHECKIN_RESULT_STATUS.SUCCESS) {
    await accountCheckinRunWorkflow.refreshAccountsAfterSuccessfulCheckins({
      outcomes,
      force: true,
      tempWindowRequestSource,
      protectionBypassExecution,
    })
  }
  const summary: AutoCheckinRunSummary =
    retryOutcome?.summary ??
    recalculateSummaryFromResults({ [result.accountId]: result })
  const pendingRetry = retryOutcome?.pendingRetry ?? false

  // Reschedule retry alarm if needed (never touches the daily alarm schedule).
  const prefs = await userPreferences.getPreferences()
  const config = prefs.autoCheckin ?? DEFAULT_PREFERENCES.autoCheckin!
  await retryScheduling.scheduleRetryAlarm(config)

  return {
    result: retryOutcome?.selectedResult ?? result,
    summary,
    pendingRetry,
  }
}

/** Read the selected method status without executing a check-in mutation. */
export async function verifyAccountStatus(
  accountId: string,
  retryScheduling: AutoCheckinRetryScheduling,
  verification?: Extract<ProtectionBypassExecution, { kind: "user_command" }>,
) {
  const account = await accountQueries.getAccountById(accountId)
  if (!account) {
    return {
      outcome: "account_not_found" as const,
      error: t("messages:storage.accountNotFound", { id: accountId }),
    }
  }

  let refreshOutcome
  const refreshedCheckIn = await refreshSelectedStatus({
    config: account.checkIn,
    siteType: account.site_type,
    account,
    verifyResult: true,
    verification,
    observedAt: Date.now(),
    onOutcome: (outcome) => {
      refreshOutcome = outcome
    },
  })
  if (refreshOutcome === CHECK_IN_STATUS_REFRESH_OUTCOMES.Unsupported) {
    return {
      outcome: "unsupported" as const,
      error: t("autoCheckin:messages.error.statusVerificationUnsupported"),
    }
  }
  if (refreshOutcome !== CHECK_IN_STATUS_REFRESH_OUTCOMES.Read) {
    if (refreshedCheckIn !== account.checkIn) {
      const saved = await accountCheckInState.prepareAccountForSelectedCheckIn(
        account.id,
        refreshedCheckIn,
        account,
      )
      if (!saved)
        return {
          outcome: "not_saved" as const,
          error: t("autoCheckin:messages.error.statusVerificationNotSaved"),
        }
    }
    return {
      outcome: "unavailable" as const,
      error: t("autoCheckin:messages.error.statusVerificationFailed"),
    }
  }

  const selection = {
    config: refreshedCheckIn,
    siteType: account.site_type,
    siteUrl: account.site_url,
    authType: account.authType,
  }
  const queriedStatus = getSelectedCheckInStatus(selection)
  const selectedStatus =
    queriedStatus?.outcome === CHECK_IN_METHOD_STATUS_OUTCOMES.Known
      ? queriedStatus
      : undefined
  const selectedMethodId = resolveSelectedCheckInMethod(selection)
  const allAccounts = await accountQueries.getAllAccounts()
  const accountDisplayNameById = buildAccountDisplayNameMap(allAccounts)
  const accountName = accountDisplayNameById.get(account.id) ?? account.id
  const prefs = await userPreferences.getPreferences()
  const config = prefs.autoCheckin ?? DEFAULT_PREFERENCES.autoCheckin!
  const notSaved = () => ({
    outcome: "not_saved" as const,
    error: t("autoCheckin:messages.error.statusVerificationNotSaved"),
  })
  const persistedAccount =
    await accountCheckInState.prepareAccountForSelectedCheckIn(
      account.id,
      refreshedCheckIn,
      account,
    )
  if (!persistedAccount) return notSaved()
  const persistedSelection = {
    config: persistedAccount.checkIn,
    siteType: persistedAccount.site_type,
    siteUrl: persistedAccount.site_url,
    authType: persistedAccount.authType,
  }
  if (resolveSelectedCheckInMethod(persistedSelection) !== selectedMethodId)
    return notSaved()
  const persistedStatus = getSelectedCheckInStatus(persistedSelection)
  const siteDay = getReportedCheckInDay(selectedMethodId, selectedStatus)
  const observedAt =
    selectedStatus && "observedAt" in selectedStatus.evidence
      ? selectedStatus.evidence.observedAt
      : undefined
  // A concurrent probe or execution can win the account store's timestamp merge.
  if (
    observedAt !== undefined &&
    (persistedStatus?.outcome !== CHECK_IN_METHOD_STATUS_OUTCOMES.Known ||
      !("observedAt" in persistedStatus.evidence) ||
      persistedStatus.evidence.observedAt !== observedAt ||
      getReportedCheckInDay(selectedMethodId, persistedStatus) !== siteDay ||
      persistedStatus.today !== selectedStatus?.today)
  )
    return notSaved()
  const verifiedToday = selectedStatus?.today
  const unknownStatus = {
    outcome: "verified",
    verifiedStatus: "unknown",
  } as const
  if (!selectedMethodId || !selectedStatus || !verifiedToday)
    return unknownStatus

  const publish: AutoCheckinStatusUpdate<
    typeof verifiedToday | "unknown" | "method_changed"
  > = (current) => {
    // Waiting for another writer can carry a valid read across the site's reset.
    const now = Date.now()
    if (!isCheckInMethodStatusCurrent(selectedMethodId, selectedStatus, now))
      return { patch: null, result: "unknown" }
    if (!current) return { patch: null }
    const today = formatLocalDayKey(new Date(now))
    const isCheckedInToday =
      verifiedToday === CHECK_IN_METHOD_TODAY_STATUSES.Checked

    const currentResult = current.perAccount?.[account.id]
    // A read updates the selected account method, but cannot confirm a
    // different method's outstanding website action after an account edit.
    if (
      currentResult?.methodId &&
      currentResult.methodId !== selectedMethodId &&
      isWebsiteCheckInRequired(currentResult)
    )
      return { patch: null, result: "method_changed" }
    const timestamp = observedAt ?? now
    const attribution = siteDay
      ? { siteDay }
      : getCheckInSiteAttribution(
          selectedMethodId,
          timestamp,
          selectedStatus.resetTimeZone,
        )
    // The account now has the current observation. It cannot settle another day's history.
    // Hanhegufei stores its reset zone, so the verified day comes from the observation.
    if (
      (siteDay ||
        selectedMethodId === AUTO_CHECKIN_METHOD_IDS.HanhegufeiDailyCheckIn) &&
      currentResult?.methodId === selectedMethodId &&
      currentResult.siteDay !== attribution.siteDay
    )
      return { patch: null, result: verifiedToday }
    if (
      currentResult &&
      observedAt !== undefined &&
      currentResult.timestamp > observedAt
    )
      return { patch: null }
    let updatedResult: CheckinAccountResult

    if (isCheckedInToday) {
      // A cached "already checked" skip can overwrite the row while another
      // results page still offers verification. That read confirms completion,
      // with no evidence of a new grant. Retry skips can omit the method ID.
      const alreadyObserved =
        currentResult &&
        (!currentResult.methodId ||
          currentResult.methodId === selectedMethodId) &&
        (currentResult.status === CHECKIN_RESULT_STATUS.ALREADY_CHECKED ||
          (currentResult.status === CHECKIN_RESULT_STATUS.SKIPPED &&
            currentResult.reasonCode ===
              AUTO_CHECKIN_SKIP_REASON.ALREADY_CHECKED_TODAY))
      updatedResult = {
        accountId: account.id,
        accountName,
        ...createConfirmedCheckInResult({
          status: alreadyObserved
            ? CHECKIN_RESULT_STATUS.ALREADY_CHECKED
            : currentResult?.methodId === selectedMethodId &&
                currentResult.status === CHECKIN_RESULT_STATUS.SUCCESS
              ? CHECKIN_RESULT_STATUS.SUCCESS
              : getObservedCompletionStatus(selectedMethodId),
        }),
        reconciliation: CHECKIN_RECONCILIATION_OUTCOME.CHECKED,
        methodId: selectedMethodId,
        timestamp,
      }
    } else if (
      currentResult?.methodId === selectedMethodId &&
      isWebsiteCheckInRequired(currentResult)
    ) {
      // Checking before the website action is complete is still a skip.
      updatedResult = { ...currentResult, accountName, timestamp }
    } else if (
      !currentResult ||
      currentResult.status === CHECKIN_RESULT_STATUS.SKIPPED
    ) {
      // A read can update the saved account without creating a failed attempt
      // for a run in which the account did not participate.
      return { patch: null, result: verifiedToday }
    } else {
      const reasonCode =
        currentResult?.reasonCode ??
        AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED
      updatedResult = {
        accountId: account.id,
        accountName,
        status: CHECKIN_RESULT_STATUS.FAILED,
        reasonCode,
        messageKey: currentResult?.reasonCode
          ? currentResult.messageKey
          : getAutoCheckinSkipReasonTranslationKey(
              AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED,
            ),
        rawMessage: currentResult?.rawMessage,
        reconciliation: CHECKIN_RECONCILIATION_OUTCOME.NOT_CHECKED,
        retryable: canAutomaticallyRetryCheckinResult(
          {
            status: CHECKIN_RESULT_STATUS.FAILED,
            reasonCode,
          },
          selectedMethodId,
        ),
        methodId: selectedMethodId,
        timestamp,
      }
    }

    Object.assign(updatedResult, attribution)
    const pendingClaims = remainingPendingClaims(
      current.pendingClaims,
      { [account.id]: updatedResult },
      [account],
    )
    // Settle a separate matching reservation without redating or reversing
    // the earlier receipt, including an undated duplicate.
    const keepConfirmedReceipt =
      selectedMethodId === AUTO_CHECKIN_METHOD_IDS.ZdxjlDailyCheckIn &&
      currentResult?.methodId === selectedMethodId &&
      isSuccessfulCheckinStatus(currentResult.status)
    const keepPendingReceipt =
      currentResult?.methodId === selectedMethodId &&
      currentResult.status === CHECKIN_RESULT_STATUS.UNCERTAIN &&
      autoCheckinMethodRegistry.resolveById(selectedMethodId)?.provider
        .requiresPositiveReadback &&
      (!isCheckedInToday ||
        !matchesCheckInClaimDay(currentResult, updatedResult) ||
        (currentResult.pendingClaimIdentity &&
          currentResult.pendingClaimIdentity !==
            checkInAccountIdentity(account)))
    if (keepConfirmedReceipt || keepPendingReceipt)
      return {
        patch:
          pendingClaims?.length !== current.pendingClaims?.length
            ? { pendingClaims }
            : null,
        result: verifiedToday,
      }
    if (
      usesDeviceCheckInCalendar(selectedMethodId) &&
      currentResult?.methodId === selectedMethodId &&
      currentResult.status === CHECKIN_RESULT_STATUS.UNCERTAIN
    ) {
      updatedResult.siteDay = currentResult.siteDay
      updatedResult.resetTimeZone = currentResult.resetTimeZone
    }
    updatedResult = preserveCheckinAwards(currentResult, updatedResult)

    const perAccount: Record<string, CheckinAccountResult> = {
      ...(current.perAccount ?? {}),
      [account.id]: updatedResult,
    }
    const summary = recalculateSummaryFromResults(perAccount, current.summary)

    let retryState = current.retryState
    if (isCheckedInToday && retryState?.day === today) {
      const pendingAccountIds = retryState.pendingAccountIds.filter(
        (id) => id !== account.id,
      )
      retryState = {
        ...retryState,
        pendingAccountIds,
      }
    } else if (!isCheckedInToday) {
      retryState = mergeRunResults({
        today,
        enabled:
          config.globalEnabled === true &&
          config.retryStrategy?.enabled === true,
        maxAttempts: config.retryStrategy?.maxAttemptsPerDay ?? 0,
        current: retryState,
        results: { [account.id]: updatedResult },
        replacePendingWithResults: false,
      })
    }

    const pendingRetry = Boolean(
      retryState?.day === today && retryState.pendingAccountIds.length > 0,
    )

    return {
      result: verifiedToday,
      patch: {
        lastRunResult: getAutoCheckinRunResultFromSummary(summary),
        perAccount,
        pendingClaims,
        summary,
        retryState,
        pendingRetry,
        accountsSnapshot: updateSnapshotWithResult(
          current.accountsSnapshot,
          updatedResult,
        ),
      },
    }
  }

  // A saved entry can change users after the observation was persisted.
  // Keep the same account-before-history lock order as receipt publication.
  const statusUpdate =
    selectedMethodId === AUTO_CHECKIN_METHOD_IDS.ZdxjlDailyCheckIn
      ? await accountCheckInState.withLockedCheckInAccounts(
          async (accounts) => {
            if (
              !accounts.some((current) =>
                hasSameAccountRequestIdentity(current, account),
              )
            )
              return null
            return autoCheckinStorage.updateStatus(publish)
          },
        )
      : await autoCheckinStorage.updateStatus(publish)
  if (!statusUpdate?.ok || !statusUpdate.result) return notSaved()
  if (statusUpdate.result === "unknown") return unknownStatus
  if (statusUpdate.result === "method_changed")
    return {
      outcome: "not_saved" as const,
      error: t("autoCheckin:messages.error.statusVerificationMethodChanged"),
    }

  await retryScheduling.scheduleRetryAlarm(config)
  return { outcome: "verified" as const, verifiedStatus: statusUpdate.result }
}

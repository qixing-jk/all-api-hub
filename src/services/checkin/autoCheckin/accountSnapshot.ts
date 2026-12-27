import {
  CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_TODAY_STATUSES,
  CHECK_IN_SELECTION_STATUSES,
} from "~/constants/checkIn"
import {
  getLoginProviderClaimedByAnother,
  resolveLoginProviderOwners,
} from "~/services/accountLogin/providerClaims"
import { buildAccountDisplayNameMap } from "~/services/accounts/utils/accountDisplayName"
import {
  getCheckInObservationTime,
  getCheckInStatusForDisplay,
  isCheckInMethodStatusCurrent,
} from "~/services/checkin/autoCheckin/domain"
import { inspectSelectedCheckInCompatibility } from "~/services/checkin/autoCheckin/methods"
import { isRewardStateCheckInMethod } from "~/services/checkin/autoCheckin/providers/registry"
import { toAutoCheckinSkipReason } from "~/services/checkin/autoCheckin/skipReasons"
import type { SiteAccount } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  type AutoCheckinAccountSnapshot,
  type AutoCheckinSkipReason,
} from "~/types/autoCheckin"
import type { LoginProviderEvidenceMap } from "~/types/loginProviderEvidence"

/** Builds readiness from the same contracts used by execution. */
export function buildAutoCheckinAccountSnapshot(
  account: SiteAccount,
  accountName: string,
  loginProviderOwners?: ReadonlyMap<string, SiteAccount>,
  globalAutomaticExecutionEnabled = true,
): AutoCheckinAccountSnapshot {
  const compatibility = inspectSelectedCheckInCompatibility({
    account,
    // Scheduled runs have passed their execution gate; UI reads supply the current switch.
    globalAutomaticExecutionEnabled,
    loginProviderClaimedByAnother:
      getLoginProviderClaimedByAnother(
        account,
        loginProviderOwners,
        "checkIn",
      ) !== null,
  })
  const selectionState = compatibility.state.selectionState
  const detectionEnabled =
    selectionState.status === CHECK_IN_SELECTION_STATUSES.Selected
  const autoCheckinEnabled = account.checkIn.automaticExecutionEnabled
  const methodId = detectionEnabled ? selectionState.methodId : undefined
  const rewardStates = isRewardStateCheckInMethod(methodId)
  const selectedStatus = methodId
    ? getCheckInStatusForDisplay(account.checkIn, methodId)
    : undefined

  const executionEligibility = compatibility.state.executionEligibility
  let skipReason: AutoCheckinSkipReason | undefined =
    executionEligibility.eligible === false
      ? toAutoCheckinSkipReason(executionEligibility.skipReason)
      : undefined

  const { providerAvailable, providerReadiness } = compatibility
  if (!skipReason && !providerAvailable) {
    skipReason =
      providerReadiness?.ready === false
        ? toAutoCheckinSkipReason(providerReadiness.reason)
        : AUTO_CHECKIN_SKIP_REASON.NO_PROVIDER
  }

  const checkInStatusIsCurrent =
    methodId !== undefined &&
    selectedStatus?.outcome === CHECK_IN_METHOD_STATUS_OUTCOMES.Known &&
    isCheckInMethodStatusCurrent(methodId, selectedStatus)
  // A saved match can still block execution after its reward evidence expires.
  const disabledStatus =
    skipReason === AUTO_CHECKIN_SKIP_REASON.METHOD_DISABLED &&
    selectedStatus?.outcome === CHECK_IN_METHOD_STATUS_OUTCOMES.Known &&
    (!rewardStates || checkInStatusIsCurrent)
      ? selectedStatus
      : undefined

  return {
    accountId: account.id,
    accountName,
    siteType: account.site_type,
    detectionEnabled,
    autoCheckinEnabled,
    providerAvailable,
    // Display-only field: DO NOT use this for eligibility decisions (provider outcomes are the source of truth).
    isCheckedInToday:
      checkInStatusIsCurrent && selectedStatus?.today !== undefined
        ? selectedStatus.today === CHECK_IN_METHOD_TODAY_STATUSES.Checked
        : undefined,
    lastCheckInDate:
      selectedStatus?.outcome === CHECK_IN_METHOD_STATUS_OUTCOMES.Known &&
      selectedStatus.evidence.source ===
        CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.LegacyMigration
        ? selectedStatus.evidence.legacyDayKey
        : undefined,
    skipReason,
    ...(providerReadiness?.ready === false &&
    providerReadiness.messageKey &&
    skipReason === toAutoCheckinSkipReason(providerReadiness.reason)
      ? { skipMessage: { messageKey: providerReadiness.messageKey } }
      : {}),
    ...(rewardStates
      ? {
          rewardMethodId: methodId,
          rewardObservedAt: checkInStatusIsCurrent
            ? getCheckInObservationTime(selectedStatus)
            : undefined,
        }
      : {}),
    ...(methodId && skipReason === AUTO_CHECKIN_SKIP_REASON.METHOD_DISABLED
      ? { disabledMethodId: methodId }
      : {}),
    ...(disabledStatus?.campaignEnd
      ? { campaignEnd: disabledStatus.campaignEnd }
      : {}),
    ...(disabledStatus?.availabilityMessage
      ? { skipMessage: disabledStatus.availabilityMessage }
      : {}),
  }
}

/** A run's reward message and check-in flag cannot confirm current eligibility. */
export function withoutManualRewardObservation(
  snapshot: AutoCheckinAccountSnapshot,
): AutoCheckinAccountSnapshot {
  return {
    ...snapshot,
    rewardObservedAt: undefined,
    skipMessage: undefined,
    isCheckedInToday: undefined,
    skipReason:
      snapshot.skipReason === AUTO_CHECKIN_SKIP_REASON.ALREADY_CHECKED_TODAY
        ? undefined
        : snapshot.skipReason,
  }
}

/** Reprojects current setup while preserving the historical execution result. */
export function refreshAutoCheckinAccountSnapshots(
  snapshots: AutoCheckinAccountSnapshot[],
  accounts: SiteAccount[],
  evidence: LoginProviderEvidenceMap = {},
  globalAutomaticExecutionEnabled = true,
): AutoCheckinAccountSnapshot[] {
  const accountsById = new Map(accounts.map((account) => [account.id, account]))
  const names = buildAccountDisplayNameMap(accounts)
  const owners = resolveLoginProviderOwners(accounts, evidence)
  return snapshots.map((snapshot) => {
    const account = accountsById.get(snapshot.accountId)
    if (!account) {
      return isRewardStateCheckInMethod(
        snapshot.rewardMethodId ?? snapshot.disabledMethodId,
      )
        ? withoutManualRewardObservation(snapshot)
        : snapshot
    }
    const current = buildAutoCheckinAccountSnapshot(
      account,
      names.get(account.id) ?? account.id,
      owners,
      globalAutomaticExecutionEnabled,
    )
    return { ...current, lastResult: snapshot.lastResult }
  })
}

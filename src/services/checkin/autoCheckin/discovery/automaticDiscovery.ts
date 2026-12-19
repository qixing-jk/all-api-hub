import {
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
  CHECK_IN_METHOD_UNKNOWN_REASON_CODES,
} from "~/constants/checkIn"
import {
  accountCheckInState,
  isAutomaticCheckInDiscoveryCurrent,
} from "~/services/accounts/accountStorage/accountCheckInState"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { discoverAccountCheckInMethods } from "~/services/checkin/autoCheckin/discovery/accountDiscovery"
import { shouldAutomaticallyDiscoverAccountCheckIn } from "~/services/checkin/autoCheckin/discovery/inspection"
import { resolveCheckInSelectionPolicy } from "~/services/checkin/autoCheckin/domain"
import type { AutoCheckinProviderContext } from "~/services/checkin/autoCheckin/providers/contracts"
import {
  getAutoCheckinCandidateMethodIds,
  isCheckInMethodId,
} from "~/services/checkin/autoCheckin/providers/registry"
import type { SiteAccount } from "~/types"
import type { CheckInMethodId } from "~/types/checkIn"
import { createLogger } from "~/utils/core/logger"

const logger = createLogger("AutomaticCheckInDiscovery")

/** Refreshes method evidence for an automatic run without executing check-in or changing user intent. */
export async function prepareAutomaticCheckIn(input: {
  account: SiteAccount
  context: AutoCheckinProviderContext
  isAutomaticExecutionEnabled: () => Promise<boolean>
}): Promise<{
  account: SiteAccount | null
  discovered: boolean
  confirmSelectedMethod?: CheckInMethodId
}> {
  const unchanged = { account: input.account, discovered: false }
  try {
    if (
      !shouldAutomaticallyDiscoverAccountCheckIn(input.account) ||
      !(await input.isAutomaticExecutionEnabled())
    ) {
      return unchanged
    }

    const claim = await accountCheckInState.claimAutomaticCheckInDiscovery(
      input.account.id,
    )
    if (!claim) return { account: null, discovered: false }
    if (!claim.claimed) return { account: claim.account, discovered: false }

    // The global switch can change while the cooldown claim waits for storage.
    if (!(await input.isAutomaticExecutionEnabled())) {
      return { account: claim.account, discovered: false }
    }
    const account = await accountQueries.getAccountById(claim.account.id)
    if (
      !account ||
      !isAutomaticCheckInDiscoveryCurrent(account, claim.account)
    ) {
      return { account, discovered: false }
    }
    const discovery = await discoverAccountCheckInMethods(
      account,
      {
        ...input.context,
        methodIds: resolveCheckInSelectionPolicy(
          account.checkIn.selection,
          getAutoCheckinCandidateMethodIds(
            account.site_type,
            account.site_url,
            account.authType,
          ),
        ).discoveryMethodIds,
      },
      account.checkIn.methodKnowledge.lastAutomaticDiscoveryAttemptAt,
    )
    if (!(await input.isAutomaticExecutionEnabled())) {
      return {
        account: await accountQueries.getAccountById(account.id),
        discovered: false,
      }
    }

    const updated = await accountCheckInState.completeAutomaticCheckInDiscovery(
      account,
      discovery.config,
    )
    let confirmSelectedMethod: CheckInMethodId | undefined
    if (updated?.applied) {
      // A completed passive scan may leave the same selected method waiting
      // for authentication. Only this run owns its discovery cooldown.
      const methodId = updated.account.checkIn.selection.methodId
      if (
        isCheckInMethodId(methodId) &&
        methodId === account.checkIn.selection.methodId
      ) {
        const detection = discovery.detections[methodId]
        if (
          detection?.outcome === CHECK_IN_METHOD_DETECTION_OUTCOMES.Unknown &&
          detection.reason ===
            CHECK_IN_METHOD_UNKNOWN_REASON_CODES.AuthenticationRequired
        )
          confirmSelectedMethod = methodId
      }
      logger.info("Automatic check-in discovery completed", {
        accountId: account.id,
        outcome: discovery.decision.outcome,
        previousMethodId: account.checkIn.selection.methodId,
        selectedMethodId: updated.account.checkIn.selection.methodId,
      })
    }
    return {
      account: updated?.account ?? null,
      discovered: updated?.applied ?? false,
      ...(confirmSelectedMethod ? { confirmSelectedMethod } : {}),
    }
  } catch (error) {
    logger.warn("Automatic check-in discovery preparation failed", {
      accountId: input.account.id,
      error,
    })
    return { account: null, discovered: false }
  }
}

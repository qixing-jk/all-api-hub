import { resolveLoginProviderOwners } from "~/services/accountLogin/providerClaims"
import { loginProviderEvidence } from "~/services/accountLogin/providerEvidence"
import { createAccountBatchQueue } from "~/services/accounts/accountBatch"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { accountRefresh } from "~/services/accounts/accountStorage/accountRefresh"
import { hasSameAccountRequestIdentity } from "~/services/accounts/identity/accountIdentity"
import { logger } from "~/services/checkin/autoCheckin/diagnostics"
import { resolveSelectedCheckInMethod } from "~/services/checkin/autoCheckin/discovery/inspection"
import { recordSiteTypeObservationForResult } from "~/services/checkin/autoCheckin/discovery/recordSiteTypeObservation"
import {
  executeAccountCheckin,
  type AccountCheckinExecutionOutcome,
  type RunAccountCheckinOptions,
} from "~/services/checkin/autoCheckin/execution/accountExecution"
import { canAutomaticallyRetryCheckinResult } from "~/services/checkin/autoCheckin/execution/resultPolicy"
import { resolveProviderErrorResult } from "~/services/checkin/autoCheckin/providers/shared"
import { type ProtectionBypassExecution } from "~/services/protectionBypass/contracts"
import { starPromotionState } from "~/services/starPromotion/state"
import { type SiteAccount } from "~/types"
import {
  CHECKIN_RESULT_STATUS,
  isSiteTypeRelatedSkipReason,
} from "~/types/autoCheckin"
import type { CheckInMethodId } from "~/types/checkIn"
import { type TempWindowRequestSource } from "~/types/tempWindowFetch"
import { getErrorMessage } from "~/utils/core/error"

type PostCheckinRefreshOutcome = "refreshed" | "unchanged" | "failed"

/** Owns run-level account execution, observation and best-effort result effects. */
class AccountCheckinRunWorkflow {
  /**
   * Post-checkin account refresh to ensure balances/quotas reflect the effect of a successful check-in.
   *
   * Notes:
   * - This MUST NOT invoke provider `checkIn` again; it uses the existing account refresh pipeline.
   * - Best-effort: failures are swallowed so check-in completion semantics are unchanged.
   * - This batch has its own queue. API and temporary page limits still apply.
   */
  async refreshAccountsAfterSuccessfulCheckins(params: {
    outcomes: readonly AccountCheckinExecutionOutcome[]
    force?: boolean
    tempWindowRequestSource?: TempWindowRequestSource
    protectionBypassExecution?: ProtectionBypassExecution
  }): Promise<void> {
    try {
      const targets = new Map<string, (account: SiteAccount) => boolean>()
      for (const { result, reused, matchesRefreshAccount } of params.outcomes) {
        if (
          !reused &&
          result.status === CHECKIN_RESULT_STATUS.SUCCESS &&
          result.accountId.trim() &&
          matchesRefreshAccount
        ) {
          targets.set(result.accountId, matchesRefreshAccount)
        }
      }
      if (!targets.size) return

      let refreshedCount = 0
      let failedCount = 0

      const force = params.force ?? true
      const queue = createAccountBatchQueue()
      const results = await Promise.all(
        Array.from(targets, ([accountId, matchesBatchAccount]) =>
          queue.run(accountId, async (): Promise<PostCheckinRefreshOutcome> => {
            try {
              const result = await accountRefresh.refreshAccount(
                accountId,
                force,
                {
                  matchesBatchAccount,
                  ...(params.tempWindowRequestSource
                    ? {
                        tempWindowRequestSource: params.tempWindowRequestSource,
                      }
                    : {}),
                  ...(params.protectionBypassExecution
                    ? {
                        protectionBypassExecution:
                          params.protectionBypassExecution,
                      }
                    : {}),
                },
              )
              if (result?.refreshed === true) return "refreshed"
              if (result == null) return "failed"
              return "unchanged"
            } catch {
              return "failed"
            }
          }),
        ),
      )

      for (const result of results) {
        if (result === "refreshed") {
          refreshedCount += 1
        } else if (result === "failed") {
          failedCount += 1
        }
      }

      logger.debug("Post-checkin refresh finished", {
        total: targets.size,
        refreshedCount,
        failedCount,
      })
    } catch (error) {
      logger.warn("Post-checkin refresh failed", {
        error: getErrorMessage(error),
      })
    }
  }

  /**
   * Reports successful check-ins to the star promotion value signal. Non-positive
   * counts are no-ops in the state service, so callers can pass a raw tally.
   */
  async recordStarPromotionCheckinSuccesses(count: number): Promise<void> {
    try {
      await starPromotionState.addCheckinSuccesses(count)
    } catch (error) {
      logger.warn("Failed to record star promotion check-in progress", {
        error: getErrorMessage(error),
      })
    }
  }

  /**
   * Resolves provider ownership together with the last observed login outcomes.
   *
   * Callers resolve this once per run so ownership cannot shift mid-run while
   * their own attempts are producing new evidence.
   */
  async resolveLoginProviderOwners(
    accounts: readonly SiteAccount[],
  ): Promise<Map<string, SiteAccount>> {
    return resolveLoginProviderOwners(
      accounts,
      await loginProviderEvidence.readAll(),
    )
  }

  /**
   * Execute provider check-in for a single account and normalize the result.
   *
   * Notes:
   * - Provider `already_checked` is treated as a successful outcome (and should not enter retries).
   * - We mark the account as checked-in only for successful outcomes to keep local status fresh.
   * - A result a wrong site type explains leaves an observation other features read.
   */
  async runAccountCheckin(
    account: SiteAccount,
    accountName: string,
    tempWindowRequestSource: TempWindowRequestSource,
    protectionBypassExecution: ProtectionBypassExecution,
    options: RunAccountCheckinOptions = {},
  ): Promise<AccountCheckinExecutionOutcome> {
    const outcome = await executeAccountCheckin(
      account,
      accountName,
      tempWindowRequestSource,
      protectionBypassExecution,
      options,
    )

    const observe = () =>
      recordSiteTypeObservationForResult(account, outcome.result, {
        protectionBypassExecution,
      })
    const queue = options.batchQueue
    const { reasonCode } = outcome.result
    if (queue && reasonCode && isSiteTypeRelatedSkipReason(reasonCode)) {
      // A mismatch probe may contact the site after the provider released its slot.
      await queue.run(account.id, async () => {
        const current = await accountQueries
          .getAccountById(account.id)
          .catch(() => null)
        if (
          current &&
          !current.disabled &&
          hasSameAccountRequestIdentity(current, account)
        )
          await observe()
      })
    } else {
      await observe()
    }

    return outcome
  }

  async runAccountCheckins(params: {
    accounts: SiteAccount[]
    accountDisplayNameById: Map<string, string>
    tempWindowRequestSource: TempWindowRequestSource
    protectionBypassExecution: ProtectionBypassExecution
    loginProviderOwners: ReadonlyMap<string, SiteAccount>
    allowAutomaticDiscovery?: boolean
    requireAutomaticExecution?: boolean
    selectedConfirmations?: ReadonlyMap<string, CheckInMethodId>
    expectedMethodIdsByAccount?: Partial<Record<string, CheckInMethodId>>
  }): Promise<AccountCheckinExecutionOutcome[]> {
    const batchQueue = createAccountBatchQueue()
    return Promise.all(
      params.accounts.map(async (account) => {
        const accountName =
          params.accountDisplayNameById.get(account.id) ?? account.id
        try {
          return await this.runAccountCheckin(
            account,
            accountName,
            params.tempWindowRequestSource,
            params.protectionBypassExecution,
            {
              batchQueue,
              allowAutomaticDiscovery: params.allowAutomaticDiscovery,
              requireAutomaticExecution: params.requireAutomaticExecution,
              confirmAfterDiscovery: params.selectedConfirmations?.get(
                account.id,
              ),
              expectedMethodId: params.expectedMethodIdsByAccount?.[account.id],
              loginProviderOwners: params.loginProviderOwners,
            },
          )
        } catch (error) {
          // An unexpected throw never dispatched a mutation, so it is a plain
          // failure that still has to carry a filterable reason.
          const { reasonCode, messageKey, messageParams } =
            resolveProviderErrorResult({
              error,
              mutationDispatched: false,
            })
          const methodId = resolveSelectedCheckInMethod({
            config: account.checkIn,
            siteType: account.site_type,
            siteUrl: account.site_url,
            authType: account.authType,
          })
          return {
            result: {
              accountId: account.id,
              accountName,
              status: CHECKIN_RESULT_STATUS.FAILED,
              ...(methodId ? { methodId } : {}),
              ...(reasonCode ? { reasonCode } : {}),
              ...(messageKey ? { messageKey } : {}),
              ...(messageParams ? { messageParams } : {}),
              rawMessage: getErrorMessage(error),
              retryable: canAutomaticallyRetryCheckinResult(
                { status: CHECKIN_RESULT_STATUS.FAILED, reasonCode },
                methodId ?? undefined,
              ),
              timestamp: Date.now(),
            },
          }
        }
      }),
    )
  }
}

export const accountCheckinRunWorkflow = new AccountCheckinRunWorkflow()

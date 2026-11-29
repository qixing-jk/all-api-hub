import type { AccountStorageConfig, SiteAccount } from "~/types"

/**
 * Rejection raised by an account-write guard.
 *
 * Guards run inside the account storage transaction, so the mutation functions
 * must let this error escape instead of turning it into a silent failure: the
 * caller owns the user-facing reason, and the write was never applied.
 */
export class AccountWriteRejectedError extends Error {
  constructor(reason: string) {
    super(reason)
    this.name = "AccountWriteRejectedError"
  }
}

/**
 * Validates the config a mutation is about to commit.
 *
 * Receives the current transaction config and the candidate account separately.
 * Updates have not replaced the stored account; creations have not been appended.
 * Evaluate the candidate's effect on that snapshot and throw to abort the write.
 */
export type AccountWriteGuard = (
  config: AccountStorageConfig,
  nextAccount: SiteAccount,
) => void

import {
  AccountKeyResourceError,
  ACCOUNT_KEY_MUTATION_CERTAINTIES as Certainty,
  ACCOUNT_KEY_RESOURCE_FAILURE_CODES as Failure,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import { STORAGE_LOCKS } from "~/services/core/storageKeys"

const localRepairs = new Set<string>()

/** Use the same result for a busy account and a superseded foreground plan. */
export const provisioningUnavailable = () =>
  new AccountKeyResourceError(
    { code: Failure.Unavailable },
    Certainty.NotApplied,
  )

/**
 * Never queue a second operation behind a write with an unknown outcome.
 * The account storage lock is reserved for the short metadata transaction.
 */
export async function withProvisioningLock<T>(
  accountId: string,
  work: () => Promise<T>,
): Promise<T> {
  const locks = globalThis.navigator?.locks
  if (typeof locks?.request === "function") {
    return locks.request(
      `${STORAGE_LOCKS.ACCOUNT_KEY_PROVISIONING}:${accountId}`,
      { ifAvailable: true },
      async (lock) => {
        if (!lock) throw provisioningUnavailable()
        return work()
      },
    )
  }
  if (localRepairs.has(accountId)) throw provisioningUnavailable()
  localRepairs.add(accountId)
  try {
    return await work()
  } finally {
    localRepairs.delete(accountId)
  }
}

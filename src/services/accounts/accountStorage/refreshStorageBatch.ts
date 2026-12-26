import { STORAGE_LOCKS } from "~/services/core/storageKeys"
import { getPendingStorageWrite } from "~/services/core/storageWriteLock"
import { userPreferences } from "~/services/preferences/userPreferences"
import type { SiteAccount } from "~/types"
import { createLogger } from "~/utils/core/logger"

import {
  accountConfigStore,
  type AccountMutation,
  type LockedAccountConfigTransaction,
} from "./accountConfigStore"
import { accountQueries } from "./accountQueries"

const logger = createLogger("RefreshStorageBatch")

/** Only callers queued before the read starts can share its snapshot. */
function shareRead<T>(read: () => Promise<T>) {
  let scheduled: Promise<T> | undefined
  return () =>
    (scheduled ??= Promise.resolve().then(() => {
      scheduled = undefined
      return read()
    }))
}

/** Never join a write ahead of another local writer or an outstanding Web Lock. */
function groupWrites<T, R>(
  apply: (
    transaction: LockedAccountConfigTransaction,
    entries: T[],
  ) => Promise<R[]>,
) {
  const queueTail = () => getPendingStorageWrite(STORAGE_LOCKS.ACCOUNT_STORAGE)
  let pending:
    { entries: T[]; results: Promise<R[]>; ticket?: symbol } | undefined
  return async (entry: T) => {
    if (!pending?.ticket || pending.ticket !== queueTail()) {
      const entries: T[] = []
      const clearPending = () => {
        if (pending?.entries === entries) pending = undefined
      }
      const results = accountConfigStore.runExclusive((transaction) => {
        clearPending()
        return apply(transaction, entries)
      })
      pending = { entries, results, ticket: queueTail() }
      // A lock request can fail before entering the callback.
      void results.catch(clearPending)
    }
    const index = pending.entries.push(entry) - 1
    return (await pending.results)[index]!
  }
}

type Reservation = { id: string; accepts: (account: SiteAccount) => boolean }
type Update = { id: string; mutation: AccountMutation<SiteAccount | null> }

/** One instance per batch. Never reuse a snapshot across a network or lock wait. */
export function createRefreshStorageBatch() {
  return {
    readAccounts: shareRead(() => accountQueries.getAllAccountsOrThrow()),
    readPreferences: shareRead(async () => {
      try {
        return await userPreferences.getPreferencesStrict()
      } catch (error) {
        logger.warn(
          "Skipping balance history because preferences are unavailable",
          error,
        )
        return null
      }
    }),
    reserve: groupWrites<Reservation, number | null>(
      async (transaction, entries) => {
        const config = await transaction.read()
        const accounts = entries.map(({ id, accepts }) => {
          const account = config.accounts.find((item) => item.id === id)
          return account && accepts(account) ? account : null
        })
        const count = accounts.filter(Boolean).length
        if (!count) return accounts.map(() => null)
        const highest = await transaction.reserveFinancialGeneration(
          config,
          count,
        )
        let generation = highest - count
        const results = accounts.map((account) => {
          if (!account) return null
          account.balanceRefreshGeneration = ++generation
          return generation
        })
        await transaction.write(config)
        return results
      },
    ),
    commit: groupWrites<Update, SiteAccount | null>(
      async (transaction, entries) => {
        const config = await transaction.read()
        let changed = false
        const results = entries.map(({ id, mutation }) => {
          const index = config.accounts.findIndex((item) => item.id === id)
          const account = config.accounts[index]
          if (!account) return null
          try {
            const update = mutation(account)
            if (update.changed) {
              config.accounts[index] = update.nextAccount
              changed = true
            }
            return update.result
          } catch (error) {
            logger.error("Failed to apply account refresh", {
              accountId: id,
              error,
            })
            return null
          }
        })
        if (changed) await transaction.write(config)
        return results
      },
    ),
  }
}
export type RefreshStorageBatch = ReturnType<typeof createRefreshStorageBatch>

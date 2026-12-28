/**
 * Shared storage write lock helper.
 *
 * Why this exists:
 * - Browser extension contexts (popup/options/background) can concurrently perform
 *   read-modify-write cycles against `@plasmohq/storage`.
 * - The Web Locks API (navigator.locks) is the best-effort cross-context mutex,
 *   but is not always available (e.g. some test environments).
 * - When Web Locks are not available we still want deterministic ordering within
 *   a single JS context, so we also maintain an in-memory FIFO queue.
 *
 * IMPORTANT:
 * - The in-memory queue only coordinates within the current JS context.
 * - The Web Locks API coordinates across contexts for the same `lockName`.
 */

import { STORAGE_LOCKS } from "~/services/core/storageKeys"

type QueueTail = { done: Promise<void>; pending?: symbol }
const inMemoryQueues = new Map<string, QueueTail>()

/** Only the local queue tail can grow, and only until it requests the Web Lock. */
export function getPendingStorageWrite(lockName: string) {
  return inMemoryQueues.get(lockName)?.pending
}

/** The caller requires coordination that a context-local queue cannot provide. */
export class CrossContextStorageLockUnavailableError extends Error {
  constructor() {
    super("Cross-context storage lock unavailable")
    this.name = "CrossContextStorageLockUnavailableError"
  }
}

/**
 * Execute a unit of work under an exclusive lock.
 *
 * Use a stable lock name for related storage keys that must be updated together
 * (e.g. accounts + global tags).
 * Set requireCrossContext for work that must never use the context-local fallback.
 */
export async function withExtensionStorageWriteLock<T>(
  lockName: string,
  work: () => Promise<T>,
  options: { requireCrossContext?: boolean } = {},
): Promise<T> {
  const runWithInMemoryQueue = async (queuedWork: () => Promise<T>) => {
    const previous = inMemoryQueues.get(lockName)?.done ?? Promise.resolve()
    const run = previous.then(() => {
      tail.pending = undefined
      return queuedWork()
    })
    const tail: QueueTail = {
      pending: Symbol(),
      done: run.then(
        () => undefined,
        () => undefined,
      ),
    }
    inMemoryQueues.set(lockName, tail)
    return run
  }

  const maybeLocks = (
    globalThis as unknown as { navigator?: { locks?: unknown } }
  ).navigator?.locks

  if (
    maybeLocks &&
    typeof (maybeLocks as { request?: unknown }).request === "function"
  ) {
    type AsyncLockManager = {
      request<T>(
        name: string,
        options: LockOptions,
        callback: (lock: Lock | null) => Promise<T>,
      ): Promise<T>
    }
    const asyncLocks = maybeLocks as AsyncLockManager
    // Submit history mutations directly to the browser FIFO. A local queue
    // in front of it lets a later tab's deletion overtake an accepted save.
    if (lockName === STORAGE_LOCKS.API_VERIFICATION_HISTORY)
      return asyncLocks.request(lockName, { mode: "exclusive" }, () => work())
    return runWithInMemoryQueue(() =>
      asyncLocks.request(lockName, { mode: "exclusive" }, () => work()),
    )
  }

  if (options.requireCrossContext)
    throw new CrossContextStorageLockUnavailableError()
  return runWithInMemoryQueue(work)
}

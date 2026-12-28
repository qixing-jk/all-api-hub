import { useSyncExternalStore } from "react"

import {
  serializeVerificationHistoryTarget,
  type ApiVerificationHistorySummary,
  type ApiVerificationHistoryTarget,
} from "~/services/verification/verificationResultHistory"

// The model list unmounts a closed dialog. Keep only in-flight clears in this
// page so a replacement dialog can order its reads and writes after deletion.
const pending = new Map<string, Promise<boolean>>()
const recoveryReads = new Map<string, Set<Promise<void>>>()
const listeners = new Set<() => void>()

/** Notify mounted dialogs when a clear starts or settles. */
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** True means the deletion committed, even when the store was already empty. */
export function pendingCatalogClear(target: ApiVerificationHistoryTarget) {
  return pending.get(serializeVerificationHistoryTarget(target))
}

/** A later save or clear of this model owns the next write, even after remount. */
export function invalidateCatalogRecovery(
  target: ApiVerificationHistoryTarget,
) {
  recoveryReads.delete(serializeVerificationHistoryTarget(target))
}

/** A later batch supersedes a recovery only if it stored this model. */
export function trackCatalogBatch(
  summaries: ApiVerificationHistorySummary[],
  write: Promise<ApiVerificationHistorySummary[]>,
) {
  for (const { targetKey } of summaries) {
    const recovery = recoveryReads.get(targetKey)
    if (!recovery) continue
    const pendingWrite = write
      .then(
        (saved) => {
          if (
            recoveryReads.get(targetKey) === recovery &&
            saved.some((row) => row.targetKey === targetKey)
          ) {
            recoveryReads.delete(targetKey)
          }
        },
        // The batch caller reports the error. Keep the single result eligible.
        () => undefined,
      )
      .finally(() => recovery.delete(pendingWrite))
    recovery.add(pendingWrite)
  }
}

/** Register before waiting on the clear, including when it ultimately succeeds. */
export function beginCatalogRecovery(target: ApiVerificationHistoryTarget) {
  const key = serializeVerificationHistoryTarget(target)
  const batches = new Set<Promise<void>>()
  recoveryReads.set(key, batches)
  return {
    batches,
    finish: () => {
      if (recoveryReads.get(key) !== batches) return false
      recoveryReads.delete(key)
      return true
    },
  }
}

/** Observe only the operation belonging to this account and model. */
export function usePendingCatalogClear(
  target: ApiVerificationHistoryTarget | null,
) {
  return useSyncExternalStore(subscribe, () =>
    target ? pendingCatalogClear(target) : undefined,
  )
}

/** Keep the original rejection for the caller, and expose its outcome to readers. */
export async function trackCatalogClear(
  target: ApiVerificationHistoryTarget,
  operation: Promise<boolean>,
) {
  const key = serializeVerificationHistoryTarget(target)
  invalidateCatalogRecovery(target)
  const outcome = operation.then(
    () => true,
    () => false,
  )
  pending.set(key, outcome)
  for (const listener of listeners) listener()
  try {
    await operation
  } finally {
    if (pending.get(key) === outcome) {
      pending.delete(key)
      for (const listener of listeners) listener()
    }
  }
}

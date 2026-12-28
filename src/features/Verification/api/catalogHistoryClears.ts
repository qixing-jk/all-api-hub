import { useSyncExternalStore } from "react"

import {
  serializeVerificationHistoryTarget,
  type ApiVerificationHistoryTarget,
} from "~/services/verification/verificationResultHistory"

// The model list unmounts a closed dialog. Keep only in-flight operations in this
// page so a replacement dialog can order its reads and writes after deletion.
const pending = new Map<string, Promise<boolean>>()
const writes = new Map<string, Promise<void>>()
const listeners = new Set<() => void>()

/** Notify mounted dialogs when a clear or a recovery write starts or settles. */
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Each subscriber selects its own target before React schedules a render. */
function notify() {
  for (const listener of listeners) listener()
}

/** True means the deletion committed, even when the store was already empty. */
export function pendingCatalogClear(target: ApiVerificationHistoryTarget) {
  return pending.get(serializeVerificationHistoryTarget(target))
}

/**
 * Reserve the write order before a recovery awaits the failed deletion or a
 * read. Only writes overlapping recovery need this extra ordering. A later
 * caller never has to infer whether the previous write committed from a
 * rejection, which may also mean that post-commit cleanup failed.
 */
export function orderCatalogHistoryWrite<T>(
  key: string,
  write: () => Promise<T>,
  recovering = false,
) {
  const earlier = writes.get(key)
  // The probe may finish after its original clear has left the live registry.
  if (!earlier && !recovering) return write()

  const operation = Promise.resolve(earlier).then(write)
  const release = () => {
    if (writes.get(key) === settled) {
      writes.delete(key)
      notify()
    }
  }
  const settled = operation.then(release, release)
  writes.set(key, settled)
  notify()
  return operation
}

/** A reopened dialog should see a save already queued by the previous view. */
export function pendingCatalogWrite(target: ApiVerificationHistoryTarget) {
  return writes.get(serializeVerificationHistoryTarget(target))
}

/** Never enqueue a destructive retry behind a possibly slow recovery. */
export function usePendingCatalogWrite(
  target: ApiVerificationHistoryTarget | null,
) {
  return useSyncExternalStore(subscribe, () =>
    target ? pendingCatalogWrite(target) : undefined,
  )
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
  const outcome = operation.then(
    () => true,
    () => false,
  )
  pending.set(key, outcome)
  notify()
  try {
    await operation
  } finally {
    if (pending.get(key) === outcome) {
      pending.delete(key)
      notify()
    }
  }
}

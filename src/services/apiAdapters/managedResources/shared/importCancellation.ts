import {
  MANAGED_RESOURCE_FAILURE_CODES,
  ManagedResourceError,
  type ResourceOperationOptions,
} from "~/services/apiAdapters/contracts/managedResourceNative"
import { composeAbortSignals } from "~/services/apiTransport/abortableTask"

/** Keep this distinction through the native workspace's error mapping. */
export class ImportCancelledBeforeDispatch extends ManagedResourceError {}

/** Stop a stale import before its first write without aborting an in-flight response. */
export function throwIfImportCancelled(options?: ResourceOperationOptions) {
  if (options?.beforeDispatchSignal?.aborted) {
    throw new ImportCancelledBeforeDispatch({
      code: MANAGED_RESOURCE_FAILURE_CODES.ResourceChanged,
    })
  }
}

/** Stop queued transport work until the first write starts. Keep normal request cancellation active. */
export async function withImportDispatch<
  T extends {
    signal?: AbortSignal | null
    beforeDispatchSignal?: AbortSignal
  },
  R,
>(
  options: T | undefined,
  run: (options?: T & { onMutationDispatch?: () => void }) => Promise<R>,
): Promise<R> {
  const source = options?.beforeDispatchSignal
  if (!source) return run(options)
  const pending = new AbortController()
  const cancel = () => pending.abort()
  const detach = () => source.removeEventListener("abort", cancel)
  source.addEventListener("abort", cancel, { once: true })
  if (source.aborted) cancel()
  const signal = composeAbortSignals([
    pending.signal,
    options.signal ?? undefined,
  ])
  const check = () =>
    throwIfImportCancelled({ beforeDispatchSignal: pending.signal })
  try {
    check()
    const result = await run({
      ...options,
      signal: signal.signal,
      onMutationDispatch: detach,
    })
    check()
    return result
  } catch (error) {
    check()
    throw error
  } finally {
    detach()
    signal.dispose()
  }
}

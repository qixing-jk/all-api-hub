import {
  MANAGED_RESOURCE_FAILURE_CODES,
  ManagedResourceError,
  type ResourceOperationOptions,
} from "~/services/apiAdapters/contracts/managedResourceNative"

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

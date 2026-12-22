import type { AccountKeyProvisioningSession } from "~/services/apiAdapters/contracts/accountKeyResource"
import {
  NATIVE_RESOURCE_MUTATION_CERTAINTIES,
  RESOURCE_FAILURE_CODES,
  type NativeResourceMutationResult,
} from "~/services/apiAdapters/contracts/resourceNative"
import {
  isTimeoutError,
  runAbortableTask,
} from "~/services/apiTransport/abortableTask"
import { ACCOUNT_KEY_REPAIR_STEP_TIMEOUT_MS } from "~/types/accountKeyAutoProvisioning"

/** Bound a stuck operation without setting a deadline for a batch or an account. */
export function createRepairSteps(
  abortSignal: AbortSignal,
  beforeWrite?: () => Promise<void>,
) {
  let timedOut = false
  const runStep = async <T>(task: (signal?: AbortSignal) => Promise<T>) => {
    try {
      return await runAbortableTask(task, {
        signals: [abortSignal],
        timeoutMs: ACCOUNT_KEY_REPAIR_STEP_TIMEOUT_MS,
      })
    } catch (error) {
      if (isTimeoutError(error)) timedOut = true
      throw error
    }
  }
  // A remote write may have succeeded. Keep prior confirmed results and
  // let reconciliation handle uncertainty, including its normal read-back.
  const runWrite = async <
    T extends NativeResourceMutationResult<unknown, unknown>,
  >(
    task: (signal?: AbortSignal) => Promise<T>,
  ) => {
    // Only a timeout after dispatch can leave the remote state uncertain.
    await beforeWrite?.()
    try {
      return await runStep(task)
    } catch (error) {
      if (!isTimeoutError(error)) throw error
      return {
        certainty: NATIVE_RESOURCE_MUTATION_CERTAINTIES.PossiblyApplied,
        failure: { code: RESOURCE_FAILURE_CODES.MutationStateUncertain },
      } as const
    }
  }
  return {
    runStep,
    /** Apply the deadline to both initial inspection and any later read-back. */
    wrapProvisioning(
      provisioning: AccountKeyProvisioningSession,
    ): AccountKeyProvisioningSession {
      const rename = provisioning.rename?.bind(provisioning)
      return {
        inspect: () => runStep((signal) => provisioning.inspect({ signal })),
        provision: (key) =>
          runWrite((signal) => provisioning.provision(key, { signal })),
        ...(rename
          ? { rename: (ref) => runWrite((signal) => rename(ref, { signal })) }
          : {}),
      }
    },
    get timedOut() {
      return timedOut
    },
  }
}

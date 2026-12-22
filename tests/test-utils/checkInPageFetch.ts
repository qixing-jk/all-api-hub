import { onTestFinished, vi } from "vitest"

import { handlePerformTempWindowFetch } from "~/entrypoints/content/messageHandlers/handlers/tempWindowFetch"
import type { TempContextTaskLocalHooks } from "~/services/browsingContext/tempPage/contracts"
import {
  TEMP_CONTEXT_TASK_KINDS,
  type ProtectionBypassExecuteRequest,
} from "~/services/protectionBypass/contracts"
import type { TempWindowFetch } from "~/types/tempWindowFetch"
import { registerBackgroundProtectionBypassExecutor } from "~/utils/browser/tempWindowFetch"

/** Exercise the content handler against the test HTTP server without opening a real tab. */
export function installCheckInPageFetch(origin: string) {
  vi.stubGlobal("location", { origin })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const execute = vi
    .fn()
    .mockImplementation(
      async (
        { task }: ProtectionBypassExecuteRequest,
        hooks?: TempContextTaskLocalHooks,
      ) => {
        if (task.kind !== TEMP_CONTEXT_TASK_KINDS.ExplicitPageFetch)
          throw new Error("Expected an explicit page fetch")
        await hooks?.beforeFetchDispatch?.()
        const { originUrl, fetchUrl, fetchOptions, responseType } = task.params
        return new Promise<TempWindowFetch>((resolve) => {
          handlePerformTempWindowFetch(
            { expectedOrigin: originUrl, fetchUrl, fetchOptions, responseType },
            resolve,
          )
        })
      },
    )
  onTestFinished(registerBackgroundProtectionBypassExecutor({ execute }))
  return execute
}

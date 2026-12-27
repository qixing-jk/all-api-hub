import { assert, vi } from "vitest"

import { RuntimeActionIds } from "~/constants/runtimeActions"
import { tempWindowBackgroundRuntime } from "~/services/browsingContext/tempPage/runtime"
import { executeAuthorizedTempContextTask } from "~/services/browsingContext/tempPage/taskDispatch"
import {
  isTempContextTask,
  type TEMP_CONTEXT_TASK_KINDS,
} from "~/services/protectionBypass/contracts"
import {
  TEMP_WINDOW_REQUEST_SOURCES,
  type TempWindowFetchParams,
} from "~/types/tempWindowFetch"
import { isRecord } from "~/utils/core/object"

/** Clone options messages and run the actual background fetch, including every tab retry. */
export function installOptionsFetchHandoff(
  kind:
    | typeof TEMP_CONTEXT_TASK_KINDS.ApiFallbackFetch
    | typeof TEMP_CONTEXT_TASK_KINDS.ExplicitPageFetch,
  whileWaiting?: () => Promise<void>,
  onHandoff?: (
    params: Pick<TempWindowFetchParams, "requestId" | "repairRequirementKey">,
  ) => void,
) {
  const forwarded: string[] = []
  const send = browser.runtime.sendMessage.bind(browser.runtime)
  vi.spyOn(browser.runtime, "sendMessage").mockImplementation(
    async (...args) => {
      const message: unknown = args[0]
      if (
        !isRecord(message) ||
        message.action !== RuntimeActionIds.ProtectionBypassExecuteTask
      )
        return send(...args)
      const { task } = structuredClone(message)
      assert(isTempContextTask(task))
      assert(task.kind === kind)
      onHandoff?.(task.params)
      forwarded.push(new URL(task.params.fetchUrl).pathname)
      let result: unknown
      await executeAuthorizedTempContextTask(
        task,
        TEMP_WINDOW_REQUEST_SOURCES.Options,
        async () => {
          throw new Error("Acquisition is stubbed")
        },
        (response) => {
          result = response
        },
      )
      return structuredClone(result)
    },
  )
  const acquire = vi
    .spyOn(tempWindowBackgroundRuntime, "acquire")
    .mockImplementation(async () => {
      await whileWaiting?.()
      return { tabId: 42 } as Awaited<
        ReturnType<typeof tempWindowBackgroundRuntime.acquire>
      >
    })
  vi.spyOn(tempWindowBackgroundRuntime, "release").mockResolvedValue(undefined)
  const tab = vi.spyOn(browser.tabs, "sendMessage")
  return { forwarded, acquire, tab }
}

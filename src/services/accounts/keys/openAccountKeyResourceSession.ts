import { buildAccountKeyResourceOpenInput } from "~/services/accounts/keys/accountKeyResourceOpenInput"
import { createDisplayAccountApiContext } from "~/services/accounts/utils/apiServiceRequest"
import type { ResourceOperationOptions } from "~/services/apiAdapters/contracts/resourceNative"
import type { ProtectionBypassExecution } from "~/services/protectionBypass/contracts"
import type { DisplaySiteData } from "~/types"

/** Opens native key capabilities with the caller's execution policy, without listing resources. */
export async function openAccountKeyResourceSession(
  account: DisplaySiteData,
  protectionBypassExecution: ProtectionBypassExecution,
  options: ResourceOperationOptions,
) {
  const context = createDisplayAccountApiContext(
    account,
    protectionBypassExecution,
  )
  if (!context.accountKeyResources) return null
  return context.accountKeyResources.open(
    buildAccountKeyResourceOpenInput(account, context.request),
    options,
  )
}

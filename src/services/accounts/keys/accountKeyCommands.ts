import {
  ensureAccountKey,
  prepareDefaultAccountKeyCreation,
  type AccountKeyCreationOptions,
} from "~/services/accounts/keys/accountKeyCreation"
import type { AccountRuntimeKey } from "~/services/accounts/keys/accountRuntimeKeys"
import { getAccountKeyCommandExecution } from "~/services/accounts/keys/keyProductCapabilities"
import {
  resolveDisplayAccountRuntimeKeySecret,
  type DisplayAccountApiSnapshot,
  type ResolveAccountRuntimeKeySecretOptions,
} from "~/services/accounts/utils/apiServiceRequest"
import { REQUEST_SCHEDULING_PRIORITIES } from "~/services/apiTransport/requestScheduling"
import type { DisplaySiteData } from "~/types"

/**
 * Only call from explicit user actions. Inventory, background checks and
 * automatic provisioning retain their originating execution policy.
 */
export function resolveAccountKeyForUserCommand<T extends AccountRuntimeKey>(
  account: DisplayAccountApiSnapshot,
  key: T,
  options?: Omit<
    ResolveAccountRuntimeKeySecretOptions,
    "protectionBypassExecution"
  >,
) {
  const execution = getAccountKeyCommandExecution(account)
  if (!execution && !options)
    return resolveDisplayAccountRuntimeKeySecret(account, key)
  return resolveDisplayAccountRuntimeKeySecret(account, key, {
    ...options,
    protectionBypassExecution: execution,
  })
}

/** Delayed search uses automatic key-management policy. Only a click grants command intent. */
export function resolveAccountKeyForSearch(
  account: DisplayAccountApiSnapshot,
  key: AccountRuntimeKey,
  { manual, signal }: { manual: boolean; signal: AbortSignal },
) {
  const resolveKey = manual
    ? resolveAccountKeyForUserCommand
    : resolveDisplayAccountRuntimeKeySecret
  return resolveKey(account, key, {
    abortSignal: signal,
    shareInventoryRead: true,
    requestScheduling: {
      priority: manual
        ? REQUEST_SCHEDULING_PRIORITIES.Foreground
        : REQUEST_SCHEDULING_PRIORITIES.Background,
    },
  })
}

/** Keep quick-create and model-create sessions under the same user intent. */
export function prepareAccountKeyCreationForUserCommand(
  account: DisplaySiteData,
  options: Omit<AccountKeyCreationOptions, "protectionBypassExecution">,
) {
  return prepareDefaultAccountKeyCreation(account, {
    ...options,
    protectionBypassExecution: getAccountKeyCommandExecution(account),
  })
}

/** Channel and export commands may reuse existing resources before creating. */
export function ensureAccountKeyForUserCommand(
  account: DisplaySiteData,
  options?: Omit<AccountKeyCreationOptions, "protectionBypassExecution"> & {
    allowOneTimeSecret?: boolean
  },
) {
  const execution = getAccountKeyCommandExecution(account)
  if (!execution && !options) return ensureAccountKey(account)
  return ensureAccountKey(
    account,
    execution ? { ...options, protectionBypassExecution: execution } : options,
  )
}

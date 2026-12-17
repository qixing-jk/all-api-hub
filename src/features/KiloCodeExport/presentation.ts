import {
  SELECT_FETCH_STATUSES,
  type SelectFetchResult,
} from "~/components/ui/SelectFetchFeedback"
import {
  PROVIDER_MODEL_DISCOVERY_STATUSES,
  type ProviderModelDiscoveryInventory,
} from "~/features/CredentialExport/useProviderModelDiscovery"
import {
  getAccountRuntimeKeyExportId,
  isInferenceCapableAccountRuntimeKey,
  type AccountRuntimeKey,
} from "~/services/accounts/keys/accountRuntimeKeys"
import { KILO_CODE_PROVIDER_PROTOCOLS } from "~/services/integrations/kiloCode/kiloCodeExport"
import type { DisplaySiteData } from "~/types"

/** A readable management credential must never reach an inference client. */
export const canExportToKiloCode = (key: AccountRuntimeKey) =>
  key.capabilities.export !== false && isInferenceCapableAccountRuntimeKey(key)

export const KILO_CODE_INVENTORY_STATUSES = {
  Idle: "idle",
  Loading: "loading",
  Loaded: "loaded",
  Error: "error",
} as const

type TokenLoadStatus =
  (typeof KILO_CODE_INVENTORY_STATUSES)[keyof typeof KILO_CODE_INVENTORY_STATUSES]

export interface TokenInventoryState {
  status: TokenLoadStatus
  tokens: AccountRuntimeKey[]
  errorMessage?: string
}

export type DefaultTokenCreateContext = {
  siteId: string
  account: DisplaySiteData
}

/** A manual model is usable, but it did not come from the upstream request. */
export function getKiloModelFetchResult(
  inventory: ProviderModelDiscoveryInventory | null,
  modelId?: string,
): SelectFetchResult | null {
  if (inventory?.status === PROVIDER_MODEL_DISCOVERY_STATUSES.Error) {
    return { status: SELECT_FETCH_STATUSES.Error }
  }
  if (
    inventory?.status !== PROVIDER_MODEL_DISCOVERY_STATUSES.Loaded ||
    (modelId && !inventory.modelIds.length)
  ) {
    return null
  }
  return {
    status: SELECT_FETCH_STATUSES.Success,
    count: inventory.modelIds.length,
  }
}

export const KILO_CODE_PROTOCOL_OPTIONS = [
  {
    value: KILO_CODE_PROVIDER_PROTOCOLS.OpenAICompatible,
    label: "exportTools:kiloCode.protocols.openAICompatible",
  },
  {
    value: KILO_CODE_PROVIDER_PROTOCOLS.OpenAIResponses,
    label: "exportTools:kiloCode.protocols.openAIResponses",
  },
  {
    value: KILO_CODE_PROVIDER_PROTOCOLS.AnthropicMessages,
    label: "exportTools:kiloCode.protocols.anthropicMessages",
  },
] as const

/**
 * Build a safe, human-readable token label for selection UI (never reveals the key).
 */
export function getTokenLabel(
  token: AccountRuntimeKey,
  fallbackPrefix: string,
) {
  const trimmedName = (token.label ?? "").trim()
  if (trimmedName) return trimmedName
  return `${fallbackPrefix} #${getAccountRuntimeKeyExportId(token)}`
}

/**
 * Build a compact label for displaying a site in dense UI (prefers name, falls back to hostname).
 */
export function getSiteDisplayName(site: DisplaySiteData) {
  const trimmedName = (site.name ?? "").trim()
  if (trimmedName) return trimmedName
  try {
    return new URL(site.baseUrl).host
  } catch {
    return site.baseUrl.trim()
  }
}

/**
 * Unique key for state maps tracking (siteId, tokenId) combinations in this dialog.
 */
export function getTokenSelectionKey(siteId: string, tokenId: string) {
  return `${siteId}:${tokenId}`
}

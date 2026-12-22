import {
  hashProviderCatalogValue,
  normalizeProviderCatalogModelIds,
  prepareProviderCatalogExport,
} from "~/services/integrations/providerCatalogExport"

export const KILO_CODE_PROVIDER_PROTOCOLS = {
  OpenAICompatible: "openai-compatible",
  OpenAIResponses: "openai-responses",
  AnthropicMessages: "anthropic-messages",
} as const

export type KiloCodeProviderProtocol =
  (typeof KILO_CODE_PROVIDER_PROTOCOLS)[keyof typeof KILO_CODE_PROVIDER_PROTOCOLS]

export const KILO_CODE_PROVIDER_PROTOCOL_NPM = {
  [KILO_CODE_PROVIDER_PROTOCOLS.OpenAICompatible]: "@ai-sdk/openai-compatible",
  [KILO_CODE_PROVIDER_PROTOCOLS.OpenAIResponses]: "@ai-sdk/openai",
  [KILO_CODE_PROVIDER_PROTOCOLS.AnthropicMessages]: "@ai-sdk/anthropic",
} as const satisfies Record<KiloCodeProviderProtocol, string>

export type KiloCodeProviderNpm =
  (typeof KILO_CODE_PROVIDER_PROTOCOL_NPM)[KiloCodeProviderProtocol]

export interface KiloCodeRuntimeKeyExportInput {
  /** Used only for model discovery within the extension. */
  requestHeaders?: Record<string, string>
  accountId: string
  siteName: string
  baseUrl: string
  tokenId: number | string
  tokenName: string
  tokenKey: string
}

export interface KiloCodeLegacySelection extends KiloCodeRuntimeKeyExportInput {
  legacyModelId?: string
}

export interface KiloCodeV7ProviderSelection extends KiloCodeRuntimeKeyExportInput {
  selectionId: string
  providerName?: string
  protocol?: KiloCodeProviderProtocol
  discoveredModelIds: string[]
  manualModelId?: string
}

export interface KiloCodeDefaultModelSelection {
  selectionId: string
  modelId: string
}

export interface PreparedKiloCodeV7Provider {
  selectionId: string
  providerId: string
  providerName: string
  baseURL: string
  tokenKey: string
  protocol: KiloCodeProviderProtocol
  modelIds: string[]
}

export interface PreparedKiloCodeV7Catalog {
  providers: PreparedKiloCodeV7Provider[]
  providerCount: number
  modelCount: number
}

interface NormalizedKiloCodeV7Selection {
  tuple: KiloCodeV7ProviderSelection
  baseURL: string
  protocol: KiloCodeProviderProtocol
  modelIds: string[]
}

/** Convert a provider label to Kilo Code's settings-safe identifier format. */
function slugifyProviderName(value: string) {
  return (
    value
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "provider"
  )
}

/** Combine a readable label with a stable identity digest. */
function defaultKiloCodeV7ProviderId(selection: NormalizedKiloCodeV7Selection) {
  const { tuple, baseURL } = selection
  const identity = [
    tuple.accountId,
    baseURL,
    `${tuple.tokenId}`,
    tuple.tokenName.trim(),
  ].join("\u0000")
  const name = slugifyProviderName(
    `${tuple.siteName.trim()}-${tuple.tokenName.trim()}`,
  )
  return `${name}-${hashProviderCatalogValue(identity)}`
}

/** Trim, deduplicate, and sort discovered and manually entered model IDs. */
export const normalizeKiloCodeModelIds = normalizeProviderCatalogModelIds

/** Resolve a caller-provided provider name or the legacy site/token fallback. */
function getBaseProviderName(selection: KiloCodeV7ProviderSelection) {
  const preferredName = selection.providerName?.trim()
  if (preferredName) return preferredName

  const siteName = selection.siteName.trim() || selection.baseUrl.trim()
  const tokenLabel = selection.tokenName.trim() || `Token ${selection.tokenId}`
  return `${siteName} - ${tokenLabel}`
}

/** Extract a stable host label for duplicate-name disambiguation. */
function getDomainLabel(baseUrl: string) {
  try {
    return new URL(baseUrl).host
  } catch {
    return baseUrl.trim()
  }
}

/** Disambiguate duplicate provider display names by host and stable ordinal. */
export function buildUniqueKiloCodeProviderNames<
  TSelection extends KiloCodeRuntimeKeyExportInput,
>(selections: TSelection[], getBaseName: (selection: TSelection) => string) {
  const baseNames = selections.map((selection) => ({
    selection,
    baseName: getBaseName(selection),
    domain: getDomainLabel(selection.baseUrl),
  }))

  const byBaseName = new Map<string, typeof baseNames>()
  for (const item of baseNames) {
    const existing = byBaseName.get(item.baseName)
    if (existing) {
      existing.push(item)
    } else {
      byBaseName.set(item.baseName, [item])
    }
  }

  const withDomainNames = baseNames.map((item) => {
    const group = byBaseName.get(item.baseName) ?? []
    if (group.length <= 1) {
      return { ...item, name: item.baseName }
    }
    return { ...item, name: `${item.baseName} (${item.domain})` }
  })

  const byName = new Map<string, typeof withDomainNames>()
  for (const item of withDomainNames) {
    const existing = byName.get(item.name)
    if (existing) {
      existing.push(item)
    } else {
      byName.set(item.name, [item])
    }
  }

  const stableSortKey = (selection: TSelection) => {
    return [
      selection.siteName.trim(),
      selection.baseUrl.trim(),
      selection.tokenName.trim(),
      `${selection.tokenId}`,
      selection.accountId,
    ].join("\u0000")
  }

  const reserved = new Set([...byBaseName.keys(), ...byName.keys()])
  for (const group of byName.values()) {
    if (group.length <= 1) continue
    group.sort((left, right) =>
      stableSortKey(left.selection).localeCompare(
        stableSortKey(right.selection),
      ),
    )
    let ordinal = 1
    for (const item of group) {
      while (reserved.has(`${item.name} #${ordinal}`)) ordinal++
      item.name = `${item.name} #${ordinal++}`
      reserved.add(item.name)
    }
  }
  return withDomainNames.map(({ selection, name }) => ({ selection, name }))
}

/** Resolve the same names for model discovery rows before the catalog is complete. */
export function getKiloCodeV7ProviderNames(
  selections: KiloCodeV7ProviderSelection[],
) {
  return buildUniqueKiloCodeProviderNames(selections, getBaseProviderName)
}

/** Validate and normalize one V7 provider selection. */
function normalizeSelection(
  selection: KiloCodeV7ProviderSelection,
): NormalizedKiloCodeV7Selection {
  const preparedProvider = prepareProviderCatalogExport([
    {
      selectionId: selection.selectionId,
      name: getBaseProviderName(selection),
      baseUrl: selection.baseUrl,
      apiKey: selection.tokenKey,
      discoveredModelIds: selection.discoveredModelIds,
      manualModelId: selection.manualModelId,
    },
  ]).providers[0]!
  const modelIds = preparedProvider.modelIds
  if (!modelIds.length) {
    throw new Error("Select at least one model for each provider")
  }

  const baseURL = preparedProvider.baseUrl
  let parsedUrl: URL
  try {
    parsedUrl = new URL(baseURL)
  } catch {
    throw new Error("Base URL must be a valid HTTP or HTTPS URL")
  }
  if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
    throw new Error("Base URL must be a valid HTTP or HTTPS URL")
  }

  const protocol =
    selection.protocol ?? KILO_CODE_PROVIDER_PROTOCOLS.OpenAICompatible
  if (!Object.hasOwn(KILO_CODE_PROVIDER_PROTOCOL_NPM, protocol)) {
    throw new Error("Kilo Code provider protocol is unsupported")
  }

  return { tuple: selection, baseURL, protocol, modelIds }
}

/** Prepare normalized provider facts shared by Kilo Code V7 UI and export. */
export function prepareKiloCodeV7Catalog(
  selections: KiloCodeV7ProviderSelection[],
): PreparedKiloCodeV7Catalog {
  const selectionIds = selections.map((selection) => selection.selectionId)
  if (new Set(selectionIds).size !== selectionIds.length) {
    throw new Error("Kilo Code selection IDs must be unique")
  }

  const normalizedSelections = selections.map(normalizeSelection)
  const providerIds = normalizedSelections.map(defaultKiloCodeV7ProviderId)
  if (new Set(providerIds).size !== providerIds.length) {
    throw new Error("Kilo Code provider IDs must be unique")
  }
  if (providerIds.some((id) => !/^[a-z0-9][a-z0-9-]*$/.test(id))) {
    throw new Error("Kilo Code provider IDs must be settings-safe")
  }

  const providerNames = getKiloCodeV7ProviderNames(selections)
  const providers: PreparedKiloCodeV7Provider[] = normalizedSelections.flatMap(
    (normalized, index) => {
      const providerId = providerIds[index]
      const providerName = providerNames[index]?.name
      if (providerId === undefined || providerName === undefined) return []
      return [
        {
          selectionId: normalized.tuple.selectionId,
          providerId,
          providerName,
          baseURL: normalized.baseURL,
          tokenKey: normalized.tuple.tokenKey,
          protocol: normalized.protocol,
          modelIds: normalized.modelIds,
        },
      ]
    },
  )

  return {
    providers,
    providerCount: providers.length,
    modelCount: providers.reduce(
      (count, provider) => count + provider.modelIds.length,
      0,
    ),
  }
}

import { MAGPIE_ENDPOINT_FIELDS, MAGPIE_PROTOCOLS } from "~/constants/magpie"
import {
  toProtocolRoot,
  toVersionedProtocolMount,
} from "~/services/aiApi/protocolAddress"
import type {
  ManagedResourceRef,
  ResourceDisplayFacts,
} from "~/services/apiAdapters/contracts/managedResourceNative"
import type { MagpieProvider } from "~/services/apiService/magpie/providers"

const visibleModelIds = (provider: MagpieProvider) =>
  provider.chosen?.length
    ? provider.chosen
    : (provider.models?.filter((model) => model.on).map((model) => model.id) ??
      [])

/** Inventory and table searches share the same public provider values. */
export const magpieSearchValues = (provider: MagpieProvider): string[] => [
  provider.id,
  provider.name,
  ...MAGPIE_ENDPOINT_FIELDS.map((field) => provider[field] ?? ""),
  ...visibleModelIds(provider),
  provider.off ? "disabled" : "enabled",
  typeof provider.proxy === "string" ? provider.proxy : "",
]

/** Include both forms of the Gemini mount during discovery and fresh reads. */
export function magpieCleanupBaseUrls(provider: MagpieProvider) {
  const urls = MAGPIE_ENDPOINT_FIELDS.map(
    (field) => provider[field] ?? "",
  ).filter(Boolean)
  if (provider.gemini) {
    const root = toProtocolRoot(MAGPIE_PROTOCOLS.gemini, provider.gemini)
    const mount = toVersionedProtocolMount(
      MAGPIE_PROTOCOLS.gemini,
      provider.gemini,
    )
    if (root && mount) urls.push(root, mount)
  }
  return [...new Set(urls)]
}

/** Project native metadata without exposing secrets, headers or subscription identities. */
export function magpieDisplayFacts(
  provider: MagpieProvider,
  ref: ManagedResourceRef,
): ResourceDisplayFacts {
  const baseUrls = MAGPIE_ENDPOINT_FIELDS.map(
    (key) => provider[key] ?? "",
  ).filter(Boolean)
  const status = provider.off ? "disabled" : "enabled"
  return {
    ref,
    displayName: provider.name,
    status,
    searchValues: magpieSearchValues(provider),
    keyCleanupBaseUrls: magpieCleanupBaseUrls(provider),
    fields: [
      { fieldId: "name", kind: "text", value: provider.name },
      { fieldId: "baseURL", kind: "text", value: baseUrls[0] ?? "" },
      { fieldId: "status", kind: "text", value: status },
      ...MAGPIE_ENDPOINT_FIELDS.map((fieldId) => ({
        fieldId,
        kind: "text" as const,
        value: provider[fieldId] ?? "",
      })),
      {
        fieldId: "supportedModels",
        kind: "list",
        value: visibleModelIds(provider),
      },
      {
        fieldId: "key",
        kind: "secret",
        state: provider.key.set ? "available" : "unavailable",
      },
      {
        fieldId: "proxy",
        kind: "text",
        value: typeof provider.proxy === "string" ? provider.proxy : "",
      },
    ],
    actions: {
      canUpdate: !provider.account,
      canDelete: !provider.account,
      ...(!provider.account
        ? {
            channel: {
              channelType:
                MAGPIE_ENDPOINT_FIELDS.find((field) => provider[field]) ??
                "chat",
              canSyncModels: !provider.off && Boolean(provider.chosen?.length),
              canOpenModelSync: Boolean(provider.chosen?.length),
              canConfigureModelFilters: Boolean(provider.chosen?.length),
            },
          }
        : {}),
    },
  }
}

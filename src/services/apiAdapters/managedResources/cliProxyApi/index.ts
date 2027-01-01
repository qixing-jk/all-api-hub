import { SITE_TYPES } from "~/constants/siteType"
import { MANAGED_RESOURCE_KINDS } from "~/services/accountSiteDefinitions/contracts"
import { ManagedResourceError } from "~/services/apiAdapters/contracts/managedResourceNative"
import { toFacts } from "~/services/apiAdapters/managedResources/cliProxyApi/displayFacts"
import {
  editor,
  importProjection,
  validate,
  type Command,
} from "~/services/apiAdapters/managedResources/cliProxyApi/editorProjection"
import {
  createCliProxyApiResource,
  mutate,
  removeCliProxyApiResource,
} from "~/services/apiAdapters/managedResources/cliProxyApi/nativeMutation"
import {
  cliProxyApiFailure,
  cliProxyApiHasNoCredentials,
  cliProxyApiKeys,
  cliProxyApiScope,
  decodeId,
  invalid,
  readCliProxyApiResource,
} from "~/services/apiAdapters/managedResources/cliProxyApi/nativeRuntime"
import { defineNativeResourceKind } from "~/services/apiAdapters/managedResources/factory"
import {
  listAllCliProxyApiProviders,
  type CliProxyApiResource,
} from "~/services/apiService/cliProxyApi"
import { getManagedSiteRuntimeConfigForType } from "~/services/managedSites/configuration/runtimeConfig"
import type { ManagedSiteMutationResult } from "~/services/managedSites/mutations/contracts"
import { hasUsableManagedSiteChannelKey } from "~/services/managedSites/utils/channelKeys"

export const cliProxyApiManagedResourceRegistration = defineNativeResourceKind({
  updateChangesIdentity: true,
  cleanupSuccessRequiresReadback: true,
  siteType: SITE_TYPES.CLI_PROXY_API,
  kind: MANAGED_RESOURCE_KINDS.Channel,
  createSeedBindings: [
    {
      kind: "managed-channel-import",
      supportsMultipleCredentials: (seed) =>
        seed.channelType === "openai-compatibility",
      project: importProjection,
      validate,
      sourceFieldIds: {
        name: "name",
        type: "channelType",
        baseURL: "baseUrl",
        key: "credential",
        credentials: "credential",
        supportedModels: "models",
      },
    },
  ],
  openConfig: async () => {
    const runtime = await getManagedSiteRuntimeConfigForType(
      SITE_TYPES.CLI_PROXY_API,
    )
    if (!runtime)
      throw new ManagedResourceError({ code: "configuration_required" })
    return runtime.config
  },
  scopeKey: cliProxyApiScope,
  encodeLocator: (id: string) => id,
  decodeLocator: decodeId,
  locatorFromListItem: (resource: CliProxyApiResource) => resource.id,
  locatorFromDetail: (resource: CliProxyApiResource) => resource.id,
  get: async (config, id, options) => {
    const { resource, list } = await readCliProxyApiResource(
      config,
      id,
      options,
    )
    if (
      options?.linkedKeyCleanupBaseUrl === undefined ||
      resource.kind !== "openai-compatibility"
    )
      return resource
    const aliases = list.filter((item) => item.id === resource.id)
    if (!aliases.length || !aliases.every(cliProxyApiHasNoCredentials))
      return resource
    // Empty aliases share the opaque locator. Preserve every literal slot so
    // bounded readback can verify the complete group after a failed write.
    return {
      ...resource,
      value: {
        ...resource.value,
        "api-key-entries": aliases.flatMap(
          (item) => item.value["api-key-entries"] ?? [],
        ),
      },
    }
  },
  list: async (config, query, options) => {
    const allItems = await listAllCliProxyApiProviders(config, options)
    const keyedCompatibilityIds = new Set(
      allItems
        .filter(
          (item) =>
            item.kind === "openai-compatibility" &&
            (item.value["api-key-entries"] ?? []).some((entry) =>
              hasUsableManagedSiteChannelKey(entry["api-key"]),
            ),
        )
        .map((item) => item.id),
    )
    const items = allItems.filter((item) => {
      if (
        options?.linkedKeyCleanupBaseUrl !== undefined &&
        cliProxyApiHasNoCredentials(item) &&
        (item.kind !== "openai-compatibility" ||
          keyedCompatibilityIds.has(item.id))
      )
        return false
      return (
        !query?.search ||
        `${item.value.name ?? ""} ${item.value["base-url"] ?? ""} ${item.kind}`
          .toLowerCase()
          .includes(query.search.toLowerCase())
      )
    })
    return { items, total: items.length }
  },
  toListFacts: toFacts,
  toDetailFacts: toFacts,
  createEditor: async () => editor(),
  editEditor: (_config, detail) => editor(detail),
  keyCleanup: async (config, detail) => {
    const keys = cliProxyApiKeys(detail)
    return {
      baseUrls: [detail.value["base-url"] ?? ""],
      keys,
      // Keep literal slots for removal indices and retained-entry readback.
      confirmedEmpty: cliProxyApiHasNoCredentials(detail),
      matchSourceKeyFormats: true,
      allowEmptyKeys: true,
      removeWholeChannel: detail.kind !== "openai-compatibility",
      remove: async (indices, options) => {
        if (detail.kind !== "openai-compatibility" || !indices.length)
          throw invalid()
        return removeCliProxyApiResource(config, detail.id, options, {
          original: detail.value,
          indices,
        })
      },
    }
  },
  create: createCliProxyApiResource,
  update: async (config, detail, command: Command, options) =>
    mutate(config, "update", command, detail, options) as Promise<
      ManagedSiteMutationResult<CliProxyApiResource>
    >,
  delete: removeCliProxyApiResource,

  mapFailure: cliProxyApiFailure,
})

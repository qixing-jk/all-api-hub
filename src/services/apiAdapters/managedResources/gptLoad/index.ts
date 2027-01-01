import { GPT_LOAD_MANAGED_RESOURCE_FIELD_IDS as fields } from "~/constants/gptLoad"
import { SITE_TYPES } from "~/constants/siteType"
import { MANAGED_RESOURCE_KINDS } from "~/services/accountSiteDefinitions/contracts"
import {
  MANAGED_RESOURCE_CREATE_SEED_KINDS,
  MANAGED_RESOURCE_FAILURE_CODES,
  ManagedResourceError,
  type ManagedResourceKeyCleanup,
  type ResourceListQuery,
  type ResourceOperationOptions,
} from "~/services/apiAdapters/contracts/managedResourceNative"
import { defineNativeResourceKind } from "~/services/apiAdapters/managedResources/factory"
import { toFacts } from "~/services/apiAdapters/managedResources/gptLoad/displayFacts"
import {
  createEditor,
  createImportProjection,
  editEditor,
  validateCreateValues,
} from "~/services/apiAdapters/managedResources/gptLoad/editorProjection"
import {
  type CredentialRecord,
  type GptLoadGroupDetail,
  type GptLoadGroupEditorCommand,
  type GptLoadNativeResourceOperations,
} from "~/services/apiAdapters/managedResources/gptLoad/nativeContracts"
import { openGptLoadNativeResourceOperations } from "~/services/apiAdapters/managedResources/gptLoad/nativeOperations"
import { mapFailure } from "~/services/apiAdapters/managedResources/gptLoad/nativeRuntime"

/** The modern inventory resolves driver defaults omitted from editable settings. */
async function readCleanupGroup(
  operations: GptLoadNativeResourceOperations,
  id: number,
  options?: ResourceOperationOptions,
) {
  try {
    const { items } = await operations.list(undefined, options)
    return items.find((item) => item.group.id === id)?.group
  } catch (error) {
    // A missing inventory route says nothing about this particular group.
    if (mapFailure(error).code !== MANAGED_RESOURCE_FAILURE_CODES.NotFound)
      throw error
    throw new ManagedResourceError({
      code: MANAGED_RESOURCE_FAILURE_CODES.Unavailable,
    })
  }
}

/** Classic inventory can confirm membership without resolving a driver default. */
async function readCleanupBaseUrls(
  operations: GptLoadNativeResourceOperations,
  group: GptLoadGroupDetail["group"],
  options?: ResourceOperationOptions,
) {
  if (group.baseUrl) return [group.baseUrl]
  const listed = await readCleanupGroup(operations, group.id, options)
  if (!listed) return []
  return listed.baseUrl ? [listed.baseUrl] : null
}

/** A 404 from settings, models or credentials alone cannot complete a task. */
async function getGroupDetail(
  operations: GptLoadNativeResourceOperations,
  id: number,
  options?: ResourceOperationOptions,
) {
  try {
    return await operations.get(id, options)
  } catch (error) {
    if (
      !options?.linkedKeyCleanup ||
      mapFailure(error).code !== MANAGED_RESOURCE_FAILURE_CODES.NotFound
    )
      throw error
    const group = await readCleanupGroup(operations, id, options)
    if (!group) throw error
    throw new ManagedResourceError({
      code: MANAGED_RESOURCE_FAILURE_CODES.Unavailable,
    })
  }
}

/**
 * Reveals are separate requests. Recheck the pool and address before deciding
 * whether the entire group can be deleted. Retry one changing snapshot only.
 */
async function openKeyCleanup(
  operations: GptLoadNativeResourceOperations,
  detail: GptLoadGroupDetail,
  options?: ResourceOperationOptions,
): Promise<ManagedResourceKeyCleanup> {
  const { id } = detail.group
  let snapshot = detail
  for (let attempt = 0; attempt < 2; attempt++) {
    let records: CredentialRecord[] | undefined
    try {
      records = await operations.loadSecret(id, options, snapshot.credentials)
    } catch (error) {
      // A vanished credential does not establish that the group is gone.
      if (mapFailure(error).code !== MANAGED_RESOURCE_FAILURE_CODES.NotFound)
        throw error
    }
    const latest = await getGroupDetail(operations, id, options)
    if (
      records &&
      latest.credentials.length === snapshot.credentials.length &&
      latest.credentials.every((row, index) => {
        const previous = snapshot.credentials[index]
        return (
          previous?.credential_id === row.credential_id &&
          previous.secret_version === row.secret_version &&
          previous.mask === row.mask
        )
      })
    ) {
      const pool = records
      return {
        baseUrls: await readCleanupBaseUrls(operations, latest.group, options),
        keys: pool.map((record) => record.key),
        confirmedEmpty: pool.length === 0,
        removeWholeChannel: pool.length <= 1,
        remove: (indices, writeOptions) =>
          operations.removeCredentials(
            id,
            pool
              .filter((_, index) => indices.includes(index))
              .map((record) => Number(record.id)),
            writeOptions,
          ),
      }
    }
    snapshot = latest
  }
  throw new ManagedResourceError({
    code: MANAGED_RESOURCE_FAILURE_CODES.ResourceChanged,
  })
}

const definition = {
  siteType: SITE_TYPES.GPT_LOAD,
  kind: MANAGED_RESOURCE_KINDS.Channel,
  createSeedBindings: [
    {
      kind: MANAGED_RESOURCE_CREATE_SEED_KINDS.ManagedChannelImport,
      supportsMultipleCredentials: () => true,
      project: createImportProjection,
      validate: validateCreateValues,
      sourceFieldIds: {
        [fields.Name]: "name",
        [fields.Provider]: "channelType",
        [fields.BaseUrl]: "baseUrl",
        [fields.Key]: "credential",
        [fields.Models]: "models",
      } as const,
    },
  ],
  capabilities: {
    canSearch: true,
    canCreate: true,
    canUpdate: true,
    canDelete: true,
  },
  openConfig: openGptLoadNativeResourceOperations,
  scopeKey: (operations: GptLoadNativeResourceOperations) =>
    operations.scopeKey,
  encodeLocator: (locator: number) => String(locator),
  decodeLocator: (resourceId: string) => {
    const parsed = Number(resourceId)
    if (!Number.isSafeInteger(parsed) || parsed <= 0) {
      throw new ManagedResourceError({
        code: MANAGED_RESOURCE_FAILURE_CODES.ValidationFailed,
      })
    }
    return parsed
  },
  locatorFromListItem: (item: GptLoadGroupDetail) => item.group.id,
  locatorFromDetail: (detail: GptLoadGroupDetail) => detail.group.id,
  list: async (
    operations: GptLoadNativeResourceOperations,
    query?: ResourceListQuery,
    options?: ResourceOperationOptions,
  ) => await operations.list(query, options),
  get: getGroupDetail,
  toListFacts: toFacts,
  toDetailFacts: toFacts,
  toMutationFacts: toFacts,
  createEditor: (
    operations: GptLoadNativeResourceOperations,
    options?: ResourceOperationOptions,
  ) => createEditor(operations, options),
  editEditor: (
    operations: GptLoadNativeResourceOperations,
    detail: GptLoadGroupDetail,
    options?: ResourceOperationOptions,
  ) => editEditor(operations, detail, options),
  create: async (
    operations: GptLoadNativeResourceOperations,
    command: GptLoadGroupEditorCommand,
    options?: ResourceOperationOptions,
  ) => await operations.create(command, options),
  update: async (
    operations: GptLoadNativeResourceOperations,
    detail: GptLoadGroupDetail,
    command: GptLoadGroupEditorCommand,
    options?: ResourceOperationOptions,
  ) => await operations.update(detail, command, options),
  delete: async (
    operations: GptLoadNativeResourceOperations,
    locator: number,
    options?: ResourceOperationOptions,
  ) => await operations.delete(locator, options),
  cleanupKeyComparison: "source" as const,
  cleanupTimeout: "per-request" as const,
  keyCleanup: openKeyCleanup,
  mapFailure,
}

export const gptLoadManagedResourceRegistration =
  defineNativeResourceKind(definition)

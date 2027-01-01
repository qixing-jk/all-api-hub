import { MANAGED_RESOURCE_KINDS } from "~/services/accountSiteDefinitions/contracts"
import { isMaskedApiTokenKey } from "~/services/accountTokens/apiTokenKey"
import {
  ManagedResourceError,
  type ResourceOperationOptions,
} from "~/services/apiAdapters/contracts/managedResourceNative"
import { type Command } from "~/services/apiAdapters/managedResources/cliProxyApi/editorProjection"
import {
  assertCliProxyApiCleanupAbsenceReadable,
  cliProxyApiFailure,
  cliProxyApiHasNoCredentials,
  cliProxyApiKeys,
  cliProxyApiScope,
  invalid,
  readCliProxyApiResource,
} from "~/services/apiAdapters/managedResources/cliProxyApi/nativeRuntime"
import {
  CliProxyApiError,
  cliProxyApiResource,
  listCliProxyApiProviders,
  requestCliProxyApi,
  type CliProxyApiProvider,
  type CliProxyApiResource,
} from "~/services/apiService/cliProxyApi"
import { withExtensionStorageWriteLock } from "~/services/core/storageWriteLock"
import type { ManagedSiteMutationResult } from "~/services/managedSites/mutations/contracts"
import type { CliProxyApiConfig } from "~/types/cliProxyApiConfig"

/** Compare persisted editable values while accepting omitted empty/default fields. */
function normalizedConfiguration(value: unknown): unknown {
  if (value === undefined || value === null || value === "") return undefined
  if (Array.isArray(value))
    return value.length ? value.map(normalizedConfiguration) : undefined
  if (typeof value === "object") {
    const entries = Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .flatMap(([key, value]) => {
        const normalized = normalizedConfiguration(value)
        return normalized === undefined ? [] : [[key, normalized]]
      })
    return entries.length ? Object.fromEntries(entries) : undefined
  }
  return value
}

/** Confirm the server persisted the requested editable configuration. */
function confirmsEditableConfiguration(
  expected: CliProxyApiProvider,
  actual: CliProxyApiProvider,
) {
  return [
    "name",
    "base-url",
    "api-key",
    "api-key-entries",
    "models",
    "prefix",
    "headers",
    "proxy-url",
    "excluded-models",
    "disabled",
  ].every((key) => {
    if (key === "disabled")
      return Boolean(expected[key]) === Boolean(actual[key])
    const normalize = (provider: CliProxyApiProvider) =>
      normalizedConfiguration(
        key === "models"
          ? provider.models?.map((model) => ({
              ...model,
              alias: model.alias || model.name,
            }))
          : provider[key],
      )
    return (
      JSON.stringify(normalize(expected)) === JSON.stringify(normalize(actual))
    )
  })
}

/** A linked target remains present when its secret is masked in readback. */
function retainsLinkedCredential(
  original: CliProxyApiResource & { kind: "openai-compatibility" },
  current: CliProxyApiResource,
) {
  const expected = (original.value["api-key-entries"] ?? []).map(
    (entry) => entry["api-key"],
  )
  const actual = (current.value["api-key-entries"] ?? []).map(
    (entry) => entry["api-key"],
  )
  return (
    expected.some((key) => key.trim()) &&
    (expected.some((key) => key.trim() && actual.includes(key)) ||
      actual.some((key) => isMaskedApiTokenKey(key)))
  )
}

/** Serialize this extension's collection writes; upstream has no compare-and-swap API. */
async function mutateUnlocked(
  config: CliProxyApiConfig,
  operation: "create" | "update" | "delete",
  command: Command | undefined,
  original: CliProxyApiResource | undefined,
  options?: ResourceOperationOptions,
  inventory?: CliProxyApiResource[],
): Promise<ManagedSiteMutationResult<CliProxyApiResource | undefined>> {
  let dispatched = false
  let writeAcknowledged = false
  try {
    if (
      original &&
      command?.expected !== undefined &&
      JSON.stringify(original.value) !== command.expected
    )
      throw new ManagedResourceError({ code: "resource_changed" })
    const kind = command?.kind ?? original!.kind
    const list =
      inventory ?? (await listCliProxyApiProviders(config, kind, options))
    const matches = original
      ? list.filter(
          (item) =>
            item.id === original.id &&
            (options?.linkedKeyCleanupBaseUrl === undefined ||
              original.kind !== "openai-compatibility" ||
              JSON.stringify(item.value) === JSON.stringify(original.value) ||
              retainsLinkedCredential(
                original as Extract<
                  CliProxyApiResource,
                  { kind: "openai-compatibility" }
                >,
                item,
              )),
        )
      : []
    const [matched] = matches
    if (
      original &&
      (matches.length !== 1 ||
        !matched ||
        JSON.stringify(matched.value) !== JSON.stringify(original.value))
    )
      throw new ManagedResourceError({ code: "resource_changed" })
    const next = command
      ? await cliProxyApiResource(kind, command.value)
      : undefined
    if (
      next &&
      list.some((item) => item.id === next.id && item.id !== original?.id)
    )
      throw invalid()
    const index = matched ? list.indexOf(matched) : -1
    if (
      original?.kind === "openai-compatibility" &&
      options?.linkedKeyCleanupProof
    ) {
      // The write is indexed by row, but its opaque locator covers every alias.
      const siblings = list.filter(
        (item) => item.id === original.id && item !== matched,
      )
      const retained = next ? cliProxyApiKeys(next) : []
      const unmatched = [...retained]
      const removed = cliProxyApiKeys(original).filter((key) => {
        const index = unmatched.indexOf(key)
        if (index < 0) return true
        unmatched.splice(index, 1)
        return false
      })
      await options.linkedKeyCleanupProof.retainSlots(
        [...siblings.flatMap(cliProxyApiKeys), ...retained],
        removed,
      )
    }
    options?.signal?.throwIfAborted()
    dispatched = true
    if (operation === "delete") {
      await requestCliProxyApi(
        config,
        `${kind}?index=${index}`,
        "DELETE",
        undefined,
        options,
      )
    } else if (
      operation === "create" ||
      (["gemini-api-key", "interactions-api-key"].includes(kind) &&
        JSON.stringify(original?.value.models) !==
          JSON.stringify(next?.value.models))
    ) {
      // https://github.com/router-for-me/CLIProxyAPI/blob/7fac6b15/internal/api/handlers/management/config_lists.go
      // No POST exists; Gemini PATCH omits models entirely. PUT is required here.
      const values = list.map((item) => item.value)
      if (operation === "create") values.push(next!.value)
      else values[index] = next!.value
      await requestCliProxyApi(config, kind, "PUT", values, options)
    } else {
      await requestCliProxyApi(
        config,
        kind,
        "PATCH",
        { index, value: next!.value },
        options,
      )
    }
    writeAcknowledged = true
    const refreshed = await listCliProxyApiProviders(config, kind, options)
    const result = next ? refreshed.filter((item) => item.id === next.id) : []
    const originalStillPresent = original
      ? refreshed.some(
          (item) =>
            item.id === original.id &&
            (options?.linkedKeyCleanupBaseUrl === undefined ||
              original.kind !== "openai-compatibility" ||
              JSON.stringify(item.value) === JSON.stringify(original.value) ||
              retainsLinkedCredential(
                original as Extract<
                  CliProxyApiResource,
                  { kind: "openai-compatibility" }
                >,
                item,
              )),
        )
      : false
    const ambiguousEmptyReadback =
      next &&
      options?.linkedKeyCleanupBaseUrl !== undefined &&
      result.length > 0 &&
      result.every(cliProxyApiHasNoCredentials)
    if (
      next
        ? result.length === 0 ||
          (result.length !== 1 && !ambiguousEmptyReadback)
        : originalStillPresent
    )
      throw new CliProxyApiError()
    if (operation === "delete")
      assertCliProxyApiCleanupAbsenceReadable(kind, refreshed, options)
    const confirmedMatch =
      result.find((item) =>
        confirmsEditableConfiguration(next!.value, item.value),
      ) ?? result[0]
    if (
      next &&
      (!confirmedMatch ||
        !confirmsEditableConfiguration(next.value, confirmedMatch.value))
    )
      throw new CliProxyApiError()
    return {
      outcome: "succeeded",
      data: result[0],
      confirmedEffects: [
        {
          kind:
            operation === "create"
              ? "resource-created"
              : operation === "delete"
                ? "resource-deleted"
                : "resource-updated",
          resourceKind: MANAGED_RESOURCE_KINDS.Channel,
          resourceId: next?.id ?? original!.id,
        },
      ],
    }
  } catch (error) {
    // A successful write followed by a failed readback cannot establish that
    // the write was rejected. Keep the post-write proof for a later retry.
    const readbackFailed =
      writeAcknowledged && error instanceof CliProxyApiError
    return {
      outcome:
        dispatched &&
        (readbackFailed ||
          !(error instanceof CliProxyApiError) ||
          error.status === undefined ||
          error.status >= 500)
          ? "uncertain"
          : "rejected",
      diagnostic: {
        code: cliProxyApiFailure(error).code,
        message: cliProxyApiFailure(error).code,
      },
    }
  }
}

/** Coordinate read/modify/write across the extension's management callers. */
export function mutate(...args: Parameters<typeof mutateUnlocked>) {
  return withExtensionStorageWriteLock(
    `cliproxy:${cliProxyApiScope(args[0])}`,
    () => mutateUnlocked(...args),
  )
}

/** Reuse the native create lock and persistence readback for migrations. */
export const createCliProxyApiResource = async (
  config: CliProxyApiConfig,
  command: Command,
  options?: ResourceOperationOptions,
) =>
  mutate(config, "create", command, undefined, options) as Promise<
    ManagedSiteMutationResult<CliProxyApiResource>
  >

type KeySelection = {
  original: CliProxyApiProvider
  indices: readonly number[]
}

/** Only newly inserted blanks may shift a selected key's index under the lock. */
function linkedRemovalCommand(
  resource: CliProxyApiResource,
  { original, indices }: KeySelection,
): Command | undefined {
  const previous = original["api-key-entries"] ?? []
  const entries = resource.value["api-key-entries"] ?? []
  const expected: typeof entries = []
  let index = 0
  const retained = entries.filter((entry) => {
    const key = entry["api-key"]
    const saved = previous[index]
    if (
      saved &&
      key === saved["api-key"] &&
      (key.trim() || JSON.stringify(entry) === JSON.stringify(saved))
    ) {
      expected.push(saved)
      const selected = indices.includes(index)
      index++
      return !selected
    }
    if (key.trim()) throw new ManagedResourceError({ code: "resource_changed" })
    expected.push(entry)
    return true
  })
  if (index !== previous.length)
    throw new ManagedResourceError({ code: "resource_changed" })
  if (!retained.length) return undefined
  // A partial update still requires the full original snapshot, plus inserted blanks.
  return {
    kind: resource.kind,
    value: { ...resource.value, "api-key-entries": retained },
    expected: JSON.stringify({ ...original, "api-key-entries": expected }),
  }
}

/** Resolve the row, removal indices and last-key decision from one locked inventory. */
export const removeCliProxyApiResource = async (
  config: CliProxyApiConfig,
  id: string,
  options?: ResourceOperationOptions,
  selection?: KeySelection,
) =>
  withExtensionStorageWriteLock(
    `cliproxy:${cliProxyApiScope(config)}`,
    async () => {
      const { resource, list } = await readCliProxyApiResource(
        config,
        id,
        options,
      )
      const command = selection
        ? linkedRemovalCommand(resource, selection)
        : undefined
      const result = await mutateUnlocked(
        config,
        command ? "update" : "delete",
        command,
        resource,
        options,
        list,
      )
      return result.outcome === "succeeded"
        ? { ...result, data: undefined }
        : (result as ManagedSiteMutationResult<void>)
    },
  )

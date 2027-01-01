import { SITE_TYPES } from "~/constants/siteType"
import { MANAGED_RESOURCE_KINDS } from "~/services/accountSiteDefinitions/contracts"
import { isMaskedApiTokenKey } from "~/services/accountTokens/apiTokenKey"
import {
  MANAGED_RESOURCE_FAILURE_CODES,
  ManagedResourceError,
  type ManagedResourceRef,
  type ResourceFailure,
  type ResourceOperationOptions,
} from "~/services/apiAdapters/contracts/managedResourceNative"
import {
  CLI_PROXY_API_PROVIDER_KINDS,
  CliProxyApiError,
  cliProxyApiManagementUrl,
  listAllCliProxyApiProviders,
  listCliProxyApiProviders,
  type CliProxyApiProviderKind,
  type CliProxyApiResource,
} from "~/services/apiService/cliProxyApi"
import { hasUsableManagedSiteChannelKey } from "~/services/managedSites/utils/channelKeys"
import { normalizeManagedSiteChannelBaseUrl } from "~/services/managedSites/utils/channelMatching"
import type { CliProxyApiConfig } from "~/types/cliProxyApiConfig"

export const invalid = () =>
  new ManagedResourceError({ code: "validation_failed" })

export const providerKind = (value: string): CliProxyApiProviderKind => {
  if (!CLI_PROXY_API_PROVIDER_KINDS.includes(value as CliProxyApiProviderKind))
    throw invalid()
  return value as CliProxyApiProviderKind
}

export const cliProxyApiScope = (config: CliProxyApiConfig) =>
  cliProxyApiManagementUrl(config.baseUrl).href

/** Map native failures without exposing management response bodies. */
export function cliProxyApiFailure(error: unknown): ResourceFailure {
  if (error instanceof ManagedResourceError) return error.failure
  if (error instanceof Error && error.name === "AbortError")
    return { code: "aborted" }
  if (error instanceof CliProxyApiError) {
    const code =
      error.status === 401
        ? "authentication_failed"
        : error.status === 403
          ? "permission_denied"
          : error.status === 404
            ? "not_found"
            : error.status === 400
              ? "upstream_rejected"
              : "unavailable"
    return { code }
  }
  return { code: "unexpected" }
}

/** Scope a provider reference to its management deployment. */
export function cliProxyApiRef(
  config: CliProxyApiConfig,
  resource: CliProxyApiResource,
): ManagedResourceRef {
  return {
    siteType: SITE_TYPES.CLI_PROXY_API,
    kind: MANAGED_RESOURCE_KINDS.Channel,
    scopeKey: cliProxyApiScope(config),
    resourceId: resource.id,
  }
}

/** Read native credentials for internal matching and explicit secret access. */
export function cliProxyApiKeys(resource: CliProxyApiResource): string[] {
  return resource.kind === "openai-compatibility"
    ? (resource.value["api-key-entries"] ?? []).map((entry) => entry["api-key"])
    : [resource.value["api-key"] ?? ""]
}

/** Only credentials containing no non-whitespace characters prove a no-key alias. */
export function cliProxyApiHasNoCredentials(
  resource: CliProxyApiResource,
): boolean {
  return cliProxyApiKeys(resource).every((key) => !key.trim())
}

/** Validate a provider id and return its provider kind. */
const decodeProviderKind = (id: string) => {
  const [kind, digest] = id.split(":")
  if (!kind || !digest || !/^[a-f0-9]{64}$/.test(digest)) throw invalid()
  return providerKind(kind)
}

/** Validate a provider id without changing it. */
export const decodeId = (id: string) => {
  decodeProviderKind(id)
  return id
}

/** A masked scalar key changes its locator, so same-endpoint rows can hide a target. */
export function assertCliProxyApiCleanupAbsenceReadable(
  kind: CliProxyApiProviderKind,
  list: readonly CliProxyApiResource[],
  options?: ResourceOperationOptions,
) {
  const source = options?.linkedKeyCleanupBaseUrl
  if (source === undefined || kind === "openai-compatibility") return
  const endpoint = normalizeManagedSiteChannelBaseUrl(source)
  if (
    list.some(
      ({ value }) =>
        isMaskedApiTokenKey(value["api-key"] ?? "") &&
        normalizeManagedSiteChannelBaseUrl(value["base-url"] ?? "") ===
          endpoint,
    )
  )
    throw new ManagedResourceError({
      code: MANAGED_RESOURCE_FAILURE_CODES.Unavailable,
    })
}

/** A missing collection endpoint supplies no evidence about an individual row. */
function rethrowCollectionFailure(error: unknown): never {
  if (error instanceof CliProxyApiError && error.status === 404)
    throw new ManagedResourceError({
      code: MANAGED_RESOURCE_FAILURE_CODES.Unavailable,
    })
  throw error
}

/** Resolve exactly one provider from its current collection by identity. */
export async function readCliProxyApiResource(
  config: CliProxyApiConfig,
  id: string,
  options?: ResourceOperationOptions,
) {
  const kind = decodeProviderKind(id)
  const list = await listCliProxyApiProviders(config, kind, options).catch(
    (error: unknown) => {
      if (options?.linkedKeyCleanupBaseUrl !== undefined)
        rethrowCollectionFailure(error)
      throw error
    },
  )
  const matches = list.filter((item) => item.id === id)
  if (kind === "openai-compatibility")
    await options?.linkedKeyCleanupProof?.verifySlots(
      matches.flatMap(cliProxyApiKeys),
    )
  const keyedMatches =
    options?.linkedKeyCleanupBaseUrl !== undefined &&
    kind === "openai-compatibility" &&
    matches.length > 1
      ? matches.filter((item) =>
          (item.value["api-key-entries"] ?? []).some((entry) =>
            hasUsableManagedSiteChannelKey(entry["api-key"]),
          ),
        )
      : []
  const emptyAliases = matches.filter(cliProxyApiHasNoCredentials)
  const confirmedEmpty =
    options?.linkedKeyCleanupBaseUrl !== undefined &&
    matches.length > 0 &&
    emptyAliases.length === matches.length
  const canResolveKeyedAlias =
    keyedMatches.length === 1 &&
    keyedMatches.length + emptyAliases.length === matches.length
  const [resource] = canResolveKeyedAlias ? keyedMatches : matches
  if (!resource) assertCliProxyApiCleanupAbsenceReadable(kind, list, options)
  const source = options?.linkedKeyCleanupBaseUrl
  if (
    source !== undefined &&
    options?.linkedKeyCleanupProof &&
    (!resource || options.linkedKeyCleanupVerifyAbsence)
  ) {
    const endpoint = normalizeManagedSiteChannelBaseUrl(source)
    // Read the original collection first. Other collections are evidence only,
    // never candidates for a write under a newly discovered locator.
    const inventory = await listAllCliProxyApiProviders(config, options, {
      kind,
      items: list,
    }).catch(rethrowCollectionFailure)
    await options.linkedKeyCleanupProof.verifyAbsence(
      inventory
        .filter(
          ({ value }) =>
            normalizeManagedSiteChannelBaseUrl(value["base-url"] ?? "") ===
            endpoint,
        )
        .map((item) => ({
          resourceId: item.id,
          keys: cliProxyApiKeys(item),
        })),
      options.linkedKeyCleanupVerifyAbsence ? id : undefined,
    )
  }
  if (
    !resource ||
    (matches.length !== 1 && !canResolveKeyedAlias && !confirmedEmpty)
  )
    throw new ManagedResourceError({
      code: matches.length ? "validation_failed" : "not_found",
    })
  return { resource, list }
}

/** Read the current provider without retaining an inventory beyond this operation. */
export async function getCliProxyApiResource(
  config: CliProxyApiConfig,
  id: string,
  options?: ResourceOperationOptions,
): Promise<CliProxyApiResource> {
  return (await readCliProxyApiResource(config, id, options)).resource
}

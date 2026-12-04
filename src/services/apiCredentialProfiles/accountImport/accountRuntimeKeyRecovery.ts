import { getInHandResourceSecret } from "~/services/accounts/keys/accountKeyAuthenticationSecret"
import {
  getAccountRuntimeKeyLocator,
  isAccountKeyResourceRuntimeKey,
  isActiveAccountRuntimeKey,
  resourceSecretActions,
  type AccountKeyResourceRuntimeKey,
  type AccountRuntimeKey,
  type AccountRuntimeKeyLocator,
} from "~/services/accounts/keys/accountRuntimeKeys"
import { hasUsableApiTokenKey } from "~/services/accountTokens/apiTokenKey"
import type { AccountKeyResourceCapability } from "~/services/apiAdapters/contracts/accountKeyResource"
import {
  getInventorySecretAvailability,
  INVENTORY_SECRET_AVAILABILITIES,
} from "~/services/apiAdapters/contracts/inventorySecret"
import { apiCredentialProfileLinks } from "~/services/apiCredentialProfiles/links"
import { API_CREDENTIAL_PROFILE_LINK_RESOLUTION_STATUSES } from "~/services/apiCredentialProfiles/links/contracts"
import { resolveCredentialProfileLink } from "~/services/apiCredentialProfiles/links/resolution"
import { apiCredentialProfilesStorage } from "~/services/apiCredentialProfiles/storage/profiles"
import { hashProviderCatalogValue } from "~/services/integrations/providerCatalogExport"
import type { ApiCredentialProfile } from "~/types/apiCredentialProfiles"

import {
  hasAssociatedProfileKeyMismatch,
  type AccountRuntimeKeySecretEvidence,
} from "./accountRuntimeKeyEvidence"

export const ASSOCIATED_PROFILE_SECRET_RESOLUTION_STATUSES = {
  ...API_CREDENTIAL_PROFILE_LINK_RESOLUTION_STATUSES,
  EmptySecret: "empty-secret",
} as const

type AssociatedProfileSecretResolution =
  | {
      status: typeof ASSOCIATED_PROFILE_SECRET_RESOLUTION_STATUSES.Resolved
      profile: ApiCredentialProfile
      secret: string
    }
  | {
      status: Exclude<
        (typeof ASSOCIATED_PROFILE_SECRET_RESOLUTION_STATUSES)[keyof typeof ASSOCIATED_PROFILE_SECRET_RESOLUTION_STATUSES],
        typeof ASSOCIATED_PROFILE_SECRET_RESOLUTION_STATUSES.Resolved
      >
    }

/** Resolves one exact runtime-key association into its locally stored secret. */
export async function resolveAssociatedProfileSecret(
  locator: AccountRuntimeKeyLocator,
  evidence?: AccountRuntimeKeySecretEvidence,
): Promise<AssociatedProfileSecretResolution> {
  const resolution = await apiCredentialProfileLinks.resolve(locator)

  if (
    resolution.status !==
    API_CREDENTIAL_PROFILE_LINK_RESOLUTION_STATUSES.Resolved
  ) {
    return { status: resolution.status }
  }

  const secret = resolution.profile.apiKey.trim()
  if (!secret) {
    return {
      status: ASSOCIATED_PROFILE_SECRET_RESOLUTION_STATUSES.EmptySecret,
    }
  }
  if (hasAssociatedProfileKeyMismatch(locator, evidence, secret)) {
    return {
      status: ASSOCIATED_PROFILE_SECRET_RESOLUTION_STATUSES.NeedsConfirmation,
    }
  }

  return {
    status: ASSOCIATED_PROFILE_SECRET_RESOLUTION_STATUSES.Resolved,
    profile: resolution.profile,
    secret,
  }
}

/** Keep the gateway and cache identity together without putting profile plaintext in inventory. */
export function getLinkedProfileSnapshot(profile: ApiCredentialProfile) {
  return {
    baseUrl: profile.baseUrl,
    cacheKey: hashProviderCatalogValue(
      JSON.stringify([profile.id, profile.apiKey]),
    ),
  }
}

/** Resolution re-reads the exact link before using its secret. */
export async function withLinkedRuntimeKeyActions(
  keys: AccountRuntimeKey[],
  resources: AccountKeyResourceCapability,
): Promise<AccountRuntimeKey[]> {
  const requiresLocalSecret = (
    key: AccountRuntimeKey,
  ): key is AccountKeyResourceRuntimeKey =>
    isAccountKeyResourceRuntimeKey(key) &&
    getInventorySecretAvailability(resources, key.providerSecretAvailable) !==
      INVENTORY_SECRET_AVAILABILITIES.Recoverable

  const needsLink = (key: AccountKeyResourceRuntimeKey) =>
    isActiveAccountRuntimeKey(key) &&
    !getInHandResourceSecret(key, key.account.token)

  const config = keys.some((key) => requiresLocalSecret(key) && needsLink(key))
    ? await apiCredentialProfilesStorage.getConfig().catch(() => null)
    : null
  return keys.map((key) => {
    if (!requiresLocalSecret(key)) return key
    const needsProfile = needsLink(key)
    const result =
      config && needsProfile
        ? resolveCredentialProfileLink(
            config.links,
            config.profiles,
            getAccountRuntimeKeyLocator(key),
          )
        : null
    const linkedProfile =
      result?.status ===
        API_CREDENTIAL_PROFILE_LINK_RESOLUTION_STATUSES.Resolved &&
      hasUsableApiTokenKey(result.profile.apiKey)
        ? getLinkedProfileSnapshot(result.profile)
        : undefined
    const available =
      isActiveAccountRuntimeKey(key) && (!needsProfile || !!linkedProfile)
    return {
      ...key,
      ...(linkedProfile ? { linkedProfile } : {}),
      capabilities: {
        ...key.capabilities,
        ...resourceSecretActions(available),
      },
    }
  })
}

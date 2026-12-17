import {
  isAccountRuntimeKeyLocatorEqual,
  type AccountRuntimeKeyLocator,
} from "~/services/accounts/keys/accountRuntimeKeys"
import { API_CREDENTIAL_PROFILE_LINK_RESOLUTION_STATUSES as states } from "~/services/apiCredentialProfiles/links/contracts"
import type { ApiCredentialProfileLinkResolution } from "~/services/apiCredentialProfiles/storage/contracts"
import {
  API_CREDENTIAL_PROFILE_LINK_STATES,
  type ApiCredentialProfile,
  type ApiCredentialProfileLink,
} from "~/types/apiCredentialProfiles"

/** Resolve the exact account/site/scope/resource under one inventory snapshot. */
export function findCredentialProfileLink(
  links: readonly ApiCredentialProfileLink[],
  locator: AccountRuntimeKeyLocator,
) {
  const matches = links.filter((link) =>
    isAccountRuntimeKeyLocatorEqual(link.locator, locator),
  )
  const [link] = matches
  if (!link) return { status: states.NotFound } as const
  if (matches.length > 1)
    return { status: states.Ambiguous, links: matches } as const
  if (link.state !== API_CREDENTIAL_PROFILE_LINK_STATES.Active)
    return { status: states.NeedsConfirmation, links: matches } as const
  return { status: states.Resolved, link } as const
}

/** Require both a unique active link and a profile in the same snapshot. */
export function resolveCredentialProfileLink(
  links: readonly ApiCredentialProfileLink[],
  profiles: readonly ApiCredentialProfile[],
  locator: AccountRuntimeKeyLocator,
): ApiCredentialProfileLinkResolution {
  const result = findCredentialProfileLink(links, locator)
  if (result.status !== states.Resolved) return result
  const profile = profiles.find(
    (candidate) => candidate.id === result.link.profileId,
  )
  return profile ? { ...result, profile } : { status: states.Stale }
}

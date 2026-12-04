import { type AccountRuntimeKeyLocator } from "~/services/accounts/keys/accountRuntimeKeys"
import {
  hasAssociatedProfileKeyMismatch,
  type AccountRuntimeKeySecretEvidence,
} from "~/services/apiCredentialProfiles/accountImport/accountRuntimeKeyEvidence"
import { API_CREDENTIAL_PROFILE_LINK_RESOLUTION_STATUSES as states } from "~/services/apiCredentialProfiles/links/contracts"
import {
  findCredentialProfileLink,
  resolveCredentialProfileLink,
} from "~/services/apiCredentialProfiles/links/resolution"
import {
  type ApiCredentialProfile,
  type ApiCredentialProfileLink,
} from "~/types/apiCredentialProfiles"

export const KEY_CREDENTIAL_ASSOCIATION_STATES = {
  Unlinked: "unlinked",
  Linked: "linked",
  NeedsConfirmation: "needs-confirmation",
} as const

export type KeyCredentialAssociationStatus =
  (typeof KEY_CREDENTIAL_ASSOCIATION_STATES)[keyof typeof KEY_CREDENTIAL_ASSOCIATION_STATES]

type KeyCredentialAssociation =
  | { status: typeof KEY_CREDENTIAL_ASSOCIATION_STATES.Unlinked }
  | {
      status: typeof KEY_CREDENTIAL_ASSOCIATION_STATES.Linked
      associationId: string
      profileId: string
    }
  | { status: typeof KEY_CREDENTIAL_ASSOCIATION_STATES.NeedsConfirmation }

/** Reduces persisted links to the fail-closed state exposed by one key row. */
export const getCredentialAssociationForLocator = (
  links: readonly ApiCredentialProfileLink[],
  locator: AccountRuntimeKeyLocator,
): KeyCredentialAssociation => {
  const result = findCredentialProfileLink(links, locator)
  if (result.status === states.NotFound)
    return { status: KEY_CREDENTIAL_ASSOCIATION_STATES.Unlinked }
  if (result.status !== states.Resolved)
    return { status: KEY_CREDENTIAL_ASSOCIATION_STATES.NeedsConfirmation }
  const match = result.link
  return {
    status: KEY_CREDENTIAL_ASSOCIATION_STATES.Linked,
    associationId: match.id,
    profileId: match.profileId,
  }
}

/** Returns a local profile only for one confirmed link to the exact key locator. */
export const getCredentialProfileForLocator = (
  links: readonly ApiCredentialProfileLink[],
  profiles: readonly ApiCredentialProfile[],
  locator: AccountRuntimeKeyLocator,
  evidence?: AccountRuntimeKeySecretEvidence,
): ApiCredentialProfile | undefined => {
  const result = resolveCredentialProfileLink(links, profiles, locator)
  if (result.status !== states.Resolved) return undefined
  return hasAssociatedProfileKeyMismatch(
    locator,
    evidence,
    result.profile.apiKey,
  )
    ? undefined
    : result.profile
}

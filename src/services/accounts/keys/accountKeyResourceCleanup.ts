import {
  ACCOUNT_RUNTIME_KEY_SOURCES,
  hasLinkedRuntimeKeySecret,
} from "~/services/accounts/keys/accountRuntimeKeys"
import { canRecoverInventorySecret } from "~/services/accounts/keys/keyProductCapabilities"
import { resolveAccountExternalApiBaseUrl } from "~/services/accounts/utils/credentialExport"
import {
  ACCOUNT_KEY_RESOURCE_FAILURE_CODES,
  AccountKeyResourceError,
  type AccountKeyResourceRef,
  type AccountRuntimeKeyResolution,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import type { AccountRuntimeKeySecretEvidence } from "~/services/apiCredentialProfiles/accountImport/accountRuntimeKeyEvidence"
import {
  ASSOCIATED_PROFILE_SECRET_RESOLUTION_STATUSES,
  resolveAssociatedProfileSecret,
} from "~/services/apiCredentialProfiles/accountImport/accountRuntimeKeyRecovery"
import type { DisplaySiteData } from "~/types"

/** Resolve both the plaintext and matching gateway before source deletion. */
export async function buildAccountKeyResourceLinkedCleanupInput({
  account,
  ref,
  runtimeKeyBaseUrl,
  secretAvailable,
  keyEvidence,
  resolveProvider,
}: {
  account: Pick<DisplaySiteData, "id" | "siteType" | "baseUrl">
  ref: AccountKeyResourceRef
  runtimeKeyBaseUrl?: string
  secretAvailable?: boolean
  keyEvidence?: AccountRuntimeKeySecretEvidence
  resolveProvider: () => Promise<AccountRuntimeKeyResolution | undefined>
}) {
  let secret = ""
  let keyBaseUrl = runtimeKeyBaseUrl
  const provider = canRecoverInventorySecret(account.siteType, secretAvailable)
    ? await resolveProvider()
    : undefined
  if (provider?.kind === "resolved") secret = provider.secret.trim()
  if (!secret) {
    const associated = await resolveAssociatedProfileSecret(
      { source: ACCOUNT_RUNTIME_KEY_SOURCES.AccountKeyResource, ref },
      keyEvidence,
    )
    if (
      associated.status ===
        ASSOCIATED_PROFILE_SECRET_RESOLUTION_STATUSES.Resolved &&
      hasLinkedRuntimeKeySecret(associated.secret, secretAvailable)
    ) {
      secret = associated.secret
      if (!keyBaseUrl || keyBaseUrl === account.baseUrl) {
        keyBaseUrl = associated.profile.baseUrl
      }
    }
  }
  if (!secret)
    throw new AccountKeyResourceError({
      code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable,
    })

  return {
    source: {
      accountId: account.id,
      accountBaseUrl: account.baseUrl,
      ref,
    },
    baseUrl: resolveAccountExternalApiBaseUrl(account, keyBaseUrl),
    key: secret,
  }
}

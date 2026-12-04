import type { AccountIdentity, SiteAccount } from "~/types"

export interface AccountPersistenceIdentityInput {
  /** Saved origin for providers that verify identity against an account URL. */
  baseUrl?: string
  accessToken: string
  userId: string
  /** Second static credential for sites whose console splits capabilities. */
  aimlApiKey?: string
  existingAccount?: Pick<
    SiteAccount,
    "site_type" | "account_info" | "aimlApiAuth"
  > &
    Partial<Pick<SiteAccount, "site_url">>
}

export interface PreparedAccountPersistenceIdentity {
  id: AccountIdentity
  /** Verified provider username; omitted when the entered username is retained. */
  username?: string
}

/** Provider-owned admission, identity and disclosure rules for account persistence. */
export interface AccountPersistenceCapability {
  /** Presence allows an optional read-only management key on a saved account. */
  validateBackupManagementKey?(input: {
    baseUrl: string
    userId: string
    key: string
  }): Promise<void>
  /** Requests to this provider are scoped by the credential's resolved identity. */
  usePreparedIdentityForRequests?: boolean
  /** Removes provider-owned local secrets after the account deletion commits. */
  cleanupDeletedAccount?(account: SiteAccount): Promise<void>
  /** Resolves the stored identity; local fallback identities do not replace request credentials. */
  prepareIdentity(
    input: AccountPersistenceIdentityInput,
  ): Promise<AccountIdentity | PreparedAccountPersistenceIdentity>
  getValidationFailureMessage(error: unknown): string
  getHealthFailureReason(error: unknown): string
  getOperationLogDetails(
    ordinaryDetails: unknown,
    safeDetails: Record<string, unknown>,
  ): unknown
  /** Presence selects exact-credential ownership instead of origin/user identity. */
  getCredentialKey?(accessToken: string | undefined): string | undefined
  /** Selects only the account's native key secret for local ownership comparisons. */
  getKeyAuthenticationSecret?(
    accessToken: string | undefined,
  ): string | undefined
}

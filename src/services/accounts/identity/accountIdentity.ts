import type { AccountSiteType } from "~/constants/siteType"
import {
  ACCOUNT_SITE_SUPPLEMENTAL_AUTH_KINDS,
  getAccountSiteProductProfile,
} from "~/services/accounts/accountSiteProfile"
import { resolveAccountSiteUserIdentity } from "~/services/accounts/accountSiteProfile/identity"
import type { AccountIdentity, DisplaySiteData, SiteAccount } from "~/types"

/** Confirmed identity and optional username, independent of provider payloads. */
export interface DetectedAccountUser {
  id: AccountIdentity
  username?: string
}

type StoredAccountUserIdentity = {
  userId: AccountIdentity
  user: Record<string, unknown>
}

/**
 * Normalizes account identity values from storage, auto-detect, and adapters.
 * Account-site identities are persisted as strings because compatible
 * deployments may expose alphanumeric IDs.
 */
export function normalizeAccountIdentity(
  value: unknown,
): AccountIdentity | null {
  if (typeof value === "string") {
    const trimmed = value.trim()
    return trimmed ? trimmed : null
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value)
  }

  return null
}

/**
 * Resolves the account identity from a user object read from site storage.
 */
export function resolveStoredAccountUserIdentity(
  user: unknown,
  siteType: AccountSiteType,
): StoredAccountUserIdentity | null {
  if (!user || typeof user !== "object" || Array.isArray(user)) return null

  const userRecord = user as Record<string, unknown>
  const userId = resolveAccountSiteUserIdentity({
    siteType,
    user: userRecord,
  })

  if (!userId) return null

  return {
    userId,
    user: userRecord,
  }
}

/**
 * Normalizes an account identity while preserving a caller-defined fallback.
 */
export function coerceAccountIdentity(
  value: unknown,
  fallback: AccountIdentity,
): AccountIdentity {
  return normalizeAccountIdentity(value) ?? fallback
}

/** Identity whose remote account facts a refresh is allowed to update. */
export const hasSameAccountRequestIdentity = (
  account: SiteAccount,
  snapshot: SiteAccount,
) =>
  account.id === snapshot.id &&
  account.site_type === snapshot.site_type &&
  account.site_url === snapshot.site_url &&
  normalizeAccountIdentity(account.account_info.id) ===
    normalizeAccountIdentity(snapshot.account_info.id) &&
  (getAccountSiteProductProfile(account.site_type).authSession.kind !==
    ACCOUNT_SITE_SUPPLEMENTAL_AUTH_KINDS.KimiRefreshToken ||
    account.kimiOpenPlatformAuth?.organizationId ===
      snapshot.kimiOpenPlatformAuth?.organizationId)

/** Credential changes invalidate completed check-in discovery after a form save. */
export const hasSameCheckInRequestCredentials = (
  account: SiteAccount,
  snapshot: SiteAccount,
) =>
  hasSameAccountRequestIdentity(account, snapshot) &&
  account.authType === snapshot.authType &&
  account.account_info.access_token === snapshot.account_info.access_token &&
  account.cookieAuth?.sessionCookie === snapshot.cookieAuth?.sessionCookie

/** Identify the saved remote account across login renewals without retaining credentials. */
export function accountRequestIdentityFingerprint(
  account: SiteAccount | DisplaySiteData,
) {
  const stored = "account_info" in account
  return fingerprintAccountState(
    JSON.stringify([
      account.id,
      stored ? account.site_type : account.siteType,
      stored ? account.site_url : account.baseUrl,
      normalizeAccountIdentity(
        stored ? account.account_info.id : account.userId,
      ),
      stored
        ? account.kimiOpenPlatformAuth?.organizationId
        : account.kimiOrganizationId,
    ]),
  )
}

/** Bind one browser handoff to the original saved credential, even when sending a replacement. */
export async function savedReadFingerprint(
  account: SiteAccount,
  requestId: string,
  generation = account.balanceRefreshGeneration,
) {
  const input = JSON.stringify([
    requestId,
    account.id,
    generation,
    !!account.disabled,
    account.site_type,
    account.site_url,
    normalizeAccountIdentity(account.account_info.id),
    account.authType,
    account.account_info.access_token,
    account.cookieAuth?.sessionCookie,
  ])
  return fingerprintAccountState(input)
}

/** Hash the selected identity fields without storing their raw values in a job. */
export async function fingerprintAccountState(input: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(input),
  )
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("")
}

import { filterKnownUniqueEntryIds } from "~/services/accounts/accountEntryLayoutPolicy"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import {
  CHANNEL_CONFIG_STORAGE_KEYS,
  STORAGE_KEYS,
  STORAGE_LOCKS,
  USER_PREFERENCES_STORAGE_KEYS,
} from "~/services/core/storageKeys"
import { withExtensionStorageWriteLock } from "~/services/core/storageWriteLock"
import { tagStorage } from "~/services/tags/tagStorage"
import type { SiteAccount } from "~/types"
import { AuthTypeEnum } from "~/types/auth"
import { getManifest } from "~/utils/browser/runtime"
import { getLocalStorageValues, setLocalStorage } from "~/utils/browser/storage"
import { sanitizeLogDetails } from "~/utils/core/logger"

import { isAccessCredentialVerifier, toHex } from "./accessCredential"
import {
  BRIDGE_REDACTION,
  BRIDGE_SCOPES,
  DEV_BRIDGE_ACCESS_KEY,
  DEV_BRIDGE_INSTALLATION_KEY,
  type BridgeRedaction,
  type BridgeScope,
} from "./contracts"
import { decodeStoredRecord } from "./storedRecord"

const ACCOUNT_NOTE_PREVIEW_LENGTH = 80

const PRIVATE_KEY =
  /(?:token$|access.?token|refresh.?token|management.?key|web.?key|webhook.?key|authorization|password|secret|cookie|api.?key|credential|session|^id$|username|user.?name|email|display.?name|account.?name)/i

/** Removes secret-bearing values recursively while retaining useful config shape. */
function removePrivateFields(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(removePrivateFields)
  if (typeof value === "string") {
    try {
      const url = new URL(value)
      if (url.protocol === "http:" || url.protocol === "https:")
        return "[masked-url]"
    } catch {
      return value
    }
    return value
  }
  if (!value || typeof value !== "object") return value
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !PRIVATE_KEY.test(key))
      .map(([key, child]) => [key, removePrivateFields(child)]),
  )
}

/** Applies the bridge's closed field allowlist to domain data before native transport. */
export function projectDomain(
  scope: BridgeScope,
  value: unknown,
  redaction: BridgeRedaction,
): unknown {
  if (scope === "accounts") {
    if (!Array.isArray(value)) return []
    return value.map((item, index) => {
      const account = item as Partial<SiteAccount>
      const result: Record<string, unknown> = {
        ref: index + 1,
        siteType: account.site_type,
        disabled: account.disabled === true,
        requestsToday: Number(account.account_info?.today_requests_count) || 0,
      }
      if (
        redaction === BRIDGE_REDACTION.Masked &&
        typeof account.site_url === "string"
      ) {
        try {
          result.origin = new URL(account.site_url).origin
        } catch {
          result.origin = null
        }
      }
      return result
    })
  }
  return removePrivateFields(value)
}

/** Reads one authorized domain and never includes unreviewed account storage fields. */
export async function readBridgeDomain(
  scope: BridgeScope,
  redaction: BridgeRedaction,
): Promise<unknown> {
  switch (scope) {
    case "accounts":
      return projectDomain(
        scope,
        await accountQueries.getAllAccountsOrThrow(),
        redaction,
      )
    case "configs": {
      const key = CHANNEL_CONFIG_STORAGE_KEYS.CHANNEL_RESOURCE_CONFIGS
      const values = await getLocalStorageValues(key)
      return projectDomain(
        scope,
        { [key]: decodeStoredRecord(values[key]) },
        redaction,
      )
    }
    case "preferences": {
      const values = await getLocalStorageValues(
        USER_PREFERENCES_STORAGE_KEYS.USER_PREFERENCES,
      )
      return projectDomain(
        scope,
        decodeStoredRecord(
          values[USER_PREFERENCES_STORAGE_KEYS.USER_PREFERENCES],
        ),
        redaction,
      )
    }
    case "diagnostics": {
      const values = await getLocalStorageValues(STORAGE_KEYS.LOG_HISTORY)
      return projectDomain(
        scope,
        sanitizeLogDetails(
          decodeStoredRecord(values[STORAGE_KEYS.LOG_HISTORY]),
          true,
        ),
        redaction,
      )
    }
    case "runtime":
      return projectDomain(
        scope,
        {
          installationId: await ensureDevBridgeInstallationId(),
          browser: getManifest().browser_specific_settings?.gecko
            ? "firefox"
            : "chromium",
        },
        redaction,
      )
  }
}

/** Only expose the fields used to label a raw account option. */
async function rawAccountOptions(accounts: SiteAccount[]) {
  if (!Array.isArray(accounts)) return []
  const tags = accounts.some((account) => account.tagIds?.length)
    ? await tagStorage.getTagStore().catch(() => undefined)
    : undefined
  return accounts.flatMap((account, index) => {
    if (typeof account.id !== "string" || account.id.length === 0) return []
    let origin: string | undefined
    try {
      origin = new URL(account.site_url).origin
    } catch {
      origin = undefined
    }
    return [
      {
        ref: index + 1,
        accountId: account.id,
        siteName: account.site_name,
        username: account.account_info?.username,
        siteUserId:
          account.account_info?.id != null
            ? String(account.account_info.id)
            : undefined,
        notes: account.notes?.slice(0, ACCOUNT_NOTE_PREVIEW_LENGTH),
        disabled: account.disabled,
        authType: account.authType,
        healthStatus: account.health?.status,
        tags:
          tags &&
          account.tagIds?.flatMap((id) => tags.tagsById[id]?.name ?? []),
        ...(((account.authType === AuthTypeEnum.AccessToken &&
          !account.account_info?.access_token) ||
          (account.authType === AuthTypeEnum.Cookie &&
            !account.cookieAuth?.sessionCookie) ||
          account.authType === AuthTypeEnum.None) && {
          missingCredential: true,
        }),
        siteType: account.site_type,
        ...(origin ? { origin } : {}),
      },
    ]
  })
}

/** Resolve the display label of an active grant without exposing account secrets. */
export async function readRawBridgeAccounts() {
  return rawAccountOptions(await accountQueries.getAllAccountsOrThrow())
}

/** Capture labels and the identity used for consent from the same storage read. */
export async function readRawBridgeSelection() {
  const snapshot = await accountQueries.getAccountsWithOrderOrThrow()
  return {
    accounts: await rawAccountOptions(snapshot.accounts),
    selectionIdentity: await readGrantIdentity(snapshot),
  }
}

/** Resolves a public snapshot reference to its current stable account identity. */
export async function resolveRawBridgeAccountId(
  accountRef: number,
): Promise<string | null> {
  if (!Number.isSafeInteger(accountRef) || accountRef < 1) return null
  const accounts = await accountQueries.getAllAccountsOrThrow()
  const account = Array.isArray(accounts) ? accounts[accountRef - 1] : undefined
  return typeof account?.id === "string" && account.id.length > 0
    ? account.id
    : null
}

/** Returns an account by its stable storage identity for an authorized raw read. */
export async function readRawBridgeAccount(
  accountId: string,
): Promise<unknown> {
  if (typeof accountId !== "string" || accountId.length === 0) return null
  const accounts = await accountQueries.getAllAccountsOrThrow()
  return Array.isArray(accounts)
    ? (accounts.find((account) => account.id === accountId) ?? null)
    : null
}

/** Bind ordinal references to their original identities without storing a second account list. */
export async function readGrantIdentity(
  snapshot?: Awaited<
    ReturnType<typeof accountQueries.getAccountsWithOrderOrThrow>
  >,
): Promise<string | null> {
  const stored = await getLocalStorageValues([
    DEV_BRIDGE_INSTALLATION_KEY,
    DEV_BRIDGE_ACCESS_KEY,
  ])
  const installation = stored[DEV_BRIDGE_INSTALLATION_KEY]
  const credential = stored[DEV_BRIDGE_ACCESS_KEY]
  if (
    typeof installation !== "string" ||
    !isAccessCredentialVerifier(credential)
  )
    return null
  const { accounts, orderedAccountIds } =
    snapshot ?? (await accountQueries.getAccountsWithOrderOrThrow())
  // Bookmarks share the layout list but do not affect account consent or bridge numbering.
  const accountOrder = filterKnownUniqueEntryIds(
    orderedAccountIds,
    new Set(accounts.map((account) => account.id)),
  )
  const identities = accounts.map((account) => [
    account.id,
    account.site_type,
    account.site_url,
    account.account_info?.id,
    account.kimiOpenPlatformAuth?.organizationId,
  ])
  const payload = JSON.stringify([
    installation,
    credential.salt,
    credential.verifier,
    BRIDGE_SCOPES,
    BRIDGE_REDACTION,
    identities,
    accountOrder,
  ])
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(payload),
  )
  return toHex(new Uint8Array(digest))
}

/** Keeps snapshots separated across extension installations and browser profiles. */
export async function ensureDevBridgeInstallationId(): Promise<string> {
  return withExtensionStorageWriteLock(
    STORAGE_LOCKS.DEV_BRIDGE_INSTALLATION,
    async () => {
      const values = await getLocalStorageValues(DEV_BRIDGE_INSTALLATION_KEY)
      const current = values[DEV_BRIDGE_INSTALLATION_KEY]
      if (typeof current === "string" && /^[0-9a-f-]{36}$/i.test(current))
        return current
      const created = crypto.randomUUID()
      await setLocalStorage({ [DEV_BRIDGE_INSTALLATION_KEY]: created })
      return created
    },
  )
}

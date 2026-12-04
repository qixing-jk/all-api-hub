import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import {
  CHANNEL_CONFIG_STORAGE_KEYS,
  STORAGE_KEYS,
  STORAGE_LOCKS,
  USER_PREFERENCES_STORAGE_KEYS,
} from "~/services/core/storageKeys"
import { withExtensionStorageWriteLock } from "~/services/core/storageWriteLock"
import type { SiteAccount } from "~/types"
import { getManifest } from "~/utils/browser/runtime"
import { getLocalStorageValues, setLocalStorage } from "~/utils/browser/storage"
import { sanitizeLogDetails } from "~/utils/core/logger"

import {
  DEV_BRIDGE_INSTALLATION_KEY,
  type BridgeRedaction,
  type BridgeScope,
} from "./contracts"

const PRIVATE_KEY =
  /(?:access.?token|refresh.?token|authorization|password|secret|cookie|api.?key|credential|session|^token$|^id$|username|user.?name|email|display.?name|account.?name)/i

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
      if (redaction === "masked" && typeof account.site_url === "string") {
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
      const values = await getLocalStorageValues(
        CHANNEL_CONFIG_STORAGE_KEYS.CHANNEL_RESOURCE_CONFIGS,
      )
      return projectDomain(scope, values, redaction)
    }
    case "preferences": {
      const values = await getLocalStorageValues(
        USER_PREFERENCES_STORAGE_KEYS.USER_PREFERENCES,
      )
      return projectDomain(
        scope,
        values[USER_PREFERENCES_STORAGE_KEYS.USER_PREFERENCES],
        redaction,
      )
    }
    case "diagnostics": {
      const values = await getLocalStorageValues(STORAGE_KEYS.LOG_HISTORY)
      return projectDomain(
        scope,
        sanitizeLogDetails(values[STORAGE_KEYS.LOG_HISTORY], true),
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

/** Lists accounts eligible for explicit raw access without exposing their stored IDs in snapshots. */
export async function readRawBridgeAccounts(): Promise<
  Array<{
    ref: number
    accountId: string
    siteType?: string
    origin?: string
  }>
> {
  const accounts = await accountQueries.getAllAccountsOrThrow()
  if (!Array.isArray(accounts)) return []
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
        siteType: account.site_type,
        ...(origin ? { origin } : {}),
      },
    ]
  })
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

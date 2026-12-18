import type { SiteHealthStatus } from "~/types"
import type { AuthTypeEnum } from "~/types/auth"

export const DEV_BRIDGE_ACTION = "devBridge"
export const DEV_UNLOCK_KEY = "aah_dev_features_unlocked"
export const DEV_BRIDGE_GRANT_KEY = "devBridge_scoped_grant_v1"
export const DEV_BRIDGE_SESSION_KEY = "devBridge_session_v1"
export const DEV_BRIDGE_REVOCATION_KEY = "devBridge_revoked_v1"
export const DEV_BRIDGE_INSTALLATION_KEY = "devBridge_installation_v1"
export const DEV_BRIDGE_ACCESS_KEY = "devBridge_access_v1"
export const DEV_BRIDGE_RAW_SESSION_KEY = "devBridge_raw_session_v1"
export const DEV_BRIDGE_SNAPSHOT_KEY = "devBridge_snapshot_key_v1"
export const ACCESS_PASSWORD_LENGTH = { Min: 12, Max: 512 } as const

export const BRIDGE_ERROR = {
  HostNotFound: "HOST_NOT_FOUND",
  HostStartTimeout: "HOST_START_TIMEOUT",
  HostDisconnected: "HOST_DISCONNECTED",
  HostConnectFailed: "HOST_CONNECT_FAILED",
  NativePermissionRequired: "NATIVE_PERMISSION_REQUIRED",
  NativeUnavailable: "NATIVE_UNAVAILABLE",
  AccessPasswordLength: "ACCESS_PASSWORD_LENGTH",
  DevModeLocked: "DEV_MODE_LOCKED",
  RawSelectionChanged: "RAW_SELECTION_CHANGED",
  RawAccessNotAuthorized: "RAW_ACCESS_NOT_AUTHORIZED",
  ScopeNotAuthorized: "SCOPE_NOT_AUTHORIZED",
  InvalidOperation: "INVALID_OPERATION",
  BridgeNotAuthorized: "BRIDGE_NOT_AUTHORIZED",
  BridgeDisabled: "BRIDGE_DISABLED",
  AccessTokenRequired: "ACCESS_TOKEN_REQUIRED",
  AccessPasswordNotConfigured: "ACCESS_PASSWORD_NOT_CONFIGURED",
  InvalidAccessToken: "INVALID_ACCESS_TOKEN",
  InvalidScopes: "INVALID_SCOPES",
  RedactionNotAuthorized: "REDACTION_NOT_AUTHORIZED",
  ConsentChanged: "CONSENT_CHANGED",
  GrantIdentityUnavailable: "GRANT_IDENTITY_UNAVAILABLE",
} as const
export const DEV_BRIDGE_HOST = "io.github.all_api_hub.dev_bridge"
export const BRIDGE_SCOPES = [
  "accounts",
  "configs",
  "diagnostics",
  "preferences",
  "runtime",
] as const
export type BridgeScope = (typeof BRIDGE_SCOPES)[number]
export const BRIDGE_REDACTION = {
  Redacted: "redacted",
  Masked: "masked",
} as const
export type BridgeRedaction =
  (typeof BRIDGE_REDACTION)[keyof typeof BRIDGE_REDACTION]

/** Validate snapshot detail from saved grants and incoming bridge messages. */
export function isBridgeRedaction(value: unknown): value is BridgeRedaction {
  return (
    value === BRIDGE_REDACTION.Redacted || value === BRIDGE_REDACTION.Masked
  )
}

export const BRIDGE_OPERATION = {
  State: "state",
  Enable: "enable",
  Scope: "scope",
  GrantDomains: "grantDomains",
  SetAccessPassword: "setAccessPassword",
  ClearAccessPassword: "clearAccessPassword",
  RawAccounts: "rawAccounts",
  UnlockRaw: "unlockRaw",
  RevokeRaw: "revokeRaw",
  Redaction: "redaction",
  Revoke: "revoke",
} as const
export type BridgeOperation =
  (typeof BRIDGE_OPERATION)[keyof typeof BRIDGE_OPERATION]

export const GRANT_DURATION = {
  Session: "session",
  FiveMinutes: "fiveMinutes",
  Hour: "hour",
  Day: "day",
  Permanent: "permanent",
} as const
export type GrantDuration = (typeof GRANT_DURATION)[keyof typeof GRANT_DURATION]

/** Only accept choices offered by the settings panel. */
export function isGrantDuration(value: unknown): value is GrantDuration {
  return Object.values(GRANT_DURATION).some((duration) => value === duration)
}

export const GRANT_KIND = { Domains: "domains", Raw: "raw" } as const
export type GrantKind = (typeof GRANT_KIND)[keyof typeof GRANT_KIND]

export const GRANT_END_REASON = {
  Expired: "expired",
  Invalidated: "invalidated",
} as const

export type RawTarget =
  { accountIds: string[] } | { accountId: string } | { allAccounts: true }

/** Only canonical UUIDs can be used in generated commands and bound reads. */
export function isRawGrantId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value)
  )
}

export type RawConsent = RawTarget & {
  /** Stable across restores and scope edits, renewed on each explicit raw grant. */
  rawGrantId: string
  expiresAt: number | null
  session: boolean
}

export interface BridgeState {
  rawEnabled?: boolean
  persistent?: { expiresAt: number | null }
  /** Session feedback only. The other grant is still active. */
  expiredAccess?: GrantKind
  grantEndReason?: (typeof GRANT_END_REASON)[keyof typeof GRANT_END_REASON]
  enabled: boolean
  scopes: BridgeScope[]
  redaction: BridgeRedaction
  generation: number
}

/** Settings-only labels. Never sent to the native host. */
export interface RawBridgeAccountOption {
  ref: number
  accountId: string
  siteType?: string
  origin?: string
  siteName?: string
  username?: string
  siteUserId?: string
  authType?: AuthTypeEnum
  disabled?: boolean
  missingCredential?: boolean
  healthStatus?: SiteHealthStatus
  tags?: string[]
  notes?: string
}

/** Legacy all-account grants are evaluated only against their identity-bound snapshot. */
export function includesRawAccount(target: RawTarget, id: string) {
  return "accountIds" in target
    ? target.accountIds.includes(id)
    : "accountId" in target
      ? target.accountId === id
      : target.allAccounts === true
}

export interface BridgeResponse {
  success: boolean
  state?: BridgeState
  installationId?: string
  directory?: string
  hostConnected?: boolean
  hasAccessPassword?: boolean
  /** Fresh salt of this settings write, used only to invalidate the in-memory handoff. */
  passwordRevision?: string
  selectionIdentity?: string | null
  accounts?: RawBridgeAccountOption[]
  totalAccounts?: number
  /** Legacy five-minute unlock replies omit the session flag. */
  rawAccess?:
    | RawConsent
    | {
        accountId: string
        rawGrantId: string
        expiresAt: number
        session?: never
      }
  error?: string
}

export interface BridgeReadRequest {
  scopes?: unknown
  redaction?: unknown
  client?: unknown
  token?: unknown
  raw?: unknown
  /** Numeric for direct reads, { ref, grantId } for a Settings handoff. */
  accountRef?: unknown
}

export interface BridgeResult {
  status: number
  error?: string
  snapshots?: Record<string, unknown>
}

/** Recognizes only the five explicitly supported data domains. */
export function isBridgeScope(value: unknown): value is BridgeScope {
  return (
    typeof value === "string" && BRIDGE_SCOPES.includes(value as BridgeScope)
  )
}

/** Returns fresh, closed session state for a new browser session. */
export function closedBridgeState(): BridgeState {
  return {
    enabled: false,
    scopes: [],
    redaction: BRIDGE_REDACTION.Redacted,
    generation: 0,
  }
}

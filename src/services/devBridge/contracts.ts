export const DEV_UNLOCK_KEY = "aah_dev_features_unlocked"
export const DEV_BRIDGE_SESSION_KEY = "devBridge_session_v1"
export const DEV_BRIDGE_INSTALLATION_KEY = "devBridge_installation_v1"
export const DEV_BRIDGE_AUDIT_KEY = "devBridge_audit_v1"
export const DEV_BRIDGE_ACCESS_KEY = "devBridge_access_v1"
export const DEV_BRIDGE_RAW_SESSION_KEY = "devBridge_raw_session_v1"
export const DEV_BRIDGE_SNAPSHOT_KEY = "devBridge_snapshot_key_v1"
export const DEV_BRIDGE_ACTION = "devBridge"
export const DEV_BRIDGE_HOST = "io.github.all_api_hub.dev_bridge"
export const DEV_BRIDGE_TARGET = "dev-bridge"
export const BRIDGE_SCOPES = [
  "accounts",
  "configs",
  "diagnostics",
  "preferences",
  "runtime",
] as const
export type BridgeScope = (typeof BRIDGE_SCOPES)[number]
export type BridgeRedaction = "redacted" | "masked"

export interface BridgeState {
  enabled: boolean
  scopes: BridgeScope[]
  redaction: BridgeRedaction
  generation: number
}

export interface BridgeReadRequest {
  scopes?: unknown
  redaction?: unknown
  client?: unknown
  token?: unknown
  raw?: unknown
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
  return { enabled: false, scopes: [], redaction: "redacted", generation: 0 }
}

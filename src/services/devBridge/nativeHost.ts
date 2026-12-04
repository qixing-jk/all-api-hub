import { STORAGE_KEYS, STORAGE_LOCKS } from "~/services/core/storageKeys"
import { withExtensionStorageWriteLock } from "~/services/core/storageWriteLock"
import {
  containsPermissions,
  onPermissionsRemoved,
} from "~/utils/browser/permissions"
import {
  connectNativeHost,
  getRuntimeId,
  getRuntimeLastErrorMessage,
  onRuntimeMessage,
} from "~/utils/browser/runtime"
import {
  getLocalStorageValues,
  getSessionStorageValues,
  onStorageChanged,
  removeLocalStorage,
  removeSessionStorageValues,
  setLocalStorage,
  setSessionStorageValues,
} from "~/utils/browser/storage"
import { isDevUnlocked } from "~/utils/core/devMode"

import {
  createAccessCredentialVerifier,
  isAccessCredentialVerifier,
  verifyAccessCredential,
} from "./accessCredential"
import { DevBridge, LEGACY_RAW_GRANT_FIELD } from "./bridge"
import type { RawBridgeAccess } from "./bridge"
import {
  DEV_BRIDGE_ACCESS_KEY,
  DEV_BRIDGE_HOST,
  DEV_BRIDGE_RAW_SESSION_KEY,
  DEV_BRIDGE_REVOCATION_KEY,
  DEV_BRIDGE_SESSION_KEY,
  DEV_BRIDGE_SNAPSHOT_KEY,
  DEV_UNLOCK_KEY,
  type BridgeScope,
  type BridgeState,
} from "./contracts"

interface NativeEnvelope {
  command?: string
  state?: BridgeState
  installationId?: string
  scope?: BridgeScope
  snapshot?: unknown
  snapshots?: Record<string, unknown>
  reqId?: string
  publicationId?: string
  token?: string
  raw?: boolean
  accountRef?: number
}

let port: browser.runtime.Port | undefined
let installationId: string | undefined
let hostDisconnectReason: string | undefined
let hostDirectory: string | undefined
let hostGeneration = 0
let publishTimer: ReturnType<typeof setTimeout> | undefined
let configurationOperation = 0
let latestPublication:
  { generation: number; promise: Promise<void> } | undefined
const pendingPublicationCancellations = new Set<() => void>()
const bridge = new DevBridge({
  isUnlocked: async () =>
    isDevUnlocked() ||
    (await getLocalStorageValues("aah_dev_features_unlocked"))
      .aah_dev_features_unlocked === true,
  hasPermission: () =>
    containsPermissions({ permissions: ["nativeMessaging"] }),
  hasAccessCredential: hasAccessPassword,
  verifyAccessToken: async (token) => {
    const values = await getLocalStorageValues(DEV_BRIDGE_ACCESS_KEY)
    return verifyAccessCredential(token, values[DEV_BRIDGE_ACCESS_KEY])
  },
  readDomain: async (scope, redaction) =>
    (await import("./data")).readBridgeDomain(scope, redaction),
  readRawAccount: async (accountRef) =>
    (await import("./data")).readRawBridgeAccount(accountRef),
  resolveRawAccountId: async (accountRef) =>
    (await import("./data")).resolveRawBridgeAccountId(accountRef),
  saveSession: async (state) => {
    const saved = await setSessionStorageValues({
      [DEV_BRIDGE_SESSION_KEY]: state,
    })
    if (saved) {
      await removeLocalStorage(DEV_BRIDGE_REVOCATION_KEY)
      return
    }
    if (!state.enabled) {
      try {
        await removeSessionStorageValues(DEV_BRIDGE_SESSION_KEY)
      } catch (error) {
        await setLocalStorage({ [DEV_BRIDGE_REVOCATION_KEY]: true })
        throw error
      }
      return
    }
    throw new Error("BRIDGE_SESSION_SAVE_FAILED")
  },
  saveRawSession: async (value) => {
    await withExtensionStorageWriteLock(
      STORAGE_LOCKS.DEV_BRIDGE_RAW_SESSION,
      async () => {
        if (value) {
          const saved = await setSessionStorageValues({
            [DEV_BRIDGE_RAW_SESSION_KEY]: value,
          })
          if (!saved) throw new Error("RAW_ACCESS_SESSION_SAVE_FAILED")
        } else await removeSessionStorageValues(DEV_BRIDGE_RAW_SESSION_KEY)
      },
    )
  },
  clearRawSessionIfMatches: async (expected) => {
    if (typeof expected.rawGrantId !== "string") return
    await withExtensionStorageWriteLock(
      STORAGE_LOCKS.DEV_BRIDGE_RAW_SESSION,
      async () => {
        const values = await getSessionStorageValues(DEV_BRIDGE_RAW_SESSION_KEY)
        const current = values[DEV_BRIDGE_RAW_SESSION_KEY] as
          (RawBridgeAccess & Record<string, unknown>) | undefined
        const currentRawGrantId =
          current?.rawGrantId ?? current?.[LEGACY_RAW_GRANT_FIELD]
        if (currentRawGrantId === expected.rawGrantId)
          await removeSessionStorageValues(DEV_BRIDGE_RAW_SESSION_KEY)
      },
    )
  },
  audit: async (event) => {
    const { appendLogHistory } = await import("~/services/logging/logHistory")
    await appendLogHistory({
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      level: event.status >= 400 ? "warn" : "info",
      context: "Unknown",
      scope: "native_read",
      message: `Native read ${event.status} for ${event.scopes.length} scopes`,
    })
  },
  publish: async (state) => publishBridgeState(state),
  close: closeNativeBridge,
})

/** Publishes the latest state and waits for a superseding publication when needed. */
export function publishBridgeState(state: BridgeState): Promise<void> {
  const generation = ++hostGeneration
  const promise = publishBridgeStateAtGeneration(state, generation)
  latestPublication = { generation, promise }
  return promise
}

/** Sends one generation and waits for any replacement that overtakes it. */
async function publishBridgeStateAtGeneration(
  state: BridgeState,
  generation: number,
): Promise<void> {
  if (!state.enabled) {
    await closeNativeBridge()
    return
  }
  if (!port) {
    installationId = await (
      await import("./data")
    ).ensureDevBridgeInstallationId()
    if (generation !== hostGeneration) {
      await waitForReplacementPublication(generation)
      return
    }
    port = connectNativeHost(DEV_BRIDGE_HOST)
    if (!port) throw new Error("Native messaging is unavailable")
    port.onMessage.addListener(handleNativeMessage)
    port.onDisconnect.addListener(() => {
      hostDisconnectReason = getRuntimeLastErrorMessage()
      port = undefined
    })
  }
  const readBridgeDomain = (await import("./data")).readBridgeDomain
  let snapshots: Record<string, unknown>
  try {
    snapshots = Object.fromEntries(
      await Promise.all(
        state.scopes.map(async (scope) => [
          scope,
          await encryptSnapshot(
            scope,
            await readBridgeDomain(scope, state.redaction),
            state.generation,
          ),
        ]),
      ),
    )
  } catch (error) {
    const replacement = latestPublication
    if (
      generation === hostGeneration ||
      !replacement ||
      replacement.generation === generation
    )
      throw error
    await replacement.promise
    return
  }
  if (generation !== hostGeneration) {
    await waitForReplacementPublication(generation)
    return
  }
  const activePort = port
  if (!activePort) throw new Error("Native messaging host disconnected")
  const publicationId = crypto.randomUUID()
  const published = waitForHostConnection(activePort, publicationId)
  activePort.postMessage({
    command: "publish",
    publicationId,
    installationId,
    state,
    snapshots,
  } satisfies NativeEnvelope)
  try {
    hostDirectory = await published
  } catch (error) {
    const replacement = latestPublication
    if (
      generation === hostGeneration ||
      !replacement ||
      replacement.generation === generation
    )
      throw error
    await replacement.promise
    return
  }
  if (generation !== hostGeneration) {
    await waitForReplacementPublication(generation)
    return
  }
}

/** Keeps a superseded caller pending until the replacement publication settles. */
async function waitForReplacementPublication(
  generation: number,
): Promise<void> {
  const replacement = latestPublication
  if (replacement && replacement.generation !== generation)
    await replacement.promise
}

/** Reads the persisted developer unlock flag in worker contexts without `window`. */
async function isBridgeDeveloperUnlocked(): Promise<boolean> {
  return (
    isDevUnlocked() ||
    (await getLocalStorageValues(DEV_UNLOCK_KEY))[DEV_UNLOCK_KEY] === true
  )
}

/** Waits for the host to publish its active snapshot directory. */
function waitForHostConnection(
  activePort: browser.runtime.Port,
  publicationId: string,
): Promise<string | undefined> {
  return new Promise((resolve, reject) => {
    let settled = false
    const cleanup = () => {
      clearTimeout(timeout)
      activePort.onMessage.removeListener(onMessage)
      activePort.onDisconnect.removeListener(onDisconnect)
      pendingPublicationCancellations.delete(cancel)
    }
    const fail = (error: Error) => {
      if (settled) return
      settled = true
      cleanup()
      reject(error)
    }
    const cancel = () =>
      fail(
        new Error(hostDisconnectReason ?? "Native messaging host disconnected"),
      )
    const onDisconnect = () => cancel()
    const onMessage = (message: unknown) => {
      const response = message as {
        command?: string
        publicationId?: string
        error?: string
        directory?: string
      }
      if (response.publicationId !== publicationId) return
      if (response.command === "published") {
        if (settled) return
        settled = true
        cleanup()
        resolve(response.directory)
      } else if (response.command === "hostError") {
        fail(new Error(response.error ?? "Native messaging host failed"))
      }
    }
    const timeout = setTimeout(() => {
      fail(new Error("Native messaging host did not respond"))
    }, 15_000)
    pendingPublicationCancellations.add(cancel)
    activePort.onMessage.addListener(onMessage)
    activePort.onDisconnect.addListener(onDisconnect)
  })
}

/** Removes snapshots and disconnects the browser-managed host process. */
export async function closeNativeBridge(): Promise<void> {
  hostGeneration += 1
  for (const cancel of pendingPublicationCancellations) cancel()
  const activePort = port
  if (!activePort) {
    await removeSessionStorageValues(DEV_BRIDGE_SNAPSHOT_KEY)
    return
  }
  await new Promise<void>((resolve) => {
    const timeout = setTimeout(resolve, 1000)
    const acknowledge = (message: unknown) => {
      if ((message as { command?: string })?.command !== "revoked") return
      clearTimeout(timeout)
      activePort.onMessage.removeListener(acknowledge)
      resolve()
    }
    activePort.onMessage.addListener(acknowledge)
    activePort.postMessage({ command: "revoke", installationId })
  })
  activePort.disconnect()
  port = undefined
  hostDirectory = undefined
  await removeSessionStorageValues(DEV_BRIDGE_SNAPSHOT_KEY)
}

/** Handles host-side requests only after rechecking current consent in background. */
function handleNativeMessage(message: unknown): void {
  if (!message || typeof message !== "object") return
  if ((message as { command?: string }).command === "auditEvent") {
    void saveHostAudit((message as { entry?: unknown }).entry)
    return
  }
  const request = message as {
    command?: string
    reqId?: string
    scopes?: unknown
    client?: unknown
    token?: unknown
    raw?: unknown
    accountRef?: unknown
  }
  if (request.command === "read" && typeof request.reqId === "string")
    void handleReadRequest(
      request as {
        reqId: string
        scopes?: unknown
        client?: unknown
        token?: unknown
        raw?: unknown
        accountRef?: unknown
      },
    )
}

/** Returns a host read request after checking current bridge consent. */
async function handleReadRequest(request: {
  reqId: string
  scopes?: unknown
  client?: unknown
  token?: unknown
  raw?: unknown
  accountRef?: unknown
}): Promise<void> {
  const result = await bridge.read(request)
  port?.postMessage({ command: "readResult", reqId: request.reqId, ...result })
}

/** Adds a validated host audit event to the extension's local history. */
async function saveHostAudit(value: unknown): Promise<void> {
  if (!value || typeof value !== "object") return
  const row = value as {
    at?: unknown
    action?: unknown
    scope?: unknown
    status?: unknown
  }
  if (
    typeof row.at !== "number" ||
    typeof row.action !== "string" ||
    typeof row.status !== "number"
  )
    return
  const { appendLogHistory } = await import("~/services/logging/logHistory")
  await appendLogHistory({
    id: crypto.randomUUID(),
    timestamp: row.at,
    level: row.status >= 400 ? "warn" : "info",
    context: "Unknown",
    scope: "native_bridge",
    message: `${row.action} ${row.status} (${typeof row.scope === "string" ? row.scope : "unknown scope"})`,
  })
}

/** Installs background-owned runtime handlers and resumes only the current browser session. */
export async function setupDevBridge(): Promise<void> {
  onRuntimeMessage((message, sender, sendResponse) => {
    if (sender.id !== getRuntimeId() || message?.action !== "devBridge")
      return undefined
    void handleBridgeAction(message).then(sendResponse, (error) =>
      sendResponse({ success: false, error: String(error) }),
    )
    return true
  })
  onPermissionsRemoved((permissions) => {
    if (permissions.permissions?.includes("nativeMessaging"))
      void configureBridge({ enabled: false })
  })
  onStorageChanged((_changes, area) => {
    if (area !== "local") return
    if (_changes[DEV_BRIDGE_ACCESS_KEY]) void bridge.revokeRaw()
    if (
      _changes.aah_dev_features_unlocked &&
      _changes.aah_dev_features_unlocked.newValue !== true
    ) {
      void configureBridge({ enabled: false })
      return
    }
    const changedKeys = Object.keys(_changes)
    if (
      changedKeys.length === 1 &&
      changedKeys[0] === STORAGE_KEYS.LOG_HISTORY &&
      isNativeBridgeAuditOnlyChange(
        _changes[STORAGE_KEYS.LOG_HISTORY] as {
          oldValue?: unknown
          newValue?: unknown
        },
      )
    )
      return
    if (!bridge.getState().enabled) return
    clearTimeout(publishTimer)
    publishTimer = setTimeout(() => {
      const state = bridge.getState()
      void publishBridgeState(state).catch(() => undefined)
    }, 2000)
  })
  const restoreVersion = bridge.getStateVersion()
  const rawAccessVersion = bridge.getRawAccessVersion()
  const revocation = await getLocalStorageValues(DEV_BRIDGE_REVOCATION_KEY)
  if (revocation[DEV_BRIDGE_REVOCATION_KEY] === true) return
  const session = await getSessionStorageValues(DEV_BRIDGE_SESSION_KEY)
  await bridge.restore(session[DEV_BRIDGE_SESSION_KEY], restoreVersion)
  const rawSession = await getSessionStorageValues(DEV_BRIDGE_RAW_SESSION_KEY)
  await bridge.restoreRaw(
    rawSession[DEV_BRIDGE_RAW_SESSION_KEY],
    rawAccessVersion,
  )
}

/** Detects audit-only history appends so they do not trigger another publication. */
function isNativeBridgeAuditOnlyChange(change: {
  oldValue?: unknown
  newValue?: unknown
}): boolean {
  const oldEntries = (change.oldValue as { entries?: unknown[] } | undefined)
    ?.entries
  const newEntries = (change.newValue as { entries?: unknown[] } | undefined)
    ?.entries
  if (!Array.isArray(oldEntries) || !Array.isArray(newEntries)) return false
  const oldIds = new Set<string>()
  for (const entry of oldEntries) {
    if (!entry || typeof entry !== "object") continue
    const id = (entry as { id?: unknown }).id
    if (typeof id === "string") oldIds.add(id)
  }
  const addedEntries = newEntries.filter(
    (entry): entry is Record<string, unknown> => {
      if (!entry || typeof entry !== "object") return false
      const id = (entry as { id?: unknown }).id
      return typeof id === "string" && !oldIds.has(id)
    },
  )
  return (
    addedEntries.length > 0 &&
    addedEntries.every((entry) => entry.scope === "native_bridge")
  )
}

/** Applies an authorized user action to the bridge session. */
async function handleBridgeAction(message: Record<string, unknown>) {
  if (message.operation === "state")
    return {
      success: true,
      state: bridge.getState(),
      hostConnected: Boolean(port && hostDirectory),
      installationId,
      directory: hostDirectory,
      hasAccessPassword: await hasAccessPassword(),
      rawAccess: await getRawAccessState(),
    }
  if (!(await isBridgeDeveloperUnlocked()))
    return { success: false, error: "DEV_MODE_LOCKED" }
  if (message.operation === "enable") {
    if (
      message.enabled === true &&
      !(await containsPermissions({ permissions: ["nativeMessaging"] }))
    )
      return { success: false, error: "NATIVE_PERMISSION_REQUIRED" }
    return configureBridge({ enabled: message.enabled === true })
  }
  if (
    message.operation === "scope" &&
    typeof message.scope === "string" &&
    typeof message.allowed === "boolean"
  ) {
    return configureBridge({
      scope: message.scope as BridgeScope,
      allowed: message.allowed,
    })
  }
  if (message.operation === "setAccessPassword") {
    if (
      typeof message.password !== "string" ||
      message.password.length < 12 ||
      message.password.length > 512
    )
      return { success: false, error: "ACCESS_PASSWORD_LENGTH" }
    await bridge.revokeRaw()
    await setLocalStorage({
      [DEV_BRIDGE_ACCESS_KEY]: await createAccessCredentialVerifier(
        message.password,
      ),
    })
    return { success: true, hasAccessPassword: true }
  }
  if (message.operation === "clearAccessPassword") {
    await bridge.revokeRaw()
    await removeLocalStorage(DEV_BRIDGE_ACCESS_KEY)
    return { success: true, hasAccessPassword: false }
  }
  if (message.operation === "rawAccounts") {
    const state = bridge.getState()
    if (!state.enabled || !state.scopes.includes("accounts"))
      return { success: false, error: "SCOPE_NOT_AUTHORIZED" }
    const { readRawBridgeAccounts } = await import("./data")
    return {
      success: true,
      accounts: await readRawBridgeAccounts(),
    }
  }
  if (message.operation === "unlockRaw") {
    try {
      const rawAccess = await bridge.unlockRaw(
        typeof message.accountId === "string" ? message.accountId : "",
      )
      return { success: true, rawAccess }
    } catch {
      return { success: false, error: "RAW_ACCESS_NOT_AUTHORIZED" }
    }
  }
  if (message.operation === "revokeRaw") {
    await bridge.revokeRaw()
    return { success: true }
  }
  if (
    message.operation === "redaction" &&
    (message.redaction === "redacted" || message.redaction === "masked")
  ) {
    return configureBridge({ redaction: message.redaction })
  }
  if (message.operation === "revoke") {
    const configured = await configureBridge({ enabled: false })
    if (!configured.success) return configured
    const state = configured.state
    await setSessionStorageValues({ [DEV_BRIDGE_SESSION_KEY]: state })
    return { success: true, state }
  }
  return { success: false, error: "INVALID_OPERATION" }
}

/** Keeps settings state synchronized and classifies failures from bridge reconfiguration. */
async function configureBridge(change: Parameters<DevBridge["configure"]>[0]) {
  const operation = ++configurationOperation
  try {
    return {
      success: true,
      state: await bridge.configure(change),
      hostConnected: Boolean(port && hostDirectory),
      installationId,
      directory: hostDirectory,
    }
  } catch (error) {
    let reason = classifyNativeHostError(error)
    if (!(await isBridgeDeveloperUnlocked())) reason = "DEV_MODE_LOCKED"
    else if (
      !(await containsPermissions({ permissions: ["nativeMessaging"] }))
    ) {
      reason = "NATIVE_PERMISSION_REQUIRED"
    }
    if (operation === configurationOperation && bridge.getState().enabled)
      await bridge.configure({ enabled: false })
    return {
      success: false,
      error: reason,
      state: bridge.getState(),
      hostConnected: Boolean(port && hostDirectory),
      installationId,
      directory: hostDirectory,
    }
  }
}

/** Checks whether a valid access-password verifier is configured. */
async function hasAccessPassword(): Promise<boolean> {
  const values = await getLocalStorageValues(DEV_BRIDGE_ACCESS_KEY)
  return isAccessCredentialVerifier(values[DEV_BRIDGE_ACCESS_KEY])
}

/** Returns the current unexpired raw-access grant from session storage. */
async function getRawAccessState(): Promise<RawBridgeAccess | undefined> {
  const values = await getSessionStorageValues(DEV_BRIDGE_RAW_SESSION_KEY)
  const access = values[DEV_BRIDGE_RAW_SESSION_KEY] as
    RawBridgeAccess | undefined
  return access && access.expiresAt > Date.now()
    ? { accountId: access.accountId, expiresAt: access.expiresAt }
    : undefined
}

/** Encrypts a published domain snapshot with a browser-session key. */
async function encryptSnapshot(
  scope: BridgeScope,
  data: unknown,
  generation: number,
) {
  const keyValues = await getSessionStorageValues(DEV_BRIDGE_SNAPSHOT_KEY)
  let encodedKey = keyValues[DEV_BRIDGE_SNAPSHOT_KEY]
  if (typeof encodedKey !== "string") {
    encodedKey = toBase64(crypto.getRandomValues(new Uint8Array(32)))
    if (
      !(await setSessionStorageValues({
        [DEV_BRIDGE_SNAPSHOT_KEY]: encodedKey,
      }))
    )
      throw new Error("SNAPSHOT_ENCRYPTION_UNAVAILABLE")
  }
  const key = await crypto.subtle.importKey(
    "raw",
    new Uint8Array(fromBase64(String(encodedKey))).buffer as ArrayBuffer,
    "AES-GCM",
    false,
    ["encrypt"],
  )
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: new Uint8Array(iv).buffer as ArrayBuffer },
    key,
    new TextEncoder().encode(JSON.stringify(data)),
  )
  return {
    schemaVersion: 1,
    scope,
    generation,
    updatedAt: Date.now(),
    encrypted: true,
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(ciphertext)),
  }
}

/** Encodes binary data for the JSON Native Messaging protocol. */
function toBase64(value: Uint8Array): string {
  return btoa(String.fromCharCode(...value))
}

/** Decodes binary data from the JSON Native Messaging protocol. */
function fromBase64(value: string): Uint8Array {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index++)
    bytes[index] = binary.charCodeAt(index)
  return bytes
}

/** Maps browser Native Messaging failures to actionable UI error identifiers. */
function classifyNativeHostError(error: unknown): string {
  const message = error instanceof Error ? error.message.toLowerCase() : ""
  if (message.includes("native messaging is unavailable"))
    return "NATIVE_UNAVAILABLE"
  if (message.includes("host not found")) return "HOST_NOT_FOUND"
  if (message.includes("permission") || message.includes("forbidden"))
    return "NATIVE_PERMISSION_REQUIRED"
  if (message.includes("did not respond")) return "HOST_START_TIMEOUT"
  if (message.includes("disconnected")) return "HOST_DISCONNECTED"
  return "HOST_CONNECT_FAILED"
}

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
import { encodeBytesBase64 } from "~/utils/core/base64"
import { isDevUnlocked } from "~/utils/core/devMode"

import {
  createAccessCredentialVerifier,
  isAccessCredentialVerifier,
  verifyAccessCredential,
} from "./accessCredential"
import {
  DevBridge,
  GrantIdentityUnavailableError,
  LEGACY_RAW_GRANT_FIELD,
} from "./bridge"
import type { RawBridgeAccess } from "./bridge"
import {
  ACCESS_PASSWORD_LENGTH,
  BRIDGE_ERROR,
  BRIDGE_OPERATION,
  BRIDGE_SCOPES,
  DEV_BRIDGE_ACCESS_KEY,
  DEV_BRIDGE_ACTION,
  DEV_BRIDGE_GRANT_KEY,
  DEV_BRIDGE_HOST,
  DEV_BRIDGE_INSTALLATION_KEY,
  DEV_BRIDGE_RAW_SESSION_KEY,
  DEV_BRIDGE_REVOCATION_KEY,
  DEV_BRIDGE_SESSION_KEY,
  DEV_BRIDGE_SNAPSHOT_KEY,
  DEV_UNLOCK_KEY,
  includesRawAccount,
  isBridgeRedaction,
  isBridgeScope,
  isGrantDuration,
  type BridgeReadRequest,
  type BridgeResponse,
  type BridgeScope,
  type BridgeState,
  type RawTarget,
} from "./contracts"
import { isRawTarget, partitionConsent } from "./grants"
import { decodeStoredRecord } from "./storedRecord"

const AUDIT_SCOPE = { Bridge: "native_bridge", Read: "native_read" } as const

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
let closing: Promise<void> | undefined
let expiryTimer: ReturnType<typeof setTimeout> | undefined
let publishTimer: ReturnType<typeof setTimeout> | undefined
let configurationOperation = 0
let revokingRaw:
  { version: number; result: Promise<BridgeResponse> } | undefined
let latestPublication:
  { generation: number; promise: Promise<void> } | undefined
const pendingPublicationCancellations = new Set<() => void>()
const bridge = new DevBridge({
  isUnlocked: isBridgeDeveloperUnlocked,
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
  readRawSelection: async () =>
    (await import("./data")).readRawBridgeSelection(),
  readGrantIdentity: async () => (await import("./data")).readGrantIdentity(),
  saveSession: async (state, grant) => {
    const { session, local } = partitionConsent(state, grant)
    try {
      // Durably retire the old authority before a session change can be observed.
      if (local) await setLocalStorage({ [DEV_BRIDGE_GRANT_KEY]: local })
      else await removeLocalStorage(DEV_BRIDGE_GRANT_KEY)
      const saved = await setSessionStorageValues({
        [DEV_BRIDGE_SESSION_KEY]: session,
      })
      if (!saved) {
        if (state.enabled) throw new Error("BRIDGE_SESSION_SAVE_FAILED")
        await removeSessionStorageValues(DEV_BRIDGE_SESSION_KEY)
      }
      await removeLocalStorage(DEV_BRIDGE_REVOCATION_KEY)
    } catch (error) {
      if (!state.enabled)
        await setLocalStorage({ [DEV_BRIDGE_REVOCATION_KEY]: true })
      throw error
    }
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
      scope: AUDIT_SCOPE.Read,
      message: `Native ${event.action} ${event.status} for ${event.scopes.length} scopes`,
    })
  },
  publish: async (state) => {
    scheduleExpiry(state)
    await publishBridgeState(state)
  },
  close: closeNativeBridge,
})

/** Arm the original absolute deadline, including after a failed replacement. */
function scheduleExpiry(state: BridgeState) {
  clearTimeout(expiryTimer)
  const deadline = Math.min(
    state.persistent?.expiresAt ?? Infinity,
    bridge.getRawAccess()?.expiresAt ?? Infinity,
  )
  if (Number.isFinite(deadline)) {
    expiryTimer = setTimeout(
      () => void bridge.validateGrant(),
      Math.max(0, deadline - Date.now()),
    )
  }
}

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
  if (closing) {
    await closing
    if (generation !== hostGeneration)
      return waitForReplacementPublication(generation)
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
    const key = state.scopes.length ? await getSnapshotKey() : undefined
    snapshots = key
      ? Object.fromEntries(
          await Promise.all(
            state.scopes.map(async (scope) => [
              scope,
              await encryptSnapshot(
                key,
                scope,
                await readBridgeDomain(scope, state.redaction),
                state.generation,
              ),
            ]),
          ),
        )
      : {}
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
  if (state.persistent || state.rawEnabled) {
    const valid = await bridge.validateGrant()
    if (generation !== hostGeneration)
      return waitForReplacementPublication(generation)
    if (!valid) throw new GrantIdentityUnavailableError()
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

/** Wait for an in-flight key creation before erasing the session key. */
function removeSnapshotKey() {
  return withExtensionStorageWriteLock(STORAGE_LOCKS.DEV_BRIDGE_SNAPSHOT, () =>
    removeSessionStorageValues(DEV_BRIDGE_SNAPSHOT_KEY),
  )
}

/** Removes snapshots and disconnects the browser-managed host process. */
export async function closeNativeBridge(): Promise<void> {
  clearTimeout(expiryTimer)
  clearTimeout(publishTimer)
  hostGeneration += 1
  for (const cancel of pendingPublicationCancellations) cancel()
  closing ??= disconnectHost().finally(() => {
    closing = undefined
  })
  await closing
}

/** Retire the port and key before any new publication can reuse them. */
async function disconnectHost() {
  const activePort = port
  if (!activePort) {
    await removeSnapshotKey()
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
  await removeSnapshotKey()
}

/** Handles host-side requests only after rechecking current consent in background. */
function handleNativeMessage(message: unknown): void {
  if (!message || typeof message !== "object") return
  if ((message as { command?: string }).command === "auditEvent") {
    void saveHostAudit((message as { entry?: unknown }).entry)
    return
  }
  const request = message as BridgeReadRequest & {
    command?: unknown
    reqId?: unknown
  }
  if (request.command === "read" && typeof request.reqId === "string")
    void handleReadRequest(request, request.reqId)
}

/** Returns a host read request after checking current bridge consent. */
async function handleReadRequest(
  request: BridgeReadRequest,
  reqId: string,
): Promise<void> {
  const caller = port
  const result = await bridge.read(request)
  if (caller !== port) return
  caller?.postMessage({
    command: "readResult",
    reqId,
    ...result,
  })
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
    scope: AUDIT_SCOPE.Bridge,
    message: `${row.action} ${row.status} (${typeof row.scope === "string" ? row.scope : "unknown scope"})`,
  })
}

/** Installs background-owned runtime handlers and restores either explicit local consent or the current session. */
export async function setupDevBridge(): Promise<void> {
  let startup = new AbortController()
  let enabling: Promise<BridgeResponse> | undefined
  let requireLocalGrant = false

  // A rejected attempt can still leave saved consent, e.g. if key removal
  // failed after disconnect. Re-read storage before acknowledging revocation.
  const beginRestore = (closing?: Promise<void>) => {
    const attempt = restoreBridge(startup.signal, requireLocalGrant, closing)
    void attempt.catch(() => {
      if (restoring === attempt)
        restoring = Promise.resolve(bridge.getStateVersion())
    })
    return attempt
  }
  const canRetry = (version: number | undefined) =>
    version === bridge.getStateVersion() && !startup.signal.aborted
  const afterRestore = async (
    message: Record<string, unknown>,
  ): Promise<BridgeResponse> => {
    const attempt = restoring
    if (canRetry(await attempt) && attempt === restoring)
      restoring = beginRestore()
    if (canRetry(await restoring))
      return { success: false, error: BRIDGE_ERROR.GrantIdentityUnavailable }
    if (message.operation === BRIDGE_OPERATION.State && enabling) await enabling
    return handleBridgeAction(message)
  }
  onRuntimeMessage((message, sender, sendResponse) => {
    if (sender.id !== getRuntimeId() || message?.action !== DEV_BRIDGE_ACTION)
      return undefined
    const result =
      message.operation === BRIDGE_OPERATION.State ||
      message.operation === BRIDGE_OPERATION.RevokeRaw
        ? afterRestore(message)
        : handleBridgeAction(message)
    if (
      message.operation === BRIDGE_OPERATION.Enable &&
      message.enabled === true
    ) {
      enabling = result
      const clear = () => {
        if (enabling === result) enabling = undefined
      }
      void result.then(clear, clear)
    }
    void result.then(sendResponse, (error) =>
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
    const { enabled, persistent, rawEnabled, generation } = bridge.getState()
    const grantChange = _changes[DEV_BRIDGE_GRANT_KEY]
    if (grantChange) {
      // Invalidate the captured record. A retry always reads fresh storage,
      // including a reduced grant written by startup itself. A deletion
      // before adoption must also cancel any deferred retry.
      startup.abort()
      if (grantChange.newValue || enabled) startup = new AbortController()
    }
    if (
      (persistent || bridge.getRawAccess()?.session === false) &&
      grantChange &&
      !grantChange.newValue
    ) {
      void checkRemovedGrant(generation)
      return
    }
    if (
      (persistent || rawEnabled) &&
      (_changes[STORAGE_KEYS.ACCOUNTS] ||
        _changes[DEV_BRIDGE_INSTALLATION_KEY] ||
        _changes[DEV_BRIDGE_ACCESS_KEY])
    ) {
      void bridge.validateGrant()
    } else if (_changes[DEV_BRIDGE_ACCESS_KEY]) void bridge.revokeRaw()
    if (
      _changes[DEV_UNLOCK_KEY] &&
      _changes[DEV_UNLOCK_KEY].newValue !== true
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
  /** Recheck the stored grant after a delayed deletion and any successor write. */
  async function checkRemovedGrant(generation: number) {
    await bridge.waitForCurrentCommit().catch(() => undefined)
    const stored = await getLocalStorageValues(DEV_BRIDGE_GRANT_KEY).catch(
      () => undefined,
    )
    if (generation !== bridge.getState().generation) return
    if (!stored) {
      // Share recovery with State and RevokeRaw. An unreadable record is not
      // proof that the replacement grant was removed.
      requireLocalGrant = true
      restoring = beginRestore(bridge.suspend())
    } else if (!stored[DEV_BRIDGE_GRANT_KEY])
      await configureBridge({ enabled: false })
  }

  let restoring: Promise<number | undefined> = beginRestore()
  await restoring
}

/** Restore previously granted access unless a local grant change overtakes startup. */
async function restoreBridge(
  signal: AbortSignal,
  requireLocalGrant: boolean,
  closing?: Promise<void>,
) {
  const restoreVersion = bridge.getStateVersion()
  const rawAccessVersion = bridge.getRawAccessVersion()
  if (closing) {
    await closing.catch(() => undefined)
    if (signal.aborted || restoreVersion !== bridge.getStateVersion()) return
  }
  const local = await getLocalStorageValues([
    DEV_BRIDGE_REVOCATION_KEY,
    DEV_BRIDGE_GRANT_KEY,
  ])
  if (local[DEV_BRIDGE_REVOCATION_KEY] === true) return
  if (requireLocalGrant && !local[DEV_BRIDGE_GRANT_KEY]) {
    if (restoreVersion === bridge.getStateVersion() && !signal.aborted)
      await bridge.configure({ enabled: false })
    return
  }
  const session = await getSessionStorageValues(DEV_BRIDGE_SESSION_KEY)
  const result = await bridge.restore(
    session[DEV_BRIDGE_SESSION_KEY],
    restoreVersion,
    local[DEV_BRIDGE_GRANT_KEY],
    signal,
  )
  if (result !== undefined) return result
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
  const entries = (value: unknown) =>
    (decodeStoredRecord(value) as { entries?: unknown[] } | null)?.entries
  const oldEntries =
    change.oldValue === undefined ? [] : entries(change.oldValue)
  const newEntries = entries(change.newValue)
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
    addedEntries.every(
      (entry) =>
        entry.scope === AUDIT_SCOPE.Bridge || entry.scope === AUDIT_SCOPE.Read,
    )
  )
}

/** Replacing the password invalidates all grants bound to its verifier. */
async function revokeRawConsent() {
  if (bridge.getState().persistent || bridge.getRawAccess()?.session === false)
    await bridge.configure({ enabled: false })
  else await bridge.revokeRaw()
}

/** Resolve the current display label without returning raw fields or hiding revocation on read failure. */
async function loadGrantedAccounts(target: RawTarget) {
  try {
    const { readRawBridgeAccounts } = await import("./data")
    const candidates = await readRawBridgeAccounts()
    return {
      totalAccounts: candidates.length,
      accounts: candidates.filter((account) =>
        includesRawAccount(target, account.accountId),
      ),
    }
  } catch {
    return undefined
  }
}

/** Applies an authorized user action to the bridge session. */
async function handleBridgeAction(
  message: Record<string, unknown>,
): Promise<BridgeResponse> {
  if (message.operation === BRIDGE_OPERATION.State) {
    while (true) {
      const state = bridge.getState()
      const rawVersion = bridge.getRawAccessVersion()
      const valid = await bridge.validateGrant()
      const raw = bridge.getRawAccess()
      const granted = raw ? await loadGrantedAccounts(raw) : undefined
      const hasPassword = await hasAccessPassword()
      if (
        state.generation !== bridge.getState().generation ||
        rawVersion !== bridge.getRawAccessVersion() ||
        Boolean(raw) !== Boolean(bridge.getRawAccess())
      )
        continue
      if (!valid && state.enabled)
        return { success: false, error: BRIDGE_ERROR.BridgeNotAuthorized }
      return {
        accounts: granted?.accounts,
        totalAccounts: granted?.totalAccounts,
        success: true,
        state,
        hostConnected: Boolean(port && hostDirectory),
        installationId,
        directory: hostDirectory,
        hasAccessPassword: hasPassword,
        rawAccess: raw,
      }
    }
  }
  if (!(await isBridgeDeveloperUnlocked()))
    return { success: false, error: BRIDGE_ERROR.DevModeLocked }
  if (message.operation === BRIDGE_OPERATION.Enable) {
    if (
      message.enabled === true &&
      !(await containsPermissions({ permissions: ["nativeMessaging"] }))
    )
      return { success: false, error: BRIDGE_ERROR.NativePermissionRequired }
    return configureBridge({ enabled: message.enabled === true })
  }
  if (
    message.operation === BRIDGE_OPERATION.Scope &&
    (message.all === true || isBridgeScope(message.scope)) &&
    typeof message.allowed === "boolean"
  ) {
    if (message.all === true)
      return configureBridge({
        scopes: message.allowed ? [...BRIDGE_SCOPES] : [],
      })
    return configureBridge({
      scope: message.scope as BridgeScope,
      allowed: message.allowed,
    })
  }
  if (message.operation === BRIDGE_OPERATION.GrantDomains) {
    const { duration, scopes } = message
    if (
      !isGrantDuration(duration) ||
      !Array.isArray(scopes) ||
      !scopes.every(isBridgeScope)
    )
      return { success: false, error: BRIDGE_ERROR.InvalidOperation }
    return configureBridge({ duration, scopes })
  }
  if (message.operation === BRIDGE_OPERATION.SetAccessPassword) {
    if (
      typeof message.password !== "string" ||
      message.password.length < ACCESS_PASSWORD_LENGTH.Min ||
      message.password.length > ACCESS_PASSWORD_LENGTH.Max
    )
      return { success: false, error: BRIDGE_ERROR.AccessPasswordLength }
    await revokeRawConsent()
    const credential = await createAccessCredentialVerifier(message.password)
    await setLocalStorage({ [DEV_BRIDGE_ACCESS_KEY]: credential })
    return {
      success: true,
      hasAccessPassword: true,
      passwordRevision: credential.salt,
      state: bridge.getState(),
    }
  }
  if (message.operation === BRIDGE_OPERATION.ClearAccessPassword) {
    await revokeRawConsent()
    await removeLocalStorage(DEV_BRIDGE_ACCESS_KEY)
    return { success: true, hasAccessPassword: false, state: bridge.getState() }
  }
  if (message.operation === BRIDGE_OPERATION.RawAccounts) {
    const state = bridge.getState()
    if (
      !state.enabled ||
      (!state.scopes.includes("accounts") &&
        !(message.explicit === true && (await hasAccessPassword())))
    )
      return { success: false, error: BRIDGE_ERROR.ScopeNotAuthorized }
    const { readRawBridgeSelection } = await import("./data")
    return { success: true, ...(await readRawBridgeSelection()) }
  }
  if (message.operation === BRIDGE_OPERATION.UnlockRaw) {
    const { selectionIdentity } = message
    if (typeof selectionIdentity !== "string" || !selectionIdentity)
      return { success: false, error: BRIDGE_ERROR.RawSelectionChanged }
    if (message.duration !== undefined) {
      const { duration } = message
      if (!isGrantDuration(duration) || !isRawTarget(message))
        return { success: false, error: BRIDGE_ERROR.InvalidOperation }
      const raw =
        "accountIds" in message
          ? { accountIds: [...message.accountIds], duration }
          : "accountId" in message
            ? { accountId: message.accountId, duration }
            : { allAccounts: true as const, duration }
      return configureBridge({ raw, selectionIdentity })
    }
    try {
      const rawAccess = await bridge.unlockRaw(
        typeof message.accountId === "string" ? message.accountId : "",
        selectionIdentity,
      )
      return { success: true, rawAccess }
    } catch (error) {
      if (
        error instanceof Error &&
        error.message === BRIDGE_ERROR.RawSelectionChanged
      )
        return { success: false, error: BRIDGE_ERROR.RawSelectionChanged }
      return { success: false, error: BRIDGE_ERROR.RawAccessNotAuthorized }
    }
  }
  if (message.operation === BRIDGE_OPERATION.RevokeRaw) {
    const version = bridge.getRawAccessVersion()
    const { rawEnabled } = bridge.getState()
    // Other tabs can still see the old target while its removal is saving.
    if (revokingRaw && (!rawEnabled || revokingRaw.version === version))
      return revokingRaw.result
    if (rawEnabled) {
      const result = configureBridge({ raw: null })
      revokingRaw = { version, result }
      try {
        return await result
      } finally {
        if (revokingRaw?.result === result) revokingRaw = undefined
      }
    }
    await bridge.revokeRaw()
    return { success: true, state: bridge.getState() }
  }
  if (
    message.operation === BRIDGE_OPERATION.Redaction &&
    isBridgeRedaction(message.redaction)
  ) {
    return configureBridge({ redaction: message.redaction })
  }
  if (message.operation === BRIDGE_OPERATION.Revoke) {
    return configureBridge({ enabled: false })
  }
  return { success: false, error: BRIDGE_ERROR.InvalidOperation }
}

/** Keeps settings state synchronized and classifies failures from bridge reconfiguration. */
async function configureBridge(change: Parameters<DevBridge["configure"]>[0]) {
  const operation = ++configurationOperation
  try {
    return {
      success: true,
      state: await bridge.configure(change),
      rawAccess: bridge.getRawAccess(),
      hostConnected: Boolean(port && hostDirectory),
      installationId,
      directory: hostDirectory,
    }
  } catch (error) {
    if (error instanceof GrantIdentityUnavailableError)
      scheduleExpiry(bridge.getState())
    if (
      error instanceof Error &&
      (error.message === BRIDGE_ERROR.RawSelectionChanged ||
        error.message === BRIDGE_ERROR.ConsentChanged ||
        error.message === BRIDGE_ERROR.GrantIdentityUnavailable)
    )
      return {
        success: false,
        error: error.message,
        state: bridge.getState(),
      }
    let reason = classifyNativeHostError(error)
    if (!(await isBridgeDeveloperUnlocked()))
      reason = BRIDGE_ERROR.DevModeLocked
    else if (
      !(await containsPermissions({ permissions: ["nativeMessaging"] }))
    ) {
      reason = BRIDGE_ERROR.NativePermissionRequired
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

/** Initialize once before any domain in the publication starts encrypting. */
async function getSnapshotKey() {
  const encodedKey = await withExtensionStorageWriteLock(
    STORAGE_LOCKS.DEV_BRIDGE_SNAPSHOT,
    async () => {
      const keyValues = await getSessionStorageValues(DEV_BRIDGE_SNAPSHOT_KEY)
      let encodedKey = keyValues[DEV_BRIDGE_SNAPSHOT_KEY]
      if (typeof encodedKey !== "string") {
        encodedKey = encodeBytesBase64(
          crypto.getRandomValues(new Uint8Array(32)),
        )
        if (
          !(await setSessionStorageValues({
            [DEV_BRIDGE_SNAPSHOT_KEY]: encodedKey,
          }))
        )
          throw new Error("SNAPSHOT_ENCRYPTION_UNAVAILABLE")
      }
      return encodedKey
    },
  )
  return crypto.subtle.importKey(
    "raw",
    new Uint8Array(fromBase64(String(encodedKey))).buffer as ArrayBuffer,
    "AES-GCM",
    false,
    ["encrypt"],
  )
}

/** Encrypts a published domain snapshot with a browser-session key. */
async function encryptSnapshot(
  key: CryptoKey,
  scope: BridgeScope,
  data: unknown,
  generation: number,
) {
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
    iv: encodeBytesBase64(iv),
    ciphertext: encodeBytesBase64(new Uint8Array(ciphertext)),
  }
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
    return BRIDGE_ERROR.NativeUnavailable
  if (message.includes("host not found")) return BRIDGE_ERROR.HostNotFound
  if (message.includes("permission") || message.includes("forbidden"))
    return BRIDGE_ERROR.NativePermissionRequired
  if (message.includes("did not respond")) return BRIDGE_ERROR.HostStartTimeout
  if (message.includes("disconnected")) return BRIDGE_ERROR.HostDisconnected
  return BRIDGE_ERROR.HostConnectFailed
}

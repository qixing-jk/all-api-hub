import { useCallback, useEffect, useRef, useState } from "react"

import {
  BRIDGE_ERROR,
  BRIDGE_OPERATION,
  closedBridgeState,
  DEV_BRIDGE_ACCESS_KEY,
  DEV_BRIDGE_ACTION,
  DEV_BRIDGE_GRANT_KEY,
  DEV_BRIDGE_SESSION_KEY,
  GRANT_KIND,
  type BridgeOperation,
  type BridgeResponse,
} from "~/services/devBridge/contracts"
import {
  containsPermissions,
  onPermissionsAdded,
  onPermissionsRemoved,
  PERMISSION_OPERATION_FAILURE_REASONS,
  requestPermissionsDetailed,
} from "~/utils/browser/permissions"
import { getRuntimeId } from "~/utils/browser/runtime"
import { sendRuntimeMessage } from "~/utils/browser/runtimeMessages"
import { onStorageChanged } from "~/utils/browser/storage"
import { useDevUnlocked } from "~/utils/core/devMode"

const NATIVE_MESSAGING = "nativeMessaging"
const NATIVE_PERMISSION: browser.permissions.Permissions = {
  permissions: [NATIVE_MESSAGING],
}

const FAILURE_SOURCE = {
  Permission: "permission",
  Enable: "enable",
  Operation: "operation",
} as const

export const NOTICE = {
  Revoked: "REVOKED",
  RawRevoked: GRANT_KIND.Raw,
  DomainsRevoked: GRANT_KIND.Domains,
  PasswordChanged: "PASSWORD_CHANGED",
} as const

/** Coordinate bridge writes, storage notifications and the latest valid state read. */
export function useDevBridgeSettings() {
  const isUnlocked = useDevUnlocked()
  const [state, setState] = useState(closedBridgeState)
  const [directory, setDirectory] = useState<string>()
  const [hostConnected, setHostConnected] = useState(false)
  const [hasAccessPassword, setHasAccessPassword] = useState(false)
  const [installationId, setInstallationId] = useState<string>()
  const [observedRevision, setObservedRevision] = useState<string | null>()
  const activeRefresh = useRef<symbol | null>(null)
  const [accounts, setAccounts] = useState<BridgeResponse["accounts"]>([])
  const [totalAccounts, setTotalAccounts] = useState<number>()
  const [rawAccess, setRawAccess] = useState<BridgeResponse["rawAccess"]>()
  const [pending, setPending] = useState(false)
  const [permissionPending, setPermissionPending] = useState(false)
  const [failure, setFailure] = useState<{
    code: string
    source: (typeof FAILURE_SOURCE)[keyof typeof FAILURE_SOURCE]
  }>()
  const [notice, setNotice] = useState<(typeof NOTICE)[keyof typeof NOTICE]>()
  const extensionId = getRuntimeId()
  const browser = getNativeBridgeBrowser()
  const [hasNativePermission, setHasNativePermission] = useState<boolean>()
  const permissionRead = useRef<symbol | null>(null)
  const [enabling, setEnabling] = useState(false)

  useEffect(() => {
    if (!isUnlocked || !browser) return
    const request = Symbol()
    permissionRead.current = request
    // A later permission event or explicit request takes precedence over this read.
    void containsPermissions(NATIVE_PERMISSION).then((granted) => {
      if (permissionRead.current === request) setHasNativePermission(granted)
    })
    const added = onPermissionsAdded(({ permissions }) => {
      if (!permissions?.includes(NATIVE_MESSAGING)) return
      permissionRead.current = null
      setHasNativePermission(true)
      setFailure((previous) =>
        previous?.source === FAILURE_SOURCE.Permission &&
        previous.code === BRIDGE_ERROR.NativePermissionRequired
          ? undefined
          : previous,
      )
    })
    const removed = onPermissionsRemoved(({ permissions }) => {
      if (!permissions?.includes(NATIVE_MESSAGING)) return
      permissionRead.current = null
      setHasNativePermission(false)
    })
    return () => {
      permissionRead.current = null
      added()
      removed()
    }
  }, [isUnlocked, browser])

  const refresh = useCallback(async () => {
    const request = Symbol()
    activeRefresh.current = request
    const result = await sendRuntimeMessage<BridgeResponse>({
      action: DEV_BRIDGE_ACTION,
      operation: BRIDGE_OPERATION.State,
    }).catch(() => undefined)
    if (request !== activeRefresh.current || !result?.success || !result.state)
      return
    setState(result.state)
    setInstallationId(result.installationId)
    setDirectory(result.directory)
    setHostConnected(Boolean(result.hostConnected))
    if (result.state.enabled && result.hostConnected) {
      // Another page may have connected. Its success says nothing about a failed grant or revoke.
      setFailure((previous) =>
        previous?.source === FAILURE_SOURCE.Operation ? previous : undefined,
      )
    }
    setHasAccessPassword(Boolean(result.hasAccessPassword))
    setRawAccess(result.rawAccess)
    setAccounts(result.accounts ?? [])
    setTotalAccounts(result.totalAccounts)
  }, [])
  useEffect(() => {
    if (!isUnlocked) return
    void refresh()
    const unsubscribe = onStorageChanged((changes, area) => {
      if (area === "local" && changes[DEV_BRIDGE_ACCESS_KEY]) {
        const record = changes[DEV_BRIDGE_ACCESS_KEY].newValue as
          { salt?: string } | undefined
        setObservedRevision(record?.salt ?? null)
      }
      if (
        (area === "local" &&
          (changes[DEV_BRIDGE_GRANT_KEY] || changes[DEV_BRIDGE_ACCESS_KEY])) ||
        (area === "session" && changes[DEV_BRIDGE_SESSION_KEY])
      )
        void refresh()
    })
    return () => {
      activeRefresh.current = null
      unsubscribe()
    }
  }, [isUnlocked, refresh])

  const resetBridge = async () => {
    if (state.enabled) {
      const result = await update(BRIDGE_OPERATION.Enable, { enabled: false })
      if (!result?.success) return { ok: false as const }
    }
    if (hasAccessPassword) {
      const result = await update(BRIDGE_OPERATION.ClearAccessPassword)
      if (!result?.success) return { ok: false as const }
    }
    return { ok: true as const }
  }

  const update = async (
    operation: BridgeOperation,
    values: Record<string, unknown> = {},
  ) => {
    const handlesErrorLocally =
      operation === BRIDGE_OPERATION.SetAccessPassword ||
      operation === BRIDGE_OPERATION.RawAccounts
    // RawAccounts only reads choices and cannot replace a pending state refresh.
    if (operation !== BRIDGE_OPERATION.RawAccounts) activeRefresh.current = null
    setPending(true)
    const source =
      operation === BRIDGE_OPERATION.Enable && values.enabled === true
        ? FAILURE_SOURCE.Enable
        : FAILURE_SOURCE.Operation
    setFailure(undefined)
    setNotice(undefined)
    try {
      const result = await sendRuntimeMessage<BridgeResponse>({
        action: DEV_BRIDGE_ACTION,
        operation,
        ...values,
      })
      if (!result?.success) {
        if (result?.state) {
          setState(result.state)
          if (!result.state.enabled) setRawAccess(undefined)
        }
        if (result?.hostConnected !== undefined)
          setHostConnected(result.hostConnected)
        if (result && "directory" in result) setDirectory(result.directory)
        if (
          !handlesErrorLocally &&
          result?.error !== BRIDGE_ERROR.RawSelectionChanged &&
          result?.error !== BRIDGE_ERROR.ConsentChanged
        )
          setFailure({
            code: result?.error ?? BRIDGE_ERROR.HostConnectFailed,
            source,
          })
        return result
      }
      if (result.state) {
        setState(result.state)
        if (
          !result.state.enabled ||
          operation === BRIDGE_OPERATION.SetAccessPassword ||
          (!result.state.rawEnabled &&
            !result.state.scopes.includes("accounts"))
        )
          setRawAccess(undefined)
      }
      if (result.installationId) setInstallationId(result.installationId)
      if (result.directory) setDirectory(result.directory)
      if (result.hostConnected !== undefined)
        setHostConnected(result.hostConnected)
      if (operation === BRIDGE_OPERATION.Revoke) setDirectory(undefined)
      if (result.hasAccessPassword !== undefined)
        setHasAccessPassword(result.hasAccessPassword)
      if (result.rawAccess !== undefined) setRawAccess(result.rawAccess)
      if (result.accounts) {
        setAccounts(result.accounts)
        setTotalAccounts(result.totalAccounts ?? result.accounts.length)
      }
      if (operation === BRIDGE_OPERATION.Revoke) setNotice(NOTICE.Revoked)
      if (operation === BRIDGE_OPERATION.RevokeRaw) {
        setRawAccess(undefined)
        setNotice(NOTICE.RawRevoked)
      }
      if (
        operation === BRIDGE_OPERATION.Scope &&
        state.scopes.length &&
        result.state?.scopes.length === 0
      )
        setNotice(NOTICE.DomainsRevoked)
      if (
        operation === BRIDGE_OPERATION.SetAccessPassword &&
        (state.persistent || state.rawEnabled || rawAccess) &&
        result.hasAccessPassword
      )
        setNotice(NOTICE.PasswordChanged)
      return result
    } catch {
      if (!handlesErrorLocally)
        setFailure({ code: BRIDGE_ERROR.HostConnectFailed, source })
      void refresh()
      return undefined
    } finally {
      setPending(false)
    }
  }

  const toggleBridge = async (enabled: boolean) => {
    if (enabled) {
      if (!browser) {
        setFailure({
          code: BRIDGE_ERROR.NativeUnavailable,
          source: FAILURE_SOURCE.Permission,
        })
        return
      }
      setFailure(undefined)
      setPermissionPending(true)
      let permission: Awaited<ReturnType<typeof requestPermissionsDetailed>>
      try {
        permission = await requestPermissionsDetailed(NATIVE_PERMISSION)
        permissionRead.current = null
        setHasNativePermission(permission.success)
      } finally {
        setPermissionPending(false)
      }
      if (!permission.success) {
        setFailure({
          source: FAILURE_SOURCE.Permission,
          code:
            permission.failureReason ===
            PERMISSION_OPERATION_FAILURE_REASONS.ApiException
              ? BRIDGE_ERROR.NativeUnavailable
              : BRIDGE_ERROR.NativePermissionRequired,
        })
        return
      }
    }
    setEnabling(enabled)
    try {
      await update(BRIDGE_OPERATION.Enable, { enabled })
    } finally {
      setEnabling(false)
    }
  }

  const savePassword = (password: string) => {
    // The storage event may arrive on either side of the write reply.
    setObservedRevision(undefined)
    return update(BRIDGE_OPERATION.SetAccessPassword, { password })
  }

  return {
    isUnlocked,
    state,
    browser,
    browserName: Object.keys(REGISTRATION_BROWSER).find(
      (name) => name.toLowerCase() === browser,
    ),
    extensionId,
    hasNativePermission,
    enabling,
    connectionLost:
      state.enabled &&
      !hostConnected &&
      !enabling &&
      !permissionPending &&
      !failure?.code,
    directory,
    hostConnected,
    hasAccessPassword,
    installationId,
    observedRevision,
    accounts,
    totalAccounts,
    rawAccess,
    pending,
    permissionPending,
    error: failure?.code,
    notice,
    refresh,
    update,
    resetBridge,
    toggleBridge,
    savePassword,
  }
}

export const REGISTRATION_BROWSER = {
  Chrome: "chrome",
  Edge: "edge",
  Firefox: "firefox",
} as const

/** Identifies the supported browser for the native-host registration command. */
function getNativeBridgeBrowser() {
  const userAgent = navigator.userAgent
  if (/Android|Mobile|iPhone|iPad|iPod/i.test(userAgent)) return undefined
  if (/Firefox\//.test(userAgent)) return REGISTRATION_BROWSER.Firefox
  if (/Edg\//.test(userAgent)) return REGISTRATION_BROWSER.Edge
  if (/Chrome\//.test(userAgent)) return REGISTRATION_BROWSER.Chrome
  return undefined
}

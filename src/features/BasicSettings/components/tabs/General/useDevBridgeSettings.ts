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
import { requestPermissionsDetailed } from "~/utils/browser/permissions"
import { getRuntimeId } from "~/utils/browser/runtime"
import { sendRuntimeMessage } from "~/utils/browser/runtimeMessages"
import { onStorageChanged } from "~/utils/browser/storage"
import { useDevUnlocked } from "~/utils/core/devMode"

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
  const [error, setError] = useState<string>()
  const [notice, setNotice] = useState<(typeof NOTICE)[keyof typeof NOTICE]>()
  const extensionId = getRuntimeId()
  const browser = getNativeBridgeBrowser()
  const registrationCommand =
    browser && extensionId
      ? `pnpm dev:bridge:register -- --browser ${browser} --extension-id ${extensionId}`
      : undefined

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
    activeRefresh.current = null
    setPending(true)
    setError(undefined)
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
          setError(result?.error ?? BRIDGE_ERROR.HostConnectFailed)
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
      if (!handlesErrorLocally) setError(BRIDGE_ERROR.HostConnectFailed)
      void refresh()
      return undefined
    } finally {
      setPending(false)
    }
  }

  const toggleBridge = async (enabled: boolean) => {
    if (enabled) {
      if (!browser) {
        setError(BRIDGE_ERROR.NativeUnavailable)
        return
      }
      setError(undefined)
      setPermissionPending(true)
      let permission: Awaited<ReturnType<typeof requestPermissionsDetailed>>
      try {
        permission = await requestPermissionsDetailed({
          permissions: [
            "nativeMessaging",
          ] as browser._manifest.OptionalPermission[],
        })
      } finally {
        setPermissionPending(false)
      }
      if (!permission.success) {
        setError(
          permission.failureReason === "api_exception"
            ? BRIDGE_ERROR.NativeUnavailable
            : BRIDGE_ERROR.NativePermissionRequired,
        )
        return
      }
    }
    await update(BRIDGE_OPERATION.Enable, { enabled })
  }

  const savePassword = (password: string) => {
    // The storage event may arrive on either side of the write reply.
    setObservedRevision(undefined)
    return update(BRIDGE_OPERATION.SetAccessPassword, { password })
  }

  return {
    isUnlocked,
    state,
    registrationCommand,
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
    error,
    notice,
    refresh,
    update,
    resetBridge,
    toggleBridge,
    savePassword,
  }
}

const REGISTRATION_BROWSER = {
  Chrome: "chrome",
  Edge: "edge",
  Firefox: "firefox",
} as const

/** Identifies the supported browser for the native-host registration command. */
function getNativeBridgeBrowser() {
  const userAgent = navigator.userAgent
  if (/Firefox\//.test(userAgent)) return REGISTRATION_BROWSER.Firefox
  if (/Edg\//.test(userAgent)) return REGISTRATION_BROWSER.Edge
  if (/Chrome\//.test(userAgent)) return REGISTRATION_BROWSER.Chrome
  return undefined
}

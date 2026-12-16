import { Copy, CopyCheck, KeyRound, ShieldAlert } from "lucide-react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

import {
  Button,
  InlineMessage,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
} from "~/components/ui"
import { SETTINGS_ANCHORS } from "~/constants/settingsAnchors"
import { PreferenceSettingSection as SettingSection } from "~/features/BasicSettings/components/shared/PreferenceSettingSection"
import {
  ACCESS_PASSWORD_LENGTH,
  BRIDGE_ERROR,
  BRIDGE_OPERATION,
  BRIDGE_REDACTION,
  closedBridgeState,
  DEV_BRIDGE_ACCESS_KEY,
  DEV_BRIDGE_GRANT_KEY,
  DEV_BRIDGE_SESSION_KEY,
  GRANT_END_REASON,
  GRANT_KIND,
  type BridgeOperation,
  type BridgeResponse,
} from "~/services/devBridge/contracts"
import { requestPermissionsDetailed } from "~/utils/browser/permissions"
import { getRuntimeId } from "~/utils/browser/runtime"
import { sendRuntimeMessage } from "~/utils/browser/runtimeMessages"
import { onStorageChanged } from "~/utils/browser/storage"
import { useDevUnlocked } from "~/utils/core/devMode"

import { DevBridgeAccess } from "./DevBridgeAccess"

const NOTICE = {
  Revoked: "REVOKED",
  RawRevoked: GRANT_KIND.Raw,
  DomainsRevoked: GRANT_KIND.Domains,
  PasswordChanged: "PASSWORD_CHANGED",
} as const

/** Keeps the optional data bridge discoverable only after developer mode is unlocked. */
export default function DevBridgeSettings() {
  const { t } = useTranslation("settings")
  const isUnlocked = useDevUnlocked()
  const [state, setState] = useState(closedBridgeState)
  const [directory, setDirectory] = useState<string>()
  const [hostConnected, setHostConnected] = useState(false)
  const [hasAccessPassword, setHasAccessPassword] = useState(false)
  const [accessPassword, setAccessPassword] = useState("")
  const [accounts, setAccounts] = useState<BridgeResponse["accounts"]>([])
  const [rawAccess, setRawAccess] = useState<BridgeResponse["rawAccess"]>()
  const [pending, setPending] = useState(false)
  const [permissionPending, setPermissionPending] = useState(false)
  const [error, setError] = useState<string>()
  const [notice, setNotice] = useState<(typeof NOTICE)[keyof typeof NOTICE]>()
  const [copiedValue, setCopiedValue] = useState<string>()
  const extensionId = getRuntimeId()
  const browser = getNativeBridgeBrowser()
  const registrationCommand =
    browser && extensionId
      ? `pnpm dev:bridge:register -- --browser ${browser} --extension-id ${extensionId}`
      : undefined

  useEffect(() => {
    if (!isUnlocked) return
    let disposed = false
    const refresh = async () => {
      const result = await sendRuntimeMessage<BridgeResponse>({
        action: "devBridge",
        operation: BRIDGE_OPERATION.State,
      })
      if (disposed || !result?.success || !result.state) return
      setState(result.state)
      setDirectory(result.directory)
      setHostConnected(Boolean(result.hostConnected))
      setHasAccessPassword(Boolean(result.hasAccessPassword))
      setRawAccess(result.rawAccess)
      if (result.accounts) setAccounts(result.accounts)
    }
    void refresh()
    const unsubscribe = onStorageChanged((changes, area) => {
      if (
        (area === "local" &&
          (changes[DEV_BRIDGE_GRANT_KEY] || changes[DEV_BRIDGE_ACCESS_KEY])) ||
        (area === "session" && changes[DEV_BRIDGE_SESSION_KEY])
      )
        void refresh()
    })
    return () => {
      disposed = true
      unsubscribe()
    }
  }, [isUnlocked])

  if (!isUnlocked) return null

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
    setPending(true)
    setError(undefined)
    setNotice(undefined)
    try {
      const result = await sendRuntimeMessage<BridgeResponse>({
        action: "devBridge",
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
      if (result.directory) setDirectory(result.directory)
      if (result.hostConnected !== undefined)
        setHostConnected(result.hostConnected)
      if (operation === BRIDGE_OPERATION.Revoke) setDirectory(undefined)
      if (result.hasAccessPassword !== undefined)
        setHasAccessPassword(result.hasAccessPassword)
      if (result.rawAccess !== undefined) setRawAccess(result.rawAccess)
      if (result.accounts) setAccounts(result.accounts)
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
      setError(BRIDGE_ERROR.HostConnectFailed)
      void sendRuntimeMessage<BridgeResponse>({
        action: "devBridge",
        operation: BRIDGE_OPERATION.State,
      }).then((result) => {
        if (!result?.success) return
        if (result.state) setState(result.state)
        setHostConnected(Boolean(result.hostConnected))
        setDirectory(result.directory)
        setRawAccess(result.rawAccess)
      })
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

  const errorMessage =
    error === BRIDGE_ERROR.HostNotFound
      ? t("devBridge.hostMissing")
      : error === BRIDGE_ERROR.NativePermissionRequired
        ? t("devBridge.permissionRequired")
        : error === BRIDGE_ERROR.NativeUnavailable
          ? t("devBridge.nativeUnavailable")
          : error === BRIDGE_ERROR.HostStartTimeout
            ? t("devBridge.hostStartTimeout")
            : error === BRIDGE_ERROR.HostDisconnected
              ? t("devBridge.hostDisconnected")
              : error === BRIDGE_ERROR.AccessPasswordLength
                ? t("devBridge.passwordLength")
                : error === BRIDGE_ERROR.DevModeLocked
                  ? t("devBridge.devModeRequired")
                  : error === BRIDGE_ERROR.GrantIdentityUnavailable
                    ? t("messages.runtimeRequestFailed")
                    : error
                      ? t("devBridge.connectionFailed")
                      : undefined

  return (
    <SettingSection
      id={SETTINGS_ANCHORS.DEV_BRIDGE}
      title={t("devBridge.title")}
      description={t("devBridge.description")}
      onReset={resetBridge}
      resetDisabled={!state.enabled && !hasAccessPassword}
      resetRequiresConfirmation={true}
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-4 border-b border-border pb-3">
          <div className="min-w-0">
            <div className="text-sm font-medium">{t("devBridge.enabled")}</div>
            <div className="text-xs text-muted-foreground">
              {t("devBridge.scopeHelp")}
            </div>
          </div>
          <Switch
            aria-label={t("devBridge.enabled")}
            checked={state.enabled}
            disabled={pending || permissionPending}
            onChange={toggleBridge}
          />
        </div>

        {permissionPending ? (
          <InlineMessage role="status" size="sm">
            {t("devBridge.permissionRequired")}
          </InlineMessage>
        ) : null}

        {errorMessage ? (
          <div className="space-y-2">
            <InlineMessage role="alert" tone="destructive" size="sm">
              {errorMessage}
            </InlineMessage>
            {error === BRIDGE_ERROR.HostNotFound && registrationCommand ? (
              <div className="flex min-w-0 items-start gap-2">
                <code className="min-w-0 flex-1 rounded bg-muted px-2 py-1 font-mono text-xs break-all text-foreground">
                  {registrationCommand}
                </code>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => void copyValue(registrationCommand)}
                >
                  {t("devBridge.copyCommand")}
                </Button>
              </div>
            ) : null}
            {error !== BRIDGE_ERROR.DevModeLocked &&
            error !== BRIDGE_ERROR.GrantIdentityUnavailable ? (
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={pending}
                onClick={() => void toggleBridge(true)}
              >
                {t("devBridge.retry")}
              </Button>
            ) : null}
          </div>
        ) : null}

        {!state.enabled ? (
          <>
            {state.grantEndReason ? (
              <InlineMessage role="status" size="sm" tone="warning">
                {state.grantEndReason === GRANT_END_REASON.Expired
                  ? t("devBridge.grantExpired")
                  : t("devBridge.grantInvalidated")}
              </InlineMessage>
            ) : notice === NOTICE.PasswordChanged ? (
              <InlineMessage role="status" size="sm" tone="success">
                {t("devBridge.passwordChanged")}
              </InlineMessage>
            ) : (
              <InlineMessage role="note" size="sm">
                {t("devBridge.prerequisites")}
              </InlineMessage>
            )}
            {notice === NOTICE.Revoked ? (
              <InlineMessage role="status" size="sm" tone="success">
                {t("devBridge.revoked")}
              </InlineMessage>
            ) : null}
          </>
        ) : null}

        {state.enabled ? (
          <>
            <section className="space-y-2 border-b border-border pb-3">
              <h4 className="flex items-center gap-2 text-sm font-medium">
                <KeyRound className="size-4 text-muted-foreground" />
                {t("devBridge.accessPassword")}
              </h4>
              <p className="text-xs text-muted-foreground">
                {t("devBridge.accessPasswordHelp")}
              </p>
              <div className="flex flex-wrap gap-2">
                <input
                  aria-label={t("devBridge.accessPassword")}
                  autoComplete="new-password"
                  type="password"
                  minLength={ACCESS_PASSWORD_LENGTH.Min}
                  maxLength={ACCESS_PASSWORD_LENGTH.Max}
                  value={accessPassword}
                  onChange={(event) => setAccessPassword(event.target.value)}
                  className="min-w-0 flex-1 rounded-md border border-input bg-background px-3 py-2 text-sm"
                />
                <Button
                  type="button"
                  size="sm"
                  disabled={
                    pending ||
                    accessPassword.length < ACCESS_PASSWORD_LENGTH.Min
                  }
                  onClick={async () => {
                    const result = await update(
                      BRIDGE_OPERATION.SetAccessPassword,
                      {
                        password: accessPassword,
                      },
                    )
                    if (result?.success) setAccessPassword("")
                  }}
                >
                  {hasAccessPassword
                    ? t("devBridge.changePassword")
                    : t("devBridge.setPassword")}
                </Button>
              </div>
              {notice === NOTICE.PasswordChanged && !rawAccess && (
                <InlineMessage role="status" size="sm" tone="success">
                  {t("devBridge.passwordChangedRawRevoked")}
                </InlineMessage>
              )}
              {hasAccessPassword ? (
                <InlineMessage role="note" size="sm">
                  {t("devBridge.passwordThreatModel")}
                </InlineMessage>
              ) : (
                <InlineMessage role="alert" size="sm" tone="destructive">
                  {t("devBridge.passwordRequired")}
                </InlineMessage>
              )}
              <InlineMessage
                role="note"
                size="sm"
                icon={<ShieldAlert className="size-3.5" />}
              >
                {t("devBridge.passwordEnvReminder")}
              </InlineMessage>
            </section>

            <DevBridgeAccess
              state={state}
              pending={pending}
              hasAccessPassword={hasAccessPassword}
              accounts={accounts}
              rawAccess={rawAccess}
              revokedAccess={
                notice === NOTICE.DomainsRevoked || notice === NOTICE.RawRevoked
                  ? notice
                  : undefined
              }
              update={update}
            />

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3 text-sm">
              <div className="space-y-1">
                <label className="font-medium">
                  {t("devBridge.redaction")}
                </label>
                <p className="text-xs text-muted-foreground">
                  {t("devBridge.redactionHelp")}
                </p>
              </div>
              <div className="min-w-[180px]">
                <Select
                  value={state.redaction}
                  disabled={pending}
                  onValueChange={(redaction) =>
                    void update(BRIDGE_OPERATION.Redaction, {
                      redaction,
                    })
                  }
                >
                  <SelectTrigger aria-label={t("devBridge.redaction")}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={BRIDGE_REDACTION.Redacted}>
                      {t("devBridge.redacted")}
                    </SelectItem>
                    <SelectItem value={BRIDGE_REDACTION.Masked}>
                      {t("devBridge.masked")}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <InlineMessage
              size="sm"
              tone={
                hostConnected && (state.scopes.length > 0 || rawAccess)
                  ? "success"
                  : "neutral"
              }
            >
              {hostConnected
                ? state.scopes.length > 0
                  ? t("devBridge.connected")
                  : rawAccess
                    ? t("devBridge.connectedRaw")
                    : t("devBridge.connectedNoDomains")
                : t("devBridge.hostStarting")}
            </InlineMessage>
            {directory ? (
              <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                <span className="shrink-0 font-medium">
                  {t("devBridge.snapshotPathLabel")}
                </span>
                <code className="min-w-0 flex-1 rounded bg-muted px-2 py-1 font-mono break-all text-foreground">
                  {directory}
                </code>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  aria-label={t("devBridge.copyPath")}
                  onClick={() => void copyValue(directory)}
                >
                  {copiedValue === directory ? (
                    <CopyCheck aria-hidden="true" />
                  ) : (
                    <Copy aria-hidden="true" />
                  )}
                </Button>
              </div>
            ) : null}
            {copiedValue ? (
              <InlineMessage role="status" size="sm" tone="success">
                {t("devBridge.copied")}
              </InlineMessage>
            ) : null}
            <Button
              type="button"
              disabled={pending}
              variant="destructive"
              size="sm"
              onClick={() => void update(BRIDGE_OPERATION.Revoke)}
            >
              {t("devBridge.revoke")}
            </Button>
          </>
        ) : null}
      </div>
    </SettingSection>
  )

  /** Copies a setting value and shows whether the clipboard write succeeded. */
  async function copyValue(value: string) {
    try {
      await navigator.clipboard.writeText(value)
      setCopiedValue(value)
    } catch {
      setCopiedValue(undefined)
    }
  }
}

/** Identifies the supported browser for the native-host registration command. */
function getNativeBridgeBrowser(): "chrome" | "edge" | "firefox" | undefined {
  const userAgent = navigator.userAgent
  if (/Firefox\//.test(userAgent)) return "firefox"
  if (/Edg\//.test(userAgent)) return "edge"
  if (/Chrome\//.test(userAgent)) return "chrome"
  return undefined
}

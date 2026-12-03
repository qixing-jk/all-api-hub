import { Copy, CopyCheck, Database, KeyRound, ShieldAlert } from "lucide-react"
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
import { PreferenceSettingSection as SettingSection } from "~/features/BasicSettings/components/shared/PreferenceSettingSection"
import { BRIDGE_SCOPES, type BridgeState } from "~/services/devBridge/contracts"
import { requestPermissionsDetailed } from "~/utils/browser/permissions"
import { getRuntimeId } from "~/utils/browser/runtime"
import { sendRuntimeMessage } from "~/utils/browser/runtimeMessages"
import { useDevUnlocked } from "~/utils/core/devMode"

interface BridgeResponse {
  success: boolean
  state?: BridgeState
  installationId?: string
  directory?: string
  hostConnected?: boolean
  hasAccessPassword?: boolean
  accounts?: Array<{
    ref: number
    accountId: string
    siteType?: string
    origin?: string
  }>
  rawAccess?: { accountId: string; expiresAt: number }
  error?: string
}

const CLOSED_STATE: BridgeState = {
  enabled: false,
  scopes: [],
  redaction: "redacted",
  generation: 0,
}

/** Keeps the optional data bridge discoverable only after developer mode is unlocked. */
export default function DevBridgeSettings() {
  const { t } = useTranslation("settings")
  const isUnlocked = useDevUnlocked()
  const [state, setState] = useState(CLOSED_STATE)
  const [directory, setDirectory] = useState<string>()
  const [hostConnected, setHostConnected] = useState(false)
  const [hasAccessPassword, setHasAccessPassword] = useState(false)
  const [accessPassword, setAccessPassword] = useState("")
  const [accounts, setAccounts] = useState<BridgeResponse["accounts"]>([])
  const [rawAccountId, setRawAccountId] = useState("")
  const [rawAccess, setRawAccess] = useState<BridgeResponse["rawAccess"]>()
  const [pending, setPending] = useState(false)
  const [permissionPending, setPermissionPending] = useState(false)
  const [error, setError] = useState<string>()
  const [notice, setNotice] = useState<string>()
  const [copiedValue, setCopiedValue] = useState<string>()
  const extensionId = getRuntimeId()
  const browser = getNativeBridgeBrowser()
  const registrationCommand =
    browser && extensionId
      ? `pnpm dev:bridge:register -- --browser ${browser} --extension-id ${extensionId}`
      : undefined

  useEffect(() => {
    if (!isUnlocked) return
    void sendRuntimeMessage<BridgeResponse>({
      action: "devBridge",
      operation: "state",
    }).then((result) => {
      if (result?.success && result.state) setState(result.state)
      setDirectory(result?.directory)
      setHostConnected(Boolean(result?.hostConnected))
      setHasAccessPassword(Boolean(result?.hasAccessPassword))
      setRawAccess(result?.rawAccess)
    })
  }, [isUnlocked])

  if (!isUnlocked) return null

  const resetBridge = async () => {
    if (state.enabled) {
      const result = await update("enable", { enabled: false })
      if (!result?.success) return { ok: false as const }
    }
    if (hasAccessPassword) {
      const result = await update("clearAccessPassword")
      if (!result?.success) return { ok: false as const }
    }
    return { ok: true as const }
  }

  const update = async (
    operation: string,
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
        setError(result?.error ?? "HOST_CONNECT_FAILED")
        return result
      }
      if (result.state) setState(result.state)
      if (result.directory) setDirectory(result.directory)
      if (result.hostConnected !== undefined)
        setHostConnected(result.hostConnected)
      if (operation === "revoke") setDirectory(undefined)
      if (result.hasAccessPassword !== undefined)
        setHasAccessPassword(result.hasAccessPassword)
      if (result.rawAccess !== undefined) setRawAccess(result.rawAccess)
      if (result.accounts) setAccounts(result.accounts)
      if (operation === "revoke") setNotice("REVOKED")
      return result
    } catch {
      setError("HOST_CONNECT_FAILED")
      void sendRuntimeMessage<BridgeResponse>({
        action: "devBridge",
        operation: "state",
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
        setError("NATIVE_UNAVAILABLE")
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
            ? "NATIVE_UNAVAILABLE"
            : "NATIVE_PERMISSION_REQUIRED",
        )
        return
      }
    }
    await update("enable", { enabled })
  }

  const errorMessage =
    error === "HOST_NOT_FOUND"
      ? t("devBridge.hostMissing")
      : error === "NATIVE_PERMISSION_REQUIRED"
        ? t("devBridge.permissionRequired")
        : error === "NATIVE_UNAVAILABLE"
          ? t("devBridge.nativeUnavailable")
          : error === "HOST_START_TIMEOUT"
            ? t("devBridge.hostStartTimeout")
            : error === "HOST_DISCONNECTED"
              ? t("devBridge.hostDisconnected")
              : error === "ACCESS_PASSWORD_LENGTH"
                ? t("devBridge.passwordLength")
                : error === "DEV_MODE_LOCKED"
                  ? t("devBridge.devModeRequired")
                  : error
                    ? t("devBridge.connectionFailed")
                    : undefined

  return (
    <SettingSection
      id="developer-data-bridge"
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
              {t("devBridge.sessionOnly")}
            </div>
          </div>
          <Switch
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
            {error === "HOST_NOT_FOUND" && registrationCommand ? (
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
            {error !== "DEV_MODE_LOCKED" ? (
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
            <InlineMessage role="note" size="sm">
              {t("devBridge.prerequisites")}
            </InlineMessage>
            {notice === "REVOKED" ? (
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
                  minLength={12}
                  maxLength={512}
                  value={accessPassword}
                  onChange={(event) => setAccessPassword(event.target.value)}
                  className="min-w-0 flex-1 rounded-md border border-input bg-background px-3 py-2 text-sm"
                />
                <Button
                  type="button"
                  size="sm"
                  disabled={pending || accessPassword.length < 12}
                  onClick={async () => {
                    const result = await update("setAccessPassword", {
                      password: accessPassword,
                    })
                    if (result?.success) setAccessPassword("")
                  }}
                >
                  {hasAccessPassword
                    ? t("devBridge.changePassword")
                    : t("devBridge.setPassword")}
                </Button>
              </div>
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

            <fieldset className="space-y-2" disabled={pending}>
              <legend className="mb-1 text-sm font-medium">
                <Database className="mr-2 inline size-4 text-muted-foreground" />
                {t("devBridge.domains")}
              </legend>
              {[
                {
                  scope: BRIDGE_SCOPES[0],
                  label: t("devBridge.scopes.accounts"),
                },
                {
                  scope: BRIDGE_SCOPES[1],
                  label: t("devBridge.scopes.configs"),
                },
                {
                  scope: BRIDGE_SCOPES[2],
                  label: t("devBridge.scopes.diagnostics"),
                },
                {
                  scope: BRIDGE_SCOPES[3],
                  label: t("devBridge.scopes.preferences"),
                },
                {
                  scope: BRIDGE_SCOPES[4],
                  label: t("devBridge.scopes.runtime"),
                },
              ].map(({ scope, label }) => (
                <label
                  key={scope}
                  className="flex items-center justify-between gap-3 py-1.5 text-sm"
                >
                  <span>{label}</span>
                  <Switch
                    checked={state.scopes.includes(scope)}
                    onChange={(allowed) =>
                      void update("scope", { scope, allowed })
                    }
                  />
                </label>
              ))}
            </fieldset>

            {state.scopes.includes("accounts") && hasAccessPassword ? (
              <section className="space-y-2 border-t border-border pt-3">
                <h4 className="flex items-center gap-2 text-sm font-medium">
                  <ShieldAlert className="size-4 text-muted-foreground" />
                  {t("devBridge.rawAccess")}
                </h4>
                <p className="text-xs text-muted-foreground">
                  {t("devBridge.rawAccessHelp")}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    value={rawAccountId}
                    disabled={pending}
                    onOpenChange={(open) => {
                      if (open) void update("rawAccounts")
                    }}
                    onValueChange={setRawAccountId}
                  >
                    <SelectTrigger
                      aria-label={t("devBridge.rawAccount")}
                      className="min-w-0 flex-1"
                    >
                      <SelectValue placeholder={t("devBridge.chooseAccount")} />
                    </SelectTrigger>
                    <SelectContent>
                      {accounts?.map((account) => (
                        <SelectItem
                          key={account.accountId}
                          value={account.accountId}
                        >
                          {account.ref}. {account.siteType ?? "Account"}
                          {account.origin ? ` · ${account.origin}` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    type="button"
                    size="sm"
                    variant={rawAccess ? "destructive" : "outline"}
                    disabled={pending || (!rawAccess && !rawAccountId)}
                    onClick={async () => {
                      const result = await update(
                        rawAccess ? "revokeRaw" : "unlockRaw",
                        { accountId: rawAccountId },
                      )
                      if (!result?.success) return
                      setRawAccess(rawAccess ? undefined : result.rawAccess)
                    }}
                  >
                    {rawAccess
                      ? t("devBridge.revokeRaw")
                      : t("devBridge.unlockRaw")}
                  </Button>
                </div>
                {rawAccess ? (
                  <InlineMessage role="status" size="sm" tone="warning">
                    {t("devBridge.rawAccessActive", {
                      accountRef:
                        accounts?.find(
                          (account) =>
                            account.accountId === rawAccess.accountId,
                        )?.siteType ?? t("devBridge.rawAccount"),
                      minutes: Math.max(
                        1,
                        Math.ceil((rawAccess.expiresAt - Date.now()) / 60_000),
                      ),
                    })}
                  </InlineMessage>
                ) : null}
              </section>
            ) : null}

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
                    void update("redaction", {
                      redaction: redaction as BridgeState["redaction"],
                    })
                  }
                >
                  <SelectTrigger aria-label={t("devBridge.redaction")}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="redacted">
                      {t("devBridge.redacted")}
                    </SelectItem>
                    <SelectItem value="masked">
                      {t("devBridge.masked")}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <InlineMessage
              size="sm"
              tone={
                hostConnected && state.scopes.length > 0 ? "success" : "neutral"
              }
            >
              {hostConnected
                ? state.scopes.length > 0
                  ? t("devBridge.connected")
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
              onClick={() => void update("revoke")}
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

import { BookOpen, Check, CircleCheck, Plug, RefreshCw } from "lucide-react"
import { useId, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { FieldHelpPopover } from "~/components/FieldHelpPopover"
import { Badge, Button, CardItem, Notice, Switch } from "~/components/ui"
import { BRIDGE_ERROR, GRANT_END_REASON } from "~/services/devBridge/contracts"

import { BridgeDocs, RegistrationCommand } from "./DevBridgeSetup"
import {
  NOTICE,
  REGISTRATION_BROWSER,
  type useDevBridgeSettings,
} from "./useDevBridgeSettings"

interface EnableProps {
  bridge: ReturnType<typeof useDevBridgeSettings>
  errorMessage?: string
  onGuide: () => void
}

/** Show just the next useful action, keeping all configuration below this row. */
export function DevBridgeEnable({
  bridge,
  errorMessage,
  onGuide,
}: EnableProps) {
  const { t } = useTranslation("settings")
  const id = useId()
  const {
    browser,
    extensionId,
    hasNativePermission,
    pending,
    permissionPending,
    enabling,
    state,
    hostConnected,
    rawAccess,
    error,
    notice,
    toggleBridge,
  } = bridge
  const connected = state.enabled && hostConnected
  const connecting = enabling || (permissionPending && hasNativePermission)
  const unsupported =
    (!browser && !state.enabled) || error === BRIDGE_ERROR.NativeUnavailable
  const connection = state.scopes.length
    ? t("devBridge.connected")
    : rawAccess
      ? t("devBridge.connectedRaw")
      : t("devBridge.connectedNoDomains")
  const guide = (
    <Button
      type="button"
      size="sm"
      variant="link"
      aria-haspopup="dialog"
      onClick={onGuide}
    >
      <BookOpen />
      {t("devBridge.setupSteps")}
    </Button>
  )
  const retry = (label: string) => (
    <Button
      type="button"
      size="sm"
      disabled={pending || permissionPending}
      onClick={() => void toggleBridge(true)}
    >
      <RefreshCw />
      {label}
    </Button>
  )
  const command = (
    <RegistrationCommand browser={browser} extensionId={extensionId} />
  )
  let badge = <Badge variant="secondary">{t("devBridge.off")}</Badge>
  let description: string | undefined
  let tray: ReactNode
  if (permissionPending || connecting) {
    badge = (
      <Badge variant="info">
        <span className="size-1.5 rounded-full bg-current motion-safe:animate-pulse" />
        {connecting ? t("devBridge.connecting") : t("devBridge.waiting")}
      </Badge>
    )
    tray = (
      <Notice tone="info" size="sm">
        {connecting
          ? t("devBridge.hostStarting")
          : t("devBridge.permissionPrompt")}
      </Notice>
    )
  } else if (unsupported) {
    badge = <Badge variant="warning">{t("devBridge.unsupported")}</Badge>
    tray = (
      <Notice
        role="alert"
        tone="warning"
        size="sm"
        description={
          <span className="text-foreground">
            {t("devBridge.nativeUnavailable")}
          </span>
        }
      >
        <div className="mt-2 flex flex-wrap gap-1">
          {Object.keys(REGISTRATION_BROWSER).map((name) => (
            <Badge key={name} variant="outline">
              {name}
            </Badge>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-1">
          <Button
            type="button"
            size="sm"
            aria-haspopup="dialog"
            onClick={onGuide}
          >
            <BookOpen />
            {t("devBridge.setupSteps")}
          </Button>
          <BridgeDocs />
          {browser && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={pending}
              onClick={() => void toggleBridge(true)}
            >
              {t("devBridge.checkAgain")}
            </Button>
          )}
        </div>
      </Notice>
    )
  } else if (
    error === BRIDGE_ERROR.NativePermissionRequired &&
    !hasNativePermission
  ) {
    badge = <Badge variant="warning">{t("devBridge.needPermission")}</Badge>
    tray = (
      <Notice
        role="alert"
        tone="warning"
        size="sm"
        description={<span className="text-foreground">{errorMessage}</span>}
        actions={
          <>
            {retry(t("devBridge.requestPermission"))}
            {guide}
          </>
        }
      />
    )
  } else if (
    error === BRIDGE_ERROR.HostNotFound ||
    error === BRIDGE_ERROR.NativePermissionRequired
  ) {
    const denied = error === BRIDGE_ERROR.NativePermissionRequired
    badge = (
      <Badge variant="warning">
        {denied ? t("devBridge.interrupted") : t("devBridge.needRegistration")}
      </Badge>
    )
    tray = (
      <Notice
        role="alert"
        tone="warning"
        size="sm"
        title={errorMessage}
        icon={null}
        actions={
          <>
            {retry(t("devBridge.reconnect"))}
            {guide}
          </>
        }
      >
        {denied && (
          <p className="mt-1">
            {t("devBridge.checkId")} {t("devBridge.reregister")}
          </p>
        )}
        <div className="my-2">
          <Badge variant="outline">
            {extensionId
              ? t("devBridge.prefilled", {
                  browser: bridge.browserName,
                })
              : t("devBridge.storeDefaults")}
          </Badge>
        </div>
        {command}
      </Notice>
    )
  } else if (
    !connected &&
    (error === BRIDGE_ERROR.HostStartTimeout ||
      error === BRIDGE_ERROR.HostDisconnected ||
      error === BRIDGE_ERROR.HostConnectFailed)
  ) {
    badge = (
      <Badge variant="destructive">
        {error === BRIDGE_ERROR.HostStartTimeout
          ? t("devBridge.timeout")
          : t("devBridge.interrupted")}
      </Badge>
    )
    tray = (
      <Notice
        role="alert"
        tone="destructive"
        size="sm"
        title={errorMessage}
        icon={null}
        actions={
          <>
            {retry(t("devBridge.retry"))}
            {guide}
          </>
        }
      >
        <ul className="my-2 list-disc space-y-1 pl-4 text-foreground">
          <li>{t("devBridge.checkNode")}</li>
          <li>{t("devBridge.reregister")}</li>
          {error !== BRIDGE_ERROR.HostStartTimeout && (
            <li>{t("devBridge.checkId")}</li>
          )}
        </ul>
        <details>
          <summary className="mb-1 cursor-pointer text-link">
            {t("devBridge.registrationCommand")}
          </summary>
          {command}
        </details>
      </Notice>
    )
  } else if (errorMessage) {
    tray = (
      <Notice role="alert" tone="warning" size="sm">
        {errorMessage}
      </Notice>
    )
  } else if (bridge.connectionLost) {
    badge = <Badge variant="warning">{t("devBridge.interrupted")}</Badge>
    tray = (
      <Notice
        role="alert"
        tone="warning"
        size="sm"
        actions={
          <>
            {browser && retry(t("devBridge.retry"))}
            {guide}
          </>
        }
      >
        {t("devBridge.hostOffline")}
      </Notice>
    )
  } else if (!state.enabled) {
    const reason = state.grantEndReason
    const ended = reason
      ? reason === GRANT_END_REASON.Expired
        ? t("devBridge.grantExpired")
        : t("devBridge.grantInvalidated")
      : notice === NOTICE.PasswordChanged
        ? t("devBridge.passwordChanged")
        : notice === NOTICE.Revoked
          ? t("devBridge.revoked")
          : undefined
    if (ended) {
      tray = (
        <Notice
          size="sm"
          tone={reason ? "warning" : "success"}
          actions={guide}
          actionsLayout="inline"
        >
          {ended}
        </Notice>
      )
    } else {
      description = hasNativePermission
        ? t("devBridge.ready")
        : t("devBridge.prerequisites")
      tray = (
        <Notice tone="neutral" size="sm" role="note" icon={null}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            {hasNativePermission ? (
              <Badge variant="success">
                <Check />
                {t("devBridge.permissionGranted")}
              </Badge>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Badge variant="outline">① {t("devBridge.registerOnce")}</Badge>
                <Badge variant="outline">
                  ②{" "}
                  {hasNativePermission === undefined
                    ? t("common:status.loading")
                    : t("devBridge.permissionTodo")}
                </Badge>
              </div>
            )}
            <Button
              type="button"
              variant={hasNativePermission ? "link" : "default"}
              className="max-sm:w-full"
              size="sm"
              aria-haspopup="dialog"
              onClick={onGuide}
            >
              <BookOpen />
              {hasNativePermission
                ? t("devBridge.commandSteps")
                : t("devBridge.setupSteps")}
            </Button>
          </div>
        </Notice>
      )
    }
  }
  return (
    <div className="space-y-3 px-4 py-density-3 wrap-anywhere sm:px-6 sm:py-density-4">
      <CardItem
        padding="none"
        icon={<Plug className="size-5 text-muted-foreground" />}
        title={t("devBridge.enabled")}
        titleContent={
          <>
            <FieldHelpPopover
              label={t("devBridge.enabled")}
              content={
                <>
                  {connected && connection} {t("devBridge.scopeHelp")}
                </>
              }
            />
            {connected ? (
              <Badge variant="success">
                <CircleCheck />
                {connection}
              </Badge>
            ) : (
              badge
            )}
          </>
        }
        description={
          connected ? (
            <span className="block text-xs">{t("devBridge.scopeSummary")}</span>
          ) : (
            description
          )
        }
        rightContent={
          <Switch
            aria-label={t("devBridge.enabled")}
            aria-describedby={tray ? id : undefined}
            checked={state.enabled || !!connecting}
            disabled={
              pending ||
              permissionPending ||
              connecting ||
              (!browser && !state.enabled)
            }
            onChange={toggleBridge}
          />
        }
      />
      {tray && <div id={id}>{tray}</div>}
    </div>
  )
}

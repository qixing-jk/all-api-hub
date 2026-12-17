import type { TFunction } from "i18next"
import { BookOpen, Copy, CopyCheck, Plug } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { FieldHelpPopover } from "~/components/FieldHelpPopover"
import {
  Button,
  Card,
  CardItem,
  CardList,
  ConfirmDialog,
  InlineMessage,
  Switch,
} from "~/components/ui"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "~/components/ui/dialog"
import { SETTINGS_ANCHORS } from "~/constants/settingsAnchors"
import { PreferenceSettingSection as SettingSection } from "~/features/BasicSettings/components/shared/PreferenceSettingSection"
import {
  BRIDGE_ERROR,
  BRIDGE_OPERATION,
  GRANT_END_REASON,
} from "~/services/devBridge/contracts"
import { getDocsDevBridgeUrl } from "~/utils/navigation/docsLinks"

import { DevBridgeAccess } from "./DevBridgeAccess"
import { DevBridgePassword } from "./DevBridgePassword"
import { NOTICE, useDevBridgeSettings } from "./useDevBridgeSettings"

/** Show actionable messages for known failures without exposing host error text. */
function getBridgeErrorMessage(
  error: string | undefined,
  t: TFunction<"settings">,
) {
  switch (error) {
    case BRIDGE_ERROR.HostNotFound:
      return t("devBridge.hostMissing")
    case BRIDGE_ERROR.NativePermissionRequired:
      return t("devBridge.permissionRequired")
    case BRIDGE_ERROR.NativeUnavailable:
      return t("devBridge.nativeUnavailable")
    case BRIDGE_ERROR.HostStartTimeout:
      return t("devBridge.hostStartTimeout")
    case BRIDGE_ERROR.HostDisconnected:
      return t("devBridge.hostDisconnected")
    case BRIDGE_ERROR.AccessPasswordLength:
      return t("devBridge.passwordLength")
    case BRIDGE_ERROR.DevModeLocked:
      return t("devBridge.devModeRequired")
    case BRIDGE_ERROR.GrantIdentityUnavailable:
      return t("messages.runtimeRequestFailed")
    default:
      return error ? t("devBridge.connectionFailed") : undefined
  }
}

/** Keeps the optional data bridge discoverable only after developer mode is unlocked. */
export default function DevBridgeSettings() {
  const { t, i18n } = useTranslation("settings")
  const [confirm, setConfirm] = useState(false)
  const [copiedValue, setCopiedValue] = useState<string>()
  const {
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
  } = useDevBridgeSettings()
  if (!isUnlocked) return null

  const errorMessage = getBridgeErrorMessage(error, t)

  const connection = hostConnected
    ? state.scopes.length
      ? t("devBridge.connected")
      : rawAccess
        ? t("devBridge.connectedRaw")
        : t("devBridge.connectedNoDomains")
    : t("devBridge.hostStarting")
  return (
    <SettingSection
      id={SETTINGS_ANCHORS.DEV_BRIDGE}
      title={t("devBridge.title")}
      titleActions={
        <Dialog>
          <DialogTrigger asChild>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="text-link"
            >
              <BookOpen />
              {t("common:secret.guide")}
            </Button>
          </DialogTrigger>
          <DialogContent className="max-h-[90dvh] overflow-y-auto text-sm wrap-anywhere">
            <DialogTitle className="pr-5">{t("devBridge.title")}</DialogTitle>
            <DialogDescription>{t("devBridge.description")}</DialogDescription>
            <p>{t("devBridge.prerequisites")}</p>
            <p>
              {t("devBridge.accessPasswordHelp")}{" "}
              {t("devBridge.passwordEnvReminder")}
            </p>
            <p>
              {t("devBridge.scopeHelp")} {t("devBridge.rawAccessHelp")}
            </p>
            <a
              className="text-link underline"
              target="_blank"
              rel="noreferrer"
              href={getDocsDevBridgeUrl(i18n.language)}
            >
              {t("common:secret.guide")}
            </a>
          </DialogContent>
        </Dialog>
      }
      description={t("devBridge.description")}
      onReset={resetBridge}
      resetDisabled={!state.enabled && !hasAccessPassword}
      resetRequiresConfirmation={true}
    >
      <Card>
        <CardList>
          <CardItem
            icon={<Plug className="size-4" />}
            title={t("devBridge.enabled")}
            titleContent={
              <FieldHelpPopover
                label={t("devBridge.enabled")}
                content={
                  <>
                    {state.enabled && connection} {t("devBridge.scopeHelp")}
                  </>
                }
              />
            }
            leftContent={
              state.enabled && (
                <InlineMessage
                  role="note"
                  size="sm"
                  tone={hostConnected ? "success" : "neutral"}
                >
                  <span className="block truncate" title={connection}>
                    {connection}
                  </span>
                </InlineMessage>
              )
            }
            rightContent={
              <Switch
                aria-label={t("devBridge.enabled")}
                checked={state.enabled}
                disabled={pending || permissionPending}
                onChange={toggleBridge}
              />
            }
          />
          {permissionPending ? (
            <InlineMessage role="status" size="sm">
              {t("devBridge.permissionRequired")}
            </InlineMessage>
          ) : null}

          {errorMessage ? (
            <div className="space-y-2 p-4">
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

          <DevBridgePassword
            enabled={state.enabled}
            configured={hasAccessPassword}
            pending={pending}
            persistent={!!state.persistent || rawAccess?.session === false}
            changed={notice === NOTICE.PasswordChanged && !rawAccess}
            observedRevision={observedRevision}
            save={savePassword}
          />
          {!state.enabled ? (
            <div className="space-y-2 p-4">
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
            </div>
          ) : null}

          {state.enabled ? (
            <>
              <DevBridgeAccess
                errorMessage={errorMessage}
                installationId={installationId}
                state={state}
                pending={pending}
                hasAccessPassword={hasAccessPassword}
                accounts={accounts}
                totalAccounts={totalAccounts}
                refreshState={refresh}
                rawAccess={rawAccess}
                revokedAccess={
                  notice === NOTICE.DomainsRevoked ||
                  notice === NOTICE.RawRevoked
                    ? notice
                    : undefined
                }
                update={update}
              />

              <div className="flex flex-wrap items-center justify-between gap-2 bg-muted/30 px-4 py-3 sm:px-6">
                {directory ? (
                  <div className="flex min-w-0 flex-1 basis-56 items-center gap-2 text-xs text-muted-foreground">
                    <span className="shrink-0 font-medium">
                      {t("devBridge.snapshotPathLabel")}
                    </span>
                    <code
                      title={directory}
                      className="min-w-0 flex-1 truncate font-mono text-foreground"
                    >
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
                  <InlineMessage
                    className="sr-only"
                    role="status"
                    size="sm"
                    tone="success"
                  >
                    {t("devBridge.copied")}
                  </InlineMessage>
                ) : null}
                <Button
                  type="button"
                  disabled={pending}
                  variant="ghost"
                  className="ml-auto text-destructive-text"
                  size="sm"
                  onClick={() => setConfirm(true)}
                >
                  {t("devBridge.revoke")}
                </Button>
                <ConfirmDialog
                  isOpen={confirm}
                  intent="destructive"
                  title={t("devBridge.revoke")}
                  description={t("devBridge.confirmRevoke")}
                  onClose={() => setConfirm(false)}
                  cancelLabel={t("common:actions.cancel")}
                  confirmLabel={t("devBridge.revoke")}
                  hideCancelOnNarrow
                  isWorking={pending}
                  onConfirm={() => {
                    setConfirm(false)
                    void update(BRIDGE_OPERATION.Revoke)
                  }}
                />
              </div>
            </>
          ) : null}
        </CardList>
      </Card>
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

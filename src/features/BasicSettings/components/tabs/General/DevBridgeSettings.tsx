import type { TFunction } from "i18next"
import { BookOpen, Copy, CopyCheck, FolderOpen } from "lucide-react"
import { useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import {
  Button,
  Card,
  CardItem,
  CardList,
  ConfirmDialog,
} from "~/components/ui"
import { SETTINGS_ANCHORS } from "~/constants/settingsAnchors"
import { PreferenceSettingSection as SettingSection } from "~/features/BasicSettings/components/shared/PreferenceSettingSection"
import { BRIDGE_ERROR, BRIDGE_OPERATION } from "~/services/devBridge/contracts"

import { DevBridgeAccess } from "./DevBridgeAccess"
import { DevBridgeEnable } from "./DevBridgeEnable"
import { DevBridgePassword } from "./DevBridgePassword"
import { DevBridgeSetup } from "./DevBridgeSetup"
import { NOTICE, useDevBridgeSettings } from "./useDevBridgeSettings"

/** Show actionable messages for known failures without exposing host error text. */
function getBridgeErrorMessage(
  error: string | undefined,
  t: TFunction<"settings">,
  hasNativePermission: boolean | undefined,
) {
  switch (error) {
    case BRIDGE_ERROR.HostNotFound:
      return t("devBridge.hostMissing")
    case BRIDGE_ERROR.NativePermissionRequired:
      return hasNativePermission
        ? t("devBridge.hostDenied")
        : t("devBridge.permissionRequired")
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
  const { t } = useTranslation("settings")
  const [confirm, setConfirm] = useState(false)
  const [copiedValue, setCopiedValue] = useState<string>()
  const [guideOpen, setGuideOpen] = useState(false)
  const guideButton = useRef<HTMLButtonElement>(null)
  const bridge = useDevBridgeSettings()
  const {
    isUnlocked,
    state,
    directory,
    hasAccessPassword,
    installationId,
    observedRevision,
    accounts,
    totalAccounts,
    rawAccess,
    pending,
    error,
    notice,
    refresh,
    update,
    resetBridge,
    savePassword,
  } = bridge
  if (!isUnlocked) return null

  const errorMessage = getBridgeErrorMessage(
    error,
    t,
    bridge.hasNativePermission,
  )

  return (
    <SettingSection
      id={SETTINGS_ANCHORS.DEV_BRIDGE}
      title={t("devBridge.title")}
      titleActions={
        <Button
          type="button"
          ref={guideButton}
          size="xs"
          variant="ghost"
          aria-haspopup="dialog"
          className="text-link"
          onClick={() => setGuideOpen(true)}
        >
          <BookOpen />
          {t("common:secret.guide")}
        </Button>
      }
      description={t("devBridge.description")}
      onReset={resetBridge}
      resetDisabled={!state.enabled && !hasAccessPassword}
      resetRequiresConfirmation={true}
    >
      <DevBridgeSetup
        bridge={bridge}
        open={guideOpen}
        onOpenChange={setGuideOpen}
      />
      <Card>
        <CardList>
          <DevBridgeEnable
            bridge={bridge}
            errorMessage={errorMessage}
            onGuide={() => setGuideOpen(true)}
          />
          <DevBridgePassword
            enabled={state.enabled}
            configured={hasAccessPassword}
            pending={pending}
            persistent={!!state.persistent || rawAccess?.session === false}
            changed={notice === NOTICE.PasswordChanged && !rawAccess}
            observedRevision={observedRevision}
            save={savePassword}
            fallbackFocus={guideButton}
          />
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

              <CardItem
                className="bg-surface-subtle/60"
                icon={<FolderOpen className="size-5 text-muted-foreground" />}
                title={t("devBridge.snapshotPathLabel")}
                titleContent={
                  directory && (
                    <>
                      <Button
                        type="button"
                        variant="ghost"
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

                      {copiedValue === directory && (
                        <span role="status" className="sr-only">
                          {t("devBridge.copied")}
                        </span>
                      )}
                    </>
                  )
                }
                description={
                  directory && (
                    <code
                      title={directory}
                      className="block truncate font-mono text-xs"
                    >
                      {directory}
                    </code>
                  )
                }
                rightContent={
                  <Button
                    type="button"
                    disabled={pending}
                    variant="outline"
                    className="w-full border-destructive-border text-destructive-text hover:bg-destructive-soft sm:w-auto"
                    size="sm"
                    onClick={() => setConfirm(true)}
                  >
                    {t("devBridge.revoke")}
                  </Button>
                }
              />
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

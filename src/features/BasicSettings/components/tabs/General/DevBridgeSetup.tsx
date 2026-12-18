import { BookOpen, Check, Terminal } from "lucide-react"
import { useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { WorkflowTransitionIcon } from "~/components/icons/WorkflowTransitionIcon"
import { SegmentedControl } from "~/components/SegmentedControl"
import { Badge, Button } from "~/components/ui"
import { Dialog } from "~/components/ui/dialog"
import { BRIDGE_ERROR } from "~/services/devBridge/contracts"
import { getDocsDevBridgeUrl } from "~/utils/navigation/docsLinks"
import { getRepository } from "~/utils/navigation/packageMeta"

import { BridgeCopyButton, CommandBlock } from "./BridgeCommand"
import { BridgeCancel, BridgeDialog } from "./BridgeDialog"
import { COMMAND_FORMAT } from "./devBridgeCommands"
import {
  REGISTRATION_BROWSER,
  type useDevBridgeSettings,
} from "./useDevBridgeSettings"

type Bridge = ReturnType<typeof useDevBridgeSettings>
const repository = getRepository()
const clone = `git clone ${repository}.git\ncd all-api-hub`

/** The registration script supplies the store ID when no installed ID is given. */
export function RegistrationCommand({
  browser,
  extensionId,
}: Pick<Bridge, "browser" | "extensionId">) {
  const [target, setTarget] = useState<NonNullable<Bridge["browser"]>>(
    REGISTRATION_BROWSER.Chrome,
  )

  // PowerShell otherwise interprets a braced Gecko ID as a script block.
  const id = extensionId?.startsWith("{") ? `"${extensionId}"` : extensionId
  const args = `--browser ${browser ?? target}${browser && extensionId ? ` --extension-id ${id}` : ""}`
  const commands = {
    [COMMAND_FORMAT.Pnpm]: `pnpm dev:bridge:register -- ${args}`,
    [COMMAND_FORMAT.Node]: `node scripts/dev-bridge/register.mjs ${args}`,
  }
  return (
    <div className="min-w-0 space-y-2">
      {!browser && (
        <SegmentedControl
          size="sm"
          layout="fit"
          value={target}
          onValueChange={setTarget}
          options={Object.entries(REGISTRATION_BROWSER).map(
            ([label, value]) => ({ label, value }),
          )}
        />
      )}
      <CommandBlock initial={COMMAND_FORMAT.Pnpm} snippets={commands} />
    </div>
  )
}

/** Link to the guide for the active documentation locale. */
export function BridgeDocs({
  primary = false,
  footer = false,
}: {
  primary?: boolean
  footer?: boolean
}) {
  const { t, i18n } = useTranslation("settings")
  return (
    <Button
      asChild
      size={footer ? "default" : "sm"}
      variant={primary ? "default" : "link"}
      className={
        footer && !primary ? "px-0 has-[>svg]:px-0 sm:mr-auto" : undefined
      }
    >
      <a
        href={getDocsDevBridgeUrl(i18n.language)}
        target="_blank"
        rel="noreferrer"
      >
        {t("devBridge.onlineDocs")}
        <WorkflowTransitionIcon />
      </a>
    </Button>
  )
}

/** Keep step numbers aligned without narrowing the command area on phones. */
function Step({
  number,
  title,
  children,
}: {
  number: number
  title: string
  children: ReactNode
}) {
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-2 gap-y-1.5">
      <span className="flex size-5 items-center justify-center rounded-full bg-primary-soft text-xs font-semibold text-primary-soft-foreground">
        {number}
      </span>
      <h4 className="text-sm leading-5 font-semibold text-foreground">
        {title}
      </h4>
      <div className="col-span-full space-y-2 text-sm leading-relaxed text-muted-foreground sm:col-start-2">
        {children}
      </div>
    </li>
  )
}

/** The guide is read-only until the user explicitly starts the existing enable flow. */
export function DevBridgeSetup({
  bridge,
  open,
  onOpenChange,
}: {
  bridge: Bridge
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useTranslation("settings")
  const {
    browser,
    extensionId,
    hasNativePermission,
    permissionPending,
    pending,
    state,
    error,
    toggleBridge,
  } = bridge
  const supported = browser && error !== BRIDGE_ERROR.NativeUnavailable
  const trigger = useRef<HTMLElement | null>(null)
  let connectHelp: string
  if (!supported) {
    connectHelp = t("devBridge.desktopConnect")
  } else if (state.enabled && bridge.hostConnected) {
    connectHelp = t("devBridge.connectedHelp")
  } else if (bridge.connectionLost) {
    connectHelp = t("devBridge.retryHelp", { action: t("devBridge.retry") })
  } else {
    connectHelp = hasNativePermission
      ? t("devBridge.ready")
      : t("devBridge.allowHelp")
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <BridgeDialog
        onOpenAutoFocus={() => {
          trigger.current =
            document.activeElement instanceof HTMLElement
              ? document.activeElement
              : null
        }}
        onCloseAutoFocus={(event) => {
          if (trigger.current?.isConnected) {
            event.preventDefault()
            trigger.current.focus({ preventScroll: true })
          }
        }}
        icon={BookOpen}
        title={t("devBridge.setupTitle")}
        description={t("devBridge.setupIntro")}
        className="max-w-[calc(100%-1rem)] sm:max-w-2xl"
        footer={
          <>
            {supported && <BridgeDocs footer />}
            <BridgeCancel close />
            {!supported && <BridgeDocs primary footer />}
            {supported && !state.enabled && (
              <Button
                type="button"
                className="max-sm:w-full"
                disabled={permissionPending || pending}
                onClick={() => {
                  onOpenChange(false)
                  void toggleBridge(true)
                }}
              >
                <Terminal />
                {t("devBridge.enableNow")}
              </Button>
            )}
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-muted/60 px-3 py-2 text-xs">
          {supported ? (
            <>
              <span className="inline-flex items-center gap-1 font-medium">
                <Check className="size-3.5 text-success-soft-foreground" />
                {bridge.browserName}
              </span>
              {extensionId && (
                <span className="inline-flex flex-wrap items-center gap-1">
                  {t("devBridge.extensionId")}{" "}
                  <code title={extensionId}>
                    {extensionId.length > 16
                      ? `${extensionId.slice(0, 8)}…${extensionId.slice(-6)}`
                      : extensionId}
                  </code>
                  <BridgeCopyButton extensionId value={extensionId} />
                </span>
              )}
              {hasNativePermission ? (
                <Badge variant="success">
                  <Check />
                  {t("devBridge.permissionGranted")}
                </Badge>
              ) : hasNativePermission === undefined ? (
                t("common:status.loading")
              ) : (
                t("devBridge.permissionTodo")
              )}
            </>
          ) : (
            <Badge variant="warning">{t("devBridge.unsupported")}</Badge>
          )}
        </div>
        <ol className="space-y-4">
          <Step number={1} title={t("devBridge.registerOnce")}>
            <p>{t("devBridge.setupRepo")}</p>
            <details className="space-y-2">
              <summary className="cursor-pointer text-link">
                {t("devBridge.getRepo")}
              </summary>
              <CommandBlock
                initial={COMMAND_FORMAT.Git}
                snippets={{ [COMMAND_FORMAT.Git]: clone }}
                heading={
                  <a
                    className="inline-flex items-center gap-1 text-(--terminal-foreground) hover:text-(--terminal-emphasis)"
                    href={repository}
                    target="_blank"
                    rel="noreferrer"
                  >
                    GitHub <WorkflowTransitionIcon className="size-3" />
                  </a>
                }
              />
            </details>
            {(!supported || !extensionId) && (
              <p className="text-warning-soft-foreground">
                {t("devBridge.storeDefaults")}
              </p>
            )}
            <RegistrationCommand
              browser={supported ? browser : undefined}
              extensionId={extensionId}
            />
            <p className="text-xs">{t("devBridge.reregister")}</p>
          </Step>
          <Step number={2} title={t("devBridge.allowConnect")}>
            <p>{connectHelp}</p>
            {error === BRIDGE_ERROR.NativePermissionRequired && (
              <p>{t("devBridge.checkId")}</p>
            )}
          </Step>
          <Step number={3} title={t("devBridge.afterConnect")}>
            <p>{t("devBridge.nextSteps")}</p>
          </Step>
        </ol>
      </BridgeDialog>
    </Dialog>
  )
}

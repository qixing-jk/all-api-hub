import { Check, Copy, Terminal } from "lucide-react"
import { useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { WorkflowTransitionIcon } from "~/components/icons/WorkflowTransitionIcon"
import { Badge, Button } from "~/components/ui"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "~/components/ui/dialog"
import { BRIDGE_ERROR } from "~/services/devBridge/contracts"
import { getDocsDevBridgeUrl } from "~/utils/navigation/docsLinks"
import { getRepository } from "~/utils/navigation/packageMeta"

import {
  REGISTRATION_BROWSER,
  type useDevBridgeSettings,
} from "./useDevBridgeSettings"

type Bridge = ReturnType<typeof useDevBridgeSettings>
const RUNNER = { Pnpm: "pnpm", Node: "node" } as const
type Runner = (typeof RUNNER)[keyof typeof RUNNER]
const repository = getRepository()
const clone = `git clone ${repository}.git\ncd all-api-hub`

/** Keep copy feedback local to the displayed command or ID. */
function CopyButton({ value, id = false }: { value: string; id?: boolean }) {
  const { t } = useTranslation("settings")
  const [ok, setOk] = useState<boolean>()
  return (
    <span className="ms-auto inline-flex min-w-0 flex-col items-end">
      <Button
        type="button"
        size={id ? "icon-xs" : "xs"}
        variant="ghost"
        aria-label={
          id
            ? t("devBridge.copyId")
            : value === clone
              ? "Git · " + t("devBridge.copyCommand")
              : t("devBridge.copyCommand")
        }
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value)
            setOk(true)
          } catch {
            setOk(false)
          }
        }}
      >
        {ok ? <Check className="text-success-soft-foreground" /> : <Copy />}
        {!id && t("devBridge.copyCommand")}
      </Button>
      {ok !== undefined && (
        <span
          role="status"
          className={ok ? "sr-only" : "text-xs text-destructive-text"}
        >
          {ok ? t("devBridge.copied") : t("common:secret.copyError")}
        </span>
      )}
    </span>
  )
}

/** The registration script supplies the store ID when no installed ID is given. */
export function RegistrationCommand({
  browser,
  extensionId,
}: Pick<Bridge, "browser" | "extensionId">) {
  const { t } = useTranslation("settings")
  const [target, setTarget] = useState<NonNullable<Bridge["browser"]>>(
    REGISTRATION_BROWSER.Chrome,
  )
  const [runner, setRunner] = useState<Runner>(RUNNER.Pnpm)
  // PowerShell otherwise interprets a braced Gecko ID as a script block.
  const id = extensionId?.startsWith("{") ? `"${extensionId}"` : extensionId
  const args = `--browser ${browser ?? target}${browser && extensionId ? ` --extension-id ${id}` : ""}`
  const commands = {
    [RUNNER.Pnpm]: `pnpm dev:bridge:register -- ${args}`,
    [RUNNER.Node]: `node scripts/dev-bridge/register.mjs ${args}`,
  }
  const command = commands[runner]
  return (
    <div className="min-w-0 overflow-hidden rounded-lg border bg-background text-foreground">
      {!browser && (
        <div className="flex flex-wrap gap-1 border-b p-1">
          {Object.entries(REGISTRATION_BROWSER).map(([name, value]) => (
            <Button
              key={value}
              type="button"
              size="xs"
              variant={target === value ? "secondary" : "ghost"}
              aria-pressed={target === value}
              onClick={() => setTarget(value)}
            >
              {name}
            </Button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-1 bg-muted/60 p-1">
        <div className="flex flex-wrap gap-1">
          {Object.values(RUNNER).map((value) => (
            <Button
              key={value}
              type="button"
              size="xs"
              variant={runner === value ? "outline" : "ghost"}
              aria-pressed={runner === value}
              onClick={() => setRunner(value)}
            >
              {value === RUNNER.Pnpm ? value : t("devBridge.nodeOnly")}
            </Button>
          ))}
        </div>
        <CopyButton key={command} value={command} />
      </div>
      {/* Both formats size the same grid cell, even when a long ID wraps. */}
      <div className="grid px-2 py-2 font-mono text-xs leading-relaxed wrap-anywhere select-text sm:px-3">
        {Object.values(commands).map((text) => (
          <code
            key={text}
            className="col-start-1 row-start-1"
            style={{ visibility: text === command ? "visible" : "hidden" }}
            aria-hidden={text !== command}
          >
            {text}
          </code>
        ))}
      </div>
    </div>
  )
}

/** Link to the guide for the active documentation locale. */
export function BridgeDocs({
  primary = false,
  fullWidth = false,
}: {
  primary?: boolean
  fullWidth?: boolean
}) {
  const { t, i18n } = useTranslation("settings")
  return (
    <Button
      asChild
      size="sm"
      variant={primary ? "default" : "link"}
      className={fullWidth ? "max-sm:w-full" : undefined}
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
  } else if (bridge.connectionLost) {
    connectHelp = t("devBridge.retryHelp", { action: t("devBridge.retry") })
  } else {
    connectHelp = hasNativePermission
      ? t("devBridge.ready")
      : t("devBridge.allowHelp")
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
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
        className="grid max-h-[94dvh] max-w-[calc(100%-1rem)] grid-cols-1 grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0 wrap-anywhere sm:max-w-2xl"
      >
        <div className="border-b px-4 py-3 pr-10 sm:px-6 sm:py-4">
          <DialogTitle>{t("devBridge.setupTitle")}</DialogTitle>
          <DialogDescription className="mt-1 text-xs">
            {t("devBridge.setupIntro")}
          </DialogDescription>
        </div>
        <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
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
                    <CopyButton id value={extensionId} />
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
              <details>
                <summary className="cursor-pointer text-link">
                  {t("devBridge.getRepo")}
                </summary>
                <div className="mt-1 rounded-md border bg-muted/50 p-2 text-foreground">
                  <div className="flex flex-wrap items-center justify-between">
                    <a
                      className="inline-flex items-center gap-1 text-link"
                      href={repository}
                      target="_blank"
                      rel="noreferrer"
                    >
                      GitHub <WorkflowTransitionIcon className="size-3" />
                    </a>
                    <CopyButton value={clone} />
                  </div>
                  <pre className="font-mono text-xs break-all whitespace-pre-wrap select-text">
                    {clone}
                  </pre>
                </div>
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
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t px-3 py-3 sm:px-6">
          {supported && <BridgeDocs fullWidth={state.enabled} />}
          <DialogClose asChild>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="ms-auto hidden sm:inline-flex"
            >
              {t("common:actions.close")}
            </Button>
          </DialogClose>
          {!supported && <BridgeDocs primary fullWidth />}
          {supported && !state.enabled && (
            <Button
              type="button"
              size="sm"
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
        </div>
      </DialogContent>
    </Dialog>
  )
}

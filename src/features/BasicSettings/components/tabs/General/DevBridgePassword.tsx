import { KeyRound } from "lucide-react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

import { FieldHelpPopover } from "~/components/FieldHelpPopover"
import { SecretPasswordField } from "~/components/SecretPasswordField"
import { SizingText } from "~/components/SizingText"
import {
  Badge,
  Button,
  CardItem,
  InlineMessage,
  NoticeActionButton,
} from "~/components/ui"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "~/components/ui/dialog"
import { useCopyFeedback } from "~/hooks/useCopyFeedback"
import {
  ACCESS_PASSWORD_LENGTH,
  BRIDGE_ERROR,
  type BridgeResponse,
} from "~/services/devBridge/contracts"

import { BridgeCommand } from "./BridgeCommand"
import { PASSWORD_SNIPPETS } from "./devBridgeCommands"

/** Keep the handoff available even when replacing a persistent password closes the bridge. */
export function DevBridgePassword({
  enabled,
  configured,
  observedRevision,
  pending,
  persistent,
  changed,
  save,
}: {
  enabled: boolean
  configured: boolean
  observedRevision?: string | null
  pending: boolean
  persistent: boolean
  changed: boolean
  save: (value: string) => Promise<BridgeResponse | undefined>
}) {
  const { t } = useTranslation("settings")
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState("")
  const [generated, setGenerated] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [handoff, setHandoff] = useState<{
    password: string
    revision?: string
  }>()
  const { copy, feedback, fieldFeedback, clear } = useCopyFeedback()
  useEffect(() => {
    if (
      handoff &&
      (!configured ||
        (observedRevision !== undefined &&
          handoff.revision !== observedRevision))
    ) {
      setHandoff(undefined)
      clear()
    }
  }, [configured, handoff, observedRevision, clear])
  const disabled = pending || busy
  const tooShort = draft.length < ACCESS_PASSWORD_LENGTH.Min
  /** Manual edits cancel the generated-password shortcut. */
  function edit(value: string, generated = false) {
    setDraft(value)
    setGenerated(generated)
    if (enabled) setError(undefined)
    clear()
  }
  /** Keep the draft until both requested steps succeed. */
  async function submit(withCopy: boolean) {
    setBusy(true)
    if (enabled) setError(undefined)
    try {
      if (withCopy && !(await copy(draft))) return
      const result = await save(draft)
      if (!result?.success) {
        setError(
          result?.error === BRIDGE_ERROR.AccessPasswordLength
            ? t("devBridge.passwordLength")
            : t("devBridge.saveError"),
        )
        return
      }
      setHandoff({ password: draft, revision: result.passwordRevision })
      setEditing(false)
      setError(undefined)
      edit("")
    } finally {
      setBusy(false)
    }
  }
  const title = t("devBridge.accessPassword")
  const action = configured
    ? t("devBridge.changePassword")
    : t("devBridge.setPassword")
  if (!enabled && !handoff && !busy && !error) return null
  return (
    <Dialog
      open={editing || !!handoff}
      onOpenChange={(open) => {
        if (busy) return
        setEditing(open)
        setError(undefined)
        setHandoff(undefined)
        edit("")
      }}
    >
      {enabled && (
        <CardItem
          icon={<KeyRound className="size-4" />}
          title={title}
          titleContent={
            <FieldHelpPopover
              label={t("devBridge.verifier")}
              content={
                <>
                  {t("devBridge.passwordThreatModel")}{" "}
                  {t("devBridge.passwordEnvReminder")}
                </>
              }
            />
          }
          description={
            <Badge variant={configured ? "success" : "secondary"}>
              {configured ? t("devBridge.configured") : t("devBridge.notSet")}
            </Badge>
          }
          rightContent={
            <DialogTrigger asChild>
              <Button
                type="button"
                className="w-full sm:w-40"
                variant={configured ? "outline" : "default"}
                size="sm"
                disabled={disabled}
              >
                {action}
              </Button>
            </DialogTrigger>
          }
        />
      )}
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] grid-cols-1 gap-3 overflow-y-auto p-4 text-sm wrap-anywhere sm:max-w-xl sm:p-5"
        showCloseButton={!busy}
      >
        <DialogTitle className="pr-6">{title}</DialogTitle>
        {handoff ? (
          <>
            <DialogDescription>{t("devBridge.handoff")}</DialogDescription>
            {changed && (
              <InlineMessage size="sm" tone="success">
                {enabled
                  ? t("devBridge.passwordChangedRawRevoked")
                  : t("devBridge.passwordChanged")}
              </InlineMessage>
            )}
            <div className="flex flex-wrap items-center justify-between gap-1">
              <NoticeActionButton onClick={() => void copy(handoff.password)}>
                {t("devBridge.copyAgain")}
              </NoticeActionButton>
              {feedback}
            </div>
            <p className="text-xs text-muted-foreground">
              {t("devBridge.accessPasswordHelp")}{" "}
              {t("devBridge.passwordEnvReminder")}
            </p>
            <BridgeCommand
              snippets={PASSWORD_SNIPPETS}
              copy={copy}
              clear={clear}
            />
          </>
        ) : (
          <>
            <DialogDescription>{t("devBridge.verifier")}</DialogDescription>
            {enabled && configured && (
              <InlineMessage role="note" size="sm" tone="warning">
                {persistent
                  ? t("devBridge.replacePersistent")
                  : t("devBridge.replaceSession")}
              </InlineMessage>
            )}
            <SecretPasswordField
              aria-label={t("devBridge.accessPassword")}
              minLength={ACCESS_PASSWORD_LENGTH.Min}
              maxLength={ACCESS_PASSWORD_LENGTH.Max}
              disabled={disabled}
              value={draft}
              copy={copy}
              copyFeedback={fieldFeedback}
              onEdit={edit}
              onGenerate={(value) => edit(value, true)}
              onCopied={() => setGenerated(false)}
            />

            {error && (
              <InlineMessage role="alert" tone="destructive" size="sm">
                {enabled ? error : t("devBridge.saveClosed")}
              </InlineMessage>
            )}
            <div className="grid grid-cols-2 items-stretch gap-2 sm:grid-cols-3">
              <Button
                type="button"
                size="sm"
                className="hidden sm:inline-flex"
                variant="ghost"
                disabled={disabled}
                onClick={() => {
                  setEditing(false)
                  setError(undefined)
                  edit("")
                }}
              >
                {t("common:actions.cancel")}
              </Button>
              <div className="grid grid-cols-1 items-center">
                <SizingText
                  className="col-start-1 row-start-1 text-xs"
                  text={t("devBridge.passwordLength")}
                />
                <SizingText
                  className="col-start-1 row-start-1 border px-3 py-density-1 text-center text-sm font-medium"
                  text={t("devBridge.saveOnly")}
                />
                {generated ? (
                  <Button
                    className="col-start-1 row-start-1 self-stretch"
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={disabled}
                    onClick={() => void submit(false)}
                  >
                    {t("devBridge.saveOnly")}
                  </Button>
                ) : (
                  <span className="col-start-1 row-start-1 text-xs text-muted-foreground">
                    {tooShort && t("devBridge.passwordLength")}
                  </span>
                )}
              </div>
              <Button
                type="button"
                size="sm"
                disabled={disabled || tooShort}
                onClick={() => void submit(generated)}
              >
                <span className="grid min-w-0 flex-1 grid-cols-1 items-center">
                  <SizingText
                    className="col-start-1 row-start-1"
                    text={generated ? action : t("devBridge.copySave")}
                  />
                  <span className="col-start-1 row-start-1">
                    {generated ? t("devBridge.copySave") : action}
                  </span>
                </span>
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

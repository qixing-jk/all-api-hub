import { KeyRound } from "lucide-react"
import { useEffect, useState, type RefObject } from "react"
import { useTranslation } from "react-i18next"

import { FieldHelpPopover } from "~/components/FieldHelpPopover"
import {
  SecretPasswordField,
  SecretStrength,
} from "~/components/SecretPasswordField"
import { SizingText } from "~/components/SizingText"
import {
  Badge,
  Button,
  CardItem,
  FormField,
  InlineMessage,
} from "~/components/ui"
import { Dialog, DialogClose, DialogTrigger } from "~/components/ui/dialog"
import { useCopyFeedback } from "~/hooks/useCopyFeedback"
import {
  ACCESS_PASSWORD_LENGTH,
  BRIDGE_ERROR,
  type BridgeResponse,
} from "~/services/devBridge/contracts"

import { CommandBlock } from "./BridgeCommand"
import { BridgeCancel, BridgeDialog } from "./BridgeDialog"
import { COMMAND_FORMAT, PASSWORD_SNIPPETS } from "./devBridgeCommands"

/** Keep the handoff available even when replacing a persistent password closes the bridge. */
export function DevBridgePassword({
  enabled,
  configured,
  observedRevision,
  pending,
  persistent,
  changed,
  save,
  fallbackFocus,
}: {
  fallbackFocus: RefObject<HTMLButtonElement | null>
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
  const clipboard = useCopyFeedback()
  const { copy, feedback, clear } = clipboard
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
          icon={<KeyRound className="size-5 text-muted-foreground" />}
          title={title}
          titleContent={
            <>
              <FieldHelpPopover
                label={t("devBridge.verifier")}
                content={
                  <>
                    {t("devBridge.passwordThreatModel")}{" "}
                    {t("devBridge.passwordEnvReminder")}
                  </>
                }
              />
              <Badge variant={configured ? "success" : "secondary"}>
                {configured ? t("devBridge.configured") : t("devBridge.notSet")}
              </Badge>
            </>
          }
          description={
            <span className="block text-xs">
              {configured
                ? t("devBridge.verifierConfigured")
                : t("devBridge.verifierRequired")}
            </span>
          }
          rightContent={
            <DialogTrigger asChild>
              <Button
                type="button"
                className="w-full sm:w-auto"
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
      <BridgeDialog
        onCloseAutoFocus={(event) => {
          // Replacing a persistent password can remove the dialog trigger.
          if (!enabled && fallbackFocus.current) {
            event.preventDefault()
            fallbackFocus.current.focus()
          }
        }}
        // Center for both stacked actions before generation, leaving room below for Save only.
        className={
          !handoff && !generated
            ? "max-sm:top-[calc(50%-var(--save-row)/2)] max-sm:max-h-[calc(94dvh-var(--save-row))] max-sm:[--save-row:calc(var(--density-control)+0.5rem*var(--density-space-scale))]"
            : undefined
        }
        icon={KeyRound}
        title={title}
        description={handoff ? t("devBridge.handoff") : t("devBridge.verifier")}
        showCloseButton={!busy}
        footer={
          handoff ? (
            <>
              {feedback && <div className="min-w-0 sm:mr-auto">{feedback}</div>}
              <Button
                type="button"
                variant="outline"
                onClick={() => void copy(handoff.password)}
              >
                {t("devBridge.copyAgain")}
              </Button>
              <DialogClose asChild>
                <Button type="button">{t("devBridge.done")}</Button>
              </DialogClose>
            </>
          ) : (
            <>
              <BridgeCancel disabled={disabled} />
              {generated && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={disabled}
                  onClick={() => void submit(false)}
                >
                  {t("devBridge.saveOnly")}
                </Button>
              )}
              <Button
                type="button"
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
            </>
          )
        }
      >
        {handoff ? (
          <>
            {changed && (
              <InlineMessage size="sm" tone="success">
                {enabled
                  ? t("devBridge.passwordChangedRawRevoked")
                  : t("devBridge.passwordChanged")}
              </InlineMessage>
            )}
            <p className="text-xs text-muted-foreground">
              {t("devBridge.accessPasswordHelp")}{" "}
              {t("devBridge.passwordEnvReminder")}
            </p>
            <CommandBlock
              initial={COMMAND_FORMAT.PowerShell}
              snippets={PASSWORD_SNIPPETS}
              handoff={clipboard}
            />
          </>
        ) : (
          <>
            {enabled && configured && (
              <InlineMessage role="note" size="sm" tone="warning">
                {persistent
                  ? t("devBridge.replacePersistent")
                  : t("devBridge.replaceSession")}
              </InlineMessage>
            )}
            <FormField
              className="@container text-xs"
              wrapLabelAction
              label={t("devBridge.newPassword")}
              labelAction={<SecretStrength value={draft} />}
            >
              {({ id }) => (
                <>
                  <SecretPasswordField
                    id={id}
                    aria-describedby={
                      tooShort && !feedback ? `${id}-hint` : undefined
                    }
                    aria-label={t("devBridge.accessPassword")}
                    minLength={ACCESS_PASSWORD_LENGTH.Min}
                    maxLength={ACCESS_PASSWORD_LENGTH.Max}
                    disabled={disabled}
                    value={draft}
                    copy={copy}
                    onEdit={edit}
                    onGenerate={(value) => edit(value, true)}
                    onCopied={() => setGenerated(false)}
                  />
                  <div className="grid grid-cols-1 text-xs text-muted-foreground">
                    <InlineMessage
                      aria-hidden
                      role="presentation"
                      size="sm"
                      className="invisible col-start-1 row-start-1"
                    >
                      <SizingText text={t("common:secret.copyError")} />
                    </InlineMessage>
                    <div className="col-start-1 row-start-1">
                      {feedback ||
                        (tooShort && (
                          <span id={`${id}-hint`}>
                            {t("devBridge.passwordLength")}
                          </span>
                        ))}
                    </div>
                  </div>
                </>
              )}
            </FormField>

            {error && (
              <InlineMessage role="alert" tone="destructive" size="sm">
                {enabled ? error : t("devBridge.saveClosed")}
              </InlineMessage>
            )}
          </>
        )}
      </BridgeDialog>
    </Dialog>
  )
}

import { Check, Copy } from "lucide-react"
import { useId, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { SegmentedControl } from "~/components/SegmentedControl"
import { Button } from "~/components/ui"
import type { useCopyFeedback } from "~/hooks/useCopyFeedback"
import { cn } from "~/lib/utils"

import { COMMAND_FORMAT } from "./devBridgeCommands"

type HandoffFeedback = Pick<
  ReturnType<typeof useCopyFeedback>,
  "copy" | "clear" | "copiedTarget"
>

/** Registration formats share a grid cell. Longer handoff commands scroll within a fixed viewport. */
export function CommandBlock<Snippets extends Record<string, string>>({
  snippets,
  initial,
  handoff,
  heading,
}: {
  snippets: Snippets
  initial: keyof Snippets & string
  handoff?: HandoffFeedback
  heading?: ReactNode
}) {
  const { t } = useTranslation("settings")
  const [format, setFormat] = useState<string>(initial)
  const command = snippets[format] ?? snippets[initial]
  if (command === undefined) return null
  return (
    <div className="min-w-0 overflow-hidden rounded-lg border border-(--terminal-border) bg-(--terminal-background) text-(--terminal-foreground)">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-(--terminal-emphasis)/10 bg-(--terminal-toolbar) px-2.5 py-1.5">
        {heading ?? (
          <SegmentedControl
            size="sm"
            layout="fit"
            className="bg-(--terminal-emphasis)/6"
            aria-label={
              handoff
                ? t("devBridge.commands")
                : t("devBridge.registrationCommand")
            }
            value={format}
            onValueChange={(value) => {
              handoff?.clear()
              setFormat(value)
            }}
            options={Object.keys(snippets).map((value) => ({
              value,
              label:
                value === COMMAND_FORMAT.Node ? t("devBridge.nodeOnly") : value,
              buttonClassName:
                "text-(--terminal-muted) hover:bg-(--terminal-emphasis)/10 hover:text-(--terminal-emphasis) aria-pressed:bg-(--terminal-emphasis)/14 aria-pressed:text-(--terminal-emphasis) dark:hover:bg-(--terminal-emphasis)/10",
            }))}
          />
        )}
        <BridgeCopyButton
          key={command}
          value={command}
          handoff={handoff}
          git={!!heading}
        />
      </div>
      {handoff ? (
        <pre className="h-28 [scrollbar-gutter:stable] overflow-auto overscroll-contain p-3 font-mono text-xs leading-relaxed break-all whitespace-pre-wrap select-text">
          {command}
        </pre>
      ) : (
        <div className="grid px-3 py-2 font-mono text-xs leading-relaxed wrap-anywhere whitespace-pre-wrap select-text">
          {Object.values(snippets).map((text) => (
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
      )}
    </div>
  )
}

/** Handoff feedback belongs to the dialog. Standalone registration commands announce their own result. */
export function BridgeCopyButton({
  extensionId = false,
  value,
  handoff,
  git,
}: {
  value: string
  handoff?: HandoffFeedback
  git?: boolean
  extensionId?: boolean
}) {
  const { t } = useTranslation("settings")
  const id = useId()
  const [localResult, setLocalResult] = useState<boolean>()
  const ok = handoff ? handoff.copiedTarget === id : localResult
  /** Report a denied clipboard write beside the control that initiated it. */
  async function copyValue() {
    if (handoff) {
      await handoff.copy(value, id)
      return
    }
    try {
      await navigator.clipboard.writeText(value)
      setLocalResult(true)
    } catch {
      setLocalResult(false)
    }
  }
  return (
    <span className="ms-auto inline-flex min-w-0 flex-col items-end">
      <Button
        type="button"
        size={extensionId ? "icon-xs" : "xs"}
        variant="ghost"
        className={
          extensionId
            ? undefined
            : "text-(--terminal-foreground) hover:bg-(--terminal-emphasis)/10 hover:text-(--terminal-emphasis) dark:hover:bg-(--terminal-emphasis)/10"
        }
        aria-label={
          extensionId
            ? t("devBridge.copyId")
            : git
              ? "Git · " + t("devBridge.copyCommand")
              : undefined
        }
        onClick={copyValue}
      >
        {ok ? (
          <Check
            className={
              extensionId
                ? "text-success-soft-foreground"
                : "text-(--terminal-success)"
            }
          />
        ) : (
          <Copy />
        )}
        {!extensionId && t("devBridge.copyCommand")}
      </Button>
      {!handoff && ok !== undefined && (
        <span
          role="status"
          className={cn(
            "text-xs",
            extensionId ? "text-destructive-text" : "text-(--terminal-error)",
            ok && "sr-only",
          )}
        >
          {ok ? t("devBridge.copied") : t("common:secret.copyError")}
        </span>
      )}
    </span>
  )
}

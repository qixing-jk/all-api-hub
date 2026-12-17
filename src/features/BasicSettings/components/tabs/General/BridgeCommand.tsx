import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Button } from "~/components/ui"

import { DEFAULT_COMMAND_FORMAT } from "./devBridgeCommands"

/** A fixed terminal viewport keeps the copy action in place for all formats. */
export function BridgeCommand({
  snippets,
  copy,
  clear,
}: {
  snippets: Record<string, string> & { [DEFAULT_COMMAND_FORMAT]: string }
  copy: (text: string) => Promise<boolean>
  clear: () => void
}) {
  const { t } = useTranslation("settings")
  const [format, setFormat] = useState<string>(DEFAULT_COMMAND_FORMAT)
  const command = snippets[format] ?? snippets[DEFAULT_COMMAND_FORMAT]
  return (
    <div className="min-w-0 space-y-2">
      <div className="flex gap-1 rounded-md bg-muted p-1">
        {Object.keys(snippets).map((name) => (
          <Button
            key={name}
            type="button"
            size="xs"
            className="flex-1 border border-transparent px-1"
            aria-pressed={name === format}
            variant={name === format ? "outline" : "ghost"}
            onClick={() => {
              clear()
              setFormat(name)
            }}
          >
            {name}
          </Button>
        ))}
      </div>
      <pre className="h-28 overflow-auto overscroll-contain rounded-md bg-foreground p-3 font-mono text-xs break-all whitespace-pre-wrap text-background">
        {command}
      </pre>
      <Button
        type="button"
        className="w-full"
        size="sm"
        variant="outline"
        onClick={() => void copy(command)}
      >
        {t("devBridge.copyCommand")}
      </Button>
    </div>
  )
}

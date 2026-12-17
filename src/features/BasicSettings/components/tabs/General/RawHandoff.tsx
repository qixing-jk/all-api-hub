import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Button, InlineMessage, NoticeActionButton } from "~/components/ui"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "~/components/ui/dialog"
import { useCopyFeedback } from "~/hooks/useCopyFeedback"
import {
  includesRawAccount,
  type RawBridgeAccountOption as Account,
  type BridgeResponse,
} from "~/services/devBridge/contracts"

import { BridgeCommand } from "./BridgeCommand"
import { PASSWORD_SNIPPETS } from "./devBridgeCommands"
import { accountLabel, authLabel } from "./rawAccountLabels"

/** Choosing a reference for the next read never changes consent or its deadline. */
export function RawHandoff({
  access,
  accounts,
  installationId,
  refresh,
  deadline,
}: {
  deadline?: string
  refresh: () => Promise<void>
  access: NonNullable<BridgeResponse["rawAccess"]>
  accounts: Account[]
  installationId?: string
}) {
  const { t } = useTranslation("settings")
  const [id, setId] = useState("")
  const { copy, feedback, clear } = useCopyFeedback()
  const allowed = accounts.filter((a) =>
    includesRawAccount(access, a.accountId),
  )
  const current = allowed.find((a) => a.accountId === id) ?? allowed[0]
  const [retrying, setRetrying] = useState(false)
  if (!current)
    return (
      <InlineMessage role="alert" tone="destructive" size="sm">
        {t("devBridge.handoffFailed")}{" "}
        <NoticeActionButton
          disabled={retrying}
          onClick={async () => {
            setRetrying(true)
            try {
              await refresh()
            } finally {
              setRetrying(false)
            }
          }}
        >
          {t("common:actions.retry")}
        </NoticeActionButton>
      </InlineMessage>
    )
  const { ref, siteType } = current
  const invocation =
    "node scripts/dev-bridge/verify-account.mjs --installation-id " +
    installationId +
    " --account-ref " +
    ref
  const summary = {
    installationId,
    accountRef: ref,
    expiresAt: access.expiresAt,
    siteType,
  }
  return (
    <Dialog onOpenChange={() => clear()}>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="flex-1 sm:w-40 sm:flex-none"
        >
          {t("devBridge.commands")}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] grid-cols-1 gap-3 overflow-auto p-4 text-xs wrap-anywhere sm:max-w-xl sm:p-5">
        <DialogTitle className="pr-6">{t("devBridge.commands")}</DialogTitle>
        <DialogDescription>
          {deadline} · {t("devBridge.refHelp")}
        </DialogDescription>
        {allowed.length > 1 ? (
          <label className="grid min-w-0 grid-cols-1 gap-1">
            {t("devBridge.readAccount")}
            <select
              className="w-full min-w-0 truncate rounded-md border border-input bg-background p-2"
              value={current.accountId}
              onChange={(e) => {
                clear()
                setId(e.target.value)
              }}
            >
              {allowed.map((account) => (
                <option key={account.accountId} value={account.accountId}>
                  #{account.ref} · {accountLabel(account)}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <strong>{accountLabel(current)}</strong>
        )}
        <div>
          {[current.siteName && siteType, authLabel(current)]
            .filter(Boolean)
            .join(" · ")}{" "}
          ·{" "}
          <NoticeActionButton onClick={() => void copy(String(ref))}>
            #{ref} · {t("devBridge.copyRef")}
          </NoticeActionButton>
        </div>
        {installationId && (
          <>
            <div>
              Installation ID ·{" "}
              <NoticeActionButton
                className="break-all"
                onClick={() => void copy(installationId)}
              >
                {installationId}
              </NoticeActionButton>
            </div>
            <BridgeCommand
              snippets={{
                PowerShell:
                  PASSWORD_SNIPPETS.PowerShell +
                  "\ntry { " +
                  invocation +
                  " } finally { Remove-Item Env:AAH_DEV_BRIDGE_TOKEN }",
                Bash:
                  PASSWORD_SNIPPETS.Bash +
                  "\n" +
                  invocation +
                  "\nunset AAH_DEV_BRIDGE_TOKEN",
                "Agent JSON": JSON.stringify(summary, null, 2),
              }}
              copy={copy}
              clear={clear}
            />
            <div className="flex flex-wrap items-center justify-between gap-1">
              <NoticeActionButton
                onClick={() => void copy(JSON.stringify(summary))}
              >
                {t("devBridge.summary")}
              </NoticeActionButton>
              {feedback}
            </div>
          </>
        )}
        {!installationId && feedback}
      </DialogContent>
    </Dialog>
  )
}

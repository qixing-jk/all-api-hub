import { Copy, Terminal } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import {
  Button,
  FormField,
  InlineMessage,
  NoticeActionButton,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui"
import { Dialog, DialogClose, DialogTrigger } from "~/components/ui/dialog"
import { useCopyFeedback } from "~/hooks/useCopyFeedback"
import {
  includesRawAccount,
  isRawGrantId,
  type RawBridgeAccountOption as Account,
  type BridgeResponse,
} from "~/services/devBridge/contracts"

import { CommandBlock } from "./BridgeCommand"
import { BridgeDialog } from "./BridgeDialog"
import { COMMAND_FORMAT, readAccountCommands } from "./devBridgeCommands"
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
  const clipboard = useCopyFeedback()
  const { copy, feedback, clear } = clipboard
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
  const summary = installationId &&
    isRawGrantId(access.rawGrantId) && {
      installationId,
      accountRef: ref,
      grantId: access.rawGrantId,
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
          className="w-full sm:w-auto"
        >
          {t("devBridge.commands")}
        </Button>
      </DialogTrigger>
      <BridgeDialog
        icon={Terminal}
        title={t("devBridge.commands")}
        description={
          <>
            {deadline} · {t("devBridge.refHelp")}
          </>
        }
        footer={
          <>
            {feedback && <div className="min-w-0 sm:mr-auto">{feedback}</div>}
            {summary && (
              <Button
                type="button"
                variant="outline"
                onClick={() => void copy(JSON.stringify(summary))}
              >
                {t("devBridge.summary")}
              </Button>
            )}
            <DialogClose asChild>
              <Button type="button">{t("common:actions.close")}</Button>
            </DialogClose>
          </>
        }
      >
        {allowed.length > 1 ? (
          <FormField label={t("devBridge.readAccount")}>
            {({ id }) => (
              <Select
                value={current.accountId}
                onValueChange={(next) => {
                  clear()
                  setId(next)
                }}
              >
                <SelectTrigger id={id} title={accountLabel(current)}>
                  <SelectValue>
                    <span className="truncate">
                      #{current.ref} · {accountLabel(current)}
                    </span>
                  </SelectValue>
                </SelectTrigger>
                <SelectContent className="w-(--radix-select-trigger-width)">
                  {allowed.map((account) => (
                    <SelectItem
                      key={account.accountId}
                      value={account.accountId}
                    >
                      <span className="wrap-anywhere">
                        #{account.ref} · {accountLabel(account)}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </FormField>
        ) : (
          <strong>{accountLabel(current)}</strong>
        )}
        <dl className="divide-y divide-border-subtle rounded-lg border bg-surface-subtle/60 text-xs">
          {[
            {
              label: t("devBridge.accountRef"),
              value: String(ref),
              display: [
                `#${ref}`,
                current.siteName && siteType,
                authLabel(current),
              ]
                .filter(Boolean)
                .join(" · "),
              action: t("devBridge.copyRef"),
            },
            {
              label: "Installation ID",
              value: installationId,
              display: installationId,
              action: t("devBridge.copyInstallationId"),
            },
          ].map(
            ({ label, value, display, action }) =>
              value && (
                <div
                  key={label}
                  className="grid grid-cols-[min(38%,7.5rem)_minmax(0,1fr)_auto] items-center gap-2 px-3 py-2"
                >
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="font-mono wrap-anywhere">{display}</dd>
                  <dd>
                    <Button
                      variant="ghost"
                      type="button"
                      size="icon-xs"
                      title={action}
                      aria-label={action}
                      onClick={() => void copy(value)}
                    >
                      <Copy />
                    </Button>
                  </dd>
                </div>
              ),
          )}
        </dl>
        {summary && (
          <CommandBlock
            initial={COMMAND_FORMAT.PowerShell}
            snippets={readAccountCommands(summary)}
            handoff={clipboard}
          />
        )}
      </BridgeDialog>
    </Dialog>
  )
}

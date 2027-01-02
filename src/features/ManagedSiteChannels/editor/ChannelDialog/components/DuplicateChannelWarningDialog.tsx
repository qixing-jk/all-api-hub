import { ChevronRight, GitBranch, TriangleAlert } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { ActionGroup } from "~/components/ui/ActionGroup"
import { Button } from "~/components/ui/button"
import { Modal } from "~/components/ui/Dialog/Modal"
import { DuplicateChannelDetailsSheet } from "~/features/ManagedSiteChannels/editor/ChannelDialog/components/DuplicateChannelDetailsSheet"
import type { DuplicateChannelWarningDetails } from "~/features/ManagedSiteChannels/editor/ChannelDialog/context/ChannelDialogContext"
import { getManagedSiteLabel } from "~/services/managedSites/utils/managedSite"

export interface DuplicateChannelWarningDialogProps {
  isOpen: boolean
  existingChannelName?: string | null
  existingChannel?: DuplicateChannelWarningDetails | null
  consoleUrl?: string | null
  onCancel: () => void
  onContinue: () => void
}

/** Keeps the duplicate decision and the read-only channel details in separate layers. */
export function DuplicateChannelWarningDialog({
  isOpen,
  existingChannelName,
  existingChannel,
  consoleUrl,
  onCancel,
  onContinue,
}: DuplicateChannelWarningDialogProps) {
  const { t } = useTranslation(["channelDialog", "common", "settings"])
  const [isDetailsOpen, setIsDetailsOpen] = useState(false)
  const detailsButtonRef = useRef<HTMLButtonElement>(null)
  const channelName = existingChannel?.name ?? existingChannelName ?? ""
  const title = t("channelDialog:warnings.channelExists.title")
  const viewDetails = t(
    "channelDialog:warnings.channelExists.actions.viewDetails",
  )
  const showDetails = isOpen && isDetailsOpen

  useEffect(() => {
    if (!isOpen) setIsDetailsOpen(false)
  }, [isOpen])

  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={onCancel}
        title={title}
        size="md"
        panelClassName="max-w-[29rem]"
        header={
          <div className="flex items-center gap-2 pr-6">
            <TriangleAlert
              aria-hidden
              className="size-5 shrink-0 text-warning-indicator"
            />
            <h2 className="text-lg font-semibold text-foreground">{title}</h2>
          </div>
        }
        footer={
          <ActionGroup
            layout="stack-on-narrow"
            className="gap-x-3 gap-y-density-3"
          >
            <Button type="button" onClick={onCancel} variant="secondary">
              {t("common:actions.cancel")}
            </Button>
            <Button type="button" onClick={onContinue} variant="warning">
              {t("channelDialog:warnings.channelExists.actions.continue")}
            </Button>
          </ActionGroup>
        }
      >
        <p className="text-sm leading-relaxed text-muted-foreground">
          {t("channelDialog:warnings.channelExists.subtitle")}
        </p>
        {(existingChannel || channelName) && (
          <section className="space-y-1.5">
            <h3 className="text-xs font-medium text-muted-foreground">
              {t("channelDialog:warnings.channelExists.matchedLabel")}
            </h3>
            {existingChannel ? (
              <button
                ref={detailsButtonRef}
                type="button"
                aria-haspopup="dialog"
                aria-label={viewDetails}
                onClick={() => setIsDetailsOpen(true)}
                className="group flex w-full items-center gap-2 border-y border-border-subtle py-2.5 text-left hover:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:gap-3"
              >
                <span
                  aria-hidden
                  className="grid size-8 shrink-0 place-items-center rounded-md border border-border-subtle bg-muted/50 text-muted-foreground"
                >
                  <GitBranch className="size-4" />
                </span>
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  <strong className="block text-sm font-semibold">
                    {channelName}
                  </strong>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {getManagedSiteLabel(t, existingChannel.ref.siteType)} · #
                    {existingChannel.id}
                  </span>
                </span>
                <span className="inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold whitespace-nowrap text-primary group-hover:underline">
                  {viewDetails}
                  <ChevronRight aria-hidden className="size-4" />
                </span>
              </button>
            ) : (
              <p className="border-y border-border-subtle py-2.5 text-sm font-semibold [overflow-wrap:anywhere]">
                {channelName}
              </p>
            )}
          </section>
        )}
      </Modal>
      {existingChannel && (
        <DuplicateChannelDetailsSheet
          open={showDetails}
          onOpenChange={setIsDetailsOpen}
          onCloseAutoFocus={(event) => {
            if (isOpen && detailsButtonRef.current?.isConnected) {
              event.preventDefault()
              detailsButtonRef.current.focus()
            }
          }}
          channel={existingChannel}
          consoleUrl={consoleUrl}
        />
      )}
    </>
  )
}

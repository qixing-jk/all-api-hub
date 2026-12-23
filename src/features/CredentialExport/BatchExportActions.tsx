import { Check, ChevronUp } from "lucide-react"
import { useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { KiloCodeIcon } from "~/components/icons/KiloCodeIcon"
import { ManagedSiteIcon } from "~/components/icons/ManagedSiteIcon"
import { SelectionDockAction } from "~/components/SelectionDock"
import { Button, IconButton } from "~/components/ui"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/ui/popover"
import { MANAGED_SITE_TYPES, type ManagedSiteType } from "~/constants/siteType"
import type { UserPreferencesContextType } from "~/contexts/userPreferences/preferenceContextTypes"
import { useSafeExportAction } from "~/features/CredentialExport/useSafeExportAction"
import { getManagedSiteLabel } from "~/services/managedSites/utils/managedSite"
import { showUpdateToast } from "~/utils/feedback/preferenceFeedback"

export interface BatchExportActionsProps {
  selectedEntries: readonly { id: string }[]
  managedSiteType: ManagedSiteType
  managedSiteLabel: string
  updateManagedSiteType: UserPreferencesContextType["updateManagedSiteType"]
  onImport: () => void
  onKilo: () => void
}

/** Ignore a pending gateway switch if the menu closes or the selection changes. */
export function BatchExportActions({
  managedSiteType,
  managedSiteLabel,
  updateManagedSiteType,
  onImport,
  onKilo,
  selectedEntries,
}: BatchExportActionsProps) {
  const { t } = useTranslation(["apiCredentialProfiles", "keyManagement"])
  const [gatewaysOpen, setGatewaysOpen] = useState(false)
  const changeTargetRef = useRef<HTMLButtonElement>(null)
  const openingPreview = useRef(false)
  const { begin: beginSwitch, isRunning: switching } = useSafeExportAction({
    isOpen: gatewaysOpen,
    signature: JSON.stringify(selectedEntries.map(({ id }) => id)),
  })
  const gateway = t("keyManagement:batchManagedSiteExport.actions.open", {
    site: managedSiteLabel,
    selectedCount: selectedEntries.length,
  })
  const changeTarget = t("keyManagement:batchManagedSiteExport.target.change")
  const chooseGateway = async (type: ManagedSiteType) => {
    if (type !== managedSiteType) {
      const action = beginSwitch()
      if (!action) return
      try {
        const result = await updateManagedSiteType(type)
        if (!action.isCurrent()) return
        if (!result.ok) {
          showUpdateToast(result, t("settings:managedSite.siteTypeLabel"))
          return
        }
      } finally {
        action.finish()
      }
    }
    // Give the preview a stable return target before the menu unmounts.
    openingPreview.current = true
    changeTargetRef.current?.focus({ preventScroll: true })
    setGatewaysOpen(false)
    onImport()
  }
  const choices = MANAGED_SITE_TYPES.map((type) => (
    <Button
      key={type}
      size="sm"
      type="button"
      variant="ghost"
      aria-current={type === managedSiteType ? true : undefined}
      disabled={switching}
      className="w-full justify-start gap-2"
      onClick={() => void chooseGateway(type)}
    >
      <span aria-hidden="true">
        <ManagedSiteIcon siteType={type} size="sm" />
      </span>
      {getManagedSiteLabel(t, type)}
      {type === managedSiteType && (
        <Check className="ml-auto size-4 text-primary" />
      )}
    </Button>
  ))
  return (
    <>
      <div className="flex shrink-0 items-center rounded-full bg-muted dark:bg-secondary">
        <IconButton
          type="button"
          size="none"
          className="size-9 rounded-l-full rounded-r-none hover:bg-secondary dark:hover:bg-surface-strong"
          variant="ghost"
          aria-label={gateway}
          onClick={onImport}
        >
          <ManagedSiteIcon siteType={managedSiteType} size="sm" />
        </IconButton>
        <span aria-hidden="true" className="h-4 w-px bg-border-strong" />
        <Popover open={gatewaysOpen} onOpenChange={setGatewaysOpen}>
          <PopoverTrigger asChild>
            <IconButton
              ref={changeTargetRef}
              disableAutoTooltip
              type="button"
              variant="ghost"
              size="none"
              className="group/gateways h-9 w-7 rounded-l-none rounded-r-full hover:bg-secondary dark:hover:bg-surface-strong"
              aria-label={changeTarget}
            >
              <ChevronUp
                aria-hidden="true"
                className="size-3.5 group-aria-expanded/gateways:rotate-180 motion-safe:transition-transform"
              />
            </IconButton>
          </PopoverTrigger>
          <PopoverContent
            onCloseAutoFocus={(event) => {
              // Radix can restore focus after the preview has already opened.
              if (openingPreview.current) event.preventDefault()
              openingPreview.current = false
            }}
            side="top"
            sideOffset={12}
            collisionPadding={10}
            aria-label={changeTarget}
            className="max-h-[var(--radix-popover-content-available-height)] w-[min(18rem,calc(100vw-1.25rem))] overflow-y-auto overscroll-contain rounded-2xl border-0 p-2 shadow-xl ring-1 ring-border"
          >
            <div className="mb-1 border-b px-2 pt-1 pb-2">
              <div className="text-sm font-semibold">
                {t("settings:tabs.managedSite")}
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {t("apiCredentialProfiles:grouping.gatewayHint")}
              </p>
            </div>
            {choices}
          </PopoverContent>
        </Popover>
      </div>
      <SelectionDockAction
        aria-label={t("apiCredentialProfiles:grouping.batchKilo", {
          selected: selectedEntries.length,
        })}
        onClick={onKilo}
      >
        <KiloCodeIcon size="sm" />
      </SelectionDockAction>
    </>
  )
}

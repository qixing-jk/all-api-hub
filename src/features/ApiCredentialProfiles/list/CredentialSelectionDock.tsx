import { Check, ChevronUp, X } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { KiloCodeIcon } from "~/components/icons/KiloCodeIcon"
import { ManagedSiteIcon } from "~/components/icons/ManagedSiteIcon"
import { Button, IconButton } from "~/components/ui"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/ui/popover"
import { MANAGED_SITE_TYPES, type ManagedSiteType } from "~/constants/siteType"
import type { ApiCredentialProfilesController } from "~/features/ApiCredentialProfiles/workspace/useApiCredentialProfilesController"
import { useSafeExportAction } from "~/features/CredentialExport/useSafeExportAction"
import { getManagedSiteLabel } from "~/services/managedSites/utils/managedSite"
import { showUpdateToast } from "~/utils/feedback/preferenceFeedback"

import { groupProfilesByBaseUrl } from "./useApiCredentialEndpointListViewModel"
import type { useCredentialBatchExport } from "./useCredentialBatchExport"

interface GatewayActionsProps {
  managedSiteType: ManagedSiteType
  managedSiteLabel: string
  updateManagedSiteType: ApiCredentialProfilesController["updateManagedSiteType"]
  onImport: () => void
}

interface CredentialSelectionDockProps
  extends
    GatewayActionsProps,
    Pick<
      ReturnType<typeof useCredentialBatchExport>,
      "getDisplayName" | "selection"
    > {
  onKilo: () => void
}

/** Keep export actions within reach while browsing the credential library. */
export function CredentialSelectionDock({
  selection,
  getDisplayName,
  onKilo,
  ...gatewayProps
}: CredentialSelectionDockProps) {
  const { t } = useTranslation(["apiCredentialProfiles", "keyManagement"])
  const selectedCount = selection.selectedEntries.length
  const groups = groupProfilesByBaseUrl(selection.selectedEntries)
  const endpointScope =
    groups.length > 1
      ? t("apiCredentialProfiles:grouping.endpointScope", {
          count: groups.length,
        })
      : ""
  const selected = t("apiCredentialProfiles:grouping.selectionSummary", {
    count: selectedCount,
  })
  const summary = endpointScope ? `${selected} ${endpointScope}` : selected
  const clear = t("keyManagement:batchManagedSiteExport.actions.clearSelection")
  const kilo = t("apiCredentialProfiles:grouping.batchKilo", {
    selected: selectedCount,
  })
  return (
    <div className="flex h-20 justify-center">
      <div
        role="group"
        aria-label={summary}
        className="fixed bottom-3 z-30 flex max-w-[calc(100vw-1rem)] items-center gap-1 rounded-full bg-popover p-1.5 text-popover-foreground shadow-xl ring-1 ring-border max-[360px]:gap-0.5 max-[360px]:px-1"
      >
        <CredentialSelectionDetails
          groups={groups}
          endpointScope={endpointScope}
          summary={summary}
          clear={clear}
          selection={selection}
          getDisplayName={getDisplayName}
        />
        <CredentialGatewayActions
          {...gatewayProps}
          selectedEntries={selection.selectedEntries}
        />
        <IconButton
          type="button"
          size="none"
          className="size-9 shrink-0 rounded-full"
          variant="ghost"
          aria-label={kilo}
          onClick={onKilo}
        >
          <KiloCodeIcon size="sm" />
        </IconButton>
        <span
          className="mx-0.5 h-5 w-px bg-border max-[360px]:mx-0"
          aria-hidden="true"
        />
        <IconButton
          type="button"
          size="none"
          className="size-9 shrink-0 rounded-full"
          variant="ghost"
          aria-label={clear}
          onClick={selection.clearSelection}
        >
          <X className="size-4" />
        </IconButton>
      </div>
    </div>
  )
}

/** Ignore a pending gateway switch if the menu closes or the selection changes. */
function CredentialGatewayActions({
  managedSiteType,
  managedSiteLabel,
  updateManagedSiteType,
  onImport,
  selectedEntries,
}: GatewayActionsProps & {
  selectedEntries: readonly { id: string }[]
}) {
  const { t } = useTranslation(["apiCredentialProfiles", "keyManagement"])
  const [gatewaysOpen, setGatewaysOpen] = useState(false)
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
      <ManagedSiteIcon siteType={type} size="sm" />
      {getManagedSiteLabel(t, type)}
      {type === managedSiteType && (
        <Check className="ml-auto size-4 text-primary" />
      )}
    </Button>
  ))
  return (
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
  )
}

/** Review or remove individual credentials without changing the active endpoint. */
function CredentialSelectionDetails({
  groups,
  endpointScope,
  summary,
  clear,
  selection,
  getDisplayName,
}: Pick<CredentialSelectionDockProps, "selection" | "getDisplayName"> & {
  groups: ReturnType<typeof groupProfilesByBaseUrl>
  endpointScope: string
  summary: string
  clear: string
}) {
  const { t } = useTranslation(["apiCredentialProfiles", "common"])
  const selectedCount = selection.selectedEntries.length
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="group/summary h-9 min-w-0 rounded-full bg-primary-soft px-2.5 text-primary-soft-foreground tabular-nums hover:bg-primary-soft-hover hover:text-primary-soft-foreground aria-expanded:bg-primary aria-expanded:text-primary-foreground max-[360px]:gap-1 max-[360px]:has-[>svg]:px-1 dark:hover:bg-primary-soft-hover dark:aria-expanded:bg-primary"
          aria-label={summary}
          title={summary}
        >
          <span className="flex min-w-0 flex-col items-center leading-tight sm:flex-row sm:gap-1.5">
            <span className="max-w-full truncate">
              {t("apiCredentialProfiles:grouping.selectedCount", {
                selected: selectedCount,
              })}
            </span>
            {endpointScope && (
              <span className="max-w-full truncate text-xs leading-tight font-normal text-muted-foreground group-aria-expanded/summary:text-primary-foreground">
                {endpointScope}
              </span>
            )}
          </span>
          <ChevronUp
            aria-hidden="true"
            className="size-3.5 group-aria-expanded/summary:rotate-180 motion-safe:transition-transform"
          />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        sideOffset={12}
        collisionPadding={10}
        aria-label={summary}
        className="flex max-h-[min(60vh,var(--radix-popover-content-available-height))] w-[min(22rem,calc(100vw-1.25rem))] flex-col rounded-2xl border-0 p-0 shadow-xl ring-1 ring-border"
      >
        <div className="flex items-center justify-between gap-2 px-4 pt-3 pb-2 text-sm">
          <strong className="font-semibold">{summary}</strong>
          <Button
            type="button"
            size="sm"
            variant="link"
            className="shrink-0 px-0 text-xs"
            onClick={selection.clearSelection}
          >
            {clear}
          </Button>
        </div>
        <div className="divide-y overflow-y-auto overscroll-contain px-4 pb-2">
          {groups.map(({ baseUrl, profiles }) => (
            <section key={baseUrl} className="py-2">
              <h3 className="mb-1 text-xs break-all text-muted-foreground">
                {baseUrl}
              </h3>
              {profiles.map((profile) => {
                const label = getDisplayName(profile)
                return (
                  <Button
                    key={profile.id}
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="w-full justify-between gap-2 px-1 text-left"
                    aria-label={t("common:actions.remove") + " " + label}
                    onClick={() =>
                      selection
                        .getSelectionProps(profile.id)
                        .onSelectionChange?.(false)
                    }
                  >
                    <span className="truncate" title={label}>
                      {label}
                    </span>
                    <X className="size-4 text-muted-foreground" />
                  </Button>
                )
              })}
            </section>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}

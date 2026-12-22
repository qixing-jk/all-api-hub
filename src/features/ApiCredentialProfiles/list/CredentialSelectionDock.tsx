import { ChevronUp, X } from "lucide-react"
import { useTranslation } from "react-i18next"

import { SelectionDock } from "~/components/SelectionDock"
import { Button } from "~/components/ui"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/ui/popover"
import {
  BatchExportActions,
  type BatchExportActionsProps,
} from "~/features/CredentialExport/BatchExportActions"

import { groupProfilesByBaseUrl } from "./useApiCredentialEndpointListViewModel"
import type { useCredentialBatchExport } from "./useCredentialBatchExport"

type CredentialSelectionDockProps = Omit<
  BatchExportActionsProps,
  "selectedEntries"
> &
  Pick<
    ReturnType<typeof useCredentialBatchExport>,
    "getDisplayName" | "selection"
  >

/** Keep export actions within reach while browsing the credential library. */
export function CredentialSelectionDock({
  selection,
  getDisplayName,
  ...exportProps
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
  return (
    <SelectionDock
      label={summary}
      closeLabel={clear}
      onClose={selection.clearSelection}
      summary={
        <CredentialSelectionDetails
          groups={groups}
          endpointScope={endpointScope}
          summary={summary}
          clear={clear}
          selection={selection}
          getDisplayName={getDisplayName}
        />
      }
    >
      <BatchExportActions
        {...exportProps}
        selectedEntries={selection.selectedEntries}
      />
    </SelectionDock>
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

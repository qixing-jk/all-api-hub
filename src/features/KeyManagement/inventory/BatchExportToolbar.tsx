import { Info } from "lucide-react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { ManagedSiteIcon } from "~/components/icons/ManagedSiteIcon"
import { Button, Checkbox, IconButton } from "~/components/ui"
import type { ManagedSiteType } from "~/constants/siteType"

interface BatchExportToolbarProps {
  managedSiteType: ManagedSiteType
  managedSiteLabel: string
  visibleCount: number
  selectedVisibleCount: number
  visibleSelectionChecked: boolean | "indeterminate"
  selectedCount: number
  showEligibilityHint?: boolean
  toggleFilteredSelection: () => void
  clearSelection: () => void
  openBatchExportDialog: () => void
  children?: ReactNode
}

/** Selection and managed gateway actions for account keys. */
export function BatchExportToolbar({
  managedSiteType,
  managedSiteLabel,
  visibleCount,
  selectedVisibleCount,
  visibleSelectionChecked,
  selectedCount,
  showEligibilityHint,
  toggleFilteredSelection,
  clearSelection,
  openBatchExportDialog,
  children,
}: BatchExportToolbarProps) {
  const { t } = useTranslation("keyManagement")
  const counts = { selected: selectedVisibleCount, total: visibleCount }
  const clearLabel = t("batchManagedSiteExport.actions.clearSelection")
  return (
    <div className="mb-density-4 flex flex-wrap items-center justify-between gap-density-2 rounded-md border px-3 py-density-3">
      <div className="flex items-center gap-density-1">
        <label className="flex items-center gap-density-2 text-sm">
          <Checkbox
            checked={visibleSelectionChecked}
            onCheckedChange={toggleFilteredSelection}
          />
          {t("batchManagedSiteExport.selection.visible", counts)}
        </label>
        {showEligibilityHint ? (
          <IconButton
            type="button"
            size="sm"
            variant="ghost"
            aria-label={t("batchSelection.helpLabel")}
            tooltip={t("batchSelection.eligibilityHint")}
          >
            <Info
              className="h-4 w-4 text-muted-foreground"
              aria-hidden="true"
            />
          </IconButton>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-density-2">
        <Button
          aria-label={clearLabel}
          size="sm"
          variant="outline"
          type="button"
          disabled={selectedCount === 0}
          onClick={clearSelection}
        >
          {clearLabel}
        </Button>

        {children}
        <Button
          size="sm"
          type="button"
          disabled={selectedCount === 0}
          onClick={openBatchExportDialog}
          leftIcon={
            <span aria-hidden="true">
              <ManagedSiteIcon siteType={managedSiteType} size="sm" />
            </span>
          }
        >
          <span className="inline-flex items-center gap-density-1">
            {t("batchManagedSiteExport.actions.open", {
              site: managedSiteLabel,
              selectedCount,
            })}
          </span>
        </Button>
      </div>
    </div>
  )
}

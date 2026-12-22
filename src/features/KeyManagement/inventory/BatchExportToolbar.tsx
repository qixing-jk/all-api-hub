import { Info, Library } from "lucide-react"
import { useTranslation } from "react-i18next"

import { ManagedSiteIcon } from "~/components/icons/ManagedSiteIcon"
import { SelectionDock, SelectionDockAction } from "~/components/SelectionDock"
import { Checkbox, IconButton } from "~/components/ui"
import type { ManagedSiteType } from "~/constants/siteType"
import { KEY_MANAGEMENT_TEST_IDS } from "~/features/KeyManagement/testIds"

/** Keep the eligible selection scope beside the list even before selecting a key. */
export function VisibleKeySelection({
  visibleCount,
  selectedVisibleCount,
  visibleSelectionChecked,
  toggleFilteredSelection,
  showEligibilityHint,
}: {
  visibleCount: number
  selectedVisibleCount: number
  visibleSelectionChecked: boolean | "indeterminate"
  toggleFilteredSelection: () => void
  showEligibilityHint: boolean
}) {
  const { t } = useTranslation("keyManagement")
  const counts = { selected: selectedVisibleCount, total: visibleCount }
  return (
    <div className="mb-density-4 flex items-center gap-density-1">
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
          <Info className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        </IconButton>
      ) : null}
    </div>
  )
}

/** Selection and managed gateway actions for account keys. */
export function BatchExportToolbar({
  managedSiteType,
  managedSiteLabel,
  selectedCount,
  clearSelection,
  openBatchExportDialog,
  saving,
  onSave,
}: {
  managedSiteType: ManagedSiteType
  managedSiteLabel: string
  selectedCount: number
  clearSelection: () => void
  openBatchExportDialog: () => void
  saving: boolean
  onSave: () => void
}) {
  const { t } = useTranslation("keyManagement")
  return (
    <SelectionDock
      reserveSpace={false}
      label={t("batchManagedSiteExport.preview.selected", {
        count: selectedCount,
      })}
      closeLabel={t("batchManagedSiteExport.actions.clearSelection")}
      onClose={clearSelection}
    >
      <SelectionDockAction
        data-testid={KEY_MANAGEMENT_TEST_IDS.batchSaveToApiProfilesButton}
        loading={saving}
        onClick={onSave}
        aria-label={
          saving
            ? t("common:status.saving")
            : t("batchApiCredentialProfiles.actions.open", { selectedCount })
        }
      >
        <Library className="size-4" />
      </SelectionDockAction>
      <SelectionDockAction
        variant="secondary"
        onClick={openBatchExportDialog}
        aria-label={t("batchManagedSiteExport.actions.open", {
          site: managedSiteLabel,
          selectedCount,
        })}
      >
        <ManagedSiteIcon siteType={managedSiteType} size="sm" />
      </SelectionDockAction>
    </SelectionDock>
  )
}

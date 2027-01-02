import { Info, Library } from "lucide-react"
import { useTranslation } from "react-i18next"

import {
  SELECTION_DOCK_BREAKPOINTS,
  SelectionDock,
  SelectionDockAction,
} from "~/components/SelectionDock"
import { Checkbox, IconButton } from "~/components/ui"
import {
  BatchExportActions,
  type BatchExportActionsProps,
} from "~/features/CredentialExport/BatchExportActions"
import { KEY_MANAGEMENT_TEST_IDS } from "~/features/KeyManagement/testIds"

/** Keep the eligible selection scope beside the list even before selecting a key. */
export function VisibleKeySelection({
  visibleCount,
  selectedVisibleCount,
  visibleSelectionChecked,
  toggleFilteredSelection,
  showEligibilityHint,
  actionLabel,
}: {
  visibleCount: number
  selectedVisibleCount: number
  visibleSelectionChecked: boolean | "indeterminate"
  toggleFilteredSelection: () => void
  showEligibilityHint: boolean
  actionLabel?: string
}) {
  const { t } = useTranslation("keyManagement")
  const counts = { selected: selectedVisibleCount, total: visibleCount }
  return (
    <div className="mb-density-4 flex flex-wrap items-center gap-density-1">
      <div className="flex min-w-0 flex-1 items-center gap-density-1">
        <label className="flex min-w-0 items-center gap-density-2 text-sm">
          <Checkbox
            checked={visibleSelectionChecked}
            onCheckedChange={toggleFilteredSelection}
          />
          {actionLabel ?? t("batchManagedSiteExport.selection.visible", counts)}
        </label>
        {showEligibilityHint ? (
          <IconButton
            type="button"
            size="sm"
            variant="ghost"
            className="self-start"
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
      {selectedVisibleCount > 0 ? (
        <span
          role="status"
          className="ml-auto shrink-0 text-xs whitespace-nowrap text-muted-foreground max-[440px]:basis-full max-[440px]:text-right"
        >
          {t("batchSelection.currentResultsSelected", {
            count: selectedVisibleCount,
          })}
        </span>
      ) : null}
    </div>
  )
}

/** Keep the key-specific save action next to the shared batch exports. */
export function BatchExportToolbar({
  clearSelection,
  saving,
  onSave,
  hint,
  ...exportProps
}: BatchExportActionsProps & {
  clearSelection: () => void
  saving: boolean
  onSave: () => void
  hint?: string
}) {
  const selectedCount = exportProps.selectedEntries.length
  const { t } = useTranslation("keyManagement")
  return (
    <SelectionDock
      reserveSpace={false}
      compactCount={selectedCount}
      compactBelow={SELECTION_DOCK_BREAKPOINTS.Narrow}
      className="min-[380px]:max-[440px]:gap-0.5 min-[380px]:max-[440px]:px-1"
      label={t("batchManagedSiteExport.preview.selected", {
        count: selectedCount,
      })}
      closeLabel={t("batchManagedSiteExport.actions.clearSelection")}
      onClose={clearSelection}
      hint={hint}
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
      <BatchExportActions {...exportProps} />
    </SelectionDock>
  )
}

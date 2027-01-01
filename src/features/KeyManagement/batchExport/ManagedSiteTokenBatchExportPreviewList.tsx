import type { TFunction } from "i18next"
import { RefreshCw } from "lucide-react"
import { useId, useMemo } from "react"

import { Button, Checkbox } from "~/components/ui"
import type { CompactMultiSelectOption } from "~/components/ui/useCompactMultiSelectModel"
import { ManagedSiteTokenBatchExportPreviewRow } from "~/features/KeyManagement/batchExport/ManagedSiteTokenBatchExportPreviewRow"
import type { ManagedSiteModelSource } from "~/types/managedSiteChannelDraft"
import type {
  ManagedSiteTokenBatchExportExecutionItem,
  ManagedSiteTokenBatchExportExecutionResult,
  ManagedSiteTokenBatchExportMatchedChannel,
  ManagedSiteTokenBatchExportPreview,
  ManagedSiteTokenBatchExportPreviewItem,
} from "~/types/managedSiteTokenBatchExport"
import { isExecutableManagedSiteTokenBatchExportPreviewItem as isExecutablePreviewItem } from "~/types/managedSiteTokenBatchExport"

import { isMissingGatewayConfiguration } from "./managedSiteTokenBatchExportPreview"

interface ManagedSiteTokenBatchExportPreviewListProps {
  t: TFunction
  preview: ManagedSiteTokenBatchExportPreview
  selectedIds: Set<string>
  executableSelection: {
    checked: boolean | "indeterminate"
    itemCount: number
    selectedCount: number
  }
  modelOptions: CompactMultiSelectOption[]
  executionResult: ManagedSiteTokenBatchExportExecutionResult | null
  retainedExecutionItems?: ManagedSiteTokenBatchExportExecutionItem[]
  isLoadingPreview: boolean
  isManualPreviewRefresh: boolean
  isRunning: boolean
  verifyingItemId: string | null
  isVerificationDialogOpen: boolean
  onToggleAll: () => void
  onRefreshPreview: () => void
  onToggleItem: (item: ManagedSiteTokenBatchExportPreviewItem) => void
  onItemModelsChange: (
    item: ManagedSiteTokenBatchExportPreviewItem,
    models: string[],
  ) => void
  onItemModelSourceChange: (
    item: ManagedSiteTokenBatchExportPreviewItem,
    source: ManagedSiteModelSource,
  ) => void
  onVerifyAndRefresh: (
    item: ManagedSiteTokenBatchExportPreviewItem,
    candidate: ManagedSiteTokenBatchExportMatchedChannel,
  ) => void
}

/**
 * Renders preview selection controls and the list of batch export rows.
 */
export function ManagedSiteTokenBatchExportPreviewList({
  t,
  preview,
  selectedIds,
  executableSelection,
  modelOptions,
  executionResult,
  retainedExecutionItems = [],
  isLoadingPreview,
  isManualPreviewRefresh,
  isRunning,
  verifyingItemId,
  isVerificationDialogOpen,
  onToggleAll,
  onRefreshPreview,
  onToggleItem,
  onItemModelsChange,
  onItemModelSourceChange,
  onVerifyAndRefresh,
}: ManagedSiteTokenBatchExportPreviewListProps) {
  const hasExecutionResult = Boolean(executionResult)
  const isVerificationPending =
    isVerificationDialogOpen || Boolean(verifyingItemId)
  const selectAllId = useId()
  const executionItemById = useMemo(
    () =>
      new Map(
        executionResult?.items.map((resultItem) => [
          resultItem.id,
          resultItem,
        ]) ?? [],
      ),
    [executionResult],
  )
  const retainedExecutionItemById = useMemo(
    () => new Map(retainedExecutionItems.map((item) => [item.id, item])),
    [retainedExecutionItems],
  )

  const refreshButton = (
    <Button
      type="button"
      size="sm"
      variant="outline"
      leftIcon={<RefreshCw className="h-4 w-4" />}
      loading={isManualPreviewRefresh}
      disabled={isLoadingPreview || isRunning || isVerificationPending}
      onClick={onRefreshPreview}
    >
      {isManualPreviewRefresh
        ? t("keyManagement:batchManagedSiteExport.preview.loading")
        : t("keyManagement:batchManagedSiteExport.actions.refreshPreview")}
    </Button>
  )
  if (
    preview.items.length &&
    preview.items.every(isMissingGatewayConfiguration)
  ) {
    return (
      <>
        <ul className="divide-y text-sm">
          {preview.items.map((item) => (
            <li
              key={item.id}
              className="flex flex-wrap items-baseline justify-between gap-x-2 py-2 wrap-anywhere"
            >
              <span className="font-medium">{item.accountName}</span>
              <span className="text-xs text-muted-foreground">
                {item.runtimeKeyName}
              </span>
            </li>
          ))}
        </ul>
        {refreshButton}
      </>
    )
  }
  const selectAllLabel = t(
    "keyManagement:batchManagedSiteExport.actions.selectAll",
    {
      selected: executableSelection.selectedCount,
      total: executableSelection.itemCount,
    },
  )
  return (
    <>
      {!executionResult ? (
        <div className="flex flex-wrap items-center justify-between gap-density-2 rounded-md border px-3 py-density-3">
          <div className="flex items-center gap-density-2 text-sm">
            <Checkbox
              id={selectAllId}
              checked={executableSelection.checked}
              disabled={isRunning || executableSelection.itemCount === 0}
              aria-label={selectAllLabel}
              onCheckedChange={onToggleAll}
            />
            <label htmlFor={selectAllId}>{selectAllLabel}</label>
          </div>
          {refreshButton}
        </div>
      ) : null}

      <div className="space-y-density-3 sm:max-h-[60vh] sm:overflow-y-auto sm:rounded-md sm:border sm:px-3 sm:py-density-3 md:max-h-[min(70vh,48rem)]">
        {preview.items.map((item) => {
          const retainedResult = retainedExecutionItemById.get(item.id)
          const result = executionItemById.get(item.id) ?? retainedResult
          return (
            <ManagedSiteTokenBatchExportPreviewRow
              key={item.id}
              t={t}
              item={item}
              siteType={preview.siteType}
              result={result}
              isNotSelected={Boolean(
                executionResult &&
                !result &&
                isExecutablePreviewItem(item) &&
                !selectedIds.has(item.id),
              )}
              modelOptions={modelOptions}
              isSelected={selectedIds.has(item.id)}
              hasExecutionResult={hasExecutionResult || Boolean(retainedResult)}
              isLoadingPreview={isLoadingPreview}
              isRunning={isRunning}
              verifyingItemId={verifyingItemId}
              isVerificationDialogOpen={isVerificationDialogOpen}
              onToggleItem={onToggleItem}
              onItemModelsChange={onItemModelsChange}
              onItemModelSourceChange={onItemModelSourceChange}
              onVerifyAndRefresh={onVerifyAndRefresh}
            />
          )
        })}
      </div>
    </>
  )
}

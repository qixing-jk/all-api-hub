import type { TFunction } from "i18next"
import { RefreshCw } from "lucide-react"
import { useCallback, useId, useMemo, useRef } from "react"
import { Virtuoso } from "react-virtuoso"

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

const PREVIEW_VIRTUALIZATION_THRESHOLD = 20
const PREVIEW_ESTIMATED_ROW_HEIGHT = 220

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
  const focusedRowId = useRef<string | null>(null)
  const focusedControlIndex = useRef<number | null>(null)
  const scrollerElement = useRef<HTMLElement | null>(null)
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
  const renderPreviewRow = (item: ManagedSiteTokenBatchExportPreviewItem) => {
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
  }

  const handleScrollerRef = useCallback(
    (element: HTMLElement | Window | null) => {
      scrollerElement.current = element instanceof HTMLElement ? element : null
      if (scrollerElement.current) {
        scrollerElement.current.tabIndex = -1
      }
    },
    [],
  )
  const handleRangeChanged = useCallback(
    (range: { startIndex: number; endIndex: number }) => {
      const itemId = focusedRowId.current
      if (!itemId) return
      const itemIndex = preview.items.findIndex((item) => item.id === itemId)
      if (itemIndex < 0) return
      if (itemIndex < range.startIndex || itemIndex > range.endIndex) {
        const active = document.activeElement
        const activeRow =
          active instanceof HTMLElement
            ? active.closest<HTMLElement>("[data-preview-item-id]")
            : null
        if (
          activeRow?.dataset.previewItemId === itemId ||
          active === document.body
        ) {
          scrollerElement.current?.focus()
        }
        return
      }
      if (document.activeElement !== scrollerElement.current) return
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (focusedRowId.current !== itemId) return
          if (document.activeElement !== scrollerElement.current) return
          const row = document.querySelector<HTMLElement>(
            `[data-preview-item-id="${CSS.escape(itemId)}"]`,
          )
          const controls = row?.querySelectorAll<HTMLElement>(
            'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])',
          )
          const controlIndex = focusedControlIndex.current
          if (controlIndex !== null) controls?.item(controlIndex)?.focus()
        })
      })
    },
    [preview.items],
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

      <div
        className={
          preview.items.length > PREVIEW_VIRTUALIZATION_THRESHOLD
            ? "h-[min(70vh,48rem)] sm:rounded-md sm:border sm:px-3 sm:py-density-3"
            : "space-y-density-3 sm:max-h-[60vh] sm:overflow-y-auto sm:rounded-md sm:border sm:px-3 sm:py-density-3 md:max-h-[min(70vh,48rem)]"
        }
      >
        {preview.items.length > PREVIEW_VIRTUALIZATION_THRESHOLD ? (
          <div
            onFocusCapture={(event) => {
              const target = event.target
              if (!(target instanceof HTMLElement)) return
              const row = target.closest<HTMLElement>("[data-preview-item-id]")
              if (!row) return
              focusedRowId.current = row.dataset.previewItemId ?? null
              const controls = row.querySelectorAll<HTMLElement>(
                'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])',
              )
              focusedControlIndex.current = Array.from(controls).indexOf(target)
            }}
            className="h-full"
          >
            <Virtuoso
              data={preview.items}
              computeItemKey={(_, item) => item.id}
              defaultItemHeight={PREVIEW_ESTIMATED_ROW_HEIGHT}
              increaseViewportBy={480}
              style={{ height: "100%" }}
              scrollerRef={handleScrollerRef}
              rangeChanged={handleRangeChanged}
              itemContent={(_, item) => (
                <div className="pb-density-3" data-preview-item-id={item.id}>
                  {renderPreviewRow(item)}
                </div>
              )}
            />
          </div>
        ) : (
          preview.items.map((item) => renderPreviewRow(item))
        )}
      </div>
    </>
  )
}

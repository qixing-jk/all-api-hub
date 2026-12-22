import type { TFunction } from "i18next"

import { ManagedSiteIcon } from "~/components/icons/ManagedSiteIcon"
import { ActionGroup, Button } from "~/components/ui"
import type { ManagedSiteType } from "~/constants/siteType"
import { KEY_MANAGEMENT_TEST_IDS } from "~/features/KeyManagement/testIds"
import { MANAGED_SITE_TOKEN_BATCH_IMPORT_MODES as IMPORT_MODES } from "~/types/managedSiteTokenBatchExport"
import type {
  ManagedSiteTokenBatchExportExecutionResult,
  ManagedSiteTokenBatchImportMode,
} from "~/types/managedSiteTokenBatchExport"

import type { getBatchPreviewSummary } from "./managedSiteTokenBatchExportPreview"

interface ManagedSiteTokenBatchExportFooterProps {
  t: TFunction
  siteType?: ManagedSiteType
  selectedItemCount: number
  preview: ReturnType<typeof getBatchPreviewSummary>
  previewError: string | null
  executionResult: ManagedSiteTokenBatchExportExecutionResult | null
  isLoadingPreview: boolean
  isRunning: boolean
  selectedExecutableCount: number
  hasInvalidImportGroups?: boolean
  importMode?: ManagedSiteTokenBatchImportMode
  canRetry: boolean
  onClose: () => void
  onStart: () => void
  onRetry: () => void
  onViewChannels: () => void
}

/**
 * Renders the batch export dialog footer summary and primary actions.
 */
export function ManagedSiteTokenBatchExportFooter({
  t,
  siteType,
  selectedItemCount,
  preview,
  previewError,
  executionResult,
  isLoadingPreview,
  isRunning,
  selectedExecutableCount,
  hasInvalidImportGroups = false,
  importMode = IMPORT_MODES.INDEPENDENT,
  canRetry,
  onClose,
  onStart,
  onRetry,
  onViewChannels,
}: ManagedSiteTokenBatchExportFooterProps) {
  const targetSiteType = preview?.siteType ?? siteType
  if (executionResult) {
    return (
      <div className="flex flex-col gap-x-3 gap-y-density-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1 text-sm break-words text-muted-foreground">
          {t(
            importMode !== IMPORT_MODES.INDEPENDENT
              ? "keyManagement:batchManagedSiteExport.importMode.resultSummary"
              : "keyManagement:batchManagedSiteExport.results.summary",
            {
              created: executionResult.createdCount,
              failed: executionResult.failedCount,
              skipped: executionResult.skippedCount,
              total: executionResult.items.length,
              uncertain: executionResult.uncertainCount,
            },
          )}
        </div>
        <ActionGroup className="min-w-0 max-sm:[&>button]:grow">
          {canRetry ? (
            <Button
              type="button"
              variant="outline"
              className="h-auto min-h-(--density-control) whitespace-normal"
              onClick={onRetry}
              data-testid={
                KEY_MANAGEMENT_TEST_IDS.managedSiteBatchExportRetryButton
              }
            >
              {executionResult.items.some((item) => item.skipped)
                ? t("common:actions.retry")
                : t("keyManagement:batchManagedSiteExport.actions.retry")}
            </Button>
          ) : null}
          {executionResult.createdCount > 0 ? (
            <Button
              type="button"
              variant="outline"
              className="h-auto min-h-(--density-control) whitespace-normal"
              onClick={onViewChannels}
            >
              {t("keyManagement:batchManagedSiteExport.actions.viewChannels")}
            </Button>
          ) : null}
          <Button
            type="button"
            className="h-auto min-h-(--density-control) whitespace-normal"
            onClick={onClose}
            data-testid={
              KEY_MANAGEMENT_TEST_IDS.managedSiteBatchExportCloseButton
            }
          >
            {t("common:actions.close")}
          </Button>
        </ActionGroup>
      </div>
    )
  }

  return (
    <div className="flex flex-col items-stretch justify-between gap-x-3 gap-y-density-3 sm:flex-row sm:items-center">
      <div className="min-w-0 text-sm break-words text-muted-foreground">
        {isRunning ? (
          <span role="status">
            {t("keyManagement:batchManagedSiteExport.actions.running")}{" "}
            {t("keyManagement:batchManagedSiteExport.preview.selected", {
              count: selectedExecutableCount,
            })}
          </span>
        ) : preview ? (
          t("keyManagement:batchManagedSiteExport.preview.summary", {
            ready: preview.readyCount,
            warning: preview.warningCount,
            skipped: preview.skippedCount,
            blocked: preview.blockedCount,
            total: preview.totalCount,
          })
        ) : (
          t("keyManagement:batchManagedSiteExport.preview.selected", {
            count: selectedItemCount,
          })
        )}
      </div>
      <ActionGroup>
        <Button
          type="button"
          className="hidden sm:inline-flex"
          variant="outline"
          onClick={onClose}
          disabled={isRunning}
          data-testid={
            KEY_MANAGEMENT_TEST_IDS.managedSiteBatchExportCancelButton
          }
        >
          {t("common:actions.cancel")}
        </Button>
        <Button
          type="button"
          className="w-full sm:w-auto"
          leftIcon={
            targetSiteType ? (
              <span aria-hidden="true">
                <ManagedSiteIcon siteType={targetSiteType} size="sm" />
              </span>
            ) : undefined
          }
          loading={isRunning}
          disabled={
            hasInvalidImportGroups ||
            isLoadingPreview ||
            !preview ||
            selectedExecutableCount === 0 ||
            Boolean(previewError)
          }
          onClick={onStart}
          data-testid={
            KEY_MANAGEMENT_TEST_IDS.managedSiteBatchExportStartButton
          }
        >
          {isRunning
            ? t("keyManagement:batchManagedSiteExport.actions.running")
            : t("keyManagement:batchManagedSiteExport.actions.start")}
        </Button>
      </ActionGroup>
    </div>
  )
}

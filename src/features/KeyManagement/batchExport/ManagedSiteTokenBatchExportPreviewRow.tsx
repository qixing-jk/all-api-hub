import type { TFunction } from "i18next"
import { RefreshCw } from "lucide-react"
import { useId } from "react"

import {
  Badge,
  Button,
  Checkbox,
  CompactMultiSelect,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui"
import type { CompactMultiSelectOption } from "~/components/ui/useCompactMultiSelectModel"
import type { ManagedSiteType } from "~/constants/siteType"
import {
  formatBatchExportModels,
  formatBatchExportValues,
  getBatchExportBlockedDetailText,
  getBatchExportBlockedReasonText,
  getBatchExportExecutionErrorText,
  getBatchExportStatusBadge,
  getBatchExportWarningText,
  magpieModelSourceLabelKeys,
} from "~/features/KeyManagement/batchExport/batchExportDialogText"
import {
  canEditItemModels,
  getPreviewItemVerificationCandidate,
} from "~/features/KeyManagement/batchExport/managedSiteTokenBatchExportPreview"
import {
  getManagedSiteBatchExportRowSelectTestId,
  KEY_MANAGEMENT_TEST_IDS,
} from "~/features/KeyManagement/testIds"
import { ManagedSiteChannelAssessmentSignalsRow } from "~/features/ManagedSiteWidgets/ManagedSiteChannelAssessmentSignals"
import {
  isAutomaticModelSource,
  MANAGED_SITE_MODEL_SOURCES,
  type ManagedSiteModelSource,
} from "~/types/managedSiteChannelDraft"
import type {
  ManagedSiteTokenBatchExportExecutionItem,
  ManagedSiteTokenBatchExportMatchedChannel,
  ManagedSiteTokenBatchExportPreviewItem,
} from "~/types/managedSiteTokenBatchExport"
import {
  isExecutableManagedSiteTokenBatchExportPreviewItem as isExecutablePreviewItem,
  MANAGED_SITE_TOKEN_BATCH_EXPORT_EXECUTION_RESULTS,
} from "~/types/managedSiteTokenBatchExport"

interface ManagedSiteTokenBatchExportPreviewRowProps {
  t: TFunction
  item: ManagedSiteTokenBatchExportPreviewItem
  siteType: ManagedSiteType
  result?: ManagedSiteTokenBatchExportExecutionItem
  isNotSelected: boolean
  modelOptions: CompactMultiSelectOption[]
  isSelected: boolean
  hasExecutionResult: boolean
  isLoadingPreview: boolean
  isRunning: boolean
  verifyingItemId: string | null
  isVerificationDialogOpen: boolean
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

const getExecutionResultVariant = (
  result: ManagedSiteTokenBatchExportExecutionItem,
) =>
  result.result === MANAGED_SITE_TOKEN_BATCH_EXPORT_EXECUTION_RESULTS.UNCERTAIN
    ? "warning"
    : result.success
      ? "success"
      : result.skipped
        ? "secondary"
        : "danger"

const getExecutionResultLabel = (
  t: TFunction,
  result: ManagedSiteTokenBatchExportExecutionItem,
) =>
  result.result === MANAGED_SITE_TOKEN_BATCH_EXPORT_EXECUTION_RESULTS.UNCERTAIN
    ? t("keyManagement:batchManagedSiteExport.results.status.uncertain")
    : result.success
      ? t("keyManagement:batchManagedSiteExport.results.status.success")
      : result.skipped
        ? t("keyManagement:batchManagedSiteExport.results.status.skipped")
        : t("keyManagement:batchManagedSiteExport.results.status.failed")

/**
 * Renders a single managed-site token batch export preview row.
 */
export function ManagedSiteTokenBatchExportPreviewRow({
  t,
  item,
  siteType,
  result,
  isNotSelected,
  modelOptions,
  isSelected,
  hasExecutionResult,
  isLoadingPreview,
  isRunning,
  verifyingItemId,
  isVerificationDialogOpen,
  onToggleItem,
  onItemModelsChange,
  onItemModelSourceChange,
  onVerifyAndRefresh,
}: ManagedSiteTokenBatchExportPreviewRowProps) {
  const badge = getBatchExportStatusBadge(t, item)
  const checkboxId = useId()
  const verificationCandidate = getPreviewItemVerificationCandidate(
    item,
    siteType,
  )
  const isCurrentItemVerifying = verifyingItemId === item.id
  const runtimeKeyName =
    item.runtimeKeyName ||
    t("keyManagement:batchManagedSiteExport.fallbackLabels.createdKey")
  const blockingDetail = getBatchExportBlockedDetailText(
    t,
    item.blockingDetailCode,
  )

  const verificationButton = verificationCandidate ? (
    <Button
      type="button"
      size="sm"
      variant="outline"
      loading={isCurrentItemVerifying}
      leftIcon={<RefreshCw className="h-4 w-4" />}
      disabled={
        isLoadingPreview ||
        isRunning ||
        hasExecutionResult ||
        isVerificationDialogOpen ||
        Boolean(verifyingItemId)
      }
      onClick={() => onVerifyAndRefresh(item, verificationCandidate)}
      data-testid={KEY_MANAGEMENT_TEST_IDS.managedSiteBatchExportVerifyButton}
    >
      {isCurrentItemVerifying
        ? t("keyManagement:batchManagedSiteExport.actions.verifying")
        : t("keyManagement:batchManagedSiteExport.actions.verifyAndRefresh")}
    </Button>
  ) : null

  return (
    <div className="space-y-density-2 rounded-md border px-3 py-density-3">
      <div className="flex items-start justify-between gap-density-3">
        <div className="flex min-w-0 items-start gap-density-2">
          <Checkbox
            id={checkboxId}
            className="mt-0.5"
            checked={!hasExecutionResult && isSelected}
            aria-label={`${item.accountName} / ${runtimeKeyName}`}
            disabled={
              !isExecutablePreviewItem(item) || hasExecutionResult || isRunning
            }
            onCheckedChange={() => onToggleItem(item)}
            data-testid={getManagedSiteBatchExportRowSelectTestId(item.id)}
          />
          <label htmlFor={checkboxId} className="min-w-0">
            <span className="block text-sm font-medium wrap-anywhere">
              {item.accountName} / {runtimeKeyName}
            </span>
            <span className="block text-xs wrap-anywhere text-muted-foreground">
              {item.draft?.name ?? "-"}
            </span>
          </label>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-density-2">
          {result ? (
            <Badge variant={getExecutionResultVariant(result)} size="sm">
              {getExecutionResultLabel(t, result)}
            </Badge>
          ) : isRunning && isSelected ? (
            <Badge variant="secondary" size="sm">
              {t("keyManagement:batchManagedSiteExport.actions.running")}
            </Badge>
          ) : isNotSelected ? (
            <Badge variant="secondary" size="sm">
              {t(
                "keyManagement:batchManagedSiteExport.results.status.notSelected",
              )}
            </Badge>
          ) : (
            <Badge variant={badge.variant} size="sm">
              {badge.label}
            </Badge>
          )}
          {verificationButton}
        </div>
      </div>

      <div className="grid gap-density-2 text-xs md:grid-cols-2">
        <div>
          <span className="text-muted-foreground">
            {t("keyManagement:batchManagedSiteExport.fields.baseUrl")}
          </span>
          <span className="ml-2 break-all">{item.draft?.base_url || "-"}</span>
        </div>
        <div>
          <span className="text-muted-foreground">
            {t("keyManagement:batchManagedSiteExport.fields.groups")}
          </span>
          <span className="ml-2">
            {formatBatchExportValues(item.draft?.groups)}
          </span>
        </div>
        <div className="md:col-span-2">
          <span className="text-muted-foreground">
            {siteType === "magpie"
              ? t("managedSiteChannels:editor.fields.magpieModelSource.label")
              : t("keyManagement:batchManagedSiteExport.fields.models")}
          </span>
          {item.draft && !hasExecutionResult && canEditItemModels(item) ? (
            <div className="mt-density-1 flex flex-col gap-density-2">
              {siteType === "magpie" ? (
                <Select
                  value={
                    item.draft.modelSource ??
                    MANAGED_SITE_MODEL_SOURCES.EXPLICIT
                  }
                  onValueChange={(source) =>
                    onItemModelSourceChange(
                      item,
                      source as ManagedSiteModelSource,
                    )
                  }
                  disabled={isRunning}
                >
                  <SelectTrigger
                    aria-label={t(
                      "keyManagement:batchManagedSiteExport.fields.modelSource",
                      { name: `${item.accountName} / ${runtimeKeyName}` },
                    )}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.values(MANAGED_SITE_MODEL_SOURCES).map((source) => (
                      <SelectItem key={source} value={source}>
                        {t(magpieModelSourceLabelKeys[source])}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : null}
              {isAutomaticModelSource(item.draft.modelSource) ? null : (
                <CompactMultiSelect
                  options={modelOptions}
                  selected={item.draft.models}
                  onChange={(models) => onItemModelsChange(item, models)}
                  size="default"
                  placeholder={t("channelDialog:fields.models.placeholder")}
                  aria-label={t(
                    "keyManagement:batchManagedSiteExport.fields.editModelsLabel",
                    {
                      name: `${item.accountName} / ${runtimeKeyName}`,
                    },
                  )}
                  allowCustom
                  disabled={isRunning}
                />
              )}
            </div>
          ) : (
            <span className="ml-2 break-words">
              {formatBatchExportModels(t, item.draft)}
            </span>
          )}
        </div>
      </div>

      {item.matchedChannel ? (
        <div className="rounded-md bg-surface-subtle px-2 py-density-2 text-xs text-muted-foreground dark:bg-secondary">
          {t("keyManagement:batchManagedSiteExport.messages.duplicate", {
            channel: item.matchedChannel.name,
          })}
        </div>
      ) : null}

      {item.duplicateOfItemId ? (
        <div className="rounded-md bg-surface-subtle px-2 py-density-2 text-xs text-muted-foreground dark:bg-secondary">
          {t("keyManagement:batchManagedSiteExport.messages.batchDuplicate", {
            item: item.duplicateOfItemName,
          })}
        </div>
      ) : null}

      {!result?.success && item.warningCodes.length > 0 ? (
        <div className="space-y-density-2 rounded-md border border-warning-border bg-warning-soft px-2 py-density-2 text-xs text-warning-soft-foreground">
          <ul className="list-disc space-y-density-1 pl-4 leading-5">
            {item.warningCodes.map((code) => (
              <li key={code}>{getBatchExportWarningText(t, code)}</li>
            ))}
          </ul>
          {item.assessment ? (
            <ManagedSiteChannelAssessmentSignalsRow
              assessment={item.assessment}
              managedSiteType={siteType}
            />
          ) : null}
        </div>
      ) : null}

      {item.blockingReasonCode ? (
        <div className="rounded-md bg-destructive-soft px-2 py-density-2 text-xs text-destructive-soft-foreground">
          {getBatchExportBlockedReasonText(t, item.blockingReasonCode) ??
            t(
              "keyManagement:batchManagedSiteExport.blockedReasons.inputPreparationFailed",
            )}
          {item.blockingMessage ? `: ${item.blockingMessage}` : ""}
          {blockingDetail ? `: ${blockingDetail}` : ""}
        </div>
      ) : null}

      {result?.error ? (
        <div className="rounded-md bg-destructive-soft px-2 py-density-2 text-xs text-destructive-soft-foreground">
          {getBatchExportExecutionErrorText(t, result.error)}
        </div>
      ) : null}
    </div>
  )
}

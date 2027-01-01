import { useTranslation } from "react-i18next"

import { ManagedSiteIcon } from "~/components/icons/ManagedSiteIcon"
import {
  Button,
  ConfirmDialog,
  InlineMessage,
  Input,
  Modal,
  NoticeActionButton,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui"
import { BASIC_SETTINGS_TAB_IDS } from "~/constants/basicSettingsTabs"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { SETTINGS_ANCHORS } from "~/constants/settingsAnchors"
import { ManagedSiteTokenBatchExportFooter } from "~/features/KeyManagement/batchExport/ManagedSiteTokenBatchExportFooter"
import { ManagedSiteTokenBatchExportPreviewList } from "~/features/KeyManagement/batchExport/ManagedSiteTokenBatchExportPreviewList"
import { ManagedSiteTokenBatchExportStatusPanels } from "~/features/KeyManagement/batchExport/ManagedSiteTokenBatchExportStatusPanels"
import {
  useManagedSiteTokenBatchExportDialog,
  type ManagedSiteTokenBatchExportDialogProps,
} from "~/features/KeyManagement/batchExport/useManagedSiteTokenBatchExportDialog"
import { KEY_MANAGEMENT_TEST_IDS } from "~/features/KeyManagement/testIds"
import { NewApiManagedVerificationDialog } from "~/features/ManagedSiteVerification/NewApiManagedVerificationDialog"
import ManagedSiteTypeSwitcher from "~/features/ManagedSiteWidgets/ManagedSiteTypeSwitcher"
import toast from "~/lib/notify"
import { getManagedResourceRefKey } from "~/services/managedSites/managedResourceIdentity"
import { getManagedSiteLabel } from "~/services/managedSites/utils/managedSite"
import {
  MANAGED_SITE_TOKEN_BATCH_IMPORT_MODES as IMPORT_MODES,
  MANAGED_SITE_TOKEN_BATCH_IMPORT_SOURCES,
  MANAGED_SITE_TOKEN_BATCH_IMPORT_VERIFICATIONS,
} from "~/types/managedSiteTokenBatchExport"
import {
  openManagedSiteChannelsPage,
  openSettingsTabInNewTab,
} from "~/utils/navigation"
import { pushWithinOptionsPage } from "~/utils/navigation/optionsPage"

import { formatBatchExportModels } from "./batchExportDialogText"
import {
  getBatchPreviewSummary,
  isMissingGatewayConfiguration,
} from "./managedSiteTokenBatchExportPreview"

const NEW_IMPORT_TARGET = "new"

/**
 * Preview and execute selected keys as managed-site channels.
 */
export function ManagedSiteTokenBatchExportDialog({
  isOpen,
  isPopup,
  onClose,
  items,
  staleRuntimeKeyIds,
  intent,
  onCompleted,
}: ManagedSiteTokenBatchExportDialogProps) {
  const { t } = useTranslation([
    "keyManagement",
    "managedSiteChannels",
    "settings",
    "common",
    "channelDialog",
  ])
  const dialog = useManagedSiteTokenBatchExportDialog({
    isOpen,
    isPopup,
    onClose,
    items,
    staleRuntimeKeyIds,
    intent,
    onCompleted,
    t,
  })
  const { preview, retryItemIds } = dialog
  const summary = getBatchPreviewSummary(preview, retryItemIds)
  const targetTitle = t("keyManagement:batchManagedSiteExport.target.title", {
    site: getManagedSiteLabel(t, preview?.siteType ?? dialog.managedSiteType),
  })
  const missingConfig = preview?.items.some(isMissingGatewayConfiguration)
  const openConfiguration = async () => {
    try {
      await openSettingsTabInNewTab(BASIC_SETTINGS_TAB_IDS.ManagedSite, {
        anchor: SETTINGS_ANCHORS.MANAGED_SITE_SELECTOR,
      })
    } catch {
      toast.error(
        t(
          "keyManagement:repairMissingKeys.managedSiteImport.configurationOpenFailed",
        ),
      )
    }
  }
  const verificationState = dialog.verification.dialogState
  const isVerificationDialogVisible = isOpen && verificationState.isOpen
  const handleViewChannels = () => {
    dialog.actions.close()
    if (isPopup) {
      void openManagedSiteChannelsPage()
      return
    }
    pushWithinOptionsPage(`#${MENU_ITEM_IDS.MANAGED_SITE_CHANNELS}`)
  }
  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={dialog.actions.close}
        closeOnBackdropClick={!dialog.isRunning}
        closeOnEsc={!dialog.isRunning}
        showCloseButton={!dialog.isRunning}
        size="lg"
        header={
          <div className="space-y-density-1">
            <div className="pr-8 text-base font-semibold">
              {t("keyManagement:batchManagedSiteExport.title")}
            </div>
            {!dialog.isRunning && !dialog.executionResult && (
              <div className="text-sm text-muted-foreground">
                {summary
                  ? t("keyManagement:batchManagedSiteExport.description", {
                      site: getManagedSiteLabel(t, summary.siteType),
                      selectedCount: summary.totalCount,
                    })
                  : t(
                      "keyManagement:batchManagedSiteExport.loadingDescription",
                      {
                        selectedCount: items.length,
                      },
                    )}
              </div>
            )}
            <div className="hidden text-sm text-muted-foreground sm:block">
              {t("keyManagement:batchManagedSiteExport.gatewayDescription")}
            </div>
          </div>
        }
        footer={
          <ManagedSiteTokenBatchExportFooter
            t={t}
            siteType={dialog.managedSiteType}
            selectedItemCount={items.length}
            preview={summary}
            previewError={dialog.previewError}
            executionResult={dialog.executionResult}
            isLoadingPreview={dialog.isLoadingPreview}
            isRunning={dialog.isRunning}
            selectedExecutableCount={dialog.executableSelection.selectedCount}
            hasInvalidImportGroups={dialog.hasInvalidImportGroups}
            importMode={dialog.importMode}
            canRetry={dialog.canRetry}
            onClose={dialog.actions.close}
            onStart={dialog.actions.start}
            onRetry={dialog.actions.retry}
            onViewChannels={handleViewChannels}
          />
        }
      >
        <div className="space-y-density-4">
          {preview ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm sm:rounded-md sm:border sm:px-3 sm:py-density-3">
              <div
                className={
                  preview.targetSummary
                    ? "min-w-0 max-sm:order-1"
                    : "hidden sm:block"
                }
              >
                <div className="hidden font-medium sm:block">{targetTitle}</div>
                {preview.targetSummary && (
                  <div className="text-xs break-all text-muted-foreground">
                    {preview.targetSummary.baseUrl}
                  </div>
                )}
              </div>
              <ManagedSiteTypeSwitcher
                ariaLabel={t(
                  "keyManagement:batchManagedSiteExport.target.change",
                )}
                size="sm"
                wrapperClassName="w-full sm:w-auto"
                triggerClassName="w-full sm:w-auto sm:min-w-[172px]"
                triggerTestId={
                  KEY_MANAGEMENT_TEST_IDS.managedSiteBatchExportTargetSwitcher
                }
                disabled={
                  dialog.isLoadingPreview ||
                  dialog.isRunning ||
                  Boolean(staleRuntimeKeyIds?.size)
                }
              />
            </div>
          ) : null}

          {missingConfig && (
            <InlineMessage role="status" size="sm" tone="warning">
              <span>
                {t(
                  "keyManagement:batchManagedSiteExport.blockedReasons.configMissing",
                )}{" "}
                <NoticeActionButton onClick={() => void openConfiguration()}>
                  {t(
                    "keyManagement:managedSiteSetupRecovery.configureManagedSite",
                  )}
                </NoticeActionButton>
              </span>
            </InlineMessage>
          )}

          {preview &&
          (dialog.canGroup ||
            dialog.importMode !== IMPORT_MODES.INDEPENDENT) ? (
            <div className="space-y-density-2 rounded-md border p-3 text-sm">
              <p className="font-medium">
                {t("keyManagement:batchManagedSiteExport.importMode.label")}
              </p>
              <Select
                value={dialog.importMode}
                onValueChange={(value) => {
                  void dialog.actions.changeImportMode(value)
                }}
                disabled={
                  dialog.isLoadingPreview ||
                  dialog.isRunning ||
                  Boolean(dialog.executionResult)
                }
              >
                <SelectTrigger
                  aria-label={t(
                    "keyManagement:batchManagedSiteExport.importMode.label",
                  )}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={IMPORT_MODES.INDEPENDENT}>
                    {t(
                      "keyManagement:batchManagedSiteExport.importMode.independent",
                    )}
                  </SelectItem>
                  <SelectItem
                    value={IMPORT_MODES.GROUPED}
                    disabled={!dialog.canGroup}
                  >
                    {t(
                      "keyManagement:batchManagedSiteExport.importMode.grouped",
                    )}
                  </SelectItem>
                  {dialog.canReuse ? (
                    <SelectItem value={IMPORT_MODES.REUSE}>
                      {t(
                        "keyManagement:batchManagedSiteExport.importMode.reuse",
                      )}
                    </SelectItem>
                  ) : null}
                </SelectContent>
              </Select>
              {dialog.importMode === IMPORT_MODES.REUSE ? (
                <p className="text-muted-foreground">
                  {t(
                    "keyManagement:batchManagedSiteExport.importMode.reuseHelp",
                  )}
                </p>
              ) : null}
              {dialog.importMode !== IMPORT_MODES.INDEPENDENT ? (
                <>
                  <p className="text-muted-foreground">
                    {t(
                      "keyManagement:batchManagedSiteExport.importMode.scheduling",
                    )}
                  </p>
                  <p>
                    {dialog.importMode === IMPORT_MODES.REUSE
                      ? t(
                          "keyManagement:batchManagedSiteExport.importMode.reuseSummary",
                          {
                            keyCount: dialog.executableSelection.selectedCount,
                            createCount: dialog.importGroups.filter(
                              (group) =>
                                !group.target && !group.requiresTargetSelection,
                            ).length,
                            appendCount: dialog.importGroups.filter(
                              (group) => group.target,
                            ).length,
                          },
                        )
                      : t(
                          "keyManagement:batchManagedSiteExport.importMode.summary",
                          {
                            keyCount: dialog.executableSelection.selectedCount,
                            resourceCount: dialog.importGroups.length,
                          },
                        )}
                  </p>
                  {dialog.importGroups.map((group) => (
                    <details
                      key={group.id}
                      open
                      data-testid="managed-site-import-group"
                      className="rounded-md border p-2"
                    >
                      <summary className="cursor-pointer font-medium">
                        {group.target?.name ?? group.draft.name} ·{" "}
                        {t(
                          "keyManagement:batchManagedSiteExport.importMode.keyCount",
                          { count: group.draft.credentials?.length ?? 1 },
                        )}
                      </summary>
                      <div className="mt-2 space-y-1 text-muted-foreground">
                        <p className="break-all">{group.draft.base_url}</p>
                        {dialog.importMode === IMPORT_MODES.REUSE &&
                        group.existingTargets.length ? (
                          <Select
                            value={
                              group.target
                                ? getManagedResourceRefKey(group.target.ref)
                                : group.requiresTargetSelection
                                  ? ""
                                  : NEW_IMPORT_TARGET
                            }
                            onValueChange={(value) =>
                              dialog.actions.changeImportGroupTarget(
                                group.id,
                                group.existingTargets.find(
                                  (target) =>
                                    getManagedResourceRefKey(target.ref) ===
                                    value,
                                )?.ref ?? null,
                              )
                            }
                            disabled={
                              dialog.isRunning ||
                              Boolean(dialog.executionResult)
                            }
                          >
                            <SelectTrigger
                              aria-label={t(
                                "keyManagement:batchManagedSiteExport.importMode.target",
                              )}
                            >
                              <SelectValue
                                placeholder={t(
                                  "keyManagement:batchManagedSiteExport.importMode.chooseTarget",
                                )}
                              />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value={NEW_IMPORT_TARGET}>
                                {t(
                                  "keyManagement:batchManagedSiteExport.importMode.createNew",
                                )}
                              </SelectItem>
                              {group.existingTargets.map((target) => (
                                <SelectItem
                                  key={getManagedResourceRefKey(target.ref)}
                                  value={getManagedResourceRefKey(target.ref)}
                                >
                                  {target.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : null}
                        <p>
                          {group.requiresTargetSelection
                            ? t(
                                "keyManagement:batchManagedSiteExport.importMode.chooseTarget",
                              )
                            : group.target
                              ? t(
                                  "keyManagement:batchManagedSiteExport.importMode.appendTo",
                                  { name: group.target.name },
                                )
                              : t(
                                  "keyManagement:batchManagedSiteExport.importMode.createNew",
                                )}
                        </p>
                        {group.target ? (
                          <p>
                            {t(
                              "keyManagement:batchManagedSiteExport.importMode.preserveSettings",
                            )}
                          </p>
                        ) : (
                          <Input
                            aria-label={t(
                              "keyManagement:batchManagedSiteExport.importMode.resourceName",
                            )}
                            value={group.draft.name}
                            onChange={(event) =>
                              dialog.actions.changeImportGroupName(
                                group.id,
                                event.target.value,
                              )
                            }
                            aria-invalid={!group.draft.name.trim()}
                            disabled={
                              dialog.isRunning ||
                              Boolean(dialog.executionResult)
                            }
                          />
                        )}
                        {group.itemIds.map((id) => {
                          const item = dialog.previewItemsById.get(id)
                          return item ? (
                            <p key={id}>
                              {item.accountName} / {item.runtimeKeyName}
                            </p>
                          ) : null
                        })}
                        {!group.target ? (
                          <p>
                            {t(
                              "keyManagement:batchManagedSiteExport.importMode.models",
                              {
                                models: formatBatchExportModels(t, group.draft),
                              },
                            )}
                          </p>
                        ) : null}
                        {group.modelSetsDiffer && !group.target ? (
                          <p>
                            {t(
                              "keyManagement:batchManagedSiteExport.importMode.modelDifferences",
                            )}
                          </p>
                        ) : null}
                        {!group.supportsMultipleCredentials ? (
                          <p>
                            {t(
                              "keyManagement:batchManagedSiteExport.importMode.unsupported",
                            )}
                          </p>
                        ) : null}
                      </div>
                    </details>
                  ))}
                </>
              ) : null}
            </div>
          ) : null}

          {dialog.intent.source ===
            MANAGED_SITE_TOKEN_BATCH_IMPORT_SOURCES.REPAIR_CREATED &&
          dialog.intent.verification ===
            MANAGED_SITE_TOKEN_BATCH_IMPORT_VERIFICATIONS.TRUSTED_NEW ? (
            <div className="space-y-density-2 rounded-md border border-primary-soft-border bg-primary-soft px-3 py-density-3 text-sm">
              <div>
                {t(
                  "keyManagement:batchManagedSiteExport.repairTrusted.description",
                )}
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-testid={
                  KEY_MANAGEMENT_TEST_IDS.managedSiteBatchExportUseCompleteChecksButton
                }
                onClick={dialog.actions.useCompleteChecks}
                disabled={dialog.isLoadingPreview || dialog.isRunning}
              >
                {t(
                  "keyManagement:batchManagedSiteExport.repairTrusted.useCompleteChecks",
                )}
              </Button>
            </div>
          ) : null}

          <ManagedSiteTokenBatchExportStatusPanels
            t={t}
            previewError={dialog.previewError}
            executionError={dialog.executionError}
            isTargetChanged={dialog.isTargetChanged}
            isLoadingPreview={dialog.isLoadingPreview}
            isManualPreviewRefresh={dialog.isManualPreviewRefresh}
            showPreviewLoadingStatus={
              !dialog.isManualPreviewRefresh || !preview
            }
            isRunning={dialog.isRunning}
            onRefreshPreview={dialog.actions.retryPreview}
          />

          {preview?.siteType === "magpie" &&
          !dialog.previewError &&
          !dialog.executionResult &&
          !missingConfig ? (
            <p className="text-xs text-muted-foreground">
              {t("keyManagement:batchManagedSiteExport.modelSourceHelp")}
            </p>
          ) : null}
          {preview && !dialog.previewError ? (
            <ManagedSiteTokenBatchExportPreviewList
              t={t}
              preview={preview}
              selectedIds={dialog.selectedIds}
              executableSelection={dialog.executableSelection}
              modelOptions={dialog.modelOptions}
              executionResult={dialog.executionResult}
              retainedExecutionItems={dialog.retainedExecutionItems}
              isLoadingPreview={dialog.isLoadingPreview}
              isManualPreviewRefresh={dialog.isManualPreviewRefresh}
              isRunning={dialog.isRunning}
              verifyingItemId={dialog.verifyingItemId}
              isVerificationDialogOpen={isVerificationDialogVisible}
              onToggleAll={dialog.actions.toggleAll}
              onRefreshPreview={dialog.actions.refreshPreview}
              onToggleItem={dialog.actions.toggleItem}
              onItemModelsChange={dialog.actions.changeItemModels}
              onItemModelSourceChange={dialog.actions.changeItemModelSource}
              onVerifyAndRefresh={dialog.actions.verifyAndRefresh}
            />
          ) : null}
        </div>
      </Modal>

      <ConfirmDialog
        intent="confirm"
        icon={
          <ManagedSiteIcon
            siteType={preview?.siteType ?? dialog.managedSiteType}
            size="md"
          />
        }
        isOpen={isOpen && dialog.isConfirmOpen}
        onClose={dialog.actions.closeConfirm}
        onConfirm={dialog.actions.confirm}
        title={t("keyManagement:batchManagedSiteExport.confirm.title")}
        hideCancelOnNarrow
        warningTitle={targetTitle}
        details={
          preview?.targetSummary && (
            <p className="text-sm break-all">{preview.targetSummary.baseUrl}</p>
          )
        }
        description={t(
          "keyManagement:batchManagedSiteExport.confirm.description",
          {
            selectedCount: dialog.executableSelection.selectedCount,
          },
        )}
        confirmLabel={t("keyManagement:batchManagedSiteExport.actions.start")}
        workingLabel={t("keyManagement:batchManagedSiteExport.actions.running")}
        cancelLabel={t("common:actions.cancel")}
        isWorking={dialog.isRunning}
      />
      <NewApiManagedVerificationDialog
        isOpen={isVerificationDialogVisible}
        step={verificationState.step}
        request={verificationState.request}
        code={verificationState.code}
        errorMessage={verificationState.errorMessage}
        isBusy={verificationState.isBusy}
        busyMessage={verificationState.busyMessage}
        onCodeChange={dialog.verification.setCode}
        onClose={dialog.verification.closeDialog}
        onSubmit={dialog.verification.submitCode}
        onRetry={dialog.verification.retryVerification}
        onOpenSite={dialog.verification.openBaseUrl}
        onUpdateRequestConfig={dialog.verification.patchRequestConfig}
      />
    </>
  )
}

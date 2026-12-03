import { ChevronDown, ChevronUp, Info, Library } from "lucide-react"
import { useTranslation } from "react-i18next"

import { ManagedSiteIcon } from "~/components/icons/ManagedSiteIcon"
import {
  Badge,
  Button,
  Card,
  CardList,
  Checkbox,
  IconButton,
  InlineMessage,
  Notice,
  NoticeActionButton,
  Spinner,
} from "~/components/ui"
import { useUserPreferencesContext } from "~/contexts/UserPreferencesContext"
import { AccountCredentialRecoveryGuidance } from "~/features/AccountManagement/credentialRecovery/AccountCredentialRecoveryGuidance"
import { supportsAccountCredentialRecovery } from "~/features/AccountManagement/credentialRecovery/guidance"
import { DeeplinkExportDialog } from "~/features/CredentialExport/DeeplinkExportDialog"
import { useTokenCredentialAssociations } from "~/features/KeyManagement/associations/useTokenCredentialAssociations"
import { ManagedSiteTokenBatchExportDialog } from "~/features/KeyManagement/batchExport/ManagedSiteTokenBatchExportDialog"
import { BatchSelectionControl } from "~/features/KeyManagement/inventory/BatchSelectionControl"
import { KeyAccountGroups } from "~/features/KeyManagement/inventory/KeyAccountGroups"
import { ServiceCredentialCard } from "~/features/KeyManagement/inventory/ServiceCredentialCard"
import { TokenEmptyState } from "~/features/KeyManagement/inventory/TokenEmptyState"
import type { TokenListProps } from "~/features/KeyManagement/inventory/TokenList.types"
import { useBatchTokenActions } from "~/features/KeyManagement/inventory/useBatchTokenActions"
import { useTokenListInventoryViewModel } from "~/features/KeyManagement/inventory/useTokenListInventoryViewModel"
import { AccountKeyResourceList } from "~/features/KeyManagement/resources/AccountKeyResourceList"
import { KEY_MANAGEMENT_TEST_IDS } from "~/features/KeyManagement/testIds"
import {
  type KeyManagementEntry,
  type NativeKeyManagementRow,
} from "~/features/KeyManagement/types"
import { cn } from "~/lib/utils"
import {
  ACCOUNT_RUNTIME_KEY_SOURCES,
  getAccountRuntimeKeyLocator,
  isServiceCredentialRuntimeKey,
} from "~/services/accounts/keys/accountRuntimeKeys"
import { getManagedSiteLabel } from "~/services/managedSites/utils/managedSite"
import type { DisplaySiteData } from "~/types"
import {
  MANAGED_SITE_TOKEN_BATCH_IMPORT_SOURCES,
  MANAGED_SITE_TOKEN_BATCH_IMPORT_VERIFICATIONS,
  type ManagedSiteBatchImportIntent,
} from "~/types/managedSiteTokenBatchExport"

const MANUAL_MANAGED_SITE_BATCH_IMPORT_INTENT = {
  source: MANAGED_SITE_TOKEN_BATCH_IMPORT_SOURCES.MANUAL_SELECTION,
  verification: MANAGED_SITE_TOKEN_BATCH_IMPORT_VERIFICATIONS.COMPLETE,
} satisfies ManagedSiteBatchImportIntent

/**
 * Skeleton placeholder shown while tokens list is loading.
 */
function LoadingSkeleton() {
  return (
    <div className="space-y-density-3" data-options-page-pending>
      {[...Array(3)].map((_, i) => (
        <Card key={i} padding="sm" className="animate-pulse">
          <div className="mb-density-2 h-4 w-1/4 rounded bg-secondary"></div>
          <div className="mb-density-2 h-3 w-1/2 rounded bg-secondary"></div>
          <div className="h-3 w-3/4 rounded bg-secondary"></div>
        </Card>
      ))}
    </div>
  )
}

/** Display native resources and singleton credentials with shared runtime actions. */
export function TokenList(props: TokenListProps) {
  const {
    isLoading,
    entries,
    filteredEntries,
    searchTerm = "",
    handleAddToken,
    canCreateTokens = true,
    onAddAccount,
    onRequestAccountSelection,
    selectedAccount,
    displayData,
    currentAccountLoadError,
    nativeInventoryLoadError,
    inventoryUnavailable = false,
    authenticationFailedAccountIds = [],
    currentAccountUnsupportedKeyManagement,
    onRetryCurrentAccount,
    managedSiteTokenStatuses,
    onManagedSiteImportSuccess,
    onManagedSiteVerificationRetry,
    allAccountsFilterAccountIds = [],
    onCopyServiceCredential,
    onRotateServiceCredential,
    guidedManagedSiteImport,
    nativeRows = [],
    nativeUnfilteredRows = nativeRows,
    nativeLoading = false,
    onClearSearch,
    onClearStatusFilter,
    onClearAccountFilters,
    statusFilterLabel,
    accountFilterLabels = [],
    nativeDetail,
    nativeDetailLoading = false,
    nativeDetailFailure,
    onCloseNativeDetail,
    nativeDetailsFromRows = false,
    onOpenNativeDetail,
    onEditNativeKey,
    onDeleteNativeKey,
    onRevokeNativeKey,
    credentialProfileLinks = [],
    getCredentialProfileForLocator,
    canManageCredentialAssociations = false,
    canAssociateExistingCredential = true,
    onAssociateAssociation,
    onUnlinkAssociation,
    associationTarget,
    onAssociationTargetStatusChange,
  } = props
  const { t } = useTranslation(["keyManagement", "settings"])
  const { managedSiteType } = useUserPreferencesContext()
  const {
    actionEntries,
    filteredActionEntries,
    currentDeeplinkExportRequest,
    displayRows,
    filteredDisplayRows,
    guidedManagedSiteImportEntryId,
    isAllAccountsMode,
    isReloading,
    collapsedAccountIds,
    groupedRows,
    collapseAll,
    expandAll,
    toggleGroup,
    handleCloseDeeplinkExport,
    getNativeRowContext,
    openDeeplinkExport,
  } = useTokenListInventoryViewModel({
    entries,
    filteredEntries,
    searchTerm,
    nativeRows,
    nativeUnfilteredRows,
    displayData,
    selectedAccount,
    allAccountsFilterAccountIds,
    guidedManagedSiteImport,
    getCredentialProfileForLocator,
    isLoading,
    nativeLoading,
  })

  const {
    getAssociationPresentation,
    getNativeNavigationProps,
    getRuntimeEntryNavigationProps,
  } = useTokenCredentialAssociations({
    associationTarget,
    canAssociateExistingCredential,
    canManageCredentialAssociations,
    credentialProfileLinks,
    filteredDisplayRows,
    isLoading,
    nativeLoading,
    onAssociateAssociation,
    onAssociationTargetStatusChange,
    onUnlinkAssociation,
  })
  const managedSiteLabel = getManagedSiteLabel(t, managedSiteType)
  const {
    batchExportOpen,
    batchExportItems,
    isBatchApiProfilesSaving,
    selectedEntryIds,
    filteredEligibleEntries,
    selectedVisibleCount,
    visibleSelectionChecked,
    selectedEntries,
    selectedManagedSiteBatchItems,
    selectedApiProfileItems,
    isBatchExportSnapshotEligible,
    getSelectionProps,
    toggleFilteredSelection,
    toggleGroupSelection,
    clearSelection,
    openBatchExportDialog,
    closeBatchExportDialog,
    handleBatchSaveToApiProfiles,
    handleBatchExportCompleted,
  } = useBatchTokenActions({
    actionEntries,
    filteredActionEntries,
    onManagedSiteImportSuccess,
  })

  if ((isLoading || nativeLoading) && displayRows.length === 0) {
    return <LoadingSkeleton />
  }

  const renderServiceCredentialCard = (
    entry: KeyManagementEntry,
    embedded = false,
  ) => {
    if (!isServiceCredentialRuntimeKey(entry.runtimeKey)) return null

    const managedSiteStatusEntry =
      managedSiteTokenStatuses?.[entry.runtimeKey.id]
    return onCopyServiceCredential ? (
      <ServiceCredentialCard
        key={entry.id}
        embedded={embedded}
        account={entry.runtimeKey.account as DisplaySiteData}
        credential={entry.runtimeKey.credential}
        isRotating={entry.uiState.isRotating}
        {...getSelectionProps(entry.id)}
        managedSiteStatus={managedSiteStatusEntry?.result}
        isManagedSiteStatusChecking={
          managedSiteStatusEntry?.isChecking === true
        }
        selectionLabel={entry.runtimeKey.label}
        onCopy={onCopyServiceCredential}
        onRotate={
          entry.runtimeKey.capabilities.rotate
            ? onRotateServiceCredential
            : undefined
        }
        association={getAssociationPresentation(
          getAccountRuntimeKeyLocator(entry.runtimeKey),
          entry.runtimeKey.label,
          entry.runtimeKey.secret,
        )}
        {...getRuntimeEntryNavigationProps(entry)}
      />
    ) : null
  }

  const renderNativeResourceList = (
    rows: readonly NativeKeyManagementRow[],
    embedded = false,
  ) => (
    <AccountKeyResourceList
      embedded={embedded}
      rows={rows}
      accounts={displayData}
      ariaLabel={t("keyManagement:native.heading")}
      onOpenDetail={onOpenNativeDetail}
      onEdit={onEditNativeKey ?? (() => undefined)}
      onDelete={onDeleteNativeKey ?? (() => undefined)}
      onRevoke={onRevokeNativeKey}
      detail={nativeDetail}
      isDetailLoading={nativeDetailLoading}
      detailFailure={nativeDetailFailure}
      onCloseDetail={onCloseNativeDetail}
      detailsFromRows={nativeDetailsFromRows}
      selectionDisabledReason={t(
        "keyManagement:batchSelection.unavailableReason",
      )}
      getAssociation={(row) =>
        getAssociationPresentation(
          {
            source: ACCOUNT_RUNTIME_KEY_SOURCES.AccountKeyResource,
            ref: row.facts.ref,
          },
          row.facts.displayName,
          row.facts.maskedLabel,
        )
      }
      getCredentialProfile={(row) =>
        getCredentialProfileForLocator?.({
          source: ACCOUNT_RUNTIME_KEY_SOURCES.AccountKeyResource,
          ref: row.facts.ref,
        })
      }
      getNavigationTarget={getNativeNavigationProps}
      getActions={(row) => {
        const context = getNativeRowContext(row)
        if (!context) return {}
        const { entry, account } = context
        return {
          ...getSelectionProps(entry.id),
          onOpenDeeplinkExport: (target) =>
            openDeeplinkExport(target, entry.runtimeKey, account),
          managedSiteStatus:
            managedSiteTokenStatuses?.[entry.runtimeKey.id]?.result,
          isManagedSiteStatusChecking:
            managedSiteTokenStatuses?.[entry.runtimeKey.id]?.isChecking,
          onManagedSiteImportSuccess: onManagedSiteImportSuccess
            ? () => onManagedSiteImportSuccess(entry.runtimeKey)
            : undefined,
          onManagedSiteVerificationRetry: onManagedSiteVerificationRetry
            ? (status) =>
                onManagedSiteVerificationRetry(entry.runtimeKey, status)
            : undefined,
          guidedManagedSiteImportRequest:
            entry.id === guidedManagedSiteImportEntryId
              ? guidedManagedSiteImport?.request
              : undefined,
        }
      }}
    />
  )
  const nativeResourceList = renderNativeResourceList(nativeRows)
  const recoveryAccounts = displayData.filter(
    (account) =>
      authenticationFailedAccountIds.includes(account.id) &&
      supportsAccountCredentialRecovery(account) &&
      (isAllAccountsMode
        ? allAccountsFilterAccountIds.length === 0 ||
          allAccountsFilterAccountIds.includes(account.id)
        : selectedAccount === account.id),
  )
  const recoveryGuidance = recoveryAccounts.length > 0 && (
    <div className="mb-density-4 space-y-density-2">
      {recoveryAccounts.map((account) => (
        <Notice key={account.id} tone="warning" title={account.name}>
          <AccountCredentialRecoveryGuidance account={account} failure />
        </Notice>
      ))}
    </div>
  )
  const hasInventoryFailure = Boolean(
    currentAccountLoadError ?? nativeInventoryLoadError,
  )
  const isInventoryLoading = isLoading || nativeLoading
  const inventoryFailureNotice =
    hasInventoryFailure && displayRows.length > 0 ? (
      <InlineMessage tone="destructive" role="alert" className="mb-density-4">
        {t("loadError.description")}{" "}
        {onRetryCurrentAccount ? (
          <NoticeActionButton
            onClick={onRetryCurrentAccount}
            disabled={isInventoryLoading}
            className="disabled:pointer-events-none disabled:opacity-50"
          >
            {t("refreshTokenList")}
          </NoticeActionButton>
        ) : null}
      </InlineMessage>
    ) : null
  if (filteredDisplayRows.length === 0) {
    if (inventoryUnavailable) return recoveryGuidance

    return (
      <>
        <TokenEmptyState
          selectedAccount={selectedAccount}
          totalCount={displayRows.length}
          handleAddToken={handleAddToken}
          canCreateTokens={canCreateTokens}
          displayData={displayData}
          currentAccountLoadError={
            currentAccountLoadError ?? nativeInventoryLoadError
          }
          currentAccountUnsupportedKeyManagement={
            currentAccountUnsupportedKeyManagement
          }
          onRetryCurrentAccount={onRetryCurrentAccount}
          onAddAccount={onAddAccount}
          onRequestAccountSelection={onRequestAccountSelection}
          searchTerm={searchTerm}
          statusFilterLabel={statusFilterLabel}
          accountFilterLabels={accountFilterLabels}
          onClearFilters={() => {
            onClearSearch?.()
            onClearStatusFilter?.()
            onClearAccountFilters?.()
          }}
        />
        {recoveryGuidance}
      </>
    )
  }

  return (
    <>
      {inventoryFailureNotice}
      {recoveryGuidance}
      {filteredEligibleEntries.length > 0 ? (
        <div className="mb-density-4 flex flex-wrap items-center justify-between gap-density-2 rounded-md border px-3 py-density-3">
          <div className="flex items-center gap-density-1">
            <label className="flex items-center gap-density-2 text-sm">
              <Checkbox
                checked={visibleSelectionChecked}
                onCheckedChange={toggleFilteredSelection}
              />
              {t("batchManagedSiteExport.selection.visible", {
                selected: selectedVisibleCount,
                total: filteredEligibleEntries.length,
              })}
            </label>
            {filteredEligibleEntries.length < filteredActionEntries.length ? (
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
              size="sm"
              variant="outline"
              type="button"
              disabled={selectedEntries.length === 0}
              onClick={clearSelection}
            >
              {t("batchManagedSiteExport.actions.clearSelection")}
            </Button>

            <Button
              size="sm"
              type="button"
              data-testid={KEY_MANAGEMENT_TEST_IDS.batchSaveToApiProfilesButton}
              loading={isBatchApiProfilesSaving}
              disabled={selectedApiProfileItems.length === 0}
              variant="outline"
              onClick={() => void handleBatchSaveToApiProfiles()}
              leftIcon={<Library className="h-4 w-4" />}
            >
              {isBatchApiProfilesSaving
                ? t("common:status.saving")
                : t("batchApiCredentialProfiles.actions.open", {
                    selectedCount: selectedApiProfileItems.length,
                  })}
            </Button>
            <Button
              size="sm"
              type="button"
              disabled={selectedManagedSiteBatchItems.length === 0}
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
                  selectedCount: selectedManagedSiteBatchItems.length,
                })}
              </span>
            </Button>
          </div>
        </div>
      ) : null}

      {isReloading && (
        <div
          aria-live="polite"
          className="mb-density-3 flex animate-in items-center justify-center gap-density-2 rounded-lg border border-border bg-surface-subtle/70 py-density-2 text-xs text-muted-foreground duration-150 fade-in"
        >
          <Spinner size="sm" className="h-3.5 w-3.5 text-primary" />
          <span>{t("common:status.refreshing")}</span>
        </div>
      )}

      <div
        inert={isReloading}
        className={cn(
          "transition-opacity duration-200",
          isReloading && "pointer-events-none opacity-60 select-none",
        )}
      >
        {!isAllAccountsMode ? nativeResourceList : null}

        {isAllAccountsMode && groupedRows && groupedRows.length > 0 ? (
          <>
            <div className="mb-density-4 flex flex-wrap items-center justify-end gap-density-2">
              <Button
                size="sm"
                variant="outline"
                type="button"
                data-testid={KEY_MANAGEMENT_TEST_IDS.expandAllButton}
                onClick={expandAll}
                leftIcon={<ChevronDown className="h-4 w-4" />}
              >
                {t("actions.expandAll")}
              </Button>
              <Button
                size="sm"
                variant="outline"
                type="button"
                onClick={collapseAll}
                leftIcon={<ChevronUp className="h-4 w-4" />}
              >
                {t("actions.collapseAll")}
              </Button>
            </div>

            <KeyAccountGroups
              groups={groupedRows}
              hasNavigationTarget={Boolean(
                associationTarget || guidedManagedSiteImport?.accountId,
              )}
              renderGroup={(group) => {
                const { account } = group
                const isCollapsed = collapsedAccountIds.has(account.id)
                const shouldShowShowingCount =
                  group.showingCount !== group.totalCount
                const groupEligibleEntries = filteredEligibleEntries.filter(
                  (entry) => entry.runtimeKey.accountId === account.id,
                )
                const selectedGroupVisibleCount = groupEligibleEntries.filter(
                  (entry) => selectedEntryIds.has(entry.id),
                ).length
                const groupSelectionChecked =
                  selectedGroupVisibleCount === 0
                    ? false
                    : selectedGroupVisibleCount === groupEligibleEntries.length
                      ? true
                      : "indeterminate"

                return (
                  <Card
                    key={account.id}
                    variant="outlined"
                    className="overflow-hidden"
                    role="group"
                    aria-label={account.name}
                  >
                    <div
                      className={cn(
                        "flex w-full items-center justify-between gap-density-3 px-3 py-density-2 text-left hover:bg-surface-subtle dark:hover:bg-secondary",
                        isCollapsed ? "rounded-lg" : "border-b border-border",
                      )}
                    >
                      <BatchSelectionControl
                        checked={groupSelectionChecked}
                        label={t(
                          "batchManagedSiteExport.selection.accountGroup",
                          { name: account.name },
                        )}
                        onSelectionChange={
                          groupEligibleEntries.length > 0
                            ? (checked) =>
                                toggleGroupSelection(
                                  groupEligibleEntries,
                                  checked,
                                )
                            : undefined
                        }
                        disabledReason={
                          groupEligibleEntries.length === 0
                            ? t(
                                "keyManagement:batchSelection.accountUnavailableReason",
                              )
                            : undefined
                        }
                      />
                      <button
                        type="button"
                        className="flex min-w-0 flex-1 items-center justify-between gap-density-3 text-left"
                        onClick={() => toggleGroup(account.id)}
                        aria-expanded={!isCollapsed}
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-density-2">
                          <span className="truncate font-medium">
                            {account.name}
                          </span>
                          <Badge
                            variant="secondary"
                            size="sm"
                            className="shrink-0"
                          >
                            {t("accountSummary.keys", {
                              count: group.totalCount,
                            })}
                          </Badge>
                          <Badge
                            variant="outline"
                            size="sm"
                            className="shrink-0"
                          >
                            {t("enabledCount", { count: group.enabledCount })}
                          </Badge>
                          {shouldShowShowingCount ? (
                            <Badge
                              variant="outline"
                              size="sm"
                              className="shrink-0"
                            >
                              {t("showingCount", { count: group.showingCount })}
                            </Badge>
                          ) : null}
                        </div>
                        <ChevronDown
                          className={cn(
                            "h-4 w-4 shrink-0 text-muted-foreground transition-transform",
                            isCollapsed ? "rotate-0" : "rotate-180",
                          )}
                        />
                      </button>
                    </div>

                    {!isCollapsed ? (
                      <CardList>
                        {group.filteredEntries.map((entry) =>
                          renderServiceCredentialCard(entry, true),
                        )}
                        {renderNativeResourceList(group.nativeRows, true)}
                      </CardList>
                    ) : null}
                  </Card>
                )
              }}
            />
          </>
        ) : (
          <div className="space-y-density-3">
            {filteredEntries.map((entry) => (
              <div key={entry.id}>{renderServiceCredentialCard(entry)}</div>
            ))}
          </div>
        )}
      </div>

      {currentDeeplinkExportRequest && (
        <DeeplinkExportDialog
          request={currentDeeplinkExportRequest}
          onClose={handleCloseDeeplinkExport}
        />
      )}

      <ManagedSiteTokenBatchExportDialog
        isOpen={batchExportOpen && isBatchExportSnapshotEligible}
        onClose={closeBatchExportDialog}
        items={batchExportItems}
        intent={MANUAL_MANAGED_SITE_BATCH_IMPORT_INTENT}
        onCompleted={handleBatchExportCompleted}
      />
    </>
  )
}

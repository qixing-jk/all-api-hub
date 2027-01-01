import type { TFunction } from "i18next"
import { useCallback, useRef } from "react"
import { useTranslation } from "react-i18next"

import { InlineMessage, NoticeActionButton } from "~/components/ui"
import { BASIC_SETTINGS_TAB_IDS } from "~/constants/basicSettingsTabs"
import { AssociateApiCredentialProfileDialog } from "~/features/KeyManagement/associations/AssociateApiCredentialProfileDialog"
import { AccountSelectorPanel } from "~/features/KeyManagement/inventory/AccountSelectorPanel"
import { AccountSummaryBar } from "~/features/KeyManagement/inventory/AccountSummaryBar"
import { KeyInventoryCountSummary } from "~/features/KeyManagement/inventory/KeyInventoryCountSummary"
import { KeyInventoryFilters } from "~/features/KeyManagement/inventory/KeyInventoryFilters"
import { KeySearchStatus } from "~/features/KeyManagement/inventory/KeySearchStatus"
import { TokenList } from "~/features/KeyManagement/inventory/TokenList"
import { TokenSearchBar } from "~/features/KeyManagement/inventory/TokenSearchBar"
import { LinkedChannelCleanupPending } from "~/features/KeyManagement/managedSite/LinkedChannelCleanup"
import { getKeyResourcePresentationPolicy } from "~/features/KeyManagement/presentation/keyResourcePresentationPolicy"
import { RepairMissingKeysDialog } from "~/features/KeyManagement/repair"
import { AccountKeyResourceDeleteDialog } from "~/features/KeyManagement/resources/AccountKeyResourceDeleteDialog"
import { AccountKeyResourceEditorDialog } from "~/features/KeyManagement/resources/AccountKeyResourceEditorDialog"
import { AccountKeyScopeSelector } from "~/features/KeyManagement/resources/AccountKeyScopeSelector"
import { Footer } from "~/features/KeyManagement/workspace/Footer"
import { Header } from "~/features/KeyManagement/workspace/Header"
import { useKeyManagementViewModel } from "~/features/KeyManagement/workspace/useKeyManagementViewModel"
import { NewApiManagedVerificationDialog } from "~/features/ManagedSiteVerification/NewApiManagedVerificationDialog"
import AddTokenDialog from "~/features/TokenProvisioning/creation/AddTokenDialog"
import { OneTimeSecretDialog } from "~/features/TokenProvisioning/secretDelivery/OneTimeSecretDialog"
import { CREATED_RUNTIME_SECRET_CORRELATION_KINDS as correlationKinds } from "~/services/accounts/keys/createdRuntimeSecret"
import { ACCOUNT_KEY_RESOURCE_FAILURE_CODES } from "~/services/apiAdapters/contracts/accountKeyResource"
import { INVENTORY_SECRET_AVAILABILITIES as secretAvailability } from "~/services/apiAdapters/contracts/inventorySecret"
import { revealNavigationTarget } from "~/utils/dom/navigationTarget"
import {
  openApiCredentialProfilesPage,
  openSettingsTab,
} from "~/utils/navigation"

import {
  ACCOUNT_KEY_STATUS_FILTERS,
  KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE,
} from "./constants"
import { getAccountKeyScopeMessages } from "./presentation/accountKeyResourcePresentation"

const nativeStatusOptions = (t: TFunction) => [
  {
    value: ACCOUNT_KEY_STATUS_FILTERS.All,
    label: t("keyManagement:native.status.all"),
  },
  {
    value: ACCOUNT_KEY_STATUS_FILTERS.Enabled,
    label: t("keyManagement:native.status.enabled"),
  },
  {
    value: ACCOUNT_KEY_STATUS_FILTERS.Disabled,
    label: t("keyManagement:native.status.disabled"),
  },
  {
    value: ACCOUNT_KEY_STATUS_FILTERS.Expired,
    label: t("keyManagement:native.status.expired"),
  },
  {
    value: ACCOUNT_KEY_STATUS_FILTERS.Unknown,
    label: t("keyManagement:native.status.unknown"),
  },
]

/**
 * Key management page rendering header, filters, token list, and dialogs.
 * @param props Component props optionally carrying routing context.
 * @param props.routeParams Optional route parameters forwarded by the router.
 * @returns Full key management page layout.
 */
export default function KeyManagement(props: {
  routeParams?: Record<string, string>
}) {
  const { routeParams } = props
  const { t } = useTranslation([
    "keyManagement",
    "common",
    "apiCredentialProfiles",
  ])
  const {
    keyProvisioning,
    provisioningAccount,
    headerState,
    onOpenSelectedAccountModels,
    isRepairOpen,
    isAddTokenOpen,
    setIsAddTokenOpen,
    repairStartOnOpen,
    isAccountSelectorOpen,
    setIsAccountSelectorOpen,
    verification,
    isManagedSiteConfigComplete,
    displayData,
    selectedAccount,
    searchTerm,
    isLoading,
    currentAccountLoadError,
    currentAccountUnsupportedKeyManagement,
    allAccountsFilterAccountIds,
    entries,
    filteredEntries,
    copyServiceCredential,
    rotateServiceCredential,
    credentialProfileLinks,
    areCredentialProfileLinksLoading,
    credentialProfileLinksError,
    reloadCredentialProfileLinks,
    credentialProfiles,
    areCredentialProfilesLoading,
    credentialAssociations,
    nativeKeys,
    routeAssociationId,
    associationTarget,
    setAssociationTargetStatus,
    handleAccountSummaryClick,
    handleClearAccountSummaryFilters,
    handleSelectedAccountChange,
    clearAssociationTarget,
    handleSearchTermChange,
    getProfileForLocator,
    allNativeRows,
    nativeRows,
    secretSearch,
    combinedAccountSummaryItems,
    combinedFailedAccounts,
    combinedTokenLoadProgress,
    aggregateCounts,
    statusCounts,
    retryCombinedFailedAccounts,
    nativeInventoryLoadError,
    authenticationFailedAccountIds,
    isNativeInventoryLoading,
    managedSiteTokenStatuses,
    isManagedSiteChannelStatusSupported,
    isManagedSiteStatusRefreshing,
    handleRepairMissingKeys,
    handleCloseRepairMissingKeys,
    handleOpenAccountManagement,
    handleRefreshTokens,
    handleRefreshManagedSiteStatuses,
    handleManagedSiteVerificationRetry,
    handleManagedSiteImportSuccess,
    addTokenAvailableAccounts,
    selectedAddTokenScopeAccount,
    isSelectedNativeKeyAccount,
    canCreateKeyInCurrentScope,
    addTokenDisabledReason,
    handleRequestAddToken,
    addTokenPreSelectedAccountId,
    guidedManagedSiteImport,
    nativeOneTimeSaveAction,
    associationTargetStatusMessage,
    isAssociationRoutePending,
    isAssociationRouteUnavailable,
    canClearAssociationRoute,
    showAssociationRouteNotice,
  } = useKeyManagementViewModel(routeParams)
  const createdKeyFlow =
    nativeKeys.createdSecret?.correlation.kind ===
    correlationKinds.AccountKeyResource
      ? getKeyResourcePresentationPolicy(
          nativeKeys.createdSecret.correlation.ref.siteType,
        ).createdKey
      : undefined
  const activeNativeStatusLabel =
    nativeKeys.statusFilter === ACCOUNT_KEY_STATUS_FILTERS.All
      ? undefined
      : nativeStatusOptions(t).find(
          (option) => option.value === nativeKeys.statusFilter,
        )?.label
  const accountSelectorTriggerRef = useRef<HTMLButtonElement>(null)
  const handleRequestAccountSelection = useCallback(() => {
    const selectorTrigger = accountSelectorTriggerRef.current

    if (selectorTrigger)
      revealNavigationTarget(selectorTrigger, { block: "nearest" })

    setIsAccountSelectorOpen(true)
  }, [setIsAccountSelectorOpen])

  return (
    <div className="px-4 py-density-2 has-[[data-slot=selection-dock]]:pb-20 sm:px-6 sm:py-density-3">
      <Header
        onProvisionKeys={
          provisioningAccount
            ? (mode) => keyProvisioning.open(provisioningAccount, mode)
            : undefined
        }
        isProvisioningKeys={keyProvisioning.isRunning}
        onAddToken={handleRequestAddToken}
        onRepairMissingKeys={handleRepairMissingKeys}
        onRefresh={handleRefreshTokens}
        keyConsoleUrl={headerState.keyConsoleUrl}
        onOpenSelectedAccountConsole={headerState.onOpenSelectedAccountConsole}
        onRefreshManagedSiteStatus={
          isManagedSiteChannelStatusSupported
            ? () => void handleRefreshManagedSiteStatuses()
            : undefined
        }
        managedSiteStatusHint={
          !isManagedSiteChannelStatusSupported
            ? t("managedSiteStatus.pageUnsupported")
            : undefined
        }
        selectedAccount={selectedAccount}
        isLoading={headerState.isLoading}
        isManagedSiteStatusRefreshing={isManagedSiteStatusRefreshing}
        isAddTokenDisabled={headerState.isAddTokenDisabled}
        addTokenDisabledReason={addTokenDisabledReason}
        isRepairDisabled={displayData.length === 0}
        isManagedSiteStatusRefreshDisabled={
          headerState.isManagedSiteStatusRefreshDisabled
        }
      />

      <LinkedChannelCleanupPending
        cleanupNotices={nativeKeys.cleanupNotices}
        unconfirmedCleanup={nativeKeys.unconfirmedCleanup}
      />
      {routeAssociationId ? (
        <div className="sr-only" role="status" aria-live="polite">
          {associationTargetStatusMessage}
        </div>
      ) : null}

      {showAssociationRouteNotice ? (
        <InlineMessage
          tone={isAssociationRoutePending ? "info" : "warning"}
          className="mb-density-4"
          role="status"
          size="sm"
        >
          <span>
            {associationTargetStatusMessage}{" "}
            {isAssociationRouteUnavailable ? (
              <NoticeActionButton
                onClick={() => {
                  void reloadCredentialProfileLinks()
                  void handleRefreshTokens()
                }}
              >
                {t("keyManagement:credentialAssociation.target.retry")}
              </NoticeActionButton>
            ) : canClearAssociationRoute ? (
              <NoticeActionButton onClick={clearAssociationTarget}>
                {t("keyManagement:credentialAssociation.target.clear")}
              </NoticeActionButton>
            ) : null}
          </span>
        </InlineMessage>
      ) : null}

      <AccountSelectorPanel
        selectedAccount={selectedAccount}
        setSelectedAccount={handleSelectedAccountChange}
        displayData={displayData}
        onOpenModels={onOpenSelectedAccountModels}
        selectorOpen={isAccountSelectorOpen}
        onSelectorOpenChange={setIsAccountSelectorOpen}
        selectorTriggerRef={accountSelectorTriggerRef}
      />

      {isSelectedNativeKeyAccount &&
      (nativeKeys.isLoading ||
        nativeKeys.scopes.length > 0 ||
        nativeKeys.scopeResolutionFailed ||
        nativeKeys.scopeInventoryFailure !== null) ? (
        <div className="mb-density-4 space-y-density-3">
          <AccountKeyScopeSelector
            siteType={selectedAddTokenScopeAccount?.siteType}
            scopes={nativeKeys.scopes}
            selectedScope={nativeKeys.selectedScope}
            isLoading={nativeKeys.isLoading}
            isRetrying={
              nativeKeys.isLoading || nativeKeys.isScopeInventoryLoading
            }
            isPartial={nativeKeys.scopeInventoryFailure !== null}
            error={
              nativeKeys.scopeResolutionFailed &&
              nativeKeys.failures[selectedAccount]?.code ===
                ACCOUNT_KEY_RESOURCE_FAILURE_CODES.PermissionDenied
                ? ACCOUNT_KEY_RESOURCE_FAILURE_CODES.PermissionDenied
                : nativeKeys.scopeResolutionFailed &&
                    nativeKeys.failures[selectedAccount]?.code ===
                      ACCOUNT_KEY_RESOURCE_FAILURE_CODES.AuthenticationFailed
                  ? ACCOUNT_KEY_RESOURCE_FAILURE_CODES.AuthenticationFailed
                  : nativeKeys.scopeResolutionFailed &&
                      nativeKeys.failures[selectedAccount]
                    ? ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable
                    : undefined
            }
            onSelectScope={(scope) => {
              if (routeAssociationId && !clearAssociationTarget()) return
              nativeKeys.selectScope(scope)
            }}
            onRetry={() =>
              void (nativeKeys.scopeInventoryFailure
                ? nativeKeys.retryScopeInventory()
                : nativeKeys.refresh())
            }
          />
          {nativeKeys.notice ? (
            <InlineMessage tone="warning" role="alert">
              {
                getAccountKeyScopeMessages(
                  displayData.find((account) => account.id === selectedAccount)
                    ?.siteType,
                  t,
                ).fallback
              }
            </InlineMessage>
          ) : null}
        </div>
      ) : null}

      {selectedAccount === KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE &&
        combinedAccountSummaryItems.length > 0 && (
          <AccountSummaryBar
            items={combinedAccountSummaryItems}
            tokenLoadProgress={combinedTokenLoadProgress}
            failedAccounts={combinedFailedAccounts}
            onRetryFailedAccounts={retryCombinedFailedAccounts}
            activeAccountIds={allAccountsFilterAccountIds}
            onAccountClick={handleAccountSummaryClick}
          />
        )}

      {selectedAccount ? (
        <div className="mb-density-4 flex flex-wrap items-center gap-density-2">
          <div
            className={
              isSelectedNativeKeyAccount ? "min-w-52 flex-1" : "min-w-0 flex-1"
            }
          >
            <TokenSearchBar
              searchTerm={searchTerm}
              setSearchTerm={handleSearchTermChange}
            />
          </div>
          {isSelectedNativeKeyAccount ? (
            <KeyInventoryFilters
              counts={statusCounts}
              value={nativeKeys.statusFilter}
              disabled={nativeKeys.isLoading || nativeKeys.scopes.length === 0}
              onChange={(value) => {
                if (routeAssociationId && !clearAssociationTarget()) return
                nativeKeys.setStatusFilter(value)
              }}
            />
          ) : null}
          {!isSelectedNativeKeyAccount &&
          selectedAccount !== KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE ? (
            <span className="shrink-0 text-sm text-muted-foreground">
              {searchTerm.trim()
                ? t("filteredCountSummary", {
                    showing: filteredEntries.length,
                    total: aggregateCounts.total ?? aggregateCounts.knownTotal,
                  })
                : t("totalKeys", {
                    count: aggregateCounts.total ?? aggregateCounts.knownTotal,
                  })}
            </span>
          ) : isSelectedNativeKeyAccount && searchTerm.trim() ? (
            <span className="shrink-0 text-sm text-muted-foreground">
              {t("copyKeyDialog.totalKeys", {
                count: aggregateCounts.total ?? aggregateCounts.knownTotal,
              })}
            </span>
          ) : null}
        </div>
      ) : null}

      {selectedAccount === KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE ? (
        <KeyInventoryCountSummary counts={aggregateCounts} />
      ) : null}

      <KeySearchStatus {...secretSearch} />
      <TokenList
        searchPending={secretSearch.pending}
        onSearchAllKeys={secretSearch.onSearchAllKeys}
        isLoading={isLoading}
        searchTerm={searchTerm}
        onClearSearch={() => handleSearchTermChange("")}
        onClearStatusFilter={() => {
          if (routeAssociationId && !clearAssociationTarget()) return
          nativeKeys.setStatusFilter(ACCOUNT_KEY_STATUS_FILTERS.All)
        }}
        accountFilterLabels={displayData
          .filter((account) => allAccountsFilterAccountIds.includes(account.id))
          .map((account) => account.name)}
        onClearAccountFilters={handleClearAccountSummaryFilters}
        statusFilterLabel={
          isSelectedNativeKeyAccount ? activeNativeStatusLabel : undefined
        }
        entries={entries}
        filteredEntries={filteredEntries}
        handleAddToken={handleRequestAddToken}
        canCreateTokens={canCreateKeyInCurrentScope}
        onAddAccount={handleOpenAccountManagement}
        onRequestAccountSelection={handleRequestAccountSelection}
        selectedAccount={selectedAccount}
        displayData={displayData}
        currentAccountLoadError={
          nativeKeys.scopeResolutionFailed ? undefined : currentAccountLoadError
        }
        inventoryUnavailable={nativeKeys.scopeResolutionFailed}
        nativeInventoryLoadError={
          nativeKeys.scopeResolutionFailed
            ? undefined
            : nativeInventoryLoadError
        }
        authenticationFailedAccountIds={authenticationFailedAccountIds}
        currentAccountUnsupportedKeyManagement={
          currentAccountUnsupportedKeyManagement
        }
        onCopyServiceCredential={copyServiceCredential}
        onRotateServiceCredential={rotateServiceCredential}
        nativeRows={nativeRows}
        nativeUnfilteredRows={allNativeRows}
        nativeLoading={isNativeInventoryLoading}
        nativeDetail={nativeKeys.detail}
        nativeDetailLoading={nativeKeys.isDetailLoading}
        nativeDetailFailure={nativeKeys.detailFailure}
        onCloseNativeDetail={nativeKeys.closeDetail}
        nativeDetailsFromRows={
          selectedAccount === KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE
        }
        onOpenNativeDetail={(ref) => void nativeKeys.openDetail(ref)}
        onEditNativeKey={(ref, intent) => nativeKeys.openEdit(ref, intent)}
        onDeleteNativeKey={nativeKeys.openDelete}
        onRevokeNativeKey={nativeKeys.openRevoke}
        onRetryCurrentAccount={
          selectedAccount
            ? () => void handleRefreshTokens(selectedAccount)
            : undefined
        }
        managedSiteTokenStatuses={managedSiteTokenStatuses}
        onManagedSiteImportSuccess={
          isManagedSiteChannelStatusSupported
            ? handleManagedSiteImportSuccess
            : undefined
        }
        onManagedSiteVerificationRetry={
          isManagedSiteChannelStatusSupported
            ? handleManagedSiteVerificationRetry
            : undefined
        }
        guidedManagedSiteImport={guidedManagedSiteImport}
        allAccountsFilterAccountIds={allAccountsFilterAccountIds}
        credentialProfileLinks={credentialProfileLinks}
        getCredentialProfileForLocator={
          credentialAssociations.getProfileForLocator
        }
        canManageCredentialAssociations={
          !areCredentialProfileLinksLoading && !credentialProfileLinksError
        }
        canAssociateExistingCredential={
          !areCredentialProfilesLoading && credentialProfiles.length > 0
        }
        onAssociateAssociation={credentialAssociations.openPicker}
        onUnlinkAssociation={credentialAssociations.unlink}
        associationTarget={associationTarget}
        onAssociationTargetStatusChange={setAssociationTargetStatus}
      />

      {!isManagedSiteConfigComplete ? (
        <InlineMessage
          tone="default"
          className="mx-auto mt-density-6 max-w-2xl text-left"
          role="status"
          size="sm"
        >
          <span>
            {t("keyManagement:managedSiteSetupRecovery.description")}{" "}
            <NoticeActionButton
              onClick={() =>
                void openSettingsTab(BASIC_SETTINGS_TAB_IDS.ManagedSite, {
                  preserveHistory: true,
                })
              }
            >
              {t("keyManagement:managedSiteSetupRecovery.configureManagedSite")}
            </NoticeActionButton>
          </span>
        </InlineMessage>
      ) : null}

      <Footer />

      <AssociateApiCredentialProfileDialog
        isOpen={credentialAssociations.pickerTarget !== null}
        locator={credentialAssociations.pickerTarget?.locator ?? null}
        displayLabel={credentialAssociations.pickerTarget?.displayLabel}
        targetSecret={credentialAssociations.pickerTarget?.targetSecret}
        profiles={credentialProfiles}
        isProfilesLoading={areCredentialProfilesLoading}
        existingProfileNames={credentialAssociations.existingProfileNames}
        isWorking={credentialAssociations.isAssociating}
        onClose={credentialAssociations.closePicker}
        onAssociate={credentialAssociations.associate}
        onOpenProfiles={() => {
          credentialAssociations.clearPicker()
          void openApiCredentialProfilesPage()
        }}
      />

      <AddTokenDialog
        isOpen={isAddTokenOpen && !isSelectedNativeKeyAccount}
        onClose={() => setIsAddTokenOpen(false)}
        onSuccess={async () => {
          await nativeKeys.refresh()
        }}
        availableAccounts={addTokenAvailableAccounts}
        preSelectedAccountId={addTokenPreSelectedAccountId}
      />

      <RepairMissingKeysDialog
        isOpen={isRepairOpen}
        onClose={handleCloseRepairMissingKeys}
        accounts={displayData}
        startOnOpen={repairStartOnOpen}
        initialAccountId={
          selectedAccount === KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE
            ? undefined
            : selectedAccount || undefined
        }
      />

      <AccountKeyResourceEditorDialog
        editor={nativeKeys.editor}
        terminalCloseEditor={nativeKeys.terminalCloseEditor}
        opening={nativeKeys.editorOpening}
        onRetryOpening={nativeKeys.retryEditorOpening}
        onCancelOpening={nativeKeys.cancelEditorOpening}
        onClose={nativeKeys.closeEditor}
        onTerminalCloseSettled={nativeKeys.settleTerminalClose}
        onSubmit={nativeKeys.submitEditor}
        onValuesChange={nativeKeys.setEditorValues}
        onLoadOptions={nativeKeys.loadEditorOptions}
        focusWorkflowId={nativeKeys.focusWorkflowId ?? undefined}
        isInventoryRefreshing={nativeKeys.isLoading}
      />

      <AccountKeyResourceDeleteDialog
        nativeKeys={nativeKeys}
        accounts={displayData}
        getProfileForLocator={getProfileForLocator}
      />

      <OneTimeSecretDialog
        isOpen={nativeKeys.createdSecret !== null}
        result={nativeKeys.createdSecret}
        onClose={nativeKeys.closeCreatedSecret}
        saveAction={
          nativeKeys.createdSecret?.secretAvailability ===
          secretAvailability.Recoverable
            ? undefined
            : nativeOneTimeSaveAction
        }
        description={
          nativeKeys.createdSecret && createdKeyFlow
            ? createdKeyFlow.description(
                t,
                nativeKeys.createdSecret.displayName,
              )
            : undefined
        }
        nextAction={
          createdKeyFlow
            ? {
                label: createdKeyFlow.continueLabel(t),
                disabled: nativeKeys.isLoading || nativeKeys.freshReadRequired,
                onContinue: () => {
                  const result = nativeKeys.createdSecret
                  if (
                    result?.correlation.kind !==
                    correlationKinds.AccountKeyResource
                  )
                    return
                  const ref = result.correlation.ref
                  nativeKeys.closeCreatedSecret()
                  void nativeKeys.openEdit(ref, createdKeyFlow.continueIntent)
                },
              }
            : undefined
        }
        onCopyResult={nativeKeys.recordCreatedSecretCopyResult}
        onSaveResult={nativeKeys.recordCreatedSecretSaveResult}
        focusWorkflowId={nativeKeys.focusWorkflowId ?? undefined}
      />

      {keyProvisioning.dialog}
      <NewApiManagedVerificationDialog
        isOpen={verification.dialogState.isOpen}
        step={verification.dialogState.step}
        request={verification.dialogState.request}
        code={verification.dialogState.code}
        errorMessage={verification.dialogState.errorMessage}
        isBusy={verification.dialogState.isBusy}
        busyMessage={verification.dialogState.busyMessage}
        onCodeChange={verification.setCode}
        onClose={verification.closeDialog}
        onSubmit={verification.submitCode}
        onRetry={verification.retryVerification}
        onOpenSite={verification.openBaseUrl}
        onUpdateRequestConfig={verification.patchRequestConfig}
      />
    </div>
  )
}

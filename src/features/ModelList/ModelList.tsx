import { Cpu, KeyRound, RefreshCw, TrendingDown } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef } from "react"
import { useTranslation } from "react-i18next"

import { PageHeader } from "~/components/PageHeader"
import Tooltip from "~/components/Tooltip"
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  IconButton,
  TabsContent,
} from "~/components/ui"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { ProductAnalyticsScope } from "~/contexts/ProductAnalyticsScopeContext"
import { VerifyApiCredentialProfileDialog } from "~/features/ApiCredentialProfiles/verification/VerifyApiCredentialProfileDialog"
import { useModelCardPreview } from "~/features/DevPanel/useModelCardPreview"
import { AccountSelector } from "~/features/ModelList/catalog/AccountSelector"
import { AccountSummaryBar } from "~/features/ModelList/catalog/AccountSummaryBar"
import { hasUnresolvedKeyGroup } from "~/features/ModelList/catalog/catalogModelCounts"
import {
  MODEL_MANAGEMENT_SOURCE_KINDS,
  supportsModelCurrencyPricing,
} from "~/features/ModelList/catalog/modelManagementSources"
import { ModelSourceUrlActions } from "~/features/ModelList/catalog/ModelSourceUrlActions"
import { PersonalizedCatalogFallbackNotice } from "~/features/ModelList/catalog/PersonalizedCatalogFallbackNotice"
import { ProviderTabs } from "~/features/ModelList/catalog/ProviderTabs"
import { useModelListData } from "~/features/ModelList/catalog/useModelListData"
import { ControlPanel } from "~/features/ModelList/filtering/ControlPanel"
import type { ControlPanelProps } from "~/features/ModelList/filtering/ControlPanel.types"
import {
  isModelListPriceSortMode,
  MODEL_LIST_SORT_MODES,
} from "~/features/ModelList/filtering/sortModes"
import ModelKeyDialog from "~/features/ModelList/keySelection"
import { ActiveFallbackBar } from "~/features/ModelList/presentation/ActiveFallbackBar"
import { getPrimarySource } from "~/features/ModelList/presentation/FallbackKeys"
import { Footer } from "~/features/ModelList/presentation/Footer"
import { ModelDisplay } from "~/features/ModelList/presentation/ModelDisplay"
import {
  StatusIndicator,
  UnsupportedSourceActions,
} from "~/features/ModelList/presentation/StatusIndicator"
import { useModelListSourcePresentation } from "~/features/ModelList/presentation/useModelListSourcePresentation"
import { MODEL_LIST_BILLING_MODES } from "~/features/ModelList/pricing/billingModes"
import { PricingDiagnostics } from "~/features/ModelList/pricing/PricingDiagnosticsPanel"
import { LivePricingFieldAudit } from "~/features/ModelList/pricing/PricingFieldAudit"
import { PricingScenarioNavigation } from "~/features/ModelList/pricing/pricingScenarioNavigation"
import { BatchVerifyModelsDialog } from "~/features/ModelList/verification/BatchVerifyModelsDialog"
import { useModelListVerificationResults } from "~/features/ModelList/verification/useModelListVerificationResults"
import { useModelListVerificationWorkflow } from "~/features/ModelList/verification/useModelListVerificationWorkflow"
import { DEFAULT_MODEL_LIST_VERIFICATION_RESULT_FILTERS } from "~/features/ModelList/verification/verificationResultFilters"
import { VerifyApiDialog } from "~/features/Verification/api"
import { VerifyCliSupportDialog } from "~/features/Verification/cli"
import { cn } from "~/lib/utils"
import { isAccountVisiblePlazaModelList } from "~/services/accounts/accountSiteProfile/modelList"
import { MODEL_VENDOR_FILTER_VALUES } from "~/services/models/modelVendor"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import { revealNavigationTarget } from "~/utils/dom/navigationTarget"
import { openKeysPage } from "~/utils/navigation"
import { pushWithinOptionsPage } from "~/utils/navigation/optionsPage"

import { ModelToolbar } from "./filtering/ModelToolbar"
import { ScenarioOfferSummary } from "./pricing/ScenarioOfferSummary"
import { MODEL_LIST_TEST_IDS } from "./testIds"

/**
 * Model list page showing pricing details with filtering by account, provider, and group.
 * @param props Component props containing optional route params.
 * @param props.routeParams Optional route parameters provided by the router.
 * @returns Page layout with controls, tabs, and model display.
 */
export default function ModelList(props: {
  routeParams?: Record<string, string>
}) {
  const { routeParams } = props
  const { t } = useTranslation([
    "modelList",
    "account",
    "apiCredentialProfiles",
    "common",
  ])
  const modelResultsRef = useRef<HTMLDivElement>(null)
  const modelListData = useModelListData(routeParams)
  const {
    profiles,
    isSourceLoading,
    selectedSource,
    currentAccount,
    sourceCapabilities,
    pricingData,
    selectedSourceValue,
    searchTerm,
    setSearchTerm,
    setSelectedProvider,
    sortMode,
    setSortMode,
    pricingScenarioSettings,
    setPricingScenarioSettings,
    priceComparisonPresetId,
    setPriceComparisonPresetId,
    priceComparisonWeights,
    setPriceComparisonWeights,
    selectedBillingMode,
    setSelectedBillingMode,
    showFreeModelsOnly,
    setShowFreeModelsOnly,
    selectedModelCapabilities,
    setSelectedModelCapabilities,
    selectedGroups,
    setSelectedGroups,
    allAccountsExcludedGroupsByAccountId,
    setAllAccountsExcludedGroupsByAccountId,
    setAllAccountsFilterAccountIds,

    modelGroupOverrides,
    setModelGroupOverrides,
    expandGroups,
    setExpandGroups,

    // Display options
    showUnavailableModels,
    setShowUnavailableModels,
    target,
    currencyDisplay,
    setCurrencyDisplay,
    showConvertedPrice,
    setShowConvertedPrice,
    showEndpointTypes,
    setShowEndpointTypes,
    selectedVerificationResults,
    setSelectedVerificationResults,

    // Data state
    totalModels,
    missingPriceCount,
    nativeOnlyPriceCount,
    dataUpdatedAt,
    isLoading,
    dataFormatError,
    unsupportedSource,
    loadErrorMessage,
    authenticationExpired,
    isBrowserProofError,
    accountFallback,
    personalizedCatalogFallback,
    isFallbackCatalogActive,
    isProviderCatalogFallbackActive,

    filteredModels,
    vendorCatalog,
    unclassifiedVendorCount,
    effectiveSelectedVendor,
    shouldRepairSelectedVendor,
    allVendorsFilteredCount,
    getFreeRecoveryCandidates,
    getFilteredModels,
    getFilteredResultCount,
    availableGroups,
    singleSourceGroupRatios,
    singleSourceGroupDisplayNames,
    availableAccountGroupsByAccountId,
    availableAccountGroupOptionsByAccountId,
    supportsModelCapabilityFilter,
    modelCapabilityMetadataCoverage,

    // Operations
    loadPricingData,
    allAccountsFilterAccountIds,
  } = modelListData
  const resetModelFilters = useCallback(() => {
    setSearchTerm("")
    setSelectedGroups([])
  }, [setSearchTerm, setSelectedGroups])
  const showUnavailableModelsAction = useCallback(
    () => setShowUnavailableModels(true),
    [setShowUnavailableModels],
  )

  useEffect(() => {
    if (!shouldRepairSelectedVendor) return
    setSelectedProvider(MODEL_VENDOR_FILTER_VALUES.All)
  }, [setSelectedProvider, shouldRepairSelectedVendor])

  const {
    sortedAccounts,
    handleSelectedSourceValueChange,
    handleGroupClick,
    isAllAccountsScope,
    shouldShowPriceComparisonAction,
    handleEnablePriceComparison,
    modelDisplayGroupSelectionScope,
    isModelGroupSelectionInteractive,
    handleAccountSummaryClick,
    hasModelData,
    shouldShowRefreshAction,
    shouldShowHeaderActions,
    hasInferenceRouteFallback,
    shouldShowSourceSetupEmptyState,
    shouldShowSourceSelectionEmptyState,
    providerCatalogFallbackAccounts,
    accountSummaryItems,
  } = useModelListSourcePresentation(modelListData)
  const {
    displayedModels,
    getDisplayedResultCount,
    recoverableFreeConflict,
    verificationSummariesByKey,
  } = useModelListVerificationResults({
    searchTerm,
    showFreeModelsOnly,
    filteredModels,
    selectedVerificationResults,
    sortMode,
    getFreeRecoveryCandidates,
    getFilteredModels,
    getFilteredResultCount,
  })
  const priceDisplay = useMemo(
    () => ({ target, showReference: showConvertedPrice }),
    [target, showConvertedPrice],
  )

  const hasHiddenUnavailableModels = useMemo(() => {
    if (
      showUnavailableModels ||
      filteredModels.length > 0 ||
      searchTerm.trim().length > 0 ||
      typeof getFilteredModels !== "function"
    ) {
      return false
    }
    return getFilteredModels({ showUnavailableModels: true }).length > 0
  }, [
    filteredModels.length,
    getFilteredModels,
    searchTerm,
    showUnavailableModels,
  ])
  const hasAccountVisiblePlazaCatalog = currentAccount
    ? isAccountVisiblePlazaModelList(currentAccount.siteType)
    : false
  const hasRetainedError =
    selectedSource?.kind !== MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS &&
    hasModelData &&
    (dataFormatError ||
      loadErrorMessage !== null ||
      (isLoading && isBrowserProofError))

  const {
    verifyContext,
    modelCatalog,
    verifyCliContext,
    verifyProfileContext,
    modelKeyContext,
    batchVerifyContext,
    handleVerifyModel,
    handleVerifyCliSupport,
    handleOpenModelKeyDialog,
    handleManageVerifyModelKey,
    handleCloseModelKeyDialog,
    handleOpenBatchVerify,
    canBatchVerifyModels,
    handleCloseModelVerification,
    handleCloseCliVerification,
    handleCloseProfileVerification,
    handleCloseBatchVerification,
  } = useModelListVerificationWorkflow({
    pricingContexts: modelListData.pricingContexts,
    pricingData,
    displayedModels,
    selectedSource,
    sourceCapabilities,
  })

  const handleOpenAccountManagement = useCallback(() => {
    pushWithinOptionsPage(`#${MENU_ITEM_IDS.ACCOUNT}`)
  }, [])

  const handleOpenApiCredentialProfiles = useCallback(() => {
    pushWithinOptionsPage(`#${MENU_ITEM_IDS.API_CREDENTIAL_PROFILES}`)
  }, [])

  const handleOpenSelectedAccountKeys = useCallback((accountId: string) => {
    void openKeysPage(accountId)
  }, [])

  const handleConfigurePricing = useCallback(() => {
    if (!isModelListPriceSortMode(sortMode))
      setSortMode(MODEL_LIST_SORT_MODES.MODEL_CHEAPEST_FIRST)
  }, [sortMode, setSortMode])

  const handleClearModelFilters = useCallback(() => {
    setSearchTerm("")
    setSelectedProvider(MODEL_VENDOR_FILTER_VALUES.All)
    setSelectedGroups([])
    setAllAccountsFilterAccountIds([])
    setAllAccountsExcludedGroupsByAccountId({})
    setSelectedModelCapabilities([])
    setSelectedBillingMode(MODEL_LIST_BILLING_MODES.ALL)
    setShowFreeModelsOnly(false)
    setShowUnavailableModels(false)
    setSelectedVerificationResults(
      DEFAULT_MODEL_LIST_VERIFICATION_RESULT_FILTERS,
    )
  }, [
    setAllAccountsExcludedGroupsByAccountId,
    setAllAccountsFilterAccountIds,
    setSelectedBillingMode,
    setSelectedGroups,
    setSelectedModelCapabilities,
    setSelectedProvider,
    setSelectedVerificationResults,
    setSearchTerm,
    setShowFreeModelsOnly,
    setShowUnavailableModels,
  ])
  const modelDisplayEmptyState = useMemo(
    () => ({
      hasSourceModels: totalModels > 0,
      recoverableFreeConflict,
    }),
    [totalModels, recoverableFreeConflict],
  )

  const handleModelGroupChange = useCallback(
    (itemKey: string, group: string | undefined) => {
      setModelGroupOverrides((previous) => {
        const next = { ...previous }
        if (group === undefined) delete next[itemKey]
        else next[itemKey] = group
        return next
      })
    },
    [setModelGroupOverrides],
  )

  const handleJumpToResults = useCallback(() => {
    if (modelResultsRef.current) {
      revealNavigationTarget(modelResultsRef.current, {
        focus: true,
        behavior: "smooth",
      })
    }
  }, [])

  const duplicateAccountNames = useMemo(() => {
    const seen = new Set<string>()
    const duplicates = new Set<string>()
    for (const { name } of sortedAccounts) {
      if (seen.has(name)) duplicates.add(name)
      seen.add(name)
    }
    return duplicates
  }, [sortedAccounts])

  const preview = useModelCardPreview()
  if (preview) return preview

  const renderModelDisplay = () => (
    <ModelDisplay
      modelGroupOverrides={modelGroupOverrides}
      onModelGroupChange={
        (isAllAccountsScope && !expandGroups) ||
        selectedSource?.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT
          ? handleModelGroupChange
          : undefined
      }
      excludedGroupsByAccountId={
        isAllAccountsScope ? allAccountsExcludedGroupsByAccountId : undefined
      }
      selectedGroups={isAllAccountsScope ? undefined : selectedGroups}
      onCatalogChanged={loadPricingData}
      models={displayedModels}
      isEmptyCatalog={totalModels === 0}
      hasHiddenUnavailableModels={hasHiddenUnavailableModels}
      duplicateAccountNames={duplicateAccountNames}
      filteredAccountIds={allAccountsFilterAccountIds}
      selectedAccountId={
        selectedSource?.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT
          ? selectedSource.account.id
          : undefined
      }
      verificationSummariesByKey={verificationSummariesByKey}
      onVerifyModel={handleVerifyModel}
      onVerifyCliSupport={handleVerifyCliSupport}
      onOpenModelKeyDialog={handleOpenModelKeyDialog}
      onFilterAccount={
        selectedSource?.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS &&
        accountSummaryItems.length > 1
          ? handleAccountSummaryClick
          : undefined
      }
      priceDisplay={priceDisplay}
      showEndpointTypes={showEndpointTypes}
      isPriceComparisonActive={isModelListPriceSortMode(sortMode)}
      showPriceComparisonGroups={
        isAllAccountsScope &&
        sortMode === MODEL_LIST_SORT_MODES.MODEL_CHEAPEST_FIRST
      }
      handleGroupClick={handleGroupClick}
      groupSelectionScope={modelDisplayGroupSelectionScope}
      isGroupSelectionInteractive={isModelGroupSelectionInteractive}
      displayCapabilities={sourceCapabilities}
      emptyState={
        hasHiddenUnavailableModels ? undefined : modelDisplayEmptyState
      }
    />
  )

  const showControls = selectedSource && hasModelData && totalModels > 0
  const accountSummary = selectedSource?.kind ===
    MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS &&
    sourceCapabilities.supportsAccountSummary &&
    accountSummaryItems.length > 0 && (
      <AccountSummaryBar
        items={accountSummaryItems}
        fallbackAccounts={providerCatalogFallbackAccounts}
        activeAccountIds={allAccountsFilterAccountIds}
        onAccountClick={handleAccountSummaryClick}
        // A successful catalog can be empty. Only a total failure already
        // has the same retry scope in the page-level error action.
        onRetry={
          isLoading || modelListData.pricingContexts.length > 0
            ? modelListData.retryFailedAccounts
            : undefined
        }
      />
    )
  const hasAccountIssues =
    providerCatalogFallbackAccounts.length > 0 ||
    accountSummaryItems.some((item) => item.errorType || item.isLoading)
  const accountFilters = !hasAccountIssues && accountSummary
  const scopeChips =
    isAllAccountsScope && !accountFilters
      ? accountSummaryItems
          .filter((item) =>
            allAccountsFilterAccountIds.includes(item.accountId),
          )
          .map((item) => ({
            label:
              allAccountsFilterAccountIds.length === 1
                ? t("accountSummary.only", { name: item.name })
                : item.name,
            clear: () => handleAccountSummaryClick(item.accountId),
          }))
      : []
  if (
    isAllAccountsScope &&
    Object.values(allAccountsExcludedGroupsByAccountId).some(
      (groups) => groups.length,
    )
  )
    scopeChips.push({
      label: t("accountGroupFilter.title"),
      clear: () => setAllAccountsExcludedGroupsByAccountId({}),
    })
  if (
    effectiveSelectedVendor &&
    effectiveSelectedVendor !== MODEL_VENDOR_FILTER_VALUES.All
  )
    scopeChips.push({
      label:
        vendorCatalog.find((v) => v.key === effectiveSelectedVendor)?.label ??
        t("providerTabs.unclassified"),
      clear: () => setSelectedProvider(MODEL_VENDOR_FILTER_VALUES.All),
    })
  const renderToolbar = (tabs: ControlPanelProps["providerTabs"]) =>
    showControls ? (
      <ModelToolbar>
        <ControlPanel
          providerTabs={tabs}
          accountFilters={accountFilters}
          hasActiveAccountFilters={
            isAllAccountsScope && allAccountsFilterAccountIds.length > 0
          }
          showUnavailableModels={showUnavailableModels}
          setShowUnavailableModels={setShowUnavailableModels}
          selectedSource={selectedSource}
          sourceCapabilities={sourceCapabilities}
          selectedSourceValue={selectedSourceValue}
          searchTerm={searchTerm}
          setSearchTerm={setSearchTerm}
          sortMode={sortMode}
          setSortMode={setSortMode}
          priceComparisonPresetId={priceComparisonPresetId}
          setPriceComparisonPresetId={setPriceComparisonPresetId}
          pricingScenarioSettings={pricingScenarioSettings}
          setPricingScenarioSettings={setPricingScenarioSettings}
          priceComparisonWeights={priceComparisonWeights}
          setPriceComparisonWeights={setPriceComparisonWeights}
          selectedBillingMode={selectedBillingMode}
          setSelectedBillingMode={setSelectedBillingMode}
          showFreeModelsOnly={showFreeModelsOnly}
          setShowFreeModelsOnly={setShowFreeModelsOnly}
          supportsModelCapabilityFilter={supportsModelCapabilityFilter}
          modelCapabilityMetadataCoverage={modelCapabilityMetadataCoverage}
          selectedModelCapabilities={selectedModelCapabilities}
          setSelectedModelCapabilities={setSelectedModelCapabilities}
          selectedGroups={selectedGroups}
          setSelectedGroups={setSelectedGroups}
          availableGroups={availableGroups}
          singleSourceGroupRatios={singleSourceGroupRatios}
          singleSourceGroupDisplayNames={singleSourceGroupDisplayNames}
          currencyDisplay={currencyDisplay}
          setCurrencyDisplay={setCurrencyDisplay}
          showConvertedPrice={showConvertedPrice}
          setShowConvertedPrice={setShowConvertedPrice}
          expandGroups={expandGroups}
          setExpandGroups={setExpandGroups}
          showEndpointTypes={showEndpointTypes}
          setShowEndpointTypes={setShowEndpointTypes}
          totalModels={totalModels}
          nativeOnlyPriceCount={nativeOnlyPriceCount}
          missingPriceCount={
            sourceCapabilities.supportsPricing ? missingPriceCount : 0
          }
          filteredModels={displayedModels}
          getFilteredResultCount={getDisplayedResultCount}
          onJumpToResults={handleJumpToResults}
          selectedVerificationResults={selectedVerificationResults}
          setSelectedVerificationResults={setSelectedVerificationResults}
          onBatchVerifyModels={
            canBatchVerifyModels ? handleOpenBatchVerify : undefined
          }
          defaultCurrency={modelListData.defaultCurrency}
          onClearFilters={handleClearModelFilters}
          scopeChips={scopeChips}
          scenarioPreview={
            isAllAccountsScope && (
              <ScenarioOfferSummary
                duplicateAccountNames={duplicateAccountNames}
                models={displayedModels}
                priceDisplay={priceDisplay}
              />
            )
          }
        />

        {hasHiddenUnavailableModels && (
          <div className="mt-1 flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={showUnavailableModelsAction}
            >
              {t("showUnavailableModels")}
            </Button>
            {selectedGroups.length > 0 && (
              <Button size="sm" variant="link" onClick={resetModelFilters}>
                {t("resetFilters")}
              </Button>
            )}
          </div>
        )}
        {hasAccountIssues && accountSummary}
      </ModelToolbar>
    ) : (
      accountSummary
    )
  const page = (
    <div
      className="px-4 py-density-2 sm:px-6 sm:py-density-3"
      data-testid={MODEL_LIST_TEST_IDS.page}
      data-model-source={selectedSourceValue}
      aria-busy={isLoading || undefined}
      data-options-page-pending={isSourceLoading ? "" : undefined}
    >
      <PageHeader
        icon={Cpu}
        title={
          <Tooltip
            content={t("description")}
            includeAccessibleDescription={false}
            anchorAsChild
          >
            <span>{t("title")}</span>
          </Tooltip>
        }
        titleActionsTestId={MODEL_LIST_TEST_IDS.titleActions}
        spacing="none"
        className={cn(
          !hasModelData && "mb-2",
          shouldShowSourceSelectionEmptyState && "gap-y-3",
        )}
        actionsBeforeChildren={shouldShowSourceSelectionEmptyState}
        actions={
          shouldShowSourceSetupEmptyState ? (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={handleOpenAccountManagement}
                data-testid={MODEL_LIST_TEST_IDS.addFirstAccountButton}
              >
                {t("account:title")}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={handleOpenApiCredentialProfiles}
                data-testid={MODEL_LIST_TEST_IDS.addApiCredentialProfileButton}
              >
                {t("apiCredentialProfiles:title")}
              </Button>
            </>
          ) : unsupportedSource &&
            !hasModelData &&
            !isLoading &&
            selectedSource?.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT &&
            currentAccount ? (
            <UnsupportedSourceActions currentAccount={currentAccount} />
          ) : shouldShowHeaderActions ? (
            <ProductAnalyticsScope
              entrypoint={PRODUCT_ANALYTICS_ENTRYPOINTS.Options}
              featureId={PRODUCT_ANALYTICS_FEATURE_IDS.ModelList}
              surfaceId={PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListPage}
            >
              {shouldShowRefreshAction && !hasRetainedError && (
                <Button
                  size="sm"
                  onClick={loadPricingData}
                  variant="secondary"
                  leftIcon={<RefreshCw className="h-4 w-4" />}
                  aria-label={
                    isLoading ? t("common:status.refreshing") : t("refreshData")
                  }
                  className="max-sm:px-2"
                  loading={isLoading}
                  analyticsAction={
                    PRODUCT_ANALYTICS_ACTION_IDS.RefreshModelPricingData
                  }
                >
                  <span className="max-sm:hidden">
                    {isLoading
                      ? t("common:status.refreshing")
                      : t("refreshData")}
                  </span>
                </Button>
              )}
              {shouldShowPriceComparisonAction &&
                (!selectedSource ||
                  (selectedSource.kind ===
                    MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT &&
                    modelListData.accounts.length > 1 &&
                    totalModels > 0) ||
                  displayedModels.length > 0 ||
                  totalModels > missingPriceCount ||
                  (hasModelData &&
                    !hasAccountVisiblePlazaCatalog &&
                    !isAllAccountsScope &&
                    totalModels === 0)) && (
                  <Tooltip
                    content={t("comparison.tooltip")}
                    {...(shouldShowSourceSelectionEmptyState
                      ? {
                          position: "top-end",
                          // Leave the menu visible without forcing longer translations below the button.
                          className:
                            "[&:lang(zh)]:max-w-[min(90vw,18rem)] max-sm:[&:lang(en)]:py-0.5 max-sm:[&:lang(en)]:leading-tight",
                        }
                      : { wrapperClassName: "contents" })}
                  >
                    <Button
                      size="sm"
                      type="button"
                      variant="default"
                      data-testid={
                        MODEL_LIST_TEST_IDS.headerPriceComparisonButton
                      }
                      leftIcon={<TrendingDown className="h-4 w-4" />}
                      onClick={handleEnablePriceComparison}
                    >
                      {t("comparison.cta")}
                    </Button>
                  </Tooltip>
                )}
            </ProductAnalyticsScope>
          ) : undefined
        }
      >
        {!shouldShowSourceSetupEmptyState && (
          <AccountSelector
            showLabel={shouldShowSourceSelectionEmptyState}
            selectedSourceValue={selectedSourceValue}
            sourceActions={
              selectedSource?.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT ? (
                <ProductAnalyticsScope
                  entrypoint={PRODUCT_ANALYTICS_ENTRYPOINTS.Options}
                  featureId={PRODUCT_ANALYTICS_FEATURE_IDS.ModelList}
                  surfaceId={PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListPage}
                >
                  <Tooltip content={t("actions.openSelectedAccountKeys")}>
                    <IconButton
                      type="button"
                      onClick={() =>
                        handleOpenSelectedAccountKeys(selectedSource.account.id)
                      }
                      size="sm"
                      variant="outline"
                      aria-label={t("actions.openSelectedAccountKeys")}
                      data-testid={
                        MODEL_LIST_TEST_IDS.openSelectedAccountKeysButton
                      }
                      analyticsAction={
                        PRODUCT_ANALYTICS_ACTION_IDS.OpenAccountKeyManagementFromModel
                      }
                    >
                      <KeyRound className="h-4 w-4" />
                    </IconButton>
                  </Tooltip>
                  <ModelSourceUrlActions source={selectedSource} inSelector />
                </ProductAnalyticsScope>
              ) : undefined
            }
            setSelectedSourceValue={handleSelectedSourceValueChange}
            accounts={sortedAccounts}
            profiles={profiles}
            showAllAccountsGroupFilter={isAllAccountsScope}
            availableAccountGroupsByAccountId={
              availableAccountGroupsByAccountId
            }
            availableAccountGroupOptionsByAccountId={
              availableAccountGroupOptionsByAccountId
            }
            allAccountsExcludedGroupsByAccountId={
              allAccountsExcludedGroupsByAccountId
            }
            setAllAccountsExcludedGroupsByAccountId={
              setAllAccountsExcludedGroupsByAccountId
            }
          />
        )}
      </PageHeader>
      {!hasModelData && accountSummary}
      {(import.meta.env.MODE === "development" ||
        import.meta.env.MODE === "test") && <LivePricingFieldAudit />}
      {shouldShowSourceSetupEmptyState ? (
        <EmptyState
          icon={<Cpu className="h-12 w-12" />}
          title={t("modelList:noSourcesTitle")}
          description={t("modelList:noSourcesDescription")}
        />
      ) : null}

      {shouldShowSourceSelectionEmptyState ? (
        <EmptyState
          icon={<Cpu className="h-12 w-12" />}
          title={t("modelList:pleaseSelectSource")}
          description={t("modelList:selectSourceToContinue")}
        />
      ) : null}

      {selectedSource &&
        !hasModelData &&
        (!hasAccountVisiblePlazaCatalog ||
          isLoading ||
          dataFormatError ||
          unsupportedSource ||
          loadErrorMessage) && (
          <StatusIndicator
            selectedSource={selectedSource}
            isLoading={isLoading}
            dataFormatError={dataFormatError}
            unsupportedSource={unsupportedSource}
            loadErrorMessage={loadErrorMessage}
            authenticationExpired={authenticationExpired}
            isBrowserProofError={isBrowserProofError}
            currentAccount={currentAccount}
            loadPricingData={loadPricingData}
            accountFallback={accountFallback}
          />
        )}

      {selectedSource && hasModelData && (
        <ProviderTabs
          renderToolbar={renderToolbar}
          vendorCatalog={vendorCatalog}
          effectiveSelectedVendor={effectiveSelectedVendor}
          setSelectedProvider={setSelectedProvider}
          allVendorsFilteredCount={allVendorsFilteredCount}
          unclassifiedVendorCount={unclassifiedVendorCount}
        >
          {hasRetainedError && (
            <StatusIndicator
              selectedSource={selectedSource}
              isLoading={isLoading}
              dataFormatError={dataFormatError}
              unsupportedSource={false}
              loadErrorMessage={loadErrorMessage}
              isBrowserProofError={isBrowserProofError}
              currentAccount={currentAccount}
              loadPricingData={accountFallback?.retryPrimary ?? loadPricingData}
              accountFallback={null}
              retainedData
              dataUpdatedAt={dataUpdatedAt}
            />
          )}
          {personalizedCatalogFallback && (
            <PersonalizedCatalogFallbackNotice
              fallback={personalizedCatalogFallback}
            />
          )}

          {isFallbackCatalogActive && hasUnresolvedKeyGroup(pricingData) && (
            <Alert
              variant="warning"
              className="mb-density-6"
              title={t("unavailablePriceReasons.keyGroupUnknownTitle")}
              description={t("unavailablePriceReasons.keyGroupUnknown")}
            />
          )}

          {hasInferenceRouteFallback && (
            <Alert
              variant="warning"
              className="mb-density-6"
              title={t("inferenceRouteFallbackNotice.title")}
              description={t("inferenceRouteFallbackNotice.description")}
            />
          )}

          {isProviderCatalogFallbackActive && !accountSummary && (
            <Alert
              variant="warning"
              className="mb-density-6"
              title={t("providerCatalogFallbackNotice.title")}
              description={t(
                selectedSource.kind ===
                  MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS
                  ? "providerCatalogFallbackNotice.allAccountsDescription"
                  : "providerCatalogFallbackNotice.description",
              )}
            >
              {selectedSource.kind ===
                MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS && (
                <ul className="mt-2 flex flex-wrap gap-2">
                  {providerCatalogFallbackAccounts.map((account) => (
                    <li key={account.id} className="max-w-full break-words">
                      <Badge
                        variant="warning"
                        className="max-w-full break-words whitespace-normal"
                      >
                        {account.name}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </Alert>
          )}

          {verifyContext && (
            <VerifyApiDialog
              isOpen={true}
              onClose={handleCloseModelVerification}
              account={verifyContext.account}
              initialModelId={verifyContext.modelId}
              initialModelsOnly={verifyContext.modelsOnly}
              modelCatalog={modelCatalog}
              initialSupportedEndpointTypes={
                verifyContext.supportedEndpointTypes
              }
              modelEnableGroups={verifyContext.compatibleGroups}
              onManageModelKey={handleManageVerifyModelKey}
            />
          )}

          {verifyCliContext && (
            <>
              {verifyCliContext.source.kind ===
              MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT ? (
                <VerifyCliSupportDialog
                  isOpen={true}
                  onClose={handleCloseCliVerification}
                  account={verifyCliContext.source.account}
                  modelCatalog={modelCatalog}
                  initialModelId={verifyCliContext.modelId}
                  modelEnableGroups={verifyCliContext.compatibleGroups}
                />
              ) : (
                <VerifyCliSupportDialog
                  isOpen={true}
                  onClose={handleCloseCliVerification}
                  profile={verifyCliContext.source.profile}
                  initialModelId={verifyCliContext.modelId}
                />
              )}
            </>
          )}

          {verifyProfileContext && (
            <VerifyApiCredentialProfileDialog
              isOpen={true}
              onClose={handleCloseProfileVerification}
              profile={verifyProfileContext.profile}
              initialModelId={verifyProfileContext.modelId}
              initialSupportedEndpointTypes={
                verifyProfileContext.supportedEndpointTypes
              }
            />
          )}

          {modelKeyContext && (
            <ModelKeyDialog
              isOpen={true}
              onClose={handleCloseModelKeyDialog}
              account={modelKeyContext.account}
              modelId={modelKeyContext.modelId}
              modelEnableGroups={modelKeyContext.creationGroups}
              compatibleGroups={modelKeyContext.compatibleGroups}
              groupDisplayNames={modelKeyContext.groupDisplayNames}
            />
          )}

          {batchVerifyContext && (
            <BatchVerifyModelsDialog
              isOpen={true}
              onClose={handleCloseBatchVerification}
              items={batchVerifyContext.items}
            />
          )}

          {isFallbackCatalogActive && currentAccount && accountFallback && (
            <ActiveFallbackBar
              accountId={currentAccount.id}
              primarySource={getPrimarySource(
                t,
                accountFallback.statusScope,
                hasAccountVisiblePlazaCatalog,
              )}
              fallback={accountFallback}
              supportsPricing={sourceCapabilities.supportsPricing}
              isLoading={isLoading}
            />
          )}
          <PricingDiagnostics
            models={displayedModels}
            onLocate={setSearchTerm}
          />

          <div
            className="scroll-mt-[calc(var(--options-header-height)+var(--model-toolbar-height,0px))]"
            ref={modelResultsRef}
            tabIndex={-1}
            role="region"
            aria-label={t("searchResults")}
            aria-busy={
              accountFallback?.isActive && accountFallback.isLoadingCatalog
                ? "true"
                : undefined
            }
          >
            {!hasAccountVisiblePlazaCatalog ||
            (totalModels > 0 && allVendorsFilteredCount > 0) ? (
              <>
                <TabsContent value={MODEL_VENDOR_FILTER_VALUES.All}>
                  {renderModelDisplay()}
                </TabsContent>
                {vendorCatalog.map((vendor) => (
                  <TabsContent key={vendor.key} value={vendor.key}>
                    {renderModelDisplay()}
                  </TabsContent>
                ))}
                {unclassifiedVendorCount > 0 && (
                  <TabsContent value={MODEL_VENDOR_FILTER_VALUES.Unclassified}>
                    {renderModelDisplay()}
                  </TabsContent>
                )}
              </>
            ) : (
              renderModelDisplay()
            )}
          </div>

          {totalModels > 0 && displayedModels.length > 0 && (
            <Footer
              showPricingNote={supportsModelCurrencyPricing(sourceCapabilities)}
            />
          )}
        </ProviderTabs>
      )}
    </div>
  )
  return (
    <PricingScenarioNavigation onConfigure={handleConfigurePricing}>
      {page}
    </PricingScenarioNavigation>
  )
}

import {
  ArrowDown,
  Copy,
  Cpu,
  FlaskConical,
  Search,
  TrendingDown,
} from "lucide-react"
import { useTranslation } from "react-i18next"

import { HelpHintIcon } from "~/components/icons/productIcons"
import Tooltip from "~/components/Tooltip"
import {
  Alert,
  Button,
  Card,
  CardContent,
  CompactMultiSelect,
  FormField,
  Input,
  Label,
  SearchableSelect,
  Switch,
} from "~/components/ui"
import { InlineMessage } from "~/components/ui/InlineMessage"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select"
import { CURRENCY_DISPLAY_MODES, isSupportedCurrency } from "~/constants/money"
import { ProductAnalyticsScope } from "~/contexts/ProductAnalyticsScopeContext"
import { hasOnlyUnpricedModels } from "~/features/ModelList/catalog/catalogModelCounts"
import {
  MODEL_LIST_GROUP_SEMANTICS,
  supportsModelCurrencyPricing,
} from "~/features/ModelList/catalog/modelManagementSources"
import type { ControlPanelProps } from "~/features/ModelList/filtering/ControlPanel.types"
import { isModelListPriceSortMode } from "~/features/ModelList/filtering/sortModes"
import { useModelListFilterViewModel } from "~/features/ModelList/filtering/useModelListFilterViewModel"
import { resolvePriceCurrencies } from "~/features/ModelList/presentation/priceDisplay"
import {
  DEFAULT_MODEL_PRICE_COMPARISON_PRESET_ID,
  DEFAULT_MODEL_PRICE_COMPARISON_WEIGHTS,
} from "~/features/ModelList/pricing/priceComparison"
import { PriceComparisonControls } from "~/features/ModelList/pricing/PriceComparisonControls"
import { PricingScenarioControls } from "~/features/ModelList/pricing/PricingScenarioControls"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import { DEFAULT_MODEL_LIST_VERIFICATION_RESULT_FILTERS } from "~/features/ModelList/verification/verificationResultFilters"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"

/**
 * Top control strip for searching, filtering, and display options.
 * @param props Component props bundle.
 * @param props.expandGroups Show each account group as a separate offer.
 * @param props.setExpandGroups Setter for group expansion.
 * @param props.onJumpToResults Moves focus to the filtered list.
 * @param props.showUnavailableModels Whether unavailable models are included.
 * @param props.setShowUnavailableModels Setter for unavailable model visibility.
 * @param props.selectedSource Active model-management source.
 * @param props.sourceCapabilities Capability flags for the active source.
 * @param props.selectedSourceValue Active model-management source value.
 * @param props.setSelectedSourceValue Setter for source selection value.
 * @param props.searchTerm Current search keyword.
 * @param props.setSearchTerm Setter to update search keyword.
 * @param props.sortMode Active sort mode.
 * @param props.setSortMode Setter for sort mode.
 * @param props.pricingScenarioSettings Shared workload conditions for price comparison.
 * @param props.setPricingScenarioSettings Commits shared comparison conditions.
 * @param props.priceComparisonPresetId Active workload preset for price sorting.
 * @param props.setPriceComparisonPresetId Setter for the workload preset.
 * @param props.priceComparisonWeights Editable token-bucket comparison weights.
 * @param props.setPriceComparisonWeights Setter for comparison weights.
 * @param props.selectedVerificationResults Active verification-result filters.
 * @param props.setSelectedVerificationResults Setter for verification-result filters.
 * @param props.selectedBillingMode Active billing-mode filter value.
 * @param props.setSelectedBillingMode Setter for billing-mode filter.
 * @param props.showFreeModelsOnly Whether to show only confirmed zero-price offers.
 * @param props.setShowFreeModelsOnly Setter for the free-model filter.
 * @param props.supportsModelCapabilityFilter Whether metadata-backed capability filters are available.
 * @param props.modelCapabilityMetadataCoverage Metadata match coverage for models before capability filters.
 * @param props.selectedModelCapabilities Active model capability filter values.
 * @param props.setSelectedModelCapabilities Setter for model capability filters.
 * @param props.selectedGroups Active candidate group filter set.
 * @param props.setSelectedGroups Setter for candidate group filter set.
 * @param props.availableGroups Available group options.
 * @param props.singleSourceGroupRatios Normalized ratios used in group labels.
 * @param props.singleSourceGroupDisplayNames Display names keyed by native group identity.
 * @param props.currencyDisplay Main currency for model prices.
 * @param props.setCurrencyDisplay Changes the currency for this page only.
 * @param props.showConvertedPrice Whether to show converted reference prices.
 * @param props.setShowConvertedPrice Setter for the converted-price toggle.
 * @param props.showEndpointTypes Whether to show endpoint types.
 * @param props.setShowEndpointTypes Setter for endpoint type toggle.
 * @param props.totalModels Total models available.
 * @param props.missingPriceCount Models without prices usable for sorting and filtering.
 * @param props.nativeOnlyPriceCount Subset with a displayed native per-call charge.
 * @param props.filteredModels Currently filtered model list.
 * @param props.getFilteredResultCount Optional estimator for pending filter state.
 * @param props.onBatchVerifyModels Optional handler for batch API verification.
 * @param props.showInlinePriceComparisonAction Whether to repeat the header comparison action here.
 * @returns Card with filters, toggles, and actions.
 */
export function ControlPanel({
  expandGroups = false,
  setExpandGroups,
  showUnavailableModels = false,
  setShowUnavailableModels,
  pricingScenarioSettings,
  setPricingScenarioSettings,
  selectedSource,
  sourceCapabilities,
  selectedSourceValue = selectedSource?.value ?? "",
  setSelectedSourceValue,
  searchTerm,
  setSearchTerm,
  sortMode,
  setSortMode,
  priceComparisonPresetId = DEFAULT_MODEL_PRICE_COMPARISON_PRESET_ID,
  setPriceComparisonPresetId = () => {},
  priceComparisonWeights = DEFAULT_MODEL_PRICE_COMPARISON_WEIGHTS,
  setPriceComparisonWeights = () => {},
  selectedVerificationResults = DEFAULT_MODEL_LIST_VERIFICATION_RESULT_FILTERS,
  setSelectedVerificationResults = () => {},
  selectedBillingMode,
  setSelectedBillingMode,
  showFreeModelsOnly = false,
  setShowFreeModelsOnly,
  supportsModelCapabilityFilter = false,
  modelCapabilityMetadataCoverage,
  selectedModelCapabilities = [],
  setSelectedModelCapabilities = () => {},
  selectedGroups,
  setSelectedGroups,
  availableGroups,
  singleSourceGroupRatios,
  singleSourceGroupDisplayNames,
  currencyDisplay,
  setCurrencyDisplay,
  showConvertedPrice = true,
  setShowConvertedPrice = () => {},
  showEndpointTypes,
  setShowEndpointTypes,
  totalModels,
  missingPriceCount = 0,
  nativeOnlyPriceCount = 0,
  filteredModels,
  getFilteredResultCount,
  onJumpToResults,
  onBatchVerifyModels,
  showInlinePriceComparisonAction = true,
}: ControlPanelProps) {
  const { t } = useTranslation(["modelList", "ui", "settings"])
  const unpricedCount = missingPriceCount - nativeOnlyPriceCount
  const hasNoPriceData = hasOnlyUnpricedModels(totalModels, missingPriceCount)
  const showCurrencyControls =
    !hasNoPriceData && supportsModelCurrencyPricing(sourceCapabilities)
  const hasPublishedGroups =
    selectedSource?.groupSemantics ===
      MODEL_LIST_GROUP_SEMANTICS.PUBLISHED_CATALOG && availableGroups.length > 0
  const groupFilterLabel = hasPublishedGroups
    ? t("publishedGroupFilter.label")
    : t("userGroup")
  const groupFilterHint = hasPublishedGroups
    ? t("publishedGroupFilter.hint")
    : t("groupSelectionHint")
  const {
    isProfileSource,
    isAllAccountsSource,
    supportsSortControls,
    shouldShowPriceComparisonPrompt,
    modelCapabilityHint,
    groupOptions,
    sortOptions,
    billingModeOptions,
    modelCapabilityOptions,
    verificationResultOptions,
    handleCopyModelNames,
    handleClearSearch,
    handleSortModeChange,
    handleBillingModeChange,
    handleModelCapabilityChange,
    handleGroupSelectionChange,
    handleVerificationResultSelectionChange,
    handleEnablePriceComparison,
  } = useModelListFilterViewModel({
    selectedSource,
    sourceCapabilities,
    selectedSourceValue,
    setSelectedSourceValue,
    searchTerm,
    setSearchTerm,
    sortMode,
    setSortMode,
    selectedVerificationResults,
    setSelectedVerificationResults,
    selectedBillingMode,
    setSelectedBillingMode,
    showFreeModelsOnly,
    setShowFreeModelsOnly,
    supportsModelCapabilityFilter,
    modelCapabilityMetadataCoverage,
    selectedModelCapabilities,
    setSelectedModelCapabilities,
    selectedGroups,
    setSelectedGroups,
    availableGroups,
    singleSourceGroupRatios,
    singleSourceGroupDisplayNames,

    filteredModels,
    getFilteredResultCount,
  })
  // Keep the translated selection while other accounts are still loading.
  const availableSortOptions = hasNoPriceData
    ? sortOptions.filter(
        (option) =>
          option.value === sortMode || !isModelListPriceSortMode(option.value),
      )
    : sortOptions
  const canExpandGroups =
    (isAllAccountsSource || hasPublishedGroups) &&
    sourceCapabilities.supportsGroupFiltering
  const expandGroupLabel = hasPublishedGroups
    ? t("publishedGroupFilter.expand")
    : t("expandAccountGroups")

  const resultCount = t(
    expandGroups && canExpandGroups ? "showingGroupQuotes" : "showing",
    { count: filteredModels.length },
  )

  return (
    <Card
      className="mb-density-3 rounded-none border-x-0 border-t-0 bg-transparent shadow-none"
      data-testid={MODEL_LIST_TEST_IDS.controlPanel}
    >
      <CardContent className="[container-type:inline-size] px-0 pt-0">
        {isProfileSource && (
          <Alert
            variant="default"
            className="mb-density-4"
            title={t("profileSourceNotice.title")}
            description={t("profileSourceNotice.description")}
          />
        )}

        <div className="space-y-density-4" data-testid="model-list-filter-row">
          <section
            aria-label={t("searchModels")}
            className="border-b border-border-subtle pb-density-4 dark:border-border"
          >
            <div className="grid grid-cols-1 gap-x-3 gap-y-density-3 [@container(min-width:32rem)]:grid-cols-[minmax(0,1fr)_minmax(12rem,0.55fr)] [@container(min-width:48rem)]:grid-cols-[minmax(0,1fr)_minmax(12rem,0.42fr)_auto] [@container(min-width:48rem)]:items-end">
              <FormField label={t("searchModels")}>
                <Input
                  type="text"
                  aria-label={t("searchModels")}
                  placeholder={t("searchPlaceholder")}
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  leftIcon={<Search className="h-4 w-4" />}
                  onClear={handleClearSearch}
                  clearButtonLabel={t("common:actions.clear")}
                />
              </FormField>

              {supportsSortControls && (
                <FormField label={t("sortBy")}>
                  {({ id }) => (
                    <SearchableSelect
                      id={id}
                      options={availableSortOptions}
                      value={sortMode}
                      onChange={handleSortModeChange}
                      placeholder={t("sortBy")}
                    />
                  )}
                </FormField>
              )}

              <div className="flex min-h-(--density-control) flex-wrap items-center gap-x-3 gap-y-density-3 self-end text-xs [@container(min-width:32rem)]:col-span-2 [@container(min-width:32rem)]:justify-end [@container(min-width:48rem)]:col-span-1">
                <span className="flex items-center gap-x-1.5 gap-y-density-1-5 text-muted-foreground dark:text-secondary-foreground">
                  <Cpu className="h-4 w-4" />
                  {t("totalModels", { count: totalModels })}
                </span>
                {unpricedCount > 0 && (
                  <>
                    <span className="h-3 w-px bg-surface-strong dark:bg-secondary" />
                    <span className="text-muted-foreground dark:text-secondary-foreground">
                      {t("status.missingPriceCount", {
                        count: unpricedCount,
                      })}
                    </span>
                  </>
                )}
                <span className="h-3 w-px bg-surface-strong dark:bg-secondary" />
                {onJumpToResults &&
                searchTerm.trim() &&
                filteredModels.length > 0 ? (
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    onClick={onJumpToResults}
                    aria-label={`${resultCount} ${t("jumpToSearchResults")}`}
                    rightIcon={
                      <ArrowDown aria-hidden="true" className="h-3.5 w-3.5" />
                    }
                    className="px-0 text-xs"
                  >
                    {resultCount}
                  </Button>
                ) : (
                  <span className="font-medium text-theme-600 dark:text-theme-400">
                    {resultCount}
                  </span>
                )}
              </div>
            </div>
          </section>

          <section
            aria-labelledby="model-list-filters-heading"
            className="border-b border-border-subtle pb-density-4 dark:border-border"
          >
            <h3
              id="model-list-filters-heading"
              className="mb-density-3 text-sm font-semibold text-foreground"
            >
              {t("controlPanelSections.filters")}
            </h3>

            <div className="grid grid-cols-1 items-end gap-x-4 gap-y-density-4 [@container(min-width:32rem)]:grid-cols-2 [@container(min-width:48rem)]:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]">
              {sourceCapabilities.supportsPricing && !hasNoPriceData && (
                <FormField
                  label={t("billingMode")}
                  wrapLabelAction
                  labelAction={
                    setShowFreeModelsOnly && (
                      <Tooltip content={t("freeModelsOnlyHint")}>
                        <label className="flex cursor-pointer items-center gap-2 text-sm">
                          <Switch
                            checked={showFreeModelsOnly}
                            onChange={setShowFreeModelsOnly}
                            aria-label={t("freeModelsOnly")}
                            aria-description={t("freeModelsOnlyHint")}
                            size="sm"
                          />
                          {t("freeModelsOnly")}
                        </label>
                      </Tooltip>
                    )
                  }
                >
                  {({ id }) => (
                    <SearchableSelect
                      id={id}
                      options={billingModeOptions}
                      value={selectedBillingMode}
                      onChange={handleBillingModeChange}
                      placeholder={t("allBillingModes")}
                    />
                  )}
                </FormField>
              )}

              {(sourceCapabilities.supportsGroupFiltering ||
                hasPublishedGroups) &&
                !isAllAccountsSource && (
                  <div className="space-y-density-2">
                    <div className="flex items-center gap-x-1.5 gap-y-density-1-5">
                      <Label>{groupFilterLabel}</Label>
                      <Tooltip content={groupFilterHint} anchorAsChild>
                        <button
                          type="button"
                          aria-label={groupFilterHint}
                          className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-faint-foreground transition-colors hover:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none dark:text-muted-foreground dark:hover:text-secondary-foreground"
                        >
                          <HelpHintIcon
                            className="h-4 w-4"
                            aria-hidden="true"
                          />
                        </button>
                      </Tooltip>
                    </div>
                    <CompactMultiSelect
                      aria-label={
                        hasPublishedGroups ? groupFilterLabel : undefined
                      }
                      options={groupOptions}
                      selected={selectedGroups}
                      onChange={handleGroupSelectionChange}
                      size="default"
                      displayMode="summary"
                      placeholder={t("allGroups")}
                      emptyMessage={t("allGroups")}
                    />
                  </div>
                )}

              {supportsModelCapabilityFilter && (
                <div className="space-y-density-2">
                  <div className="flex items-center gap-x-1.5 gap-y-density-1-5">
                    <Label>{t("modelCapabilityFilter.label")}</Label>
                    <Tooltip content={modelCapabilityHint} anchorAsChild>
                      <button
                        type="button"
                        aria-label={modelCapabilityHint}
                        className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-faint-foreground transition-colors hover:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none dark:text-muted-foreground dark:hover:text-secondary-foreground"
                      >
                        <HelpHintIcon className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </Tooltip>
                  </div>
                  <CompactMultiSelect
                    options={modelCapabilityOptions}
                    selected={selectedModelCapabilities}
                    onChange={handleModelCapabilityChange}
                    size="default"
                    displayMode="summary"
                    placeholder={t("modelCapabilityFilter.options.all")}
                    emptyMessage={t("modelCapabilityFilter.options.all")}
                  />
                </div>
              )}

              <FormField label={t("verificationResults.label")}>
                <CompactMultiSelect
                  options={verificationResultOptions}
                  selected={selectedVerificationResults}
                  onChange={handleVerificationResultSelectionChange}
                  size="default"
                  displayMode="summary"
                  placeholder={t("verificationResults.all")}
                  emptyMessage={t("verificationResults.none")}
                />
              </FormField>
            </div>

            {sourceCapabilities.supportsPricing &&
              !hasNoPriceData &&
              isModelListPriceSortMode(sortMode) &&
              (pricingScenarioSettings && setPricingScenarioSettings ? (
                <PricingScenarioControls
                  plans={[
                    ...new Set(
                      filteredModels.flatMap(
                        (item) => item.offerPricingPlans ?? [],
                      ),
                    ),
                  ]}
                  settings={pricingScenarioSettings}
                  onChange={setPricingScenarioSettings}
                >
                  {(conditions, summary) => (
                    <PriceComparisonControls
                      conditionFields={conditions}
                      conditionSummary={summary}
                      embedded
                      presetId={priceComparisonPresetId}
                      onPresetIdChange={setPriceComparisonPresetId}
                      weights={priceComparisonWeights}
                      onWeightsChange={setPriceComparisonWeights}
                    />
                  )}
                </PricingScenarioControls>
              ) : (
                <PriceComparisonControls
                  presetId={priceComparisonPresetId}
                  onPresetIdChange={setPriceComparisonPresetId}
                  weights={priceComparisonWeights}
                  onWeightsChange={setPriceComparisonWeights}
                />
              ))}
          </section>
        </div>

        <ProductAnalyticsScope
          entrypoint={PRODUCT_ANALYTICS_ENTRYPOINTS.Options}
          featureId={PRODUCT_ANALYTICS_FEATURE_IDS.ModelList}
          surfaceId={PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListControlPanel}
        >
          <div className="mt-density-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-density-3">
            <fieldset className="max-w-full shrink-0">
              <legend className="sr-only">{t("displayOptions")}</legend>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-density-2 text-sm">
                {canExpandGroups && setExpandGroups && (
                  <Tooltip
                    content={
                      hasPublishedGroups
                        ? groupFilterHint
                        : t("expandAccountGroupsHint")
                    }
                  >
                    <label className="flex cursor-pointer items-center space-x-2">
                      <Switch
                        checked={expandGroups}
                        onChange={setExpandGroups}
                        size="sm"
                        aria-label={expandGroupLabel}
                      />
                      <Label className="cursor-pointer">
                        {expandGroupLabel}
                      </Label>
                    </label>
                  </Tooltip>
                )}
                {setShowUnavailableModels &&
                  selectedSource?.groupSemantics ===
                    MODEL_LIST_GROUP_SEMANTICS.ACCOUNT_OR_RUNTIME_KEY && (
                    <Tooltip content={t("unavailableModelsHint")}>
                      <label className="flex cursor-pointer items-center space-x-2">
                        <Switch
                          checked={showUnavailableModels}
                          onChange={setShowUnavailableModels}
                          aria-label={t("showUnavailableModels")}
                          size="sm"
                        />
                        <Label className="cursor-pointer">
                          {t("showUnavailableModels")}
                        </Label>
                      </label>
                    </Tooltip>
                  )}
                {showCurrencyControls && (
                  <>
                    <div className="flex items-center gap-2">
                      <span className="text-muted-foreground">
                        {t("priceCurrency")}
                      </span>
                      <Select
                        value={currencyDisplay}
                        onValueChange={(value) => {
                          if (
                            value === CURRENCY_DISPLAY_MODES.Original ||
                            isSupportedCurrency(value)
                          )
                            setCurrencyDisplay(value)
                        }}
                      >
                        <SelectTrigger
                          size="sm"
                          className="w-fit"
                          aria-label={t("priceCurrency")}
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={CURRENCY_DISPLAY_MODES.Original}>
                            {t("originalCurrency")}
                          </SelectItem>
                          <SelectItem value={CURRENCY_DISPLAY_MODES.USD}>
                            {t("settings:display.usd")}
                          </SelectItem>
                          <SelectItem value={CURRENCY_DISPLAY_MODES.CNY}>
                            {t("settings:display.cny")}
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <Tooltip content={t("showConvertedPriceHint")}>
                      <label className="flex cursor-pointer items-center gap-2">
                        <Switch
                          checked={showConvertedPrice}
                          onChange={setShowConvertedPrice}
                          size="sm"
                          aria-label={t("showConvertedPrice")}
                        />
                        <span>{t("showConvertedPrice")}</span>
                      </label>
                    </Tooltip>
                  </>
                )}
                <Tooltip content={t("endpointTypesHint")}>
                  <label className="flex cursor-pointer items-center space-x-2">
                    <Switch
                      checked={showEndpointTypes}
                      onChange={setShowEndpointTypes}
                      size="sm"
                    />
                    <Label className="cursor-pointer">
                      {t("endpointTypes")}
                    </Label>
                  </label>
                </Tooltip>
              </div>
              {showCurrencyControls &&
                (isModelListPriceSortMode(sortMode) ||
                  (isAllAccountsSource &&
                    currencyDisplay === CURRENCY_DISPLAY_MODES.Original &&
                    filteredModels.some(
                      (row) => row.isLowestPrice && !row.model.quotaPricing,
                    ))) && (
                  <InlineMessage role="note" size="sm" className="mt-density-2">
                    {t("comparison.currency", {
                      currency:
                        resolvePriceCurrencies(currencyDisplay)
                          .comparisonCurrency,
                    })}
                  </InlineMessage>
                )}
            </fieldset>

            <fieldset className="ml-auto max-w-full shrink-0">
              <legend className="sr-only">
                {t("controlPanelSections.actions")}
              </legend>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-density-2 [@container(min-width:50rem)]:justify-end">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleCopyModelNames}
                  leftIcon={<Copy className="h-4 w-4" />}
                  analyticsAction={
                    PRODUCT_ANALYTICS_ACTION_IDS.CopyVisibleModelNames
                  }
                >
                  {t("copyAllNames")}
                </Button>

                {onBatchVerifyModels ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={onBatchVerifyModels}
                    disabled={filteredModels.length === 0}
                    data-testid={MODEL_LIST_TEST_IDS.batchVerifyButton}
                    leftIcon={<FlaskConical className="h-4 w-4" />}
                    analyticsAction={
                      PRODUCT_ANALYTICS_ACTION_IDS.OpenBatchModelVerifyDialog
                    }
                  >
                    {t("batchVerify.actions.open")}
                  </Button>
                ) : null}

                {!hasNoPriceData &&
                  showInlinePriceComparisonAction &&
                  shouldShowPriceComparisonPrompt && (
                    <Tooltip
                      content={t("comparison.tooltip")}
                      wrapperClassName="contents"
                    >
                      <Button
                        type="button"
                        variant="default"
                        size="sm"
                        title={t("comparison.tooltip")}
                        leftIcon={<TrendingDown className="h-4 w-4" />}
                        onClick={handleEnablePriceComparison}
                      >
                        {t("comparison.cta")}
                      </Button>
                    </Tooltip>
                  )}
              </div>
            </fieldset>
          </div>
        </ProductAnalyticsScope>
      </CardContent>
    </Card>
  )
}

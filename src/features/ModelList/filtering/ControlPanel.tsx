import { Eye, Search, SlidersHorizontal, X } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import Tooltip from "~/components/Tooltip"
import { Alert, Button, Input, SearchableSelect, Switch } from "~/components/ui"
import { CURRENCY_DISPLAY_MODES } from "~/constants/money"
import { hasOnlyUnpricedModels } from "~/features/ModelList/catalog/catalogModelCounts"
import {
  MODEL_LIST_GROUP_SEMANTICS,
  supportsModelCurrencyPricing,
} from "~/features/ModelList/catalog/modelManagementSources"
import type { ControlPanelProps } from "~/features/ModelList/filtering/ControlPanel.types"
import {
  isModelListPriceSortMode,
  MODEL_LIST_SORT_MODES,
} from "~/features/ModelList/filtering/sortModes"
import { useModelListFilterViewModel } from "~/features/ModelList/filtering/useModelListFilterViewModel"
import {
  DEFAULT_MODEL_PRICE_COMPARISON_PRESET_ID,
  DEFAULT_MODEL_PRICE_COMPARISON_WEIGHTS,
} from "~/features/ModelList/pricing/priceComparison"
import {
  PriceComparisonControls,
  usePresetOptions,
  WeightSummary,
} from "~/features/ModelList/pricing/PriceComparisonControls"
import {
  PricingScenarioControls,
  usesTokenWeights,
} from "~/features/ModelList/pricing/PricingScenarioControls"
import { DEFAULT_MODEL_LIST_VERIFICATION_RESULT_FILTERS } from "~/features/ModelList/verification/verificationResultFilters"
import { useIsSmallScreen } from "~/hooks/useMediaQuery"
import { MODEL_OFFER_SCOPE_KINDS } from "~/services/modelPricing/pricingConstants"

import { MODEL_LIST_BILLING_MODES } from "../pricing/billingModes"
import { useScenarioDisclosure } from "../pricing/pricingScenarioNavigation"
import { ControlDisclosure, SCENARIO_LAYOUTS } from "./ControlDisclosure"
import { ModelActionHint, ModelActions } from "./ModelActions"
import { ModelFilterMenu } from "./ModelFilterMenu"
import { ModelViewOptions } from "./ModelViewOptions"

/** Keep search and pricing controls above provider navigation and result counts. */
export function ControlPanel(options: ControlPanelProps) {
  const {
    expandGroups = false,
    setExpandGroups,
    showUnavailableModels = false,
    setShowUnavailableModels,
    pricingScenarioSettings,
    setPricingScenarioSettings,
    selectedSource,
    sourceCapabilities,
    searchTerm,
    setSearchTerm,
    sortMode,
    priceComparisonPresetId = DEFAULT_MODEL_PRICE_COMPARISON_PRESET_ID,
    setPriceComparisonPresetId = () => {},
    priceComparisonWeights = DEFAULT_MODEL_PRICE_COMPARISON_WEIGHTS,
    setPriceComparisonWeights = () => {},
    selectedBillingMode,
    showFreeModelsOnly = false,
    setShowFreeModelsOnly,
    selectedGroups,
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
    onJumpToResults,
    onBatchVerifyModels,
    onClearFilters,
    scopeChips = [],
    defaultCurrency,
  } = options
  const { t } = useTranslation(["modelList", "ui", "settings"])
  const mobile = useIsSmallScreen()
  const unpricedCount = missingPriceCount - nativeOnlyPriceCount
  const hasNoPriceData = hasOnlyUnpricedModels(totalModels, missingPriceCount)
  const showCurrencyControls =
    !hasNoPriceData && supportsModelCurrencyPricing(sourceCapabilities)
  const filters = useModelListFilterViewModel(options)
  const {
    showGroupFilter,
    groupExpansion,
    hasPublishedGroups,
    isProfileSource,
    isAllAccountsSource,
    supportsSortControls,
    selectedModelCapabilities,
    selectedVerificationResults,
    verificationResultOptions,
    groupOptions,
    sortOptions,
    billingModeOptions,
    modelCapabilityOptions,

    handleClearSearch,
    handleSortModeChange,
    handleBillingModeChange,
    handleModelCapabilityChange,
    handleGroupSelectionChange,
    handleVerificationResultSelectionChange,
  } = filters
  // Keep the translated selection while other accounts are still loading.
  const availableSortOptions = hasNoPriceData
    ? sortOptions.filter(
        (option) =>
          option.value === sortMode || !isModelListPriceSortMode(option.value),
      )
    : sortOptions

  const navigation = useScenarioDisclosure()
  const [viewOpen, setViewOpen] = useState(false)
  const preset = usePresetOptions().find(
    (option) => option.value === priceComparisonPresetId,
  )
  const showPricing = sourceCapabilities.supportsPricing && !hasNoPriceData
  const priced = showPricing && isModelListPriceSortMode(sortMode)
  const canCompareRoutes =
    showPricing &&
    !priced &&
    !isAllAccountsSource &&
    !isProfileSource &&
    filteredModels.some(
      ({ model }) =>
        (model.publishedOffers?.filter(
          ({ scope }) => scope.kind === MODEL_OFFER_SCOPE_KINDS.ROUTE,
        ).length ?? 0) > 1,
    )
  const plans = priced
    ? [
        ...new Set(
          filteredModels.flatMap((item) => item.offerPricingPlans ?? []),
        ),
      ]
    : []
  const tokenWeights = usesTokenWeights(plans)
  const countOffers =
    isAllAccountsSource ||
    (hasPublishedGroups && Boolean(groupExpansion) && expandGroups)
  const resultCount = [
    t("showing", {
      count: countOffers
        ? new Set(filteredModels.map((row) => row.model.model_name)).size
        : filteredModels.length,
    }),
    countOffers && t("showingGroupQuotes", { count: filteredModels.length }),
  ]
    .filter(Boolean)
    .join(" · ")
  const freeSwitch = showPricing && setShowFreeModelsOnly && (
    <Tooltip content={t("freeModelsOnlyHint")}>
      <label className="flex cursor-pointer items-center gap-2 text-sm">
        <Switch
          className="data-[state=unchecked]:bg-border [&_[data-slot=switch-thumb]]:bg-background"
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
  const chips = [...scopeChips]
  if (showFreeModelsOnly && setShowFreeModelsOnly)
    chips.push({
      label: t("freeModelsOnly"),
      clear: () => setShowFreeModelsOnly(false),
    })
  if (selectedBillingMode !== MODEL_LIST_BILLING_MODES.ALL)
    chips.push({
      label:
        billingModeOptions.find((o) => o.value === selectedBillingMode)
          ?.label ?? t("billingMode"),
      clear: () => handleBillingModeChange(MODEL_LIST_BILLING_MODES.ALL),
    })
  if (showGroupFilter)
    for (const group of selectedGroups)
      chips.push({
        label: groupOptions.find((o) => o.value === group)?.label ?? group,
        clear: () =>
          handleGroupSelectionChange(
            selectedGroups.filter((value) => value !== group),
          ),
      })
  for (const capability of selectedModelCapabilities)
    chips.push({
      label:
        modelCapabilityOptions.find((o) => o.value === capability)?.label ??
        capability,
      clear: () =>
        handleModelCapabilityChange(
          selectedModelCapabilities.filter((value) => value !== capability),
        ),
    })
  if (
    selectedVerificationResults.length !==
    DEFAULT_MODEL_LIST_VERIFICATION_RESULT_FILTERS.length
  )
    chips.push({
      label:
        t("verificationResults.label") +
        " · " +
        (verificationResultOptions
          .filter((o) =>
            selectedVerificationResults.some((value) => value === o.value),
          )
          .map((o) => o.label)
          .join(", ") || t("verificationResults.none")),
      clear: () =>
        handleVerificationResultSelectionChange(
          DEFAULT_MODEL_LIST_VERIFICATION_RESULT_FILTERS,
        ),
    })
  if (
    showUnavailableModels &&
    setShowUnavailableModels &&
    selectedSource?.groupSemantics ===
      MODEL_LIST_GROUP_SEMANTICS.ACCOUNT_OR_RUNTIME_KEY
  )
    chips.push({
      label: t("showUnavailableModels"),
      clear: () => setShowUnavailableModels(false),
    })
  const accountSelection =
    options.hasActiveAccountFilters && options.accountFilters
  const hasFilterChips = chips.length > 0 || Boolean(accountSelection)
  if (expandGroups && groupExpansion && setExpandGroups)
    chips.push({
      label: groupExpansion.label,
      clear: () => setExpandGroups(false),
    })
  if (
    showCurrencyControls &&
    defaultCurrency &&
    defaultCurrency !== currencyDisplay
  )
    chips.push({
      label:
        currencyDisplay === CURRENCY_DISPLAY_MODES.Original
          ? t("originalCurrency")
          : currencyDisplay,
      clear: () => setCurrencyDisplay(defaultCurrency),
    })
  if (showCurrencyControls && !showConvertedPrice)
    chips.push({
      label: t("hiddenReference"),
      clear: () => setShowConvertedPrice(true),
    })
  if (!showEndpointTypes)
    chips.push({
      label: t("hiddenEndpoints"),
      clear: () => setShowEndpointTypes(true),
    })
  const resetLabel = searchTerm.trim()
    ? t("emptySource.clearAll")
    : t("emptySource.clearFilters")
  const reset = totalModels > 0 &&
    onClearFilters &&
    (hasFilterChips || Boolean(searchTerm.trim())) && (
      <Button
        type="button"
        size="sm"
        variant="link"
        onClick={onClearFilters}
        aria-label={resetLabel}
        title={resetLabel}
        className="h-auto min-h-0 p-1 text-xs"
      >
        {t("common:actions.reset")}
      </Button>
    )
  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
        <section className="flex min-w-0 flex-1 items-center gap-1.5 max-lg:basis-full lg:min-w-[19rem]">
          <div className="min-w-0 flex-1">
            <Input
              type="text"
              aria-label={t("searchModels")}
              placeholder={mobile ? t("searchModels") : t("searchPlaceholder")}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              leftIcon={<Search className="size-4" />}
              onClear={handleClearSearch}
              clearButtonLabel={t("common:actions.clear")}
            />
          </div>
          {supportsSortControls && (
            <div className="w-[46%] max-w-60">
              <SearchableSelect
                className="max-sm:gap-1 max-sm:px-2 max-sm:text-xs"
                title={
                  availableSortOptions.find(
                    (option) => option.value === sortMode,
                  )?.label
                }
                aria-label={t("sortBy")}
                options={availableSortOptions}
                value={sortMode}
                onChange={handleSortModeChange}
                placeholder={t("sortBy")}
              />
            </div>
          )}
        </section>
        {priced ? (
          <div className="max-w-full min-w-0">
            <ControlDisclosure
              scenarioLayout={
                isAllAccountsSource
                  ? SCENARIO_LAYOUTS.OFFERS
                  : SCENARIO_LAYOUTS.ROUTES
              }
              label={t("priceComparison.customize")}
              open={navigation?.open}
              onOpenChange={navigation?.setOpen}
              onOpenAutoFocus={navigation?.onOpenAutoFocus}
              trigger={
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  aria-label={
                    t("priceComparison.customize") +
                    " · " +
                    (tokenWeights ? preset?.label : t("scenario.configure"))
                  }
                  className="max-w-full gap-1.5 px-2"
                  leftIcon={<SlidersHorizontal className="size-4" />}
                >
                  <span className="truncate">
                    {tokenWeights ? preset?.label : t("scenario.configure")}
                  </span>
                  {tokenWeights && (
                    <WeightSummary compact weights={priceComparisonWeights} />
                  )}
                </Button>
              }
            >
              {options.scenarioPreview}
              {pricingScenarioSettings && setPricingScenarioSettings ? (
                <PricingScenarioControls
                  plans={plans}
                  settings={pricingScenarioSettings}
                  onChange={setPricingScenarioSettings}
                >
                  {(conditions, summary) => (
                    <PriceComparisonControls
                      expanded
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
                  expanded
                  presetId={priceComparisonPresetId}
                  onPresetIdChange={setPriceComparisonPresetId}
                  weights={priceComparisonWeights}
                  onWeightsChange={setPriceComparisonWeights}
                />
              )}
            </ControlDisclosure>
          </div>
        ) : (
          freeSwitch
        )}
        <div className="ml-auto flex max-w-full flex-wrap items-center gap-1.5">
          <ModelFilterMenu
            options={options}
            filters={filters}
            showPricing={showPricing}
            freeSwitch={priced && freeSwitch}
            reset={reset}
          />
          {!chips.length &&
            !accountSelection &&
            !filteredModels.length &&
            reset}
          {!mobile && (
            <ModelActions
              models={filteredModels}
              onBatch={onBatchVerifyModels}
            />
          )}
          <ControlDisclosure
            label={t("view")}
            open={viewOpen}
            onOpenChange={setViewOpen}
            trigger={
              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-label={t("view")}
                className="px-2"
                leftIcon={<Eye className="size-4" />}
              >
                {t("view")}
              </Button>
            }
          >
            <ModelViewOptions
              options={options}
              showCurrencyControls={showCurrencyControls}
              groupExpansion={groupExpansion}
              isAllAccountsSource={isAllAccountsSource}
            />
          </ControlDisclosure>
        </div>
        {mobile && (
          <div className="min-w-0 basis-full">
            <ModelActions
              mobile
              models={filteredModels}
              onBatch={onBatchVerifyModels}
            />
          </div>
        )}
      </div>
      <ModelActionHint models={filteredModels} onBatch={onBatchVerifyModels} />
      {canCompareRoutes && (
        <Button
          type="button"
          variant="link"
          size="sm"
          className="px-0 text-xs"
          onClick={() => {
            setViewOpen(false)
            handleSortModeChange(MODEL_LIST_SORT_MODES.PRICE_ASC)
          }}
          leftIcon={<SlidersHorizontal className="size-4" />}
        >
          {t("comparison.currentAccount")}
        </Button>
      )}
      {chips.length > 0 && accountSelection}
      {(accountSelection || chips.length > 0) && (
        <div className="mt-1 flex w-full items-center gap-x-1">
          {!chips.length && accountSelection && (
            <div className="min-w-0 flex-1">{accountSelection}</div>
          )}
          {chips.length > 0 && (
            <div
              className={
                !filteredModels.length && searchTerm.trim() && hasFilterChips
                  ? "flex max-h-24 max-w-full flex-wrap gap-1 overflow-y-auto"
                  : "flex min-w-0 gap-1 overflow-x-auto"
              }
            >
              {chips.map(({ label, clear }, i) => (
                <Button
                  key={label + i}
                  type="button"
                  className="max-w-full shrink-0 px-2 text-xs"
                  variant="secondary"
                  size="sm"
                  onClick={clear}
                  aria-label={t("common:actions.clear") + " " + label}
                  rightIcon={<X className="size-3" />}
                >
                  <span className="truncate">{label}</span>
                </Button>
              ))}
            </div>
          )}
          {hasFilterChips && reset}
        </div>
      )}
      <div
        className={
          options.providerTabs
            ? "mt-1.5 flex flex-wrap items-center gap-1 border-t pt-1"
            : "mt-1 flex items-center"
        }
      >
        {options.providerTabs?.(countOffers)}
        <div
          role="status"
          className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-x-2 text-xs text-muted-foreground max-sm:text-2xs"
        >
          {!isAllAccountsSource && (
            <span className="sr-only">
              {t("totalModels", { count: totalModels })}
            </span>
          )}
          {onJumpToResults && filteredModels.length > 0 ? (
            <Button
              type="button"
              variant="link"
              size="sm"
              onClick={onJumpToResults}
              aria-label={resultCount + " " + t("jumpToSearchResults")}
              className="h-auto min-h-0 px-0 py-0 text-xs font-normal text-muted-foreground max-sm:text-2xs"
            >
              {resultCount}
            </Button>
          ) : (
            <span>{resultCount}</span>
          )}
          {unpricedCount > 0 && (
            <span className="text-muted-foreground">
              {t("status.missingPriceCount", { count: unpricedCount })}
            </span>
          )}
        </div>
      </div>
      {isProfileSource && (
        <Alert
          variant="default"
          className="mt-1"
          title={t("profileSourceNotice.title")}
          description={t("profileSourceNotice.description")}
        />
      )}
    </>
  )
}

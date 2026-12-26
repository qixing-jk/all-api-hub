import { useCallback, useMemo } from "react"

import {
  MODEL_LIST_GROUP_SEMANTICS,
  MODEL_MANAGEMENT_SOURCE_KINDS,
  type ModelManagementSource,
} from "~/features/ModelList/catalog/modelManagementSources"
import { projectModelListMetadata } from "~/features/ModelList/catalog/modelMetadataProjection"
import { prepareModelListSources } from "~/features/ModelList/catalog/sourcePreparation"
import { useStableSequence } from "~/features/ModelList/catalog/useStableSequence"
import {
  createModelMetadataIndex,
  hasFilterableModelCapabilityMetadata,
  type ModelCapabilitySelectionValue,
} from "~/features/ModelList/filtering/modelCapabilityFilters"
import {
  createModelListFilterPipeline,
  getModelBillingGroupCandidates,
  projectModelListVendorFilter,
} from "~/features/ModelList/filtering/modelFiltering"
import { type ModelListSortMode } from "~/features/ModelList/filtering/sortModes"
import { summarizeModelListGroupAccess } from "~/features/ModelList/groups/groupAccessSummary"
import {
  deriveGroupAvailability,
  mergeGroupDisplayNames,
} from "~/features/ModelList/groups/groupAvailability"
import {
  MODEL_GROUP_ACCESS_STATES,
  resolveActiveModelGroupContext,
} from "~/features/ModelList/groups/groupContext"
import {
  getModelItemKey,
  getModelListSourceIdentityKey,
  supportsPricingDerivedBehavior,
  type CalculatedModelItem,
  type ModelListItem,
} from "~/features/ModelList/presentation/modelListItems"
import type { ModelListBillingMode } from "~/features/ModelList/pricing/billingModes"
import { hasConfirmedFreePricing } from "~/features/ModelList/pricing/freeModelPricing"
import { type ModelPriceComparisonWeights } from "~/features/ModelList/pricing/priceComparison"
import {
  calculateModelListPrices,
  createModelListPriceCalculator,
  rankModelListPrices,
} from "~/features/ModelList/pricing/priceEvaluation"
import { normalizeGroupNames } from "~/services/modelCatalog/groupFacts"
import type { AccountPricingContext } from "~/services/modelCatalog/loader"
import type { ModelCatalogSnapshot } from "~/services/modelCatalog/snapshot"
import {
  hasPublishedNativeOffers,
  resolveModelOffer,
} from "~/services/modelPricing/modelOffers"
import type { PricingScenario } from "~/services/modelPricing/pricingPlan"
import type { ModelMetadata } from "~/services/models/modelMetadata/types"
import { type ModelVendorFilterValue } from "~/services/models/modelVendor"
import type { CurrencyType } from "~/types"

const EMPTY_EXCLUDED_GROUPS: Record<string, string[]> = {}
const EMPTY_ACCOUNT_IDS: string[] = []

interface UseFilteredModelsProps {
  modelGroupOverrides?: Record<string, string>
  expandGroups?: boolean
  showUnavailableModels?: boolean
  showFreeModelsOnly?: boolean
  pricingData: ModelCatalogSnapshot | null
  pricingContexts: AccountPricingContext[]
  selectedSource: ModelManagementSource | null
  selectedBillingMode: ModelListBillingMode
  selectedGroups: string[]
  allAccountsExcludedGroupsByAccountId?: Record<string, string[]>
  searchTerm: string
  selectedProvider: ModelVendorFilterValue
  selectedModelCapabilities: ModelCapabilitySelectionValue[]
  modelMetadata: ModelMetadata[]
  sortMode: ModelListSortMode
  priceComparisonWeights: ModelPriceComparisonWeights
  pricingScenario?: PricingScenario
  isPriceComparisonActive?: boolean
  comparisonCurrency: CurrencyType
  accountFilterAccountIds?: string[]
}

/**
 * Derives filtered model list with pricing and helper metadata for UI controls.
 * Applies group, search, provider, and account filters on priced models.
 * @param params Hook input parameters.
 * @param params.pricingData Pricing response for a single account.
 * @param params.pricingContexts Pricing data across multiple accounts.
 * @param params.selectedSource Currently selected model-management source.
 * @param params.selectedBillingMode Active billing-mode filter value.
 * @param params.selectedGroups Candidate user groups used for filtering/comparison.
 * @param params.searchTerm Search keyword for request/display name or description.
 * @param params.selectedProvider Provider filter value.
 * @param params.accountFilterAccountIds Optional account id filters in all-accounts mode.
 * @returns Filtered models plus counts and available groups metadata.
 */
export function useFilteredModels(params: UseFilteredModelsProps) {
  const {
    modelGroupOverrides,
    expandGroups = false,
    showUnavailableModels = false,
    showFreeModelsOnly = false,
    pricingData,
    pricingContexts,
    selectedSource,
    selectedBillingMode,
    selectedGroups,
    allAccountsExcludedGroupsByAccountId = EMPTY_EXCLUDED_GROUPS,
    searchTerm,
    selectedProvider,
    selectedModelCapabilities,
    modelMetadata,
    sortMode,
    priceComparisonWeights,
    pricingScenario,
    isPriceComparisonActive,
    comparisonCurrency,
    accountFilterAccountIds = EMPTY_ACCOUNT_IDS,
  } = params

  const modelMetadataIndex = useMemo(
    () => createModelMetadataIndex(modelMetadata),
    [modelMetadata],
  )
  const supportsModelCapabilityFilter = useMemo(
    () => hasFilterableModelCapabilityMetadata(modelMetadata),
    [modelMetadata],
  )

  const preparedSources = useMemo(
    () =>
      prepareModelListSources({ pricingContexts, pricingData, selectedSource }),
    [pricingContexts, pricingData, selectedSource],
  )

  const usesAccountContexts = pricingContexts.length > 0
  const selectedAccountId =
    selectedSource?.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT
      ? selectedSource.account.id
      : undefined
  const {
    canRepairGroupSelection,
    singleSourceGroupRatios,
    canRepairGroupSelectionByAccountId,
  } = useMemo(
    () =>
      summarizeModelListGroupAccess({
        sources: preparedSources,
        usesAccountContexts,
        selectedAccountId,
      }),
    [preparedSources, usesAccountContexts, selectedAccountId],
  )
  const rawModelItems = useMemo(
    () =>
      projectModelListMetadata(
        preparedSources.flatMap((source) => source.items),
        modelMetadataIndex,
      ),
    [preparedSources, modelMetadataIndex],
  )

  const singleSourceGroupDisplayNames = useMemo(
    () =>
      mergeGroupDisplayNames(
        rawModelItems
          .filter(
            (item) =>
              item.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT &&
              item.source.account.id === selectedAccountId,
          )
          .map((item) => item.model.groupDisplayNames),
      ),
    [rawModelItems, selectedAccountId],
  )

  const availableGroups = useMemo(() => {
    if (
      !selectedSource?.capabilities.supportsGroupFiltering ||
      selectedSource.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS
    ) {
      return []
    }

    const groupSet = new Set<string>()

    rawModelItems.forEach((item) => {
      item.groupContext.usableGroups.forEach((group) => groupSet.add(group))
    })

    return Array.from(groupSet)
  }, [
    rawModelItems,
    selectedSource?.capabilities.supportsGroupFiltering,
    selectedSource?.kind,
  ])

  const {
    availableGroupsBySourceId,
    availableAccountGroupsByAccountId,
    availableAccountGroupOptionsByAccountId,
  } = useMemo(() => {
    const supportsAllAccountsGroups =
      selectedSource?.capabilities.supportsGroupFiltering &&
      selectedSource.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS

    return deriveGroupAvailability(
      supportsAllAccountsGroups
        ? rawModelItems.flatMap((item) =>
            item.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT
              ? [
                  {
                    sourceId: getModelListSourceIdentityKey(item),
                    accountId: item.source.account.id,
                    usableGroups: item.groupContext.usableGroups,
                    groupDisplayNames: item.model.groupDisplayNames,
                    groupRatios: item.groupRatios,
                  },
                ]
              : [],
          )
        : [],
    )
  }, [
    rawModelItems,
    selectedSource?.capabilities.supportsGroupFiltering,
    selectedSource?.kind,
  ])

  const includedAllAccountsGroupsBySourceId = useMemo(() => {
    if (selectedSource?.kind !== MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS) {
      return new Map<string, ReadonlySet<string>>()
    }

    const included = new Map<string, ReadonlySet<string>>()
    const excludedByAccount = new Map<string, ReadonlySet<string>>()
    for (const item of rawModelItems) {
      if (item.source.kind !== MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT) continue
      const sourceId = getModelListSourceIdentityKey(item)
      if (included.has(sourceId)) continue
      const accountId = item.source.account.id
      const groups = availableGroupsBySourceId[sourceId] ?? []
      const excludedGroups =
        excludedByAccount.get(accountId) ??
        new Set(
          normalizeGroupNames(
            allAccountsExcludedGroupsByAccountId[accountId] ?? [],
          ),
        )

      excludedByAccount.set(accountId, excludedGroups)
      included.set(
        sourceId,
        new Set(groups.filter((group) => !excludedGroups.has(group))),
      )
    }
    return included
  }, [
    allAccountsExcludedGroupsByAccountId,
    availableGroupsBySourceId,
    rawModelItems,
    selectedSource?.kind,
  ])

  const getGroupCandidatesForRawItem = useCallback(
    (
      item: ModelListItem,
      groups: string[] = selectedGroups,
    ): string[] | undefined => {
      if (!item.source.capabilities.supportsGroupFiltering) {
        return undefined
      }

      if (
        selectedSource?.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS &&
        item.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT
      ) {
        const included = includedAllAccountsGroupsBySourceId.get(
          getModelListSourceIdentityKey(item),
        )
        // Only row routes reach downstream selection/quotation, not the source universe.
        return item.groupContext.usableGroups.filter((group) =>
          included?.has(group),
        )
      }

      const selected = normalizeGroupNames(groups)
      return selected.length > 0 ? selected : undefined
    },
    [includedAllAccountsGroupsBySourceId, selectedGroups, selectedSource?.kind],
  )

  const isAllAccounts =
    selectedSource?.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS
  const getOfferGroupCandidates = useCallback(
    (
      item: ModelListItem,
      groups = selectedGroups,
      billingMode = selectedBillingMode,
    ) => {
      return getModelBillingGroupCandidates(
        item,
        getGroupCandidatesForRawItem(item, groups),
        billingMode,
      )
    },
    [getGroupCandidatesForRawItem, selectedGroups, selectedBillingMode],
  )
  const expandOffers =
    expandGroups &&
    (isAllAccounts ||
      selectedSource?.groupSemantics ===
        MODEL_LIST_GROUP_SEMANTICS.PUBLISHED_CATALOG)
  const getPricingGroupCandidates = useCallback(
    (
      item: ModelListItem,
      groups = selectedGroups,
      billingMode = selectedBillingMode,
    ) => {
      const candidates = getOfferGroupCandidates(item, groups, billingMode)
      const override =
        !expandOffers &&
        item.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT &&
        item.source.capabilities.supportsGroupFiltering
          ? modelGroupOverrides?.[getModelItemKey(item)]
          : undefined
      if (
        override !== undefined &&
        item.groupContext.usableGroups.includes(override) &&
        (candidates === undefined || candidates.includes(override))
      )
        return [override]
      return candidates
    },
    [
      getOfferGroupCandidates,
      expandOffers,
      modelGroupOverrides,
      selectedGroups,
      selectedBillingMode,
    ],
  )
  const getFreeGroupCandidates = useCallback(
    (
      item: ModelListItem,
      groups: string[],
      billingMode: ModelListBillingMode,
    ) => {
      if (
        !supportsPricingDerivedBehavior(item) &&
        !(
          item.source.capabilities.supportsPricing &&
          hasPublishedNativeOffers(item.model)
        )
      )
        return []
      // Undefined is a qualifying offer from a source without local groups.
      if (
        item.groupContext.accessState ===
        MODEL_GROUP_ACCESS_STATES.NOT_APPLICABLE
      ) {
        const { model, pricingFactor } = resolveModelOffer(item)
        return pricingFactor !== undefined &&
          hasConfirmedFreePricing(model, pricingFactor)
          ? undefined
          : []
      }

      const { activePriceableGroups } = resolveActiveModelGroupContext({
        context: item.groupContext,
        candidateGroups: getOfferGroupCandidates(item, groups, billingMode),
      })
      return activePriceableGroups.filter((group) => {
        const { model, pricingFactor } = resolveModelOffer(item, group)
        if (
          item.groupContext.accessState ===
            MODEL_GROUP_ACCESS_STATES.PUBLISHED &&
          !model.quotaPricing
        ) {
          const rates = model.publishedUnitPrices
          return (
            !!rates?.length &&
            rates.every((rate) => !rate.condition && rate.amount === 0)
          )
        }
        return (
          pricingFactor !== undefined &&
          hasConfirmedFreePricing(model, pricingFactor)
        )
      })
    },
    [getOfferGroupCandidates],
  )
  const filterPipeline = useMemo(
    () =>
      createModelListFilterPipeline({
        items: rawModelItems,
        filters: {
          showUnavailableModels,
          showFreeModelsOnly,
          searchTerm,
          selectedBillingMode,
          selectedGroups,
          selectedModelCapabilities,
        },
        supportsModelCapabilityFilter,
        isAllAccounts,
        accountFilterAccountIds,
        getGroupCandidates: getGroupCandidatesForRawItem,
        getFreeGroupCandidates,
      }),
    [
      rawModelItems,
      showUnavailableModels,
      showFreeModelsOnly,
      searchTerm,
      selectedBillingMode,
      selectedGroups,
      selectedModelCapabilities,
      supportsModelCapabilityFilter,
      isAllAccounts,
      accountFilterAccountIds,
      getGroupCandidatesForRawItem,
      getFreeGroupCandidates,
    ],
  )

  const { accountSummaryCountsByAccountId } = filterPipeline
  const accountFilteredBaseRawModels = useStableSequence(
    filterPipeline.accountFilteredBaseRawModels,
  )
  const {
    getFilteredModels,
    getFilteredResultCount,
    modelCapabilityMetadataCoverage,
  } = useMemo(
    () => filterPipeline.forVendor(selectedProvider),
    [filterPipeline, selectedProvider],
  )

  const calculatePrices = useMemo(createModelListPriceCalculator, [])
  const pricingOptions = useMemo(
    () => ({
      expandGroups: expandOffers,
      getGroupCandidates: getPricingGroupCandidates,
      getOfferGroupCandidates,
      comparisonCurrency,
      priceComparisonWeights,
      pricingScenario,
      isPriceComparisonActive,
    }),
    [
      expandOffers,
      getPricingGroupCandidates,
      getOfferGroupCandidates,
      priceComparisonWeights,
      pricingScenario,
      isPriceComparisonActive,
      comparisonCurrency,
    ],
  )
  const baseFilteredModels = useMemo(
    () =>
      calculatePrices(
        accountFilteredBaseRawModels,
        pricingOptions,
        rawModelItems,
      ),
    [
      calculatePrices,
      pricingOptions,
      accountFilteredBaseRawModels,
      rawModelItems,
    ],
  )
  const getFreeRecoveryCandidates = useCallback((): (
    ModelListItem | CalculatedModelItem
  )[] => {
    const rawItems = getFilteredModels({ showFreeModelsOnly: false })
    // Expanded public routes have different verification targets from their parent model.
    // Keep recovery previews out of the display calculator's cache.
    return pricingOptions.expandGroups
      ? calculateModelListPrices({ ...pricingOptions, rawItems })
      : rawItems
  }, [getFilteredModels, pricingOptions])

  const {
    items: vendorFilteredModels,
    vendorCatalog,
    unclassifiedVendorCount,
    effectiveSelectedVendor,
    shouldRepairSelectedVendor,
  } = useMemo(
    () => projectModelListVendorFilter(baseFilteredModels, selectedProvider),
    [baseFilteredModels, selectedProvider],
  )

  const filteredModels = useMemo(() => {
    return rankModelListPrices({
      items: vendorFilteredModels,
      comparisonCurrency,
      priceComparisonWeights,
      sortMode,
      compareAcrossSources:
        selectedSource?.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ALL_ACCOUNTS,
    })
  }, [
    vendorFilteredModels,
    priceComparisonWeights,
    selectedSource?.kind,
    comparisonCurrency,
    sortMode,
  ])

  return {
    filteredModels,
    accountSummaryCountsByAccountId,
    baseFilteredModels,
    vendorCatalog,
    unclassifiedVendorCount,
    effectiveSelectedVendor,
    shouldRepairSelectedVendor,
    allVendorsFilteredCount: baseFilteredModels.length,
    getFreeRecoveryCandidates,
    getFilteredModels,
    getFilteredResultCount,
    modelCapabilityMetadataCoverage,
    canRepairGroupSelection,
    singleSourceGroupRatios,
    singleSourceGroupDisplayNames,
    canRepairGroupSelectionByAccountId,
    availableGroups,
    availableAccountGroupsByAccountId,
    availableAccountGroupOptionsByAccountId,
    supportsModelCapabilityFilter,
  }
}

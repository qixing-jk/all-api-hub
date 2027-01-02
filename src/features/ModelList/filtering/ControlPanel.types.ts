import type { ReactNode } from "react"

import {
  type ModelManagementSource,
  type ModelManagementSourceCapabilities,
} from "~/features/ModelList/catalog/modelManagementSources"
import {
  type ModelCapabilityMetadataCoverage,
  type ModelCapabilitySelectionValue,
} from "~/features/ModelList/filtering/modelCapabilityFilters"
import { type ModelListSortMode } from "~/features/ModelList/filtering/sortModes"
import type { CalculatedModelItem } from "~/features/ModelList/presentation/modelListItems"
import { type ModelListBillingMode } from "~/features/ModelList/pricing/billingModes"
import {
  type ModelPriceComparisonPresetId,
  type ModelPriceComparisonWeights,
} from "~/features/ModelList/pricing/priceComparison"
import type { ModelPricingScenarioSettings } from "~/features/ModelList/pricing/pricingScenario"
import { type ModelListVerificationResultFilter } from "~/features/ModelList/verification/verificationResultFilters"
import type { CurrencyDisplay } from "~/types"

export interface ControlPanelProps {
  expandGroups?: boolean
  setExpandGroups?: (show: boolean) => void
  showUnavailableModels?: boolean
  setShowUnavailableModels?: (show: boolean) => void
  pricingScenarioSettings?: ModelPricingScenarioSettings
  setPricingScenarioSettings?: (settings: ModelPricingScenarioSettings) => void
  selectedSource: ModelManagementSource | null
  sourceCapabilities: ModelManagementSourceCapabilities
  selectedSourceValue?: string
  searchTerm: string
  setSearchTerm: (term: string) => void
  sortMode: ModelListSortMode
  setSortMode: (mode: ModelListSortMode) => void
  priceComparisonPresetId?: ModelPriceComparisonPresetId
  setPriceComparisonPresetId?: (presetId: ModelPriceComparisonPresetId) => void
  priceComparisonWeights?: ModelPriceComparisonWeights
  setPriceComparisonWeights?: (weights: ModelPriceComparisonWeights) => void
  selectedVerificationResults?: ModelListVerificationResultFilter[]
  setSelectedVerificationResults?: (
    results: ModelListVerificationResultFilter[],
  ) => void
  selectedBillingMode: ModelListBillingMode
  setSelectedBillingMode: (mode: ModelListBillingMode) => void
  showFreeModelsOnly?: boolean
  setShowFreeModelsOnly?: (show: boolean) => void
  supportsModelCapabilityFilter?: boolean
  modelCapabilityMetadataCoverage?: ModelCapabilityMetadataCoverage
  selectedModelCapabilities?: ModelCapabilitySelectionValue[]
  setSelectedModelCapabilities?: (
    capabilities: ModelCapabilitySelectionValue[],
  ) => void
  selectedGroups: string[]
  setSelectedGroups: (groups: string[]) => void
  availableGroups: string[]
  singleSourceGroupDisplayNames?: Readonly<Record<string, string>>
  singleSourceGroupRatios: Record<string, number>
  currencyDisplay: CurrencyDisplay
  setCurrencyDisplay: (currency: CurrencyDisplay) => void
  showConvertedPrice?: boolean
  setShowConvertedPrice?: (show: boolean) => void
  showEndpointTypes: boolean
  setShowEndpointTypes: (show: boolean) => void
  totalModels: number
  missingPriceCount?: number
  nativeOnlyPriceCount?: number
  filteredModels: Array<
    Partial<
      Pick<CalculatedModelItem, "source" | "sourceIdentity" | "comparisonGroup">
    > &
      Pick<CalculatedModelItem, "offerPricingPlans" | "isLowestPrice"> & {
        model: Pick<
          CalculatedModelItem["model"],
          "model_name" | "quotaPricing" | "publishedOffers"
        >
      }
  >
  getFilteredResultCount?: (filters: {
    searchTerm?: string
    sortMode?: ModelListSortMode
    selectedBillingMode?: ModelListBillingMode
    selectedModelCapabilities?: ModelCapabilitySelectionValue[]
    selectedGroups?: string[]
    selectedVerificationResults?: ModelListVerificationResultFilter[]
  }) => number
  onJumpToResults?: () => void
  onBatchVerifyModels?: () => void
  onClearFilters?: () => void
  accountFilters?: ReactNode
  hasActiveAccountFilters?: boolean
  providerTabs?: (countOffers: boolean) => ReactNode
  scenarioPreview?: ReactNode
  scopeChips?: Array<{ label: string; clear: () => void }>
  defaultCurrency?: CurrencyDisplay
}

import { type ModelListAccountErrorType } from "~/features/ModelList/catalog/modelDataStates"
import { type ModelManagementSource } from "~/features/ModelList/catalog/modelManagementSources"
import { type AccountRuntimeKey } from "~/services/accounts/keys/accountRuntimeKeys"
import type { AccountPricingContext } from "~/services/modelCatalog/loader"
import type { ModelCatalogSnapshot } from "~/services/modelCatalog/snapshot"
import { type ModelCatalogFailureCategory } from "~/services/modelList/pricingModel"
import type { DisplaySiteData } from "~/types"

export interface UseModelDataProps {
  selectedSource: ModelManagementSource | null
  accounts: DisplaySiteData[]
}

export interface AccountQueryState {
  account: DisplaySiteData
  isLoading: boolean
  hasData: boolean
  hasError: boolean
  authenticationExpired?: boolean
  personalizedFailure?: ModelCatalogFailureCategory
  errorType?: ModelListAccountErrorType
  errorMessage?: string
}

export const MODEL_LIST_FALLBACK_STATUS_SCOPES = {
  Account: "account",
  RuntimeKey: "runtime-key",
} as const

export type ModelListFallbackStatusScope =
  (typeof MODEL_LIST_FALLBACK_STATUS_SCOPES)[keyof typeof MODEL_LIST_FALLBACK_STATUS_SCOPES]

export interface AccountFallbackControls {
  isAvailable: boolean
  isActive: boolean
  statusScope: ModelListFallbackStatusScope
  statusCode?: number
  supportsPricing?: boolean
  runtimeKeys: AccountRuntimeKey[]
  selectedRuntimeKeyId: string | null
  setSelectedRuntimeKeyId: (runtimeKeyId: string | null) => void
  isLoadingRuntimeKeys: boolean
  hasLoadedRuntimeKeys: boolean
  runtimeKeyLoadErrorMessage: string | null
  catalogLoadErrorMessage: string | null
  isLoadingCatalog: boolean
  activeRuntimeKeyName: string | null
  loadRuntimeKeys: () => Promise<void>
  failedRuntimeKeyId?: string
  loadCatalog: (runtimeKeyId?: string) => Promise<void>
  retryPrimary?: () => Promise<void>
}

export interface PersonalizedCatalogFallbackControls {
  affectedAccountCount: number
  /** In all-account views, this represents the first affected account. */
  failureCategory: ModelCatalogFailureCategory
  message: string
  retry: () => Promise<void>
}

export interface UseModelDataReturn {
  /** Oldest successful load time represented in the displayed model data. */
  dataUpdatedAt?: number
  /** Per-source observation times, excluding the time spent reading persisted catalogs. */
  catalogTimes?: ReadonlyMap<string, number>
  pricingData: ModelCatalogSnapshot | null
  pricingContexts: AccountPricingContext[]
  refreshPricingContexts: (AccountPricingContext & { refreshedAt: number })[]
  isLoading: boolean
  hasAuthoritativePricingData: boolean
  dataFormatError: boolean
  unsupportedSource: boolean
  accountQueryStates: AccountQueryState[]
  /** A settled aggregate failure can be retried without reloading healthy accounts. */
  canRetryFailedAccounts?: boolean
  retryFailedAccounts?: (options?: {
    includeProviderFallbacks: boolean
  }) => Promise<void>
  loadPricingData: () => Promise<void>
  refreshAllAccountsPricingData?: () => Promise<void>
  /** At least one account has a loadable catalog route. */
  canLoadAllAccounts?: boolean
  /** All failed accounts lack a catalog route, even if other accounts succeeded. */
  onlyUnsupportedAccountFailures?: boolean
  /** Another aggregate catalog could supply batch verification targets. */
  hasAdditionalVerificationCatalog?: boolean
  refreshAccountCount?: number
  refreshModelPricingData?: (
    modelId: string,
    identity: (modelId: string) => string,
  ) => Promise<{
    refreshedAt: number
    successfulSourceIds: string[]
    failedSourceIds: string[]
    notFoundSourceIds?: string[]
    successfulContexts: AccountPricingContext[]
  }>
  loadErrorMessage: string | null
  authenticationExpired?: boolean
  isBrowserProofError?: boolean
  accountFallback: AccountFallbackControls | null
  personalizedCatalogFallback: PersonalizedCatalogFallbackControls | null
}

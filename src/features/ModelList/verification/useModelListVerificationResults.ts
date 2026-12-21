import { useCallback, useMemo } from "react"

import type { useModelListData } from "~/features/ModelList/catalog/useModelListData"
import { MODEL_LIST_SORT_MODES } from "~/features/ModelList/filtering/sortModes"
import {
  applyVerificationResultView,
  DEFAULT_MODEL_LIST_VERIFICATION_RESULT_FILTERS,
  getModelListVerificationHistoryTarget,
  type ModelListVerificationResultFilter,
} from "~/features/ModelList/verification/verificationResultFilters"
import { useVerificationResultHistorySummaries } from "~/hooks/verification/useVerificationResultHistorySummaries"
import type { ApiVerificationHistoryTarget } from "~/services/verification/verificationResultHistory/types"

type ModelListDisplayedResultCountBaseFilters = NonNullable<
  Parameters<ReturnType<typeof useModelListData>["getFilteredResultCount"]>[0]
>

interface ModelListDisplayedResultCountFilters extends ModelListDisplayedResultCountBaseFilters {
  selectedVerificationResults?: ModelListVerificationResultFilter[]
}

type ModelListVerificationResultsInput = Pick<
  ReturnType<typeof useModelListData>,
  | "searchTerm"
  | "showFreeModelsOnly"
  | "filteredModels"
  | "selectedVerificationResults"
  | "sortMode"
  | "getFreeRecoveryCandidates"
  | "getFilteredModels"
  | "getFilteredResultCount"
>

/** Keeps displayed rows and result-count previews on the same history projection. */
export function useModelListVerificationResults({
  searchTerm,
  showFreeModelsOnly,
  filteredModels,
  selectedVerificationResults,
  sortMode,
  getFreeRecoveryCandidates,
  getFilteredModels,
  getFilteredResultCount,
}: ModelListVerificationResultsInput) {
  const checkRecovery = Boolean(showFreeModelsOnly && searchTerm.trim())
  const restricted =
    selectedVerificationResults.length !==
    DEFAULT_MODEL_LIST_VERIFICATION_RESULT_FILTERS.length
  // Removing the free-only constraint yields a superset of the current history targets.
  const recoveryCandidates = useMemo(
    () => (checkRecovery && restricted ? getFreeRecoveryCandidates() : null),
    [checkRecovery, restricted, getFreeRecoveryCandidates],
  )
  const modelVerificationTargets = useMemo(() => {
    return (recoveryCandidates ?? filteredModels).reduce<
      ApiVerificationHistoryTarget[]
    >((acc, item) => {
      const historyTarget = getModelListVerificationHistoryTarget(item)
      if (historyTarget) {
        acc.push(historyTarget)
      }

      return acc
    }, [])
  }, [filteredModels, recoveryCandidates])
  const { summariesByKey: verificationSummariesByKey, isReady } =
    useVerificationResultHistorySummaries(modelVerificationTargets)
  const displayedModels = useMemo(
    () =>
      applyVerificationResultView(filteredModels, {
        selectedResults: selectedVerificationResults,
        shouldSortByLatency:
          sortMode === MODEL_LIST_SORT_MODES.VERIFICATION_LATENCY_ASC,
        verificationSummariesByKey,
      }),
    [
      filteredModels,
      selectedVerificationResults,
      sortMode,
      verificationSummariesByKey,
    ],
  )
  const getDisplayedResultCount = useCallback(
    (filters: ModelListDisplayedResultCountFilters = {}) => {
      if (
        !filters.selectedVerificationResults &&
        filters.sortMode !== MODEL_LIST_SORT_MODES.VERIFICATION_LATENCY_ASC
      ) {
        return getFilteredResultCount(filters)
      }

      const selectedResults =
        filters.selectedVerificationResults ?? selectedVerificationResults
      const {
        selectedVerificationResults: _selectedVerificationResults,
        ...baseFilters
      } = filters

      return applyVerificationResultView(getFilteredModels(baseFilters), {
        selectedResults,
        shouldSortByLatency:
          filters.sortMode === MODEL_LIST_SORT_MODES.VERIFICATION_LATENCY_ASC,
        verificationSummariesByKey,
      }).length
    },
    [
      getFilteredModels,
      getFilteredResultCount,
      selectedVerificationResults,
      verificationSummariesByKey,
    ],
  )

  const recoverableFreeConflict =
    checkRecovery &&
    !displayedModels.length &&
    (recoveryCandidates
      ? (modelVerificationTargets.length === 0 || isReady) &&
        applyVerificationResultView(recoveryCandidates, {
          selectedResults: selectedVerificationResults,
          shouldSortByLatency: false,
          verificationSummariesByKey,
        }).length > 0
      : getFilteredResultCount({ showFreeModelsOnly: false }) > 0)

  return {
    recoverableFreeConflict,
    displayedModels,
    getDisplayedResultCount,
    verificationSummariesByKey,
  }
}

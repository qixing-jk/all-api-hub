import { MODEL_MANAGEMENT_SOURCE_KINDS } from "~/features/ModelList/catalog/modelManagementSources"
import {
  getModelItemKey,
  type CalculatedModelItem,
} from "~/features/ModelList/presentation/modelListItems"
import { MODEL_LIST_SOURCE_IDENTITY_KINDS } from "~/services/modelCatalog/sourceIdentity"
import {
  createAccountModelVerificationHistoryTarget,
  createProfileModelVerificationHistoryTarget,
  getVerificationSummaryLatencyMs,
  serializeVerificationHistoryTarget,
  type ApiVerificationHistorySummary,
  type ApiVerificationHistoryTarget,
} from "~/services/verification/verificationResultHistory"

export const MODEL_LIST_VERIFICATION_RESULT_FILTERS = {
  PASS: "pass",
  FAIL: "fail",
  UNVERIFIED: "unverified",
} as const

export type ModelListVerificationResultFilter =
  (typeof MODEL_LIST_VERIFICATION_RESULT_FILTERS)[keyof typeof MODEL_LIST_VERIFICATION_RESULT_FILTERS]

export const DEFAULT_MODEL_LIST_VERIFICATION_RESULT_FILTERS = Object.values(
  MODEL_LIST_VERIFICATION_RESULT_FILTERS,
)

/** A shared provider row has no account verification history of its own. */
export function getModelListVerificationHistoryTarget(
  item: Pick<
    CalculatedModelItem,
    "model" | "source" | "sourceIdentity" | "comparisonGroup"
  >,
): ApiVerificationHistoryTarget | null {
  if (
    item.sourceIdentity?.kind ===
      MODEL_LIST_SOURCE_IDENTITY_KINDS.PROVIDER_CATALOG &&
    (item.sourceIdentity.hasSelectedAccount === false ||
      (item.sourceIdentity.hasSelectedAccount === true &&
        item.comparisonGroup !== undefined))
  )
    return null
  const modelId = item.model.model_name?.trim()
  if (!modelId) return null

  return item.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.PROFILE
    ? createProfileModelVerificationHistoryTarget(
        item.source.profile.id,
        modelId,
      )
    : createAccountModelVerificationHistoryTarget(
        item.source.account.id,
        modelId,
      )
}

/** Applies verification-result filtering and optional latency sorting. */
export function applyVerificationResultView<
  T extends Pick<
    CalculatedModelItem,
    "model" | "source" | "sourceIdentity" | "comparisonGroup"
  >,
>(
  models: T[],
  params: {
    selectedResults: ModelListVerificationResultFilter[]
    shouldSortByLatency: boolean
    verificationSummariesByKey: Record<string, ApiVerificationHistorySummary>
  },
) {
  const selectedResultSet = new Set(params.selectedResults)
  const indexedModels = models.map((item, index) => {
    const target = getModelListVerificationHistoryTarget(item)
    const summary = target
      ? params.verificationSummariesByKey[
          serializeVerificationHistoryTarget(target)
        ]
      : undefined

    return {
      item,
      index,
      itemKey: getModelItemKey(item),
      result:
        summary?.status ?? MODEL_LIST_VERIFICATION_RESULT_FILTERS.UNVERIFIED,
      latencyMs: getVerificationSummaryLatencyMs(summary),
    }
  })

  const filteredModels = indexedModels.filter((entry) =>
    selectedResultSet.has(entry.result),
  )

  if (!params.shouldSortByLatency) {
    return filteredModels.map(({ item }) => item)
  }

  return [...filteredModels]
    .sort((a, b) => {
      if (
        a.latencyMs !== null &&
        b.latencyMs !== null &&
        a.latencyMs !== b.latencyMs
      ) {
        return a.latencyMs - b.latencyMs
      }

      if (a.latencyMs !== null && b.latencyMs === null) return -1
      if (a.latencyMs === null && b.latencyMs !== null) return 1

      return a.index - b.index
    })
    .map(({ item }) => item)
}

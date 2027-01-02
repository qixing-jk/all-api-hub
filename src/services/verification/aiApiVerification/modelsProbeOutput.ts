export const MODEL_LIST_FAILURE_KINDS = {
  Empty: "empty",
  Unsupported: "unsupported",
  Timeout: "timeout",
  Network: "network",
  Upstream: "upstream",
  Malformed: "malformed",
} as const

export type ModelListFailureKind =
  (typeof MODEL_LIST_FAILURE_KINDS)[keyof typeof MODEL_LIST_FAILURE_KINDS]

export const MODEL_IDS_PREVIEW_LIMIT = 20

export type DiscoveredVerificationModel = {
  id: string
  displayName?: string
  ownedBy?: string
  created?: number
  inputTokenLimit?: number
  outputTokenLimit?: number
  supportedMethods?: string[]
  description?: string
}

export type ModelsProbeOutput = {
  modelCount: number
  suggestedModelId: string | null
  modelIdsPreview: string[]
  models?: DiscoveredVerificationModel[]
  resolvedBaseUrl?: string
  fallbackApplied?: { pathFallback?: boolean; authFallback?: "bearer" }
  pagination?: {
    pagesFetched: number
    truncated: boolean
    partialError?: boolean
    failedPage?: number
    failureReason?: string
  }
  sanitization?: { droppedInvalidCount: number; deduplicatedCount: number }
  inferredHttpStatus?: number
  upstreamCode?: string
  failureKind?: ModelListFailureKind
}

/** Reads current structured output and older preview-only result payloads. */
export function readModelsProbeOutput(output: unknown) {
  const record: Partial<ModelsProbeOutput> =
    output && typeof output === "object" ? output : {}
  const legacyIds = Array.isArray(record.modelIdsPreview)
    ? record.modelIdsPreview.filter(
        (id): id is string => typeof id === "string",
      )
    : []
  const models: DiscoveredVerificationModel[] = Array.isArray(record.models)
    ? record.models.filter(
        (model) =>
          model && typeof model === "object" && typeof model.id === "string",
      )
    : legacyIds.map((id) => ({ id }))
  return {
    incomplete: Boolean(
      record.pagination?.truncated ||
      record.pagination?.partialError ||
      (typeof record.modelCount === "number" &&
        record.modelCount > models.length),
    ),
    modelCount:
      typeof record.modelCount === "number" ? record.modelCount : models.length,
    suggestedModelId:
      typeof record.suggestedModelId === "string"
        ? record.suggestedModelId
        : null,
    modelIdsPreview: legacyIds,
    models,
    resolvedBaseUrl:
      typeof record.resolvedBaseUrl === "string"
        ? record.resolvedBaseUrl
        : undefined,
    fallbackApplied: record.fallbackApplied,
    pagination: record.pagination,
    sanitization: record.sanitization,
    inferredHttpStatus: record.inferredHttpStatus,
    upstreamCode: record.upstreamCode,
    failureKind: record.failureKind,
  }
}

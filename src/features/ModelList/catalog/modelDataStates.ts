export const MODEL_LIST_QUERY_KEYS = {
  PRICING: "model-pricing",
  CATALOG: "model-catalog",
} as const

export const MODEL_LIST_QUERY_SCOPE_VALUES = {
  NONE: "none",
} as const

// UI-facing account classifications; do not unify with internal error codes.
export const MODEL_LIST_ACCOUNT_ERROR_TYPES = {
  INVALID_FORMAT: "invalid-format",
  LOAD_FAILED: "load-failed",
  PARTIAL_LOAD_FAILED: "partial-load-failed",
  UNSUPPORTED_SOURCE: "unsupported-source",
} as const

export type ModelListAccountErrorType =
  (typeof MODEL_LIST_ACCOUNT_ERROR_TYPES)[keyof typeof MODEL_LIST_ACCOUNT_ERROR_TYPES]

/** Directory and favorites must identify the same settled failures on retry. */
export function getIncompleteCatalogSummary(
  items: readonly {
    name: string
    isLoading?: boolean
    errorType?: ModelListAccountErrorType
  }[],
  title: string,
) {
  const failed = items.filter((item) => !item.isLoading && item.errorType)
  if (!failed.length) return undefined
  return {
    count: failed.length,
    message: `${title} · ${failed.map((item) => item.name).join(", ")}`,
  }
}

// Internal enum-style codes used by the data layer; casing is intentional.
export const MODEL_LIST_DATA_ERROR_CODES = {
  INVALID_FORMAT: "INVALID_FORMAT",
  NO_AVAILABLE_KEYS: "NO_AVAILABLE_KEYS",
  UNSUPPORTED_SOURCE: "UNSUPPORTED_SOURCE",
} as const

/** Read structured codes without inferring classifications from error messages. */
export function getModelDataErrorCode(error: unknown) {
  return error && typeof error === "object"
    ? (error as { code?: unknown }).code
    : undefined
}

/** Common format failure for catalog loaders and native DTO parsers. */
export function createInvalidFormatError() {
  const code = MODEL_LIST_DATA_ERROR_CODES.INVALID_FORMAT
  return Object.assign(new Error(code), { code })
}

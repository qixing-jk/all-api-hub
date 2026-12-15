// Internal enum-style codes used by the data layer; casing is intentional.
export const MODEL_LIST_DATA_ERROR_CODES = {
  INVALID_FORMAT: "INVALID_FORMAT",
  UNSUPPORTED_SOURCE: "UNSUPPORTED_SOURCE",
} as const

/** Common format failure for catalog loaders and native DTO parsers. */
export function createInvalidFormatError() {
  const code = MODEL_LIST_DATA_ERROR_CODES.INVALID_FORMAT
  return Object.assign(new Error(code), { code })
}

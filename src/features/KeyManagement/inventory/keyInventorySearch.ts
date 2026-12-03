import {
  maskSecretForDisplay,
  normalizeSecretMaskForDisplay,
} from "~/utils/core/formatters"

/** Match inventory facts locally, accepting both upstream and displayed mask forms. */
export function matchesKeyInventorySearch(
  search: string,
  {
    label,
    secret,
    maskedLabel,
    searchValues = [],
  }: {
    label: string
    secret?: string
    maskedLabel?: string
    searchValues?: readonly string[]
  },
) {
  const query = search.trim().toLowerCase()
  if (!query) return true
  if (query.replace(/(?:[*•●]+|\.{3,}|…)/g, "").trim().length === 0)
    return false
  const normalizedMaskQuery = /(?:[*•●]+|\.{3,}|…)/.test(query)
    ? normalizeSecretMaskForDisplay(query)
    : query
  return [
    label,
    secret ?? "",
    maskedLabel ?? "",
    maskedLabel ? normalizeSecretMaskForDisplay(maskedLabel) : "",
    secret ? maskSecretForDisplay(secret) : "",
    ...searchValues,
  ].some((value) => {
    const candidate = value.toLowerCase()
    return candidate.includes(query) || candidate.includes(normalizedMaskQuery)
  })
}

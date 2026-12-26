import type { AccountSiteType } from "~/constants/siteType"
import {
  formatOptionalSkPrefixSiteTokenAuthKey,
  formatOptionalSkPrefixSiteTokenComparableKey,
  isMaskedApiTokenKey,
} from "~/services/accountTokens/apiTokenKey"
import type { KeyMaskEvidence } from "~/services/accountTokens/keyMaskEvidence"
import type { AccountKeyResourceFacts } from "~/services/apiAdapters/contracts/accountKeyResource"
import {
  maskSecretForDisplay,
  normalizeSecretMaskForDisplay,
} from "~/utils/core/formatters"

const PARTIAL_SK_PREFIXES: readonly string[] = ["s", "sk"]

/** Filter the displayed form, without changing case-sensitive credential identity checks. */
export function matchesKeyValue(
  search: string,
  secret: string,
  siteType?: AccountSiteType,
) {
  return formatOptionalSkPrefixSiteTokenAuthKey(secret, siteType)
    .toLowerCase()
    .includes(search.trim().toLowerCase())
}

/** Narrow reveal reads only with provider-confirmed edges. */
export function matchesKeyMask(
  search: string,
  keyMask: KeyMaskEvidence,
  siteType?: AccountSiteType,
) {
  // A visible "s" or "sk" may be part of the original sk- or of the raw
  // key. Both copied forms retain that edge before prefix normalization.
  const query = search.trim().toLowerCase()
  const edge = keyMask.prefix.toLowerCase()
  const candidate = PARTIAL_SK_PREFIXES.includes(edge)
    ? query
    : formatOptionalSkPrefixSiteTokenComparableKey(query, siteType)
  const prefix = formatOptionalSkPrefixSiteTokenComparableKey(edge, siteType)
  const suffix = keyMask.suffix.toLowerCase()
  return (
    Boolean(prefix || suffix) &&
    candidate.length > prefix.length + suffix.length &&
    candidate.startsWith(prefix) &&
    candidate.endsWith(suffix)
  )
}

/** Both inventories search the same provider facts, with optional dialog group labels. */
export function matchesKeyResourceSearch(
  search: string,
  row: AccountKeyResourceFacts,
  groups?: readonly string[],
) {
  return matchesKeyInventorySearch(search, {
    label: row.displayName,
    siteType: row.ref.siteType,
    secret: row.runtimeSecret,
    keyMask: row.keyMask,
    maskedLabel: row.maskedLabel,
    searchValues: groups
      ? [...(row.searchValues ?? []), ...groups]
      : row.searchValues,
  })
}

/** Match inventory facts locally, accepting both upstream and displayed mask forms. */
export function matchesKeyInventorySearch(
  search: string,
  {
    label,
    siteType,
    secret,
    keyMask,
    maskedLabel,
    searchValues = [],
  }: {
    label: string
    siteType?: AccountSiteType
    secret?: string
    keyMask?: KeyMaskEvidence
    maskedLabel?: string
    searchValues?: readonly string[]
  },
) {
  const query = search.trim().toLowerCase()
  if (!query) return true
  if (query.replace(/(?:[*•●]+|\.{3,}|…)/g, "").trim().length === 0)
    return false
  if (secret && matchesKeyValue(query, secret, siteType)) return true
  const maskedQuery = isMaskedApiTokenKey(query)
  // Confirmed edges can narrow the list, never establish credential identity.
  if (
    !secret &&
    keyMask &&
    !maskedQuery &&
    matchesKeyMask(search, keyMask, siteType)
  )
    return true
  const normalizedMaskQuery = maskedQuery
    ? normalizeSecretMaskForDisplay(query)
    : query
  return [
    label,
    maskedLabel ?? "",
    maskedLabel ? normalizeSecretMaskForDisplay(maskedLabel) : "",
    secret ? maskSecretForDisplay(secret) : "",
    ...searchValues,
  ].some((value) => {
    const candidate = value.toLowerCase()
    return candidate.includes(query) || candidate.includes(normalizedMaskQuery)
  })
}

import { SITE_TYPES, type AccountSiteType } from "~/constants/siteType"
import { getAccountSiteDefinition } from "~/services/accountSiteDefinitions"

const DISPLAY_NAME_FALLBACKS: Partial<Record<AccountSiteType, string>> = {
  [SITE_TYPES.ONE_API]: "One API",
  [SITE_TYPES.APIYI]: "APIYi",
  [SITE_TYPES.QULINK]: "Qulink",
  [SITE_TYPES.MODELFLARE]: "ModelFlare",
  [SITE_TYPES.VELOERA]: "Veloera",
  [SITE_TYPES.ONE_HUB]: "One Hub",
  [SITE_TYPES.DONE_HUB]: "Done Hub",
  [SITE_TYPES.V_API]: "V API",
  [SITE_TYPES.VO_API_V2]: "VoAPI V2",
  [SITE_TYPES.VO_API]: "VoAPI",
  [SITE_TYPES.SUPER_API]: "Super API",
  [SITE_TYPES.RIX_API]: "Rix API",
  [SITE_TYPES.NEO_API]: "Neo API",
  [SITE_TYPES.WONG_GONGYI]: "Wong Gongyi",
  [SITE_TYPES.AIHUBMIX]: "AIHubMix",
  [SITE_TYPES.SHAREDCHAT]: "Shared Chat",
}

/**
 * How strongly a single searchable field matches the normalized query. Exact
 * and word-level matches outrank partial matches, and a query inside a word
 * ranks last so unrelated names cannot surface from loose character hits.
 */
const SEARCH_MATCH_RANKS = {
  exact: 5,
  wordPrefix: 4,
  prefix: 3,
  word: 2,
  infix: 1,
} as const

const SEARCH_FIELD_WEIGHTS = {
  displayName: 4,
  id: 3,
  title: 2,
  hostname: 1,
} as const

/**
 * Hostnames and detection-title terms only match at word boundaries. Their
 * long, machine-shaped text would otherwise surface fragments such as the
 * `api` inside `rightapi.ai`.
 */
const PARTIAL_TERM_MIN_RANK = SEARCH_MATCH_RANKS.word

/** Returns the display name configured for an account site type. */
export function getAccountSiteTypeDisplayName(siteType: AccountSiteType) {
  return (
    getAccountSiteDefinition(siteType)?.onboarding?.displayName ??
    DISPLAY_NAME_FALLBACKS[siteType] ??
    siteType
  )
}

/** Searchable metadata for one account site type. */
export interface AccountSiteTypeSearchTerms {
  displayName: string
  id: string
  hostnames: string[]
  titleTerms: string[]
}

/**
 * Turns a detection title regex into plain searchable text. Only the literal
 * terms remain, so search never matches regex syntax such as `\b` or `(?:`.
 */
function getTitlePatternSearchText(pattern: RegExp) {
  return pattern.source
    .replace(/\(\?:[^)]*\)\?/g, " ")
    .replace(/\[\^?[^\]]*\]\??/g, " ")
    .replace(/\\[bB]/g, "")
    .replace(/\\s[*+?]?/g, " ")
    .replace(/[.*+?^${}()|[\]\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

/** Returns the IDs, display names, hostnames and detection-title terms. */
export function getAccountSiteTypeSearchTerms(
  siteType: AccountSiteType,
): AccountSiteTypeSearchTerms {
  const onboarding = getAccountSiteDefinition(siteType)?.onboarding
  const titleTerms = (onboarding?.detection?.titlePatterns ?? [])
    .map(getTitlePatternSearchText)
    .filter(Boolean)

  return {
    displayName: getAccountSiteTypeDisplayName(siteType),
    id: siteType,
    hostnames: [...(onboarding?.detection?.hostnames ?? [])],
    titleTerms,
  }
}

/**
 * Normalizes text and query in the same way: case, width, and separators are
 * ignored, while letters and numbers are kept, including CJK names.
 */
function normalizeSearchText(value: string) {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
}

/** Removes separator spaces so compact spellings can be compared. */
function compactSearchText(value: string) {
  return value.replace(/ /g, "")
}

/**
 * Ranks how a searchable field matches the normalized query. Display names and
 * IDs also accept compact spellings such as `oneapi` or `mid code` by
 * comparing separator-free text, but only as exact or prefix matches:
 * allowing compact matches mid-word would resurface unrelated fragments.
 */
function getSearchMatchRank(
  text: string,
  normalizedQuery: string,
  matchCompact = false,
) {
  const normalizedText = normalizeSearchText(text)
  if (!normalizedText) {
    return 0
  }

  if (normalizedText === normalizedQuery) {
    return SEARCH_MATCH_RANKS.exact
  }

  if (normalizedText.startsWith(normalizedQuery)) {
    return normalizedText.charAt(normalizedQuery.length) === " "
      ? SEARCH_MATCH_RANKS.wordPrefix
      : SEARCH_MATCH_RANKS.prefix
  }

  if (normalizedText.includes(` ${normalizedQuery}`)) {
    return SEARCH_MATCH_RANKS.word
  }

  if (normalizedText.includes(normalizedQuery)) {
    return SEARCH_MATCH_RANKS.infix
  }

  if (!matchCompact) {
    return 0
  }

  const compactQuery = compactSearchText(normalizedQuery)
  if (!compactQuery) {
    return 0
  }

  const compactText = compactSearchText(normalizedText)
  if (compactText === compactQuery) {
    return SEARCH_MATCH_RANKS.exact
  }

  return compactText.startsWith(compactQuery) ? SEARCH_MATCH_RANKS.prefix : 0
}

/** Scores one searchable field, ignoring matches below the field's minimum. */
function getSearchFieldScore(
  text: string,
  normalizedQuery: string,
  weight: number,
  {
    minimumRank = SEARCH_MATCH_RANKS.infix,
    matchCompact = false,
  }: { minimumRank?: number; matchCompact?: boolean } = {},
) {
  const rank = getSearchMatchRank(text, normalizedQuery, matchCompact)
  return rank >= minimumRank ? rank * 10 + weight : 0
}

/** Takes the strongest match across a site type's searchable fields. */
function getAccountSiteTypeSearchScore(
  siteType: AccountSiteType,
  normalizedQuery: string,
) {
  const terms = getAccountSiteTypeSearchTerms(siteType)
  return Math.max(
    getSearchFieldScore(
      terms.displayName,
      normalizedQuery,
      SEARCH_FIELD_WEIGHTS.displayName,
      {
        matchCompact: true,
      },
    ),
    getSearchFieldScore(terms.id, normalizedQuery, SEARCH_FIELD_WEIGHTS.id, {
      matchCompact: true,
    }),
    ...terms.titleTerms.map((term) =>
      getSearchFieldScore(term, normalizedQuery, SEARCH_FIELD_WEIGHTS.title, {
        minimumRank: PARTIAL_TERM_MIN_RANK,
      }),
    ),
    ...terms.hostnames.map((hostname) =>
      getSearchFieldScore(
        hostname,
        normalizedQuery,
        SEARCH_FIELD_WEIGHTS.hostname,
        { minimumRank: PARTIAL_TERM_MIN_RANK },
      ),
    ),
  )
}

/**
 * Filters site types to relevant matches and orders exact and word-prefix
 * matches first. Equal scores keep the incoming order, so the detected type
 * stays first when the query matches it as well as another type.
 */
export function filterAccountSiteTypesByQuery(
  siteTypes: readonly AccountSiteType[],
  query: string,
): AccountSiteType[] {
  const normalizedQuery = normalizeSearchText(query)
  if (!normalizedQuery) {
    return [...siteTypes]
  }

  return siteTypes
    .map((siteType, index) => ({
      siteType,
      index,
      score: getAccountSiteTypeSearchScore(siteType, normalizedQuery),
    }))
    .filter(({ score }) => score > 0)
    .sort((left, right) => right.score - left.score || left.index - right.index)
    .map(({ siteType }) => siteType)
}

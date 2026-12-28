import { parse } from "tldts"

import { toProtocolRoot } from "~/services/aiApi/protocolAddress"
import type { ApiVerificationApiType } from "~/services/verification/aiApiVerification/types"
import { normalizeHttpUrl } from "~/utils/core/url"
import {
  normalizeUrlForBasePath,
  normalizeUrlPathname,
  transformNormalizedUrlPath,
} from "~/utils/core/urlParsing"

import {
  compareCandidates,
  pushCandidate,
  trimWrappingPunctuation,
} from "./candidateCollection"
import {
  API_CHECK_CANDIDATE_CONFIDENCES,
  API_CHECK_CANDIDATE_KINDS,
  API_CHECK_CANDIDATE_REASONS,
  type ApiCheckCandidateConfidence,
  type ApiCheckCandidateReason,
  type InternalApiCheckCandidate,
} from "./candidateContract"

const HTTP_URL_PATTERN_SOURCE = String.raw`\bhttps?:\/\/[^\s'"]+`
const BARE_DOMAIN_PATTERN_SOURCE =
  /(^|[\s("'`[{<])([a-z0-9][a-z0-9.-]*\.[a-z]{2,}(?:[/?#][^\s'"]*)?)/.source

const COMMON_NON_URL_FILE_EXTENSIONS = new Set([
  "css",
  "csv",
  "gif",
  "jpeg",
  "jpg",
  "js",
  "json",
  "lock",
  "md",
  "png",
  "svg",
  "ts",
  "tsx",
  "txt",
  "yml",
  "yaml",
])

// Some file extensions are public suffixes too. Keep the broader exclusion
// specific to inference so URL source isolation for key scanning stays intact.
const INFERRED_URL_FILE_EXTENSIONS = new Set([
  ...COMMON_NON_URL_FILE_EXTENSIONS,
  "mov",
  "zip",
])

/**
 * Normalize a user-provided URL-like string into a stable base URL for API checks.
 *
 * - Adds implicit https:// when the scheme is missing.
 * - Drops query/hash fragments (base URLs should not include them).
 * - Removes trailing slashes.
 */
export function normalizeApiCheckBaseUrl(baseUrl: string): string | null {
  const normalized = normalizeHttpUrl(trimWrappingPunctuation(baseUrl))
  if (!normalized) return null

  return normalizeUrlForBasePath(normalized) || null
}

/**
 * Normalize a base URL by stripping a specific path segment and anything after it.
 */
function normalizeBaseUrlByStrippingPathSegment(
  baseUrl: string,
  segmentToStrip: string,
): string | null {
  const normalized = normalizeApiCheckBaseUrl(baseUrl)
  if (!normalized) return null

  return transformNormalizedUrlPath(normalized, (pathname) => {
    const segments = normalizeUrlPathname(pathname).split("/").filter(Boolean)
    const normalizedSegmentToStrip = segmentToStrip.toLowerCase()
    let lastMatchIndex = -1

    for (let index = segments.length - 1; index >= 0; index -= 1) {
      if (segments[index]?.toLowerCase() === normalizedSegmentToStrip) {
        lastMatchIndex = index
        break
      }
    }

    if (lastMatchIndex < 0) {
      return pathname
    }

    const prefixSegments = segments.slice(0, lastMatchIndex)
    return prefixSegments.length ? `/${prefixSegments.join("/")}` : "/"
  })
}

/**
 * Normalize a base URL for OpenAI/OpenAI-compatible requests.
 */
export function normalizeOpenAiFamilyBaseUrl(baseUrl: string): string | null {
  return normalizeBaseUrlByStrippingPathSegment(baseUrl, "v1")
}

/**
 * Normalize a base URL for Google/Gemini requests.
 */
export function normalizeGoogleFamilyBaseUrl(baseUrl: string): string | null {
  return normalizeBaseUrlByStrippingPathSegment(baseUrl, "v1beta")
}

/**
 * Normalize a base URL for probe execution, keeping behavior consistent across api types.
 */
export function normalizeProbeBaseUrl(params: {
  apiType: ApiVerificationApiType
  baseUrl: string
}): string | null {
  const normalized = normalizeApiCheckBaseUrl(params.baseUrl)
  return normalized ? toProtocolRoot(params.apiType, normalized) : null
}

/**
 * Detect dotted numeric versions that look like hostnames to the bare-domain regex.
 */
function isLikelyVersionString(value: string): boolean {
  return /^\d+(?:\.\d+){1,3}$/.test(value)
}

/**
 * Check whether a domain-like regex hit is part of an email address.
 */
function isEmailAddressLike(
  input: string,
  startIndex: number,
  endIndex: number,
) {
  return input[startIndex - 1] === "@" || input[endIndex] === "@"
}

/**
 * Filter bare-domain hits down to URL-like hostnames and optional paths.
 */
function isLikelyBareDomainCandidate(
  raw: string,
  context: "source" | "inferred",
): boolean {
  const candidate = trimWrappingPunctuation(raw)
  if (!candidate || candidate.includes("@")) return false
  if (/^https?:\/\//i.test(candidate)) return false
  if (isLikelyVersionString(candidate)) return false

  const host = candidate.split(/[/?#]/, 1)[0] ?? ""
  if (!/^[a-z0-9.-]+$/i.test(host)) return false

  const parts = host.split(".")
  if (parts.length < 2 || parts.includes("")) return false
  const tld = parts[parts.length - 1]?.toLowerCase() ?? ""
  if (tld.length < 2) return false
  if (/^\d+$/.test(tld)) return false

  const suffix = candidate[host.length]
  // Private hosts still count as URL sources and explicitly labeled endpoints.
  if (context === "source") {
    return !!suffix || !COMMON_NON_URL_FILE_EXTENSIONS.has(tld)
  }

  // A query or fragment alone can also be attached to a filename.
  if (suffix !== "/" && INFERRED_URL_FILE_EXTENSIONS.has(tld)) return false

  const { domain, isIcann } = parse(host.toLowerCase(), {
    extractHostname: false,
  })
  return !!isIcann && !!domain
}

/** Separate URL sources before free-form key cleanup or token guessing. */
export function splitApiCheckTextSources(input: string): {
  text: string
  urls: string[]
} {
  const urls: string[] = []
  let text = input.replace(new RegExp(HTTP_URL_PATTERN_SOURCE, "gi"), (url) => {
    urls.push(url)
    return "\n"
  })
  text = text.replace(
    new RegExp(BARE_DOMAIN_PATTERN_SOURCE, "gi"),
    (match: string, leading: string, raw: string, offset: number) => {
      if (
        !isLikelyBareDomainCandidate(raw, "source") ||
        isEmailAddressLike(text, offset, offset + match.length)
      )
        return match
      urls.push(`https://${raw}`)
      return `${leading}\n`
    },
  )
  return { text, urls }
}

/**
 * Collect and rank base URL candidates from free-form text.
 */
export function extractBaseUrlCandidates(
  rawInput: string,
): InternalApiCheckCandidate[] {
  const candidates: InternalApiCheckCandidate[] = []
  let insertionOrder = 0

  const pushBaseUrlCandidate = (
    value: string | null,
    reasons: ApiCheckCandidateReason[],
    confidence: ApiCheckCandidateConfidence,
  ) => {
    if (!value) return
    pushCandidate(candidates, {
      value,
      ...(!reasons.includes(API_CHECK_CANDIDATE_REASONS.PATH_NORMALIZED) && {
        baseUrlSource: reasons.includes(API_CHECK_CANDIDATE_REASONS.LABELED)
          ? "labeled"
          : "literal",
      }),
      kind: API_CHECK_CANDIDATE_KINDS.BASE_URL,
      confidence,
      reasons,
      autoPromptEligible: true,
      insertionOrder,
    })
    insertionOrder += 1
  }

  const pushNormalizedFamilyCandidates = (
    raw: string,
    reasons: ApiCheckCandidateReason[],
    confidence: ApiCheckCandidateConfidence = API_CHECK_CANDIDATE_CONFIDENCES.STANDARD,
  ) => {
    const normalized = normalizeApiCheckBaseUrl(raw)
    if (!normalized) return
    const openAiNormalized = normalizeOpenAiFamilyBaseUrl(raw)
    const googleNormalized = normalizeGoogleFamilyBaseUrl(raw)

    if (openAiNormalized !== normalized) {
      pushBaseUrlCandidate(
        openAiNormalized,
        [...reasons, API_CHECK_CANDIDATE_REASONS.PATH_NORMALIZED],
        confidence,
      )
    }
    if (googleNormalized !== normalized) {
      pushBaseUrlCandidate(
        googleNormalized,
        [...reasons, API_CHECK_CANDIDATE_REASONS.PATH_NORMALIZED],
        confidence,
      )
    }
    pushBaseUrlCandidate(normalized, reasons, confidence)
  }

  const baseUrlPattern =
    /\b(?:base[_\s-]?url|api[_\s-]?base|endpoint|proxy[_\s-]?url)\b\s*[:=]\s*([^\s'"]+)/gi
  for (const match of rawInput.matchAll(baseUrlPattern)) {
    const raw = trimWrappingPunctuation(match[1] ?? "")
    const isLabeledBareDomain = isLikelyBareDomainCandidate(raw, "source")
    const labeledReasons: ApiCheckCandidateReason[] = isLabeledBareDomain
      ? [
          API_CHECK_CANDIDATE_REASONS.LABELED,
          API_CHECK_CANDIDATE_REASONS.BARE_DOMAIN,
          API_CHECK_CANDIDATE_REASONS.SCHEME_ADDED,
        ]
      : [API_CHECK_CANDIDATE_REASONS.LABELED]
    const confidence: ApiCheckCandidateConfidence = isLabeledBareDomain
      ? API_CHECK_CANDIDATE_CONFIDENCES.ENHANCED_HIGH
      : API_CHECK_CANDIDATE_CONFIDENCES.STANDARD
    pushNormalizedFamilyCandidates(raw, labeledReasons, confidence)
  }

  const urlPattern = new RegExp(HTTP_URL_PATTERN_SOURCE, "gi")
  for (const match of rawInput.matchAll(urlPattern)) {
    const raw = trimWrappingPunctuation(match[0] ?? "")
    pushNormalizedFamilyCandidates(raw, [
      API_CHECK_CANDIDATE_REASONS.GENERIC_URL,
    ])
  }

  // Don't infer a URL from just the public-looking prefix of e.g. api.example.org9.
  const bareDomainPattern = new RegExp(
    String.raw`${BARE_DOMAIN_PATTERN_SOURCE}(?!\.?[\w-])`,
    "gi",
  )
  for (const match of rawInput.matchAll(bareDomainPattern)) {
    const raw = trimWrappingPunctuation(match[2] ?? "")
    const startIndex = match.index ?? 0
    const endIndex = startIndex + match[0].length
    if (isEmailAddressLike(rawInput, startIndex, endIndex)) continue
    if (!isLikelyBareDomainCandidate(raw, "inferred")) continue

    const withScheme = `https://${raw}`
    const baseReasons: ApiCheckCandidateReason[] = [
      API_CHECK_CANDIDATE_REASONS.BARE_DOMAIN,
      API_CHECK_CANDIDATE_REASONS.SCHEME_ADDED,
    ]

    pushNormalizedFamilyCandidates(
      withScheme,
      baseReasons,
      API_CHECK_CANDIDATE_CONFIDENCES.ENHANCED_HIGH,
    )
  }

  candidates.sort(compareCandidates)
  return candidates
}

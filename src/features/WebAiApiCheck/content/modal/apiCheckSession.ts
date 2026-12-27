import type { ApiCheckOpenModalDetail } from "~/features/WebAiApiCheck/content/events"
import {
  API_TYPES,
  API_VERIFICATION_MODES,
  API_VERIFICATION_REQUEST_PROFILES,
} from "~/services/verification/aiApiVerification"
import { normalizeProbeBaseUrl } from "~/services/verification/webAiApiCheck/credentialExtraction/baseUrlCandidates"
import { extractApiCheckCredentialsFromText } from "~/services/verification/webAiApiCheck/extractCredentials"

import { normalizeApiCheckSourceUrl } from "../profiles/apiCheckSourceUrl"
import type { ApiCheckModalViewModel } from "./apiCheckModalTypes"

/** Session reset and draft comparison must agree about untouched settings. */
export const API_CHECK_DEFAULTS = {
  apiType: API_TYPES.OPENAI_COMPATIBLE,
  mode: API_VERIFICATION_MODES.Streaming,
  profile: API_VERIFICATION_REQUEST_PROFILES.Default,
  enhanced: false,
} as const

/** Keep the original selection separate from the editable connection. */
export function readApiCheckSelection(detail: ApiCheckOpenModalDetail) {
  const sourceText = String(detail.sourceText ?? "")
  const apiKeyCleanupPatterns = detail.apiKeyCleanupPatterns ?? []
  const extracted = extractApiCheckCredentialsFromText(sourceText, {
    apiKeyCleanupPatterns,
  })
  const extraction = detail.extraction ?? {
    candidates: extracted.candidates,
    summary: extracted.summary,
  }
  const candidate = extraction.candidates.baseUrls[0]
  const baseUrl = candidate?.value ?? extracted.baseUrl ?? ""
  return {
    trigger: detail.trigger,
    pageUrl: detail.pageUrl || window.location.href,
    sourceText,
    apiKeyCleanupPatterns,
    extraction,
    baseUrl,
    sourceBaseUrl: candidate?.sourceBaseUrl ?? baseUrl,
    apiKey: extraction.candidates.apiKeys[0]?.value ?? extracted.apiKey ?? "",
  }
}

export type ApiCheckSelection = ReturnType<typeof readApiCheckSelection>

/** An active test asks before replacing even a different selection of the same credentials. */
export function resumesActiveSelection(
  origin: ApiCheckSelection,
  next: ApiCheckSelection,
) {
  return (
    origin.pageUrl === next.pageUrl &&
    (!next.sourceText.trim() ||
      origin.sourceText.trim() === next.sourceText.trim())
  )
}

/** A closed draft accepts an empty selection or matching credentials on the same page. */
export function matchesApiCheckSelection(
  origin: ApiCheckSelection,
  next: ApiCheckSelection,
  view: Pick<ApiCheckModalViewModel, "apiKey" | "baseUrl" | "apiType">,
) {
  if (origin.pageUrl !== next.pageUrl) return false
  if (!next.sourceText.trim()) return true
  if (!next.apiKey || !next.baseUrl) {
    return (
      origin.apiKey === next.apiKey &&
      origin.baseUrl === next.baseUrl &&
      origin.sourceText.trim() === next.sourceText.trim()
    )
  }

  // A shortened suggestion can represent several gateways under /v1/.
  // Only fall back to the edits when the original selection had no pair.
  const hasPair = !!(origin.apiKey && origin.baseUrl)
  if (next.apiKey !== (hasPair ? origin.apiKey : view.apiKey.trim()))
    return false
  const root = (baseUrl: string) =>
    normalizeProbeBaseUrl({ apiType: view.apiType, baseUrl })
  const previousRoot = root(hasPair ? origin.sourceBaseUrl : view.baseUrl)
  return previousRoot !== null && previousRoot === root(next.sourceBaseUrl)
}

export interface ApiCheckSession {
  origin: ApiCheckSelection
  initialBaseUrl: string
  saved: ReturnType<typeof draftSnapshot> | null
}

/** Compare editable fields and immutable result references. Auto-selection and history are not edits. */
export function draftSnapshot(view: ApiCheckModalViewModel) {
  const tools = view.verificationTools
  return {
    sourceText: view.sourceText,
    baseUrl: view.baseUrl.trim(),
    apiKey: view.apiKey.trim(),
    apiType: view.apiType,
    mode: view.verificationMode,
    profile: view.requestProfile,
    enhanced: view.requestProfileEnhanced,
    notes: view.notes,
    sourceUrl: view.sourceUrl,
    expiresAt: view.expiresAtInput,
    tags: JSON.stringify(view.selectedTagIds),
    model:
      view.modelId === (view.modelIdsOptions[0]?.value ?? "")
        ? null
        : view.modelId,
    results: [
      ...view.probes.map((probe) => probe.result),
      tools.pelican,
      tools.pelicanErrorMessage,
      tools.identity?.report,
      tools.identity?.failed,
      tools.questionAnswer?.result,
      tools.questionAnswer?.error,
      tools.contextCapacity?.result,
      tools.contextCapacity?.error,
      !tools.needle?.historical && tools.needle?.result,
    ].filter(Boolean),
  }
}

/** A successful save supersedes the original baseline, including any test results. */
export function hasDraftChanges(
  view: ApiCheckModalViewModel,
  session: ApiCheckSession,
) {
  const { origin, initialBaseUrl, saved } = session
  const baseline: ReturnType<typeof draftSnapshot> = saved ?? {
    sourceText: origin.sourceText,
    baseUrl: initialBaseUrl,
    apiKey: origin.apiKey,
    ...API_CHECK_DEFAULTS,
    notes: "",
    sourceUrl: normalizeApiCheckSourceUrl(origin.pageUrl) ?? "",
    expiresAt: "",
    tags: "[]",
    model: null,
    results: [],
  }
  const { results, ...fields } = draftSnapshot(view)
  return (
    results.length !== baseline.results.length ||
    results.some((result, index) => result !== baseline.results[index]) ||
    (Object.keys(fields) as (keyof typeof fields)[]).some(
      (key) => fields[key] !== baseline[key],
    )
  )
}

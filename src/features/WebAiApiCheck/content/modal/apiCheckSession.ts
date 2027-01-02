import type { ApiCheckOpenModalDetail } from "~/features/WebAiApiCheck/content/events"
import {
  API_TYPES,
  API_VERIFICATION_MODES,
  API_VERIFICATION_REQUEST_PROFILES,
  getOpenCodeRequestProfilePreselection,
  getResponsesEndpointPreselection,
  type ApiVerificationProbeResult,
} from "~/services/verification/aiApiVerification"
import { normalizeProbeBaseUrl } from "~/services/verification/webAiApiCheck/credentialExtraction/baseUrlCandidates"
import type { ApiCheckCandidate } from "~/services/verification/webAiApiCheck/credentialExtraction/candidateContract"
import { extractApiCheckCredentialsFromText } from "~/services/verification/webAiApiCheck/extractCredentials"
import type { ApiCheckProfileField } from "~/services/verification/webAiApiCheck/types"

import { normalizeApiCheckSourceUrl } from "../profiles/apiCheckSourceUrl"
import type { ApiCheckModalViewModel } from "./apiCheckModalTypes"

/** Session reset and draft comparison must agree about untouched settings. */
export const API_CHECK_DEFAULTS = {
  apiType: API_TYPES.OPENAI_COMPATIBLE,
  mode: API_VERIFICATION_MODES.Streaming,
  profile: API_VERIFICATION_REQUEST_PROFILES.Default,
  enhanced: false,
} as const

/** Only literal addresses from the source are protocol evidence. */
export function readLiteralBaseUrlEvidence(
  candidates: readonly ApiCheckCandidate[],
): string[] {
  return candidates
    .filter((candidate) => candidate.baseUrlSource)
    .map((candidate) => candidate.value)
}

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
  // A caller can omit source labels or send only a subset of the routes.
  // Opening and candidate picks must consider every route in this selection.
  const literalUrls = readLiteralBaseUrlEvidence([
    ...(detail.extraction?.candidates.baseUrls ?? []),
    ...extracted.candidates.baseUrls,
  ])
  return {
    trigger: detail.trigger,
    pageUrl: detail.pageUrl || window.location.href,
    sourceText,
    apiKeyCleanupPatterns,
    extraction,
    baseUrl,
    literalUrls,
    initialApiType:
      getResponsesEndpointPreselection({ baseUrl, literalUrls }) ??
      API_CHECK_DEFAULTS.apiType,
    initialRequestProfile:
      getOpenCodeRequestProfilePreselection({ baseUrl, literalUrls }) ??
      API_CHECK_DEFAULTS.profile,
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

/** Resolve competing paths against the user's explicit choice, then labeled endpoints. */
function gatewayRoots(
  candidates: ApiCheckSelection["extraction"]["candidates"]["baseUrls"],
  root: (url: string) => string | null,
  {
    selected,
    preferLabels = true,
  }: { selected?: string; preferLabels?: boolean } = {},
) {
  // Suggestions shortened for other protocols may coincide with an actual endpoint.
  const sources = candidates.filter((item) => item.baseUrlSource)
  const chosen = selected && root(selected)
  if (chosen && sources.some((item) => root(item.value) === chosen))
    return new Set([chosen])

  const labeled = sources.some((item) => item.baseUrlSource === "labeled")
  // Extraction can rank a full URL above a labeled bare domain. Keep the
  // leading source in the comparison even when labels narrow the rest.
  const plausible =
    preferLabels && labeled
      ? sources.filter(
          (item, index) => index === 0 || item.baseUrlSource === "labeled",
        )
      : sources
  return new Set(plausible.map((item) => root(item.value)))
}

/** A changed selection can overlap the old draft without identifying a unique gateway. */
export function resolveApiCheckSelection(
  {
    origin,
    chosenBaseUrl,
    chosenApiKey,
    editedBaseUrls,
    historyPrefilled,
  }: ApiCheckSession,
  next: ApiCheckSelection,
  view: Pick<
    ApiCheckModalViewModel,
    "apiKey" | "baseUrl" | "apiType" | "sourceText"
  >,
): "resume" | "replace" | "confirm" {
  if (origin.pageUrl !== next.pageUrl) return "replace"
  if (!next.sourceText.trim()) return "resume"
  const sameText = origin.sourceText.trim() === next.sourceText.trim()
  // Editing the source can replace both extracted fields. The unchanged
  // opening selection still identifies the workspace that owns those edits.
  if (
    sameText &&
    origin.apiKey === next.apiKey &&
    (origin.baseUrl === next.baseUrl || historyPrefilled)
  )
    return "resume"
  if (!next.apiKey || !next.baseUrl) return "replace"

  const hasPair = !!(origin.apiKey && origin.baseUrl)
  // A choice among offered keys identifies this draft. A free-form edit to a
  // complete pair still belongs to the original selection.
  const draftKey =
    chosenApiKey ?? (hasPair ? origin.apiKey : view.apiKey.trim())
  const incomingKeys = next.extraction.candidates.apiKeys
  const root = (baseUrl: string) =>
    normalizeProbeBaseUrl({ apiType: view.apiType, baseUrl })
  const sourceEdited = view.sourceText.trim() !== origin.sourceText.trim()
  // A choice from edited text can override its labels. Consider all literal
  // endpoints before replacing that draft on a later, ambiguous selection.
  const incoming = gatewayRoots(next.extraction.candidates.baseUrls, root, {
    selected:
      next.sourceText.trim() === view.sourceText.trim()
        ? chosenBaseUrl
        : undefined,
    preferLabels: !sourceEdited,
  })
  const unique = incoming.size === 1 && incomingKeys.length === 1
  // Compare each complete pair separately. Never combine the original key
  // with an edited gateway or the edited key with the original gateway.
  const initial = origin.extraction.candidates
  if (
    sourceEdited &&
    hasPair &&
    initial.apiKeys.length === 1 &&
    incomingKeys.some((item) => item.value === origin.apiKey)
  ) {
    const endpoints = gatewayRoots(initial.baseUrls, root, {
      preferLabels: false,
    })
    const [only] = endpoints
    if (endpoints.size === 1 && only && incoming.has(only))
      return unique ? "resume" : "confirm"
  }
  if (!incomingKeys.some((item) => item.value === draftKey)) return "replace"
  const previous =
    chosenBaseUrl || !hasPair
      ? new Set([root(chosenBaseUrl ?? view.baseUrl)])
      : gatewayRoots(
          editedBaseUrls ?? origin.extraction.candidates.baseUrls,
          root,
          { selected: view.baseUrl },
        )
  for (const endpoint of incoming) {
    if (endpoint && previous.has(endpoint))
      return previous.size === 1 && unique ? "resume" : "confirm"
  }
  return "replace"
}

export interface ApiCheckSession {
  origin: ApiCheckSelection
  initialBaseUrl: string
  /** Late history must not reset the baseline after an address edit. */
  baseUrlEdited: boolean
  historyPrefilled?: boolean
  /** Explicit choices survive subsequent edits to the source text. */
  chosenBaseUrl?: string
  chosenApiKey?: string
  editedBaseUrls?: ApiCheckSelection["extraction"]["candidates"]["baseUrls"]
  /** Only protect failed writes while their result rows still belong to this draft. */
  unsavedHistory: WeakSet<ApiVerificationProbeResult>
  saved: ReturnType<typeof draftSnapshot> | null
  /** Field acknowledgments belong to each credential, never to another draft. */
  confirmations: ProfileConfirmation[]
}

type DraftView = ApiCheckModalViewModel & { modelChosen: boolean }

type ProfileFields = Pick<
  ApiCheckModalViewModel,
  | "baseUrl"
  | "apiKey"
  | "apiType"
  | "notes"
  | "sourceUrl"
  | "expiresAtInput"
  | "selectedTagIds"
>

type ProfileIdentity = Pick<ProfileFields, "apiType" | "apiKey" | "baseUrl">

type ProfileConfirmation = {
  target: ProfileIdentity
  submitted: ReadonlySet<ApiCheckProfileField>
  confirmed: Partial<Record<ApiCheckProfileField, string>>
}

/** Match the credential used for creation, independent of the selected model. */
export function sameProfile(a: ProfileIdentity, b: ProfileIdentity) {
  return (
    a.apiType === b.apiType &&
    a.apiKey === b.apiKey &&
    normalizeProbeBaseUrl(a) === normalizeProbeBaseUrl(b)
  )
}

/** Manual credential switches share the form but not field acknowledgments. */
export function profileConfirmation(
  session: ApiCheckSession | null,
  target: ProfileIdentity,
) {
  return session?.confirmations.find((entry) =>
    sameProfile(entry.target, target),
  )
}

/** Deduplication can acknowledge some inputs even on the first save. */
export function recordProfileSave(
  session: ApiCheckSession,
  snapshot: ReturnType<typeof draftSnapshot>,
  {
    submitted,
    unappliedFields,
  }: {
    submitted: ReadonlySet<ApiCheckProfileField>
    unappliedFields: ApiCheckProfileField[]
  },
) {
  const { apiType, apiKey, baseUrl } = snapshot
  const target = { apiType, apiKey, baseUrl }
  let entry = profileConfirmation(session, target)
  if (!entry) {
    entry = { target, submitted, confirmed: {} }
    session.confirmations.push(entry)
  }
  entry.submitted = submitted
  for (const field of submitted) {
    if (!unappliedFields.includes(field))
      entry.confirmed[field] = snapshot[field]
  }
  if (!unappliedFields.length) session.saved = snapshot
}

/** Keep the save warning scoped to the submitted credential and metadata. */
export function profileSnapshot(view: ProfileFields) {
  return {
    baseUrl: view.baseUrl.trim(),
    apiKey: view.apiKey.trim(),
    apiType: view.apiType,
    notes: view.notes,
    sourceUrl: view.sourceUrl,
    expiresAt: view.expiresAtInput,
    tagIds: JSON.stringify([...view.selectedTagIds].sort()),
  }
}

/** Compare editable fields and immutable result references. Auto-selection and history are not edits. */
export function draftSnapshot(view: DraftView) {
  const tools = view.verificationTools
  return {
    ...profileSnapshot(view),
    sourceText: view.sourceText,
    mode: view.verificationMode,
    profile: view.requestProfile,
    enhanced: view.requestProfileEnhanced,
    model: view.modelChosen ? view.modelId : null,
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
export function hasDraftChanges(view: DraftView, session: ApiCheckSession) {
  if (
    view.metadataIncomplete ||
    view.probes.some(
      ({ result }) => result && session.unsavedHistory.has(result),
    )
  )
    return true
  const { origin, initialBaseUrl, saved } = session
  const confirmed: ReturnType<typeof draftSnapshot> = saved ?? {
    sourceText: origin.sourceText,
    baseUrl: initialBaseUrl,
    apiKey: origin.apiKey,
    ...API_CHECK_DEFAULTS,
    apiType: origin.initialApiType,
    profile: origin.initialRequestProfile,
    enhanced: origin.initialRequestProfile !== API_CHECK_DEFAULTS.profile,
    notes: "",
    sourceUrl: normalizeApiCheckSourceUrl(origin.pageUrl) ?? "",
    expiresAt: "",
    tagIds: "[]",
    model: null,
    results: [],
  }
  const { results, ...fields } = draftSnapshot(view)
  const metadata = profileConfirmation(session, fields)
  const baseline = { ...confirmed, ...metadata?.confirmed }
  return (
    results.length !== baseline.results.length ||
    results.some((result, index) => result !== baseline.results[index]) ||
    (Object.keys(fields) as (keyof typeof fields)[]).some(
      (key) => fields[key] !== baseline[key],
    )
  )
}

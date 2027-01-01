import { toProtocolRoot } from "~/services/aiApi/protocolAddress"
import { normalizeHttpUrl } from "~/utils/core/url"

import { API_TYPES, type ApiVerificationApiType } from "./types"

/**
 * Evidence that lets a new target start on the Responses protocol.
 *
 * Only literal addresses the user typed or the extractor copied verbatim are
 * evidence. A shortened candidate derived from `normalizeOpenAiFamilyBaseUrl`
 * (for example `/responses/v1/models` shortened to `/responses`) only shares a
 * suffix with a route; it is not a complete endpoint, and it must not decide
 * itself. Brand names, bare `/v1` mounts, `/models` discovery and a successful
 * GET never establish that the deployment accepts Responses either, so they
 * keep the compatible default.
 */
export interface ResponsesEndpointEvidence {
  /** The address the new target will use; it may be a shortened target. */
  baseUrl?: string
  /**
   * Literal addresses from this selection, re-extraction or input. History
   * and credential groups contain normalized roots and cannot supply routes.
   */
  literalUrls?: Array<string | null | undefined>
}

const OPENAI_OPERATION_ENDPOINTS = {
  Responses: "responses",
  ChatCompletions: "chat/completions",
} as const

type OpenAiOperationEndpoint =
  (typeof OPENAI_OPERATION_ENDPOINTS)[keyof typeof OPENAI_OPERATION_ENDPOINTS]

/** Read a named generation route before base-URL normalization removes it. */
function readOpenAiOperationEndpoint(
  address: string,
): OpenAiOperationEndpoint | null {
  const normalized = normalizeHttpUrl(address)
  if (!normalized) return null

  const pathname = new URL(normalized).pathname.replace(/\/+$/, "")
  if (/\/responses$/i.test(pathname))
    return OPENAI_OPERATION_ENDPOINTS.Responses
  if (/\/chat\/completions$/i.test(pathname))
    return OPENAI_OPERATION_ENDPOINTS.ChatCompletions
  return null
}

/**
 * Resolve the protocol a new target starts with, or `undefined` to keep the
 * existing compatible default.
 *
 * Only `literalUrls` are read. Addresses that do not resolve to the target's
 * own base URL are ignored: a second gateway quoted in the same page must not
 * decide this one.
 */
export function getResponsesEndpointPreselection({
  baseUrl,
  literalUrls = [],
}: ResponsesEndpointEvidence = {}): ApiVerificationApiType | undefined {
  const trimmed = baseUrl?.trim()
  const targetRoot = trimmed ? toProtocolRoot(API_TYPES.OPENAI, trimmed) : null
  if (!targetRoot) return undefined
  // A literal target that already names Chat Completions is authoritative for
  // this connection even when another URL on the page mentions Responses.
  if (
    trimmed &&
    readOpenAiOperationEndpoint(trimmed) ===
      OPENAI_OPERATION_ENDPOINTS.ChatCompletions
  )
    return undefined

  const named = new Set<OpenAiOperationEndpoint>()
  for (const address of literalUrls) {
    if (!address?.trim()) continue
    if (toProtocolRoot(API_TYPES.OPENAI, address) !== targetRoot) continue
    const endpoint = readOpenAiOperationEndpoint(address)
    if (endpoint) named.add(endpoint)
  }

  // Both routes on one address is a conflict, not evidence for either default.
  return named.has(OPENAI_OPERATION_ENDPOINTS.Responses) &&
    !named.has(OPENAI_OPERATION_ENDPOINTS.ChatCompletions)
    ? API_TYPES.OPENAI
    : undefined
}

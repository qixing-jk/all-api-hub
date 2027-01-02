import { normalizeHttpUrl } from "~/utils/core/url"

import {
  API_VERIFICATION_REQUEST_PROFILES,
  type ApiVerificationRequestProfile,
} from "./types"

/** Only a literal source address for the target's exact host can select OpenCode. */
export function getOpenCodeRequestProfilePreselection({
  baseUrl,
  literalUrls = [],
}: {
  baseUrl?: string
  literalUrls?: Array<string | null | undefined>
} = {}): ApiVerificationRequestProfile | undefined {
  const normalizedBaseUrl = baseUrl?.trim()
    ? normalizeHttpUrl(baseUrl.trim())
    : null
  if (!normalizedBaseUrl) return undefined

  const target = new URL(normalizedBaseUrl)
  if (target.hostname.toLowerCase() !== "opencode.ai") return undefined

  const isMatchingLiteralSource = literalUrls.some((address) => {
    if (!address?.trim()) return false
    const normalized = normalizeHttpUrl(address.trim())
    if (!normalized) return false
    return new URL(normalized).origin === target.origin
  })

  return isMatchingLiteralSource
    ? API_VERIFICATION_REQUEST_PROFILES.OpenCode
    : undefined
}

import {
  ACCOUNT_RUNTIME_KEY_SOURCES,
  type AccountRuntimeKeyLocator,
} from "~/services/accounts/keys/accountRuntimeKeys"
import {
  formatOptionalSkPrefixSiteTokenComparableKey,
  hasOptionalSkPrefixSiteTokenSemantics,
  hasUsableApiTokenKey,
} from "~/services/accountTokens/apiTokenKey"
import type { KeyMaskEvidence } from "~/services/accountTokens/keyMaskEvidence"

export type AccountRuntimeKeySecretEvidence = {
  readonly runtimeSecret?: string
  readonly keyMask?: KeyMaskEvidence
}

/** Reject a local key when provider plaintext or known visible edges contradict it. */
export function hasAssociatedProfileKeyMismatch(
  locator: AccountRuntimeKeyLocator,
  evidence: AccountRuntimeKeySecretEvidence | undefined,
  apiKey: string | undefined,
): boolean {
  const candidate = apiKey?.trim()
  if (!candidate || !evidence) return false

  const siteType =
    locator.source === ACCOUNT_RUNTIME_KEY_SOURCES.AccountKeyResource
      ? locator.ref.siteType
      : locator.siteType
  const providerSecret = evidence.runtimeSecret?.trim()
  if (providerSecret && hasUsableApiTokenKey(providerSecret)) {
    return (
      formatOptionalSkPrefixSiteTokenComparableKey(providerSecret, siteType) !==
      formatOptionalSkPrefixSiteTokenComparableKey(candidate, siteType)
    )
  }

  const mask = evidence.keyMask
  if (!mask) return false
  const matchesEdges = (key: string) =>
    key.startsWith(mask.prefix) && key.endsWith(mask.suffix)
  if (matchesEdges(candidate)) return false
  if (!hasOptionalSkPrefixSiteTokenSemantics(siteType)) return true
  const alternative = candidate.startsWith("sk-")
    ? candidate.slice(3)
    : `sk-${candidate}`
  return !matchesEdges(alternative)
}

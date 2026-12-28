import { isRecord } from "~/utils/core/object"

import { inspectRemoteFetchLifecycleEvidence } from "./remoteLifecycle"
import {
  reportSiteRateLimit,
  resolveSiteRequestLimitKey,
} from "./siteRequestLimiter"

/** Tab submissions bypass the regular transport's HTTP response observer. */
export function isRemoteRateLimit(
  reply: unknown,
): reply is Record<string, unknown> {
  return (
    isRecord(reply) &&
    reply.status === 429 &&
    !reply.localError &&
    inspectRemoteFetchLifecycleEvidence(reply).upstreamResponseReceived === true
  )
}

/** Report upstream feedback before a browser delivery releases its slot. */
export function reportRemoteRateLimit(fetchUrl: string, reply: unknown) {
  if (!isRemoteRateLimit(reply)) return false

  const retryAfter = isRecord(reply.headers)
    ? reply.headers["retry-after"]
    : undefined
  reportSiteRateLimit(
    resolveSiteRequestLimitKey(fetchUrl),
    typeof retryAfter === "string" ? retryAfter : undefined,
  )
  return true
}

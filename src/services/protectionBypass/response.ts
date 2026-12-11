import {
  isAliyunWafChallengeHtml,
  isAliyunWafScriptChallengeHtml,
} from "./aliyunWaf"

export const PROTECTION_RESPONSES = {
  EdgeInterception: "edge_interception",
  ScriptChallenge: "script_challenge",
} as const

export type ProtectionResponse =
  (typeof PROTECTION_RESPONSES)[keyof typeof PROTECTION_RESPONSES]

/** Classifies challenge evidence independently of site and HTTP status. */
export function classifyProtectionResponse(
  body: unknown,
  headers?: HeadersInit,
): ProtectionResponse | undefined {
  // Cloudflare documents this response header for all Challenge Page types:
  // https://developers.cloudflare.com/cloudflare-challenges/challenge-types/challenge-pages/detect-response/
  if (new Headers(headers).get("cf-mitigated") === "challenge")
    return PROTECTION_RESPONSES.EdgeInterception
  if (typeof body !== "string") return undefined
  if (isAliyunWafChallengeHtml(body))
    return PROTECTION_RESPONSES.EdgeInterception
  if (isAliyunWafScriptChallengeHtml(body))
    return PROTECTION_RESPONSES.ScriptChallenge
}

/** Identifies a challenge for callers that only need to distinguish it from site data. */
export function isProtectionResponse(body: unknown, headers?: HeadersInit) {
  return classifyProtectionResponse(body, headers) !== undefined
}

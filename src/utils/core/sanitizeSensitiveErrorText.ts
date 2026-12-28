import { sanitizeUrlForLog } from "~/utils/core/sanitizeUrlForLog"

const REDACTED = "[REDACTED]"
const URL_PATTERN = /https?:\/\/[^\s"'<>]+/gi
// Mask userinfo while the original authority is intact. A later host mask can break URL parsing.
const URL_USERINFO_PATTERN = /https?:\/\/([^\\/?#\s"'<>]+)(?=@)/gi
const BEARER_PATTERN = /\bBearer\s+([-A-Za-z0-9._~+/]+=*)/gi
const OPENAI_KEY_PATTERN = /\bsk-[A-Za-z0-9_-]{10,}\b/gi
const HEADER_PATTERN = /\b((?:set-)?cookie|authorization)\s*:\s*([^\r\n]+)/gi
const AUTH_PATTERN = /\b(authorization)\s*=\s*([^\r\n]+)/gi
const FIELD_PATTERN =
  /\b(token|access[\s_-]?token|refresh[\s_-]?token|admin[\s_-]?token|api[\s_-]?key|key|password|passwd|secret|client[\s_-]?secret|management[\s_-]?key)\s*[:=]\s*([^\s,&;]+)/gi

/**
 * A short custom value can split another secret or its identifying prefix.
 * Locate all affected spans before changing any characters, including overlaps.
 */
function maskKnownValues(text: string, secrets: readonly string[]) {
  const spans: [number, number][] = []
  for (const secret of new Set(secrets)) {
    if (!secret) continue
    for (
      let i = text.indexOf(secret);
      i !== -1;
      i = text.indexOf(secret, i + 1)
    )
      spans.push([i, i + secret.length])
  }
  if (!spans.length) return text

  // The final capture (or the full key) is the sensitive suffix.
  for (const pattern of [
    URL_USERINFO_PATTERN,
    BEARER_PATTERN,
    OPENAI_KEY_PATTERN,
    HEADER_PATTERN,
    AUTH_PATTERN,
    FIELD_PATTERN,
  ]) {
    for (const match of text.matchAll(pattern)) {
      const end = match.index + match[0].length
      spans.push([end - match.at(-1)!.length, end])
    }
  }
  for (const match of text.matchAll(URL_PATTERN)) {
    const suffix = match[0].search(/[?#]/)
    // Leave the delimiter so a root URL still has a valid host for sanitizeUrlForLog.
    if (suffix >= 0)
      spans.push([match.index + suffix + 1, match.index + match[0].length])
  }
  let result = ""
  let cursor = 0
  for (const [start, end] of spans.sort((a, b) => a[0] - b[0])) {
    if (start >= cursor) result += text.slice(cursor, start) + REDACTED
    cursor = Math.max(cursor, end)
  }
  return result + text.slice(cursor)
}

/** Best-effort cleanup for common credential shapes and any supplied exact values. */
export function sanitizeSensitiveErrorText(
  text: string,
  secrets?: readonly string[],
): string {
  const masked = secrets?.length ? maskKnownValues(text, secrets) : text
  return masked
    .replace(URL_PATTERN, (url) => sanitizeUrlForLog(url))
    .replace(BEARER_PATTERN, "Bearer " + REDACTED)
    .replace(OPENAI_KEY_PATTERN, REDACTED)
    .replace(HEADER_PATTERN, "$1: " + REDACTED)
    .replace(AUTH_PATTERN, "$1=" + REDACTED)
    .replace(FIELD_PATTERN, "$1=" + REDACTED)
}

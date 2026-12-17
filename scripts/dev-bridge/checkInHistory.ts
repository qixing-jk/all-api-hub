import { z } from "zod"

import { TEMP_CONTEXT_MODES } from "../../src/constants/tempContextMode.ts"
import { isRecord } from "../../src/utils/core/object.ts"

// The CLI runs directly in Node. Project only the diagnostic subset of
// protectionBypass/historyStorage that this command can safely disclose.
const HISTORY = {
  version: 1,
  limit: 100,
  executionVersion: 2,
  kind: "user_command",
  command: "manual_checkin",
  surface: "options",
} as const

const httpStatus = z
  .number()
  .int()
  .min(100)
  .max(599)
  .optional()
  .catch(undefined)
const code = z
  .enum([
    "ROBOT_CHALLENGE",
    "CONTENT_TYPE_MISMATCH",
    "HTTP_401",
    "HTTP_403",
    "HTTP_429",
    "HTTP_OTHER",
    "NETWORK_ERROR",
    "JSON_PARSE_ERROR",
  ])
  .optional()
  .catch(undefined)
const evidence = z.object({
  taskKind: z.enum([
    "api_fallback_fetch",
    "explicit_page_fetch",
    "profile_isolated_fetch",
    "turnstile_fetch",
    "native_page_action",
    "checkin_page_discovery",
    "session_read",
  ]),
  method: z.enum(["GET", "POST"]).optional(),
  fallbackDiagnostic: z.object({ code, statusCode: httpStatus }).optional(),
  status: z.enum(["started", "completed", "failed", "denied", "unavailable"]),
  contextMode: z.enum(TEMP_CONTEXT_MODES).optional(),
  httpStatus,
  errorCode: code,
  turnstileStatus: z
    .enum(["not_present", "token_obtained", "timeout", "error"])
    .optional(),
})

/** Select this Options command's tasks. Never infer a challenge from a 403 or HTML alone. */
export function summarizeCheckInHistory(
  raw: unknown,
  origin: string,
  started: number,
) {
  let history: unknown = raw
  if (typeof raw === "string") {
    try {
      history = JSON.parse(raw)
    } catch {
      return []
    }
  }
  if (
    !isRecord(history) ||
    history.version !== HISTORY.version ||
    !Array.isArray(history.entries)
  )
    return []
  return history.entries.slice(0, HISTORY.limit).flatMap((entry: unknown) => {
    if (
      !isRecord(entry) ||
      entry.origin !== origin ||
      typeof entry.startedAt !== "number" ||
      !Number.isSafeInteger(entry.startedAt) ||
      entry.startedAt < started ||
      entry.startedAt > Date.now()
    )
      return []
    const execution = entry.execution
    if (
      !isRecord(execution) ||
      execution.version !== HISTORY.executionVersion ||
      execution.kind !== HISTORY.kind ||
      execution.command !== HISTORY.command ||
      execution.surface !== HISTORY.surface
    )
      return []
    const parsed = evidence.safeParse(entry)
    return parsed.success ? [parsed.data] : []
  })
}

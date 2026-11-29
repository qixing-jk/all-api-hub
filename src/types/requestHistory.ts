/** Reported request outcomes, ordered from oldest to newest; never uptime. */
export const REQUEST_OUTCOMES = {
  Success: "success",
  CallerError: "caller-error",
  UpstreamError: "upstream-error",
  Unknown: "unknown",
} as const

export type RequestOutcome =
  (typeof REQUEST_OUTCOMES)[keyof typeof REQUEST_OUTCOMES]

/** Maximum number of reported samples retained for a compact history. */
export const REQUEST_HISTORY_SAMPLE_LIMIT = 60

export const IDENTITY_TEST_ID = "model-authenticity"
export const IDENTITY_SAMPLE_COUNT = 3

export const IDENTITY_VERDICTS = {
  Pass: "pass",
  Suspect: "suspect",
  Unknown: "unknown",
} as const

// Each scorer can abstain independently. Only the combined report can
// identify conflicting rankings or a group that cannot be resolved.
const abstentions = {
  Close: "close",
  Rejected: "rejected",
  Unavailable: "unavailable",
  Unsupported: "unsupported",
  Invalid: "invalid",
  Partial: "partial",
} as const
export const FINGERPRINT_STATUSES = {
  ...abstentions,
  Ranked: "ranked",
} as const
export const IDENTITY_REASONS = {
  ...abstentions,
  Conflict: "conflict",
  Group: "group",
} as const

export const IDENTITY_SERVER_ERROR = "server"

// Diagnostic codes from readCompletion are distinct from the user-facing categories.
export const IDENTITY_COMPLETION_CODES = {
  Incomplete: "incomplete",
  Refused: "refused",
} as const

export const IDENTITY_COMPLETION_ERRORS = {
  Truncated: "truncated",
  Empty: "empty",
  Refused: "refused",
} as const

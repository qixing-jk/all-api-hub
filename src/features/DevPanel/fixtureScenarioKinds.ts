/** Inputs shared by fixture builders and dev-panel commands without loading storage. */
export const DEV_FINANCIAL_FIXTURE_KINDS = {
  Common: "common",
  SiteTypes: "site-types",
  SiteStates: "site-states",
  AllowanceStates: "allowance-states",
} as const

export const DEV_SITE_FINANCIAL_STATES = {
  Default: "default",
  Zero: "zero",
  Missing: "missing",
  Stale: "stale",
  Requests: "requests",
} as const

/** Identifiers shared by seeded account names and browser checks. */
export const DEV_ALLOWANCE_STATES = {
  Normal: "normal",
  Zero: "zero",
  Large: "large",
  LastKnown: "last-known",
  Unread: "unread",
  Unreported: "unreported",
  RefreshFailed: "refresh-failed",
  Incomplete: "incomplete",
  Unlimited: "unlimited",
} as const

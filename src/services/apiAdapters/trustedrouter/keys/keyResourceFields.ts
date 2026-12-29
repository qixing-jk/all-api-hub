export const TRUSTED_ROUTER_KEY_FIELDS = {
  Name: "name",
  Limit: "limit",
  LimitDaily: "limit_daily",
  LimitWeekly: "limit_weekly",
  LimitMonthly: "limit_monthly",
  ExpiresAt: "expires_at",
  Management: "management",
} as const

/** Editable USD limits, in the order the console shows them. */
export const TRUSTED_ROUTER_KEY_LIMIT_FIELDS = [
  TRUSTED_ROUTER_KEY_FIELDS.Limit,
  TRUSTED_ROUTER_KEY_FIELDS.LimitDaily,
  TRUSTED_ROUTER_KEY_FIELDS.LimitWeekly,
  TRUSTED_ROUTER_KEY_FIELDS.LimitMonthly,
] as const

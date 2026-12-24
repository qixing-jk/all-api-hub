import { CONSOLE_COOKIE_SESSIONS } from "~/services/accountSiteDefinitions/cookieSessions"
import { ASSET_KINDS } from "~/services/amounts/financialConstants"

export const NOFXONE_ENDPOINTS = {
  Dashboard: "/en/dashboard",
  Identity: "/api/auth/get-session",
  ApiKeys: "/api/portal/api-keys",
} as const

/** The NofxOne HTTPS console uses Better Auth's secure session cookie. */
export const NOFXONE_SESSION_COOKIE_NAME =
  CONSOLE_COOKIE_SESSIONS.nofxone.loginCookieName

export const NOFXONE_SESSION_HTTP = {
  Ok: 200,
  BadRequest: 400,
  Unauthorized: 401,
} as const

export const NOFXONE_KEY_STATUSES = {
  Active: "active",
  Inactive: "inactive",
} as const

/** The inventory adapter and the key card use the same field identifiers. */
export const NOFXONE_KEY_FIELDS = {
  Quota: "quota",
  FiveHours: "rate_limit_5h",
  Day: "rate_limit_1d",
  Week: "rate_limit_7d",
  Expiry: "expiry",
} as const

export const NOFXONE_POINTS_ASSET = {
  kind: ASSET_KINDS.Quota,
  id: "nofxone-points",
  label: "NofxOne points",
  displayScale: 1,
  displayLabel: "points",
} as const

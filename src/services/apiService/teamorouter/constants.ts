/**
 * TeamoRouter console routes. Every path is same-origin with the saved account
 * URL (`teamorouter.com` / `teamorouter.cn`), and `api.teamorouter.com` serves
 * the identical contract, so callers never rebuild the origin.
 */
export const TEAMO_ROUTER_ENDPOINTS = {
  /** Raw user payload; no envelope. */
  Identity: "/api/user/me",
  /** Account scope for every org-scoped billing and key route. */
  CurrentOrg: "/v1/orgs/current",
  Balance: "/v1/billing/me/balance",
  UsageSummary: (orgId: string) =>
    `/v1/orgs/${encodeURIComponent(orgId)}/usage/summary`,
  ApiKeys: (orgId: string) => `/v1/orgs/${encodeURIComponent(orgId)}/api-keys`,
  ApiKeyRevoke: (orgId: string, recordId: string) =>
    `/v1/orgs/${encodeURIComponent(orgId)}/api-keys/${encodeURIComponent(recordId)}/revoke`,
  Referrals: "/api/referrals/summary",
  Announcements: "/api/announcement-center/feed",
  /** Key-scoped runtime catalogue; the same Bearer credential serves it. */
  Models: "/v1/models",
  /** Provider-wide price table; public, no credential needed. */
  ModelPricing: "/v1/models/pricing",
} as const

/**
 * Native key lifecycle values. `revoked` keeps the record in the inventory with
 * its issue metadata. The adapter exposes revocation without deleting the row.
 */
export const TEAMO_ROUTER_KEY_STATUSES = {
  Active: "active",
  Revoked: "revoked",
} as const

export type TeamorouterKeyStatus =
  (typeof TEAMO_ROUTER_KEY_STATUSES)[keyof typeof TEAMO_ROUTER_KEY_STATUSES]

/** Billing modes published by the native public price table. */
export const TEAMO_ROUTER_BILLING_MODES = {
  Token: "token",
  PerImage: "per_image",
} as const

/**
 * Where the signed-in console keeps its 30-day session bearer. It is read only
 * by the content-session extractor after the live identity check.
 */
export const TEAMO_ROUTER_TOKEN_STORAGE_KEY = "teamo.router.auth.token"

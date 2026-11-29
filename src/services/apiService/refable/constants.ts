/** Console routes of the Refable account API, all same-origin on the saved site URL. */
export const REFABLE_ENDPOINTS = {
  PublicConfig: "/api/public/config",
  AuthMe: "/api/auth/me",
  AuthRefresh: "/api/auth/refresh",
  Account: "/api/account",
  UsageSummary: "/api/usage/summary",
  UsageByModel: "/api/usage/by-model",
  UsageLogs: "/api/usage/logs",
  Keys: "/api/keys",
  KeyOptions: "/api/keys/options",
  ModelsAvailable: "/api/models/available",
  PublicModels: "/api/models",
  Invite: "/api/invite",
  Notices: "/api/notices",
  Notifications: "/api/notifications",
  MarkNoticesRead: "/api/notifications/notices/read",
  CheckInStatus: "/api/checkin/status",
} as const

/**
 * Native key lifecycle values: `1` is active and `2` is disabled. Deleted keys
 * are removed, so no further states were observed.
 */
export const REFABLE_KEY_STATUSES = {
  Active: 1,
  Disabled: 2,
} as const

/** Published group billing modes; unknown native modes retain token billing. */
export const REFABLE_GROUP_BILLING_MODES = {
  Token: "token",
  PerRequest: "per_request",
} as const

/** Console envelope codes, distinct from HTTP response statuses. */
export const REFABLE_RESPONSE_CODES = { Success: 1, Failure: 0 } as const

/** Native recent-request sample codes; unrecognized values remain unknown. */
export const REFABLE_REQUEST_OUTCOMES = {
  Success: "ok",
  CallerError: "caller",
  UpstreamError: "fail",
} as const

/** Bound native inventory traversal even when a server ignores pagination. */
export const REFABLE_KEY_PAGINATION = { PageSize: 50, MaxPages: 1000 } as const

/** Version of the provider's reported USD wallet observations. */
export const REFABLE_WALLET_CONTRACT_VERSION = "wallet-usd/v1"

/**
 * The console client persists only `{accessToken, user}` in localStorage
 * (`refable-auth`); the single-use refresh token is deliberately stripped from
 * page storage and lives in the HttpOnly `tg_refable_refresh` cookie.
 */
export const REFABLE_AUTH_STORAGE_KEY = "refable-auth"
export const REFABLE_REFRESH_COOKIE_NAME = "tg_refable_refresh"

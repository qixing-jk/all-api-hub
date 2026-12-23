/** Stable status values shared by browser login protocols and their results. */
export const BROWSER_LOGIN_STATUS = {
  Authenticated: "authenticated",
  Cancelled: "cancelled",
  Failed: "failed",
  IdentityMismatch: "identity_mismatch",
  InteractionRequired: "interaction_required",
  SessionBusy: "session_busy",
  Unsupported: "unsupported",
  Uncertain: "uncertain",
} as const

/** Safe failure facts carried from native pages to the final task result. */
export const BROWSER_LOGIN_FAILURE_REASONS = {
  VerificationRequired: "verification_required",
  InvalidResponse: "invalid_response",
  NetworkError: "network_error",
  AuthorizationVerificationRequired: "authorization_verification_required",
  ProviderLoginPage: "provider_login_page",
  AuthorizationTimeout: "authorization_timeout",
  AuthorizationUnconfirmed: "authorization_unconfirmed",
  OAuthPreparationFailed: "oauth_preparation_failed",
  PageUnavailable: "page_unavailable",
  SessionConflict: "session_conflict",
} as const
export type BrowserLoginFailureReason =
  (typeof BROWSER_LOGIN_FAILURE_REASONS)[keyof typeof BROWSER_LOGIN_FAILURE_REASONS]

/** A backend start page and its authorization provider can each require verification. */
export const LOGIN_REDIRECT_STAGES = {
  Site: "site",
  Provider: "provider",
} as const

/** Password and OAuth flows must serialize against the same website session. */
export const BROWSER_LOGIN_SESSION_KEYS = {
  NewApi: "new-api-session",
  Sub2Api: "sub2api-session",
} as const

/** Session policy shared by login callers and the native content protocol. */
export const BROWSER_LOGIN_SESSION_MODES = {
  Reuse: "reuse",
  Fresh: "fresh",
} as const
export type BrowserLoginSessionMode =
  (typeof BROWSER_LOGIN_SESSION_MODES)[keyof typeof BROWSER_LOGIN_SESSION_MODES]

/** Initial navigation and post-logout navigation have the same load budget. */
export const BROWSER_LOGIN_PAGE_TIMEOUT_MS = 30_000

/** Distinguishes native verification from a session that needs a user's sign-out. */
export const LOGIN_VERIFICATION_REASONS = {
  Login: "login",
  Session: "login-session",
  CheckIn: "check-in",
} as const
export type LoginVerificationReason =
  (typeof LOGIN_VERIFICATION_REASONS)[keyof typeof LOGIN_VERIFICATION_REASONS]

/**
 * Console routes of the BananaRouter account API. The console origin
 * (`bananarouter.com`) serves every `/api/*` route on the saved site URL;
 * `api.bananarouter.com` is inference-only and never an account origin.
 */
export const BANANAROUTER_ENDPOINTS = {
  Profile: "/api/user/profile",
  StatsOverview: "/api/user/stats/overview",
  StatsModelsTop: "/api/user/stats/models/top",
  BalanceLogs: "/api/user/balance-logs",
  RequestLogs: "/api/user/request-logs",
  UserAnnouncements: "/api/user/announcements",
  Tokens: "/api/tokens",
  TokenGroups: "/api/tokens/group-options",
  Models: "/api/models",
} as const

/**
 * The console persists its 30-day JWT in a JS-readable cookie and replays it as
 * `Authorization: Bearer`. The cookie alone is rejected by every `/api/*` route
 * (verified 2026-10-29), so the extension stores the token, not the cookie.
 */
export const BANANAROUTER_ACCESS_TOKEN_COOKIE = "nbp_access_token"

/**
 * Native token lifecycle values. The console's own edit route rejects anything
 * else with "Status must be one of: 0 1", and the row list reports the same two
 * values.
 */
export const BANANAROUTER_KEY_STATUSES = {
  Disabled: 0,
  Active: 1,
} as const

/** A key's quota is either a request count or a stored-amount cap. */
export const BANANAROUTER_QUOTA_MODES = {
  Count: "count",
  Amount: "amount",
} as const

export const BANANAROUTER_KEY_PAGE_SIZE = 100

/** Native model and group fields used to interpret billing. */
export const BANANAROUTER_PRICING_SHAPES = {
  FixedCall: "fixed_call",
  Token: "token",
  ResolutionBucket: "resolution_bucket",
  ImageCount: "image_count",
  VideoDuration: "video_duration",
  VideoUsage: "video_usage",
  VideoToken: "video_token",
  SeedreamPro: "volcengine_seedream_pro",
} as const

export const BANANAROUTER_MODEL_FIELDS = {
  LanguageModel: "llm",
  TokenBilling: "per_token",
  DiscountBadge: "discount",
} as const

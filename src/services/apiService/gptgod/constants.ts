/**
 * GPT-GOD console protocol. Every route below was captured from the live
 * console on 2026-10-28 (see `.scratch/gptgod-adaptation/evidence/`); the
 * `/api/*` prefix is the console's own axios `baseURL`.
 */
export const GPTGOD_ENDPOINTS = {
  Info: "/api/user/info",
  Groups: "/api/user/groups",
  Models: "/api/user/models",
  Checkin: "/api/user/checkin",
  Redeem: "/api/user/cdkey/use",
  KeyList: "/api/user/api/list",
  KeyCreate: "/api/user/api/create",
  KeyUpdate: "/api/user/api/update",
  KeyDelete: "/api/user/api/delete",
} as const

export const GPTGOD_GATEWAY_ACCOUNT_PATH = "/v1/mine"

/** The only verified console credential is this HttpOnly session cookie pair. */
export const GPTGOD_SESSION_COOKIE_NAME = "EGG_SESS"

/** Console envelope codes that carry protocol meaning beyond "failed". */
export const GPTGOD_RESPONSE_CODES = {
  /** HTTP 401 `{code:-4}` when the console session is missing or expired. */
  Unauthenticated: -4,
  /** HTTP 429 `{code:-29}` when today's check-in was already claimed. */
  AlreadyCheckedIn: -29,
} as const

/** The console's own list page size; the deployment also accepts larger pages. */
export const GPTGOD_KEY_PAGE_SIZE = 50
export const GPTGOD_KEY_MAX_PAGES = 100

/** Invite links are `https://gptgod.online/register/<invite_code>`. */
export const GPTGOD_REGISTER_PATH = "/register"

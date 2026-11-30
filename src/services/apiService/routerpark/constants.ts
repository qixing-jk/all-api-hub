/**
 * Router Park console routes. Every account route is same-origin with the saved
 * site URL; the inference gateway (`/v1/*`) is the same origin as well.
 * Verified 2026-10-28 on https://routerpark.com.
 */
export const ROUTERPARK_ENDPOINTS = {
  Identity: "/api/auth/session",
  Balance: "/api/user/balance",
  Stats: "/api/user/stats",
  Keys: "/api/user/api-keys",
  CheckIn: "/api/user/check-in",
  CheckInCaptcha: "/api/user/check-in/captcha",
  InviteStats: "/api/user/invite-stats",
  Announcements: "/api/posts",
  /** Gateway model list; `/api/models` is an editorial catalogue, not the gateway's. */
  Models: "/v1/models",
} as const

/**
 * The console keeps money in integer USD cents: `/api/user/balance` answers
 * `balance: 3000` for `balanceInDollars: "30.00"`, and every other amount
 * (`quota`, `usedQuota`, `reward`, spend totals) uses the same unit.
 */
export const ROUTERPARK_CENTS_PER_USD = 100

/** Native key statuses; `exhausted` is derived by the site, not user-set. */
export const ROUTERPARK_KEY_STATUSES = {
  Active: "active",
  Inactive: "inactive",
  Exhausted: "exhausted",
} as const

export type RouterParkKeyStatus =
  (typeof ROUTERPARK_KEY_STATUSES)[keyof typeof ROUTERPARK_KEY_STATUSES]

/**
 * The native create dialog rejects more than $100 per key
 * (`额度不能超过 $100（10,000 cents）`). `quota: 0` is its unlimited sentinel
 * and `unlimitedQuota` carries the same choice explicitly.
 */
export const ROUTERPARK_KEY_MAX_QUOTA_CENTS = 10_000

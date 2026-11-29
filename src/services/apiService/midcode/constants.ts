/**
 * MidCode (https://midcode.cc) account protocol constants.
 *
 * MidCode runs the FanAPI backend (upstream `Fansky123/FanAPI`: Go + Gin with a
 * JWT console session and 64-hex inference API keys). Its account API lives on
 * the same origin under `/api/user/*`, so this integration is not a New API
 * derivative: `/api/status`, `/api/user/self` and `/api/user/token` do not exist.
 *
 * Two credentials are usable for the whole `/api/user/*` surface (verified live
 * on 2026-10-28 against midcode.cc):
 * - the console JWT stored in `localStorage["token"]` (HS256, `sub` = user id),
 *   which the site expires after `jwt_expire_hours` and never refreshes, and
 * - an inference API key, accepted through `X-API-Key`, `X-Goog-Api-Key` or
 *   `Authorization: Bearer <key>`.
 * The API key is the durable credential; the console JWT is kept alongside it
 * for session-scoped evidence and account identity.
 */

/** Console routes on the saved site origin. */
export const MIDCODE_ENDPOINTS = {
  Profile: "/api/user/profile",
  Balance: "/api/user/balance",
  Stats: "/api/user/stats",
  TokenStats: "/api/user/stats/tokens",
  Keys: "/api/user/apikeys",
  ModelGroups: "/api/user/model-groups",
  Invite: "/api/user/invite",
  Redeem: "/api/user/cards/redeem",
  /** Account-scoped model/channel catalog with per-group rendered prices. */
  Channels: "/api/user/channels",
  PublicChannels: "/api/public/channels",
  PublicSettings: "/api/public/settings",
} as const

/** localStorage key holding the console's Bearer JWT. */
export const MIDCODE_TOKEN_STORAGE_KEY = "token"

/**
 * Native credit scale: `balance_credits` is 1/1,000,000 CNY, so the console's
 * `balance_cny` is `balance_credits / 1_000_000`. This is a CNY amount, not a
 * token allowance.
 */
export const MIDCODE_CREDITS_PER_CNY = 1_000_000

/** Native financial evidence and day boundaries shared by account and key facts. */
export const MIDCODE_FINANCIAL_CONTRACT_VERSION = "cny-credits-1000000/v1"
export const MIDCODE_DAY_TIME_ZONE = "Asia/Shanghai"

/** Native channel billing discriminators; unknown values remain unsupported. */
export const MIDCODE_BILLING_TYPES = {
  Token: "token",
  Count: "count",
  Image: "image",
  Video: "video",
  Audio: "audio",
} as const

/** Known official-price comparison statuses published with routing groups. */
export const MIDCODE_OFFICIAL_PRICE_STATUSES = {
  Available: "available",
  Inconsistent: "inconsistent",
} as const

export const MIDCODE_BASIS_POINTS_PER_RATIO = 10_000

/** Local credential discriminator for a console-session-only import. */
const MIDCODE_CONSOLE_CREDENTIAL_PREFIX = "midcode-console:"

const PAIRED_CREDENTIAL_PREFIX = "midcode-credentials:"

export type MidcodeCredentials = { apiKey: string; consoleToken: string }

/**
 * Decodes the local credential envelope. A bare value is an API key; the
 * console prefix marks a JWT-only import. Both credential forms can manage
 * keys; only the API key is also an inference credential.
 */
export function parseMidcodeCredentials(
  value: string | undefined,
): MidcodeCredentials {
  const credential = value?.trim() ?? ""
  if (credential.startsWith(PAIRED_CREDENTIAL_PREFIX)) {
    try {
      const parsed: unknown = JSON.parse(
        credential.slice(PAIRED_CREDENTIAL_PREFIX.length),
      )
      if (
        parsed &&
        typeof parsed === "object" &&
        "apiKey" in parsed &&
        "consoleToken" in parsed &&
        typeof parsed.apiKey === "string" &&
        typeof parsed.consoleToken === "string"
      )
        return {
          apiKey: parsed.apiKey.trim(),
          consoleToken: parsed.consoleToken.trim(),
        }
    } catch {
      /* Invalid envelopes are never sent as bearer tokens. */
    }
    return { apiKey: "", consoleToken: "" }
  }
  return credential.startsWith(MIDCODE_CONSOLE_CREDENTIAL_PREFIX)
    ? {
        apiKey: "",
        consoleToken: credential
          .slice(MIDCODE_CONSOLE_CREDENTIAL_PREFIX.length)
          .trim(),
      }
    : { apiKey: credential, consoleToken: "" }
}

/** Uses the existing atomic account credential store, backup and sync paths. */
export function encodeMidcodeCredentials({
  apiKey,
  consoleToken,
}: MidcodeCredentials): string {
  apiKey = apiKey.trim()
  consoleToken = consoleToken.trim()
  if (!apiKey)
    return consoleToken
      ? `${MIDCODE_CONSOLE_CREDENTIAL_PREFIX}${consoleToken}`
      : ""
  if (!consoleToken) return apiKey
  return PAIRED_CREDENTIAL_PREFIX + JSON.stringify({ apiKey, consoleToken })
}

/**
 * Requests prefer the durable API key; a console-only import still reads the
 * account. The middleware resolves an API key before the JWT, so one bearer
 * header serves both credential shapes.
 */
export function resolveMidcodeBearer(credential: string | undefined) {
  const { apiKey, consoleToken } = parseMidcodeCredentials(credential)
  return apiKey || consoleToken
}

/** Read quickly from the stored value; the console verifies authenticity. */
export function isMidcodeConsoleJwt(value: string): boolean {
  return /^ey[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value.trim())
}

/** An API key is 64 hex characters; console JWTs are three dot-separated parts. */
export function isMidcodeApiKey(value: string): boolean {
  return /^[0-9a-f]{64}$/i.test(value.trim())
}

/** Extracts only the saved inference key for account-key identity checks. */
export function resolveMidcodeApiKey(
  value: string | undefined,
): string | undefined {
  const { apiKey } = parseMidcodeCredentials(value)
  return isMidcodeApiKey(apiKey) ? apiKey : undefined
}

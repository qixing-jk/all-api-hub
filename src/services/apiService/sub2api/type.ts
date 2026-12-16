/**
 * Sub2API DTOs and route constants.
 *
 * Sub2API frontends commonly wrap responses in an envelope:
 * `{ code, message, data }`.
 */

export const SUB2API_SESSION_BINDING_MISMATCH_CODE = "SESSION_BINDING_MISMATCH"

/** Native JWT middleware codes that identify an authentication rejection. */
// https://github.com/Wei-Shaw/sub2api/blob/b1748c4ea99ce2120401a269142aa071e18a84da/backend/internal/server/middleware/jwt_auth.go#L37-L100
export const SUB2API_JWT_AUTH_REJECTION_CODES: ReadonlySet<string> = new Set([
  "UNAUTHORIZED",
  "INVALID_AUTH_HEADER",
  "EMPTY_TOKEN",
  "TOKEN_EXPIRED",
  "INVALID_TOKEN",
  "USER_NOT_FOUND",
  "USER_INACTIVE",
  "TOKEN_REVOKED",
])

export const SUB2API_PANEL_KEY_ERRORS = {
  Mismatch: "PANEL_PROOF_KEY_MISMATCH",
  WebsiteKeyMissing: "PANEL_PROOF_BROWSER_KEY_MISSING",
  IndependentSessionRequired: "PANEL_PROOF_INDEPENDENT_SESSION_REQUIRED",
} as const

export const SUB2API_BILLING_MODES = {
  TOKEN: "token",
  PER_REQUEST: "per_request",
  IMAGE: "image",
} as const

export const SUB2API_WHOLE_REQUEST_BASIS = "whole_request"

export const SUB2API_AUTH_ME_ENDPOINT = "/api/v1/auth/me"
export const SUB2API_AUTH_LOGIN_ENDPOINT = "/api/v1/auth/login"
export const SUB2API_AUTH_LOGOUT_ENDPOINT = "/api/v1/auth/logout"
export const SUB2API_AUTH_REFRESH_ENDPOINT = "/api/v1/auth/refresh"
export const SUB2API_PUBLIC_SETTINGS_ENDPOINT = "/api/v1/settings/public"
export const SUB2API_AFFILIATE_ENDPOINT = "/api/v1/user/aff"
export const SUB2API_KEYS_ENDPOINT = "/api/v1/keys"
export const SUB2API_ANNOUNCEMENTS_ENDPOINT = "/api/v1/announcements"
export const SUB2API_MODEL_PLAZA_ENDPOINT = "/api/v1/model-plaza"
export const SUB2API_AVAILABLE_CHANNELS_ENDPOINT = "/api/v1/channels/available"
export const SUB2API_AVAILABLE_GROUPS_ENDPOINT = "/api/v1/groups/available"
export const SUB2API_GROUP_RATES_ENDPOINT = "/api/v1/groups/rates"
export const SUB2API_USAGE_STATS_ENDPOINT = "/api/v1/usage/stats"

type IntLike = number | string
type NumericLike = number | string

export type Sub2ApiEnvelope<T> = {
  /**
   * Sub2API response code (0 indicates success; non-zero indicates a business error).
   */
  code: number
  /**
   * Sub2API response message.
   */
  message: string
  data?: T
}

export type Sub2ApiPaginatedData<T> = {
  items?: T[]
  total?: number
  page?: number
  page_size?: number
  pages?: number
}

/**
 * User payload returned under `data` for Sub2API `/api/v1/auth/me`.
 */
export type Sub2ApiAuthMeData = {
  id: IntLike
  username?: string | null
  email?: string | null
  balance?: NumericLike | null
}

export type Sub2ApiAuthMeResponse = Sub2ApiEnvelope<Sub2ApiAuthMeData>

export type Sub2ApiPublicSettingsData = {
  /** Admin-advertised API addresses, not console aliases or account API routing. */
  api_base_url?: string | null
  custom_endpoints?:
    readonly { name?: string; endpoint: string; description?: string }[] | null
  affiliate_enabled?: boolean | null
  site_name?: string | null
  github_oauth_enabled?: boolean | null
  google_oauth_enabled?: boolean | null
  linuxdo_oauth_enabled?: boolean | null
  oidc_oauth_enabled?: boolean | null
  oidc_oauth_provider_name?: string | null
  dingtalk_oauth_enabled?: boolean | null
  wechat_oauth_open_enabled?: boolean | null
  turnstile_enabled?: boolean | null
  totp_enabled?: boolean | null
  tencent_captcha_enabled?: boolean | null
  aliyun_captcha_enabled?: boolean | null
}

export type Sub2ApiAffiliateData = {
  aff_code?: string | null
}

export type Sub2ApiGroupData = {
  id: IntLike
  name?: string | null
  description?: string | null
  rate_multiplier?: NumericLike | null
}

/** Provider-native group identity and safe display metadata. */
export type Sub2ApiGroupDescriptor = {
  readonly id: number
  readonly displayName: string
  readonly description: string
  readonly ratio: number
}

export type Sub2ApiKeyStatus =
  "active" | "inactive" | "quota_exhausted" | "expired" | (string & {})

export type Sub2ApiKeyData = {
  id: IntLike
  user_id?: IntLike | null
  key?: string | null
  name?: string | null
  status?: Sub2ApiKeyStatus | number | null
  quota?: NumericLike | null
  quota_used?: NumericLike | null
  expires_at?: string | number | null
  created_at?: string | number | null
  updated_at?: string | number | null
  ip_whitelist?: string[] | string | null
  group_id?: IntLike | null
  group?: Sub2ApiGroupData | null
  Group?: Sub2ApiGroupData | null
}

export type Sub2ApiKeyListData =
  Sub2ApiPaginatedData<Sub2ApiKeyData> | Sub2ApiKeyData[]

/** Validated native key identity; quota and expiry retain Sub2API semantics. */
export type Sub2ApiNativeKey = Omit<
  Sub2ApiKeyData,
  "id" | "key" | "name" | "group_id"
> & {
  id: number
  key: string
  name: string
  group_id?: number
  group_name: string
}

export type Sub2ApiUsageStatsData = {
  total_requests?: NumericLike | null
  total_input_tokens?: NumericLike | null
  total_output_tokens?: NumericLike | null
  total_actual_cost?: NumericLike | null
}

export type Sub2ApiAnnouncementData = {
  id?: IntLike | null
  title?: string | null
  content?: string | null
  message?: string | null
  body?: string | null
  created_at?: string | number | null
  updated_at?: string | number | null
  read_at?: string | number | null
}

export type Sub2ApiAnnouncementListData =
  Sub2ApiPaginatedData<Sub2ApiAnnouncementData> | Sub2ApiAnnouncementData[]

export type Sub2ApiKeyWritePayloadBase = {
  name: string
  group_id?: number | null
  quota?: number
  ip_whitelist?: string[]
}

export type Sub2ApiCreateKeyPayload = Sub2ApiKeyWritePayloadBase & {
  expires_in_days?: number
}

export type Sub2ApiUpdateKeyPayload = Sub2ApiKeyWritePayloadBase & {
  status?: "active" | "inactive"
  expires_at?: string
  reset_quota?: boolean
}

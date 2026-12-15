/** Rejections recognized by both panel signing and Model List recovery. */
export const SUB2API_PANEL_PROOF_REASONS = {
  Invalid: "PANEL_PROOF_INVALID",
  Time: "PANEL_PROOF_TIME",
} as const

/** Distinguish proof rejection from other authorization failures. */
export function isSub2ApiPanelProofRejection(reason: unknown): boolean {
  return (
    reason === SUB2API_PANEL_PROOF_REASONS.Invalid ||
    reason === SUB2API_PANEL_PROOF_REASONS.Time
  )
}

/** Canonical Sub2API API-key platform metadata. */
const SUB2API_API_KEY_ACCOUNT_PLATFORM_METADATA = {
  openai: { label: "OpenAI" },
  anthropic: { label: "Anthropic" },
  gemini: { label: "Gemini" },
  grok: { label: "Grok" },
  antigravity: { label: "Antigravity" },
} as const

export type Sub2ApiApiKeyAccountPlatform =
  keyof typeof SUB2API_API_KEY_ACCOUNT_PLATFORM_METADATA

/** Sub2API API-key account platforms exposed by the upstream admin API. */
export const SUB2API_API_KEY_ACCOUNT_PLATFORMS: readonly Sub2ApiApiKeyAccountPlatform[] =
  Object.freeze(
    Object.keys(
      SUB2API_API_KEY_ACCOUNT_PLATFORM_METADATA,
    ) as Sub2ApiApiKeyAccountPlatform[],
  )

/** First canonical platform, spelled out so the default is never `undefined`. */
export const SUB2API_DEFAULT_ACCOUNT_PLATFORM: Sub2ApiApiKeyAccountPlatform =
  SUB2API_API_KEY_ACCOUNT_PLATFORMS[0] ?? "openai"

export const SUB2API_API_KEY_ACCOUNT_PLATFORM_LABELS: Readonly<
  Record<Sub2ApiApiKeyAccountPlatform, string>
> = Object.freeze(
  Object.fromEntries(
    SUB2API_API_KEY_ACCOUNT_PLATFORMS.map((platform) => [
      platform,
      SUB2API_API_KEY_ACCOUNT_PLATFORM_METADATA[platform].label,
    ]),
  ) as Record<Sub2ApiApiKeyAccountPlatform, string>,
)

export const isSub2ApiManagedResourcePlatform = (
  value: unknown,
): value is Sub2ApiApiKeyAccountPlatform =>
  typeof value === "string" &&
  SUB2API_API_KEY_ACCOUNT_PLATFORMS.includes(
    value as Sub2ApiApiKeyAccountPlatform,
  )

export const SUB2API_MANAGED_RESOURCE_STATUS = {
  Active: "active",
  Inactive: "inactive",
  Error: "error",
} as const

export type Sub2ApiApiKeyAccountStatus =
  (typeof SUB2API_MANAGED_RESOURCE_STATUS)[keyof typeof SUB2API_MANAGED_RESOURCE_STATUS]

const SUB2API_API_KEY_ACCOUNT_STATUSES: readonly Sub2ApiApiKeyAccountStatus[] =
  Object.freeze(Object.values(SUB2API_MANAGED_RESOURCE_STATUS))

export const isSub2ApiManagedResourceStatus = (
  value: unknown,
): value is Sub2ApiApiKeyAccountStatus =>
  typeof value === "string" &&
  SUB2API_API_KEY_ACCOUNT_STATUSES.includes(value as Sub2ApiApiKeyAccountStatus)

export const SUB2API_ADMIN_REQUEST_TIMEOUT_MS = 30_000

export const SUB2API_MANAGED_RESOURCE_FIELD_IDS = {
  Name: "name",
  Platform: "platform",
  Status: "status",
  BaseUrl: "baseURL",
  Key: "key",
  Models: "supportedModels",
  Concurrency: "concurrency",
  Priority: "priority",
  Notes: "notes",
} as const

export const SUB2API_MANAGED_RESOURCE_EDITABLE_FIELD_IDS = Object.freeze([
  SUB2API_MANAGED_RESOURCE_FIELD_IDS.Name,
  SUB2API_MANAGED_RESOURCE_FIELD_IDS.Platform,
  SUB2API_MANAGED_RESOURCE_FIELD_IDS.Status,
  SUB2API_MANAGED_RESOURCE_FIELD_IDS.BaseUrl,
  SUB2API_MANAGED_RESOURCE_FIELD_IDS.Key,
  SUB2API_MANAGED_RESOURCE_FIELD_IDS.Models,
  SUB2API_MANAGED_RESOURCE_FIELD_IDS.Concurrency,
  SUB2API_MANAGED_RESOURCE_FIELD_IDS.Priority,
  SUB2API_MANAGED_RESOURCE_FIELD_IDS.Notes,
])

export const SUB2API_MANAGED_RESOURCE_TABLE_FIELD_IDS = [
  SUB2API_MANAGED_RESOURCE_FIELD_IDS.Name,
  SUB2API_MANAGED_RESOURCE_FIELD_IDS.Platform,
  SUB2API_MANAGED_RESOURCE_FIELD_IDS.BaseUrl,
  SUB2API_MANAGED_RESOURCE_FIELD_IDS.Status,
  SUB2API_MANAGED_RESOURCE_FIELD_IDS.Concurrency,
  SUB2API_MANAGED_RESOURCE_FIELD_IDS.Priority,
] as const

export const SUB2API_MANAGED_RESOURCE_DETAIL_FIELD_IDS = [
  ...SUB2API_MANAGED_RESOURCE_TABLE_FIELD_IDS,
  SUB2API_MANAGED_RESOURCE_FIELD_IDS.Key,
  SUB2API_MANAGED_RESOURCE_FIELD_IDS.Models,
  SUB2API_MANAGED_RESOURCE_FIELD_IDS.Notes,
] as const

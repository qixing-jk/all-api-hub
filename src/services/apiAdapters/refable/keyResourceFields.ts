/** Native editor identities shared by descriptors and their presentation policy. */
export const REFABLE_KEY_EDITOR_FIELDS = {
  Name: "name",
  Group: "groupId",
  Models: "modelIds",
  Unlimited: "unlimited",
  Quota: "quotaLimitUsd",
  Rpm: "rpmLimit",
  Concurrency: "concurrencyLimit",
  IpWhitelist: "ipWhitelist",
  ExpiresAt: "expiresAt",
  Enabled: "enabled",
} as const

/** Inventory fact identities for restrictions and rate limits. */
export const REFABLE_KEY_FACT_FIELDS = {
  Quota: "quota",
  Expiry: "expiry",
  LastUsed: "accessed_time",
  Group: "groupId",
  Models: "modelIds",
  IpWhitelist: "ipWhitelist",
  RateLimit: "rateLimit",
} as const

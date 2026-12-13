export const SHAREDCHAT_GETME_ENDPOINT = "/frontend-api/getme"
export const SHAREDCHAT_CODEX_QUOTA_ENDPOINT = "/frontend-api/vibe-code/quota"
export const SHAREDCHAT_CODEX_INVITE_OVERVIEW_ENDPOINT =
  "/frontend-api/vibe-code/codex/invite/overview?page=1&pageSize=1"
export const SHAREDCHAT_CODEX_RESET_KEY_ENDPOINT =
  "/frontend-api/vibe-code/reset-key"
export const SHAREDCHAT_CODEX_BASE_URL = "https://new.sharedchat.cc/codex"
export const SHAREDCHAT_SUBSCRIPTION_COLLECTION = "codex-subscription"
export const SHAREDCHAT_BILLING_TYPES = {
  Count: "count",
  Amount: "amount",
} as const

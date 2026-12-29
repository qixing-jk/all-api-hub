/**
 * TrustedRouter management API constants.
 *
 * Contract: https://trustedrouter.com/docs and the public server source at
 * https://github.com/Lore-Hex/quill-router (`routes/keys.py`,
 * `routes/billing.py`, `routes/workspaces.py`). Every route is rooted at the
 * console origin's `/v1`; the inference host does not serve them.
 */
export const TRUSTED_ROUTER_ENDPOINTS = {
  currentKey: "/key",
  workspaces: "/workspaces",
  credits: "/credits",
  keys: "/keys",
  key: (hash: string) => `/keys/${encodeURIComponent(hash)}`,
} as const

export const TRUSTED_ROUTER_RESPONSE_ERRORS = {
  Workspace: "invalid_trustedrouter_workspace",
  Credits: "invalid_trustedrouter_credits",
  CurrentKey: "invalid_trustedrouter_current_key",
  KeyList: "invalid_trustedrouter_key_list",
  Key: "invalid_trustedrouter_key",
  CreatedKey: "invalid_trustedrouter_created_key",
  Model: "invalid_trustedrouter_model",
} as const

/** Integer money fields are millionths of a USD. */
export const TRUSTED_ROUTER_MICRODOLLARS_PER_USD = 1_000_000

/** Scope that lets a delegated key call models. Unscoped keys always can. */
export const TRUSTED_ROUTER_INFERENCE_SCOPE = "inference"

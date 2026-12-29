/**
 * Sentinel selection value for entering Key Management "All accounts" mode.
 */
export const KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE = "all" as const

/** Both inventory scans still go through the per-site transport queue. */
export const KEY_INVENTORY_CHECK_CONCURRENCY = 4

/** Inventory modes owned by the account-key controller. */
export const ACCOUNT_KEY_RESOURCE_CONTROLLER_MODES = {
  Idle: "idle",
  Single: "single",
  All: "all",
} as const

/** Commands shared by the controller and its editor workflow. */
export const ACCOUNT_KEY_RESOURCE_EDITOR_MODES = {
  Create: "create",
  Edit: "edit",
} as const

export type AccountKeyResourceEditorMode =
  (typeof ACCOUNT_KEY_RESOURCE_EDITOR_MODES)[keyof typeof ACCOUNT_KEY_RESOURCE_EDITOR_MODES]

/** Guidance shown alongside the editable fields, independent of submit feedback. */
export const ACCOUNT_KEY_EDITOR_NOTICE_VARIANTS = {
  Default: "default",
  Warning: "warning",
} as const

export const ACCOUNT_KEY_EDITOR_NOTICE_PLACEMENTS = {
  Footer: "footer",
} as const

export type AccountKeyEditorNoticeVariant =
  (typeof ACCOUNT_KEY_EDITOR_NOTICE_VARIANTS)[keyof typeof ACCOUNT_KEY_EDITOR_NOTICE_VARIANTS]

/** Independently owned cancellable requests within one controller. */
export const ACCOUNT_KEY_RESOURCE_REQUEST_SLOTS = {
  Inventory: "inventory",
  Scopes: "scopes",
  Opening: "opening",
  Action: "action",
} as const

/**
 * Route parameters consumed by Key Management deep links.
 */
export const KEY_MANAGEMENT_ROUTE_PARAMS = {
  AccountId: "accountId",
  AssociationId: "associationId",
  GuidedImport: "guidedImport",
  TokenId: "tokenId",
  Workspace: "workspace",
} as const

/** States emitted while resolving an association deep-link target. */
export const KEY_MANAGEMENT_ASSOCIATION_TARGET_STATES = {
  Loading: "loading",
  Locating: "locating",
  Found: "found",
  Missing: "missing",
  NeedsConfirmation: "needs-confirmation",
  Unavailable: "unavailable",
} as const

export type KeyManagementAssociationTargetState =
  (typeof KEY_MANAGEMENT_ASSOCIATION_TARGET_STATES)[keyof typeof KEY_MANAGEMENT_ASSOCIATION_TARGET_STATES]

export type KeyManagementAssociationTargetResultState =
  | typeof KEY_MANAGEMENT_ASSOCIATION_TARGET_STATES.Found
  | typeof KEY_MANAGEMENT_ASSOCIATION_TARGET_STATES.Missing

export type KeyManagementAssociationTargetLookupState =
  | typeof KEY_MANAGEMENT_ASSOCIATION_TARGET_STATES.Locating
  | KeyManagementAssociationTargetResultState

/**
 * Supported guided import targets for Key Management deep links.
 */
export const KEY_MANAGEMENT_GUIDED_IMPORT_TARGETS = {
  ManagedSite: "managedSite",
} as const

export const ACCOUNT_KEY_STATUS_FILTERS = {
  All: "all",
  Enabled: "enabled",
  Disabled: "disabled",
  Expired: "expired",
  Unknown: "unknown",
} as const

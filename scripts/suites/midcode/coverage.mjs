/** Stable report IDs shared by suite registration and observed outcomes. */
export const MIDCODE_KEY_CASES = {
  Refresh: "account.refresh",
  Inventory: "keys.inventory",
  CreateDefaults: "keys.create.defaults",
  CreateValidation: "keys.create.validation",
  CreateCancel: "keys.create.cancel",
  CreateSuccess: "keys.create.success",
  EditGroups: "keys.edit.groups",
  EditStaleConflict: "keys.edit.stale-conflict",
  DeleteCancel: "keys.delete.cancel",
  DeleteConfirm: "keys.delete.confirm",
}

export const MIDCODE_ACTION_CASES = {
  Invite: "account.invite-link",
  RedemptionRejected: "account.redemption.rpc-rejected",
  Navigation: "navigation.routes",
  Announcements: "site.announcements",
}

export const MIDCODE_MODEL_CASES = {
  Catalog: "models.catalog",
  PublishedPricing: "models.published-pricing",
  Search: "models.search",
}

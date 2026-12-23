export const ACCOUNT_MANAGEMENT_ROUTE_PARAMS = {
  Action: "action",
  AccountDialogRecovery: "accountDialogRecovery",
  AccountId: "accountId",
  SiteTypeFilter: "siteTypeFilter",
  FocusSection: "focusSection",
} as const

export const ACCOUNT_MANAGEMENT_ROUTE_ACTIONS = {
  Add: "add",
  Edit: "edit",
} as const

/** Section targeted when opening the account editor for login recovery. */
export const ACCOUNT_LOGIN_SECTION_ID = "account-login"

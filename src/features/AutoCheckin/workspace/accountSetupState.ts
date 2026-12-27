/** The empty results view distinguishes an empty account list from incomplete setup. */
export const ACCOUNT_SETUP_STATES = {
  Ready: "ready",
  NoAccounts: "no_accounts",
  NoDetectionAccounts: "no_detection_accounts",
} as const

export type AccountSetupState =
  (typeof ACCOUNT_SETUP_STATES)[keyof typeof ACCOUNT_SETUP_STATES]

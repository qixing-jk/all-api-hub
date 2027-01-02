import type { AccountSiteType } from "~/constants/siteType"
import type { AuthTypeEnum } from "~/types"
import type { AccountTodayStatsAvailability } from "~/types/accountTodayStats"

export const ACCOUNT_SITE_SUPPLEMENTAL_AUTH_KINDS = {
  None: "none",
  Sub2ApiRefreshToken: "sub2api_refresh_token",
  KimiRefreshToken: "kimi_refresh_token",
  /**
   * A second static credential with a narrower scope than the account's primary
   * one. AI/ML API splits its console: key management rejects regular API keys
   * and billing rejects management keys, so one account needs both.
   */
  SecondaryApiKey: "secondary_api_key",
} as const

export type AccountSiteSupplementalAuthKind =
  (typeof ACCOUNT_SITE_SUPPLEMENTAL_AUTH_KINDS)[keyof typeof ACCOUNT_SITE_SUPPLEMENTAL_AUTH_KINDS]

export const ACCOUNT_SITE_CREATED_TOKEN_SECRET_HANDLING = {
  ResponseKey: "response_key",
  OneTimeSecretDialog: "one_time_secret_dialog",
} as const

export type AccountSiteCreatedTokenSecretHandling =
  (typeof ACCOUNT_SITE_CREATED_TOKEN_SECRET_HANDLING)[keyof typeof ACCOUNT_SITE_CREATED_TOKEN_SECRET_HANDLING]

export const ACCOUNT_SITE_TOKEN_FORM_NETWORK_LIMIT_POLICIES = {
  IpList: "ip_list",
  SubnetLimit: "subnet_limit",
} as const

export type AccountSiteTokenFormNetworkLimitPolicy =
  (typeof ACCOUNT_SITE_TOKEN_FORM_NETWORK_LIMIT_POLICIES)[keyof typeof ACCOUNT_SITE_TOKEN_FORM_NETWORK_LIMIT_POLICIES]

export const ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES = {
  Account: "account",
  Token: "token",
} as const

export type AccountSiteModelListStatusScope =
  (typeof ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES)[keyof typeof ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES]

export const ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES = {
  Response: "response",
  Profile: "profile",
} as const

export type AccountSiteModelListDisplayCapabilitySource =
  (typeof ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES)[keyof typeof ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES]

export const ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS = {
  ACCOUNT_OR_RUNTIME_KEY: "account-or-runtime-key",
  /** Public price candidates establish neither personal access nor withdrawal. */
  PUBLIC_CANDIDATES: "public-candidates",
  PUBLISHED_CATALOG: "published-catalog",
  NOT_APPLICABLE: "not-applicable",
} as const

export const ACCOUNT_SITE_MODEL_LIST_PRESENTATIONS = {
  ACCOUNT_VISIBLE_PLAZA: "account-visible-plaza",
} as const

export type AccountSiteModelListGroupSemantics =
  (typeof ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS)[keyof typeof ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS]

export type AccountSiteModelListPresentation =
  (typeof ACCOUNT_SITE_MODEL_LIST_PRESENTATIONS)[keyof typeof ACCOUNT_SITE_MODEL_LIST_PRESENTATIONS]

export type AccountSiteInferenceProtocols = {
  openAiCompatible?: string
  anthropic?: string
}

export type AccountSiteUrlProfile = {
  recognizedHostnames: readonly string[]
  /** Apply canonical URL rules without an explicit site-type hint. */
  inferFromHostname?: boolean
  loginOrigin?: string
  /** Console routes are rooted at the selected deployment, even for pasted dashboard URLs. */
  storeOriginOnly?: boolean
  storageOrigin?: string
  /** Canonical browser/API origin used by automatic account detection. */
  autoDetectOrigin?: string
  /** Client-facing API base URL; it may include a required path prefix. */
  managedChannelOrigin?: string
  /** Use the declared gateway for account-row Kelivo exports and channel search fallbacks. */
  useGatewayForAccountRowActions?: boolean
  duplicateOrigin?: string
  /** Declared protocol mount URLs for supported inference engines. */
  inferenceApiBaseUrls?: AccountSiteInferenceProtocols
}

export type AccountSiteIdentityProfile = {
  usernameRequired: boolean
  userIdRequired: boolean
  storedUserIdentityFields: readonly string[]
}

export type AccountSiteAuthProfile = {
  /** The provider verifies the browser cookie session rather than saved credentials. */
  usesBrowserCookieSession?: boolean
  /** Reads the wallet and verifies its owner together in the signed-in console. */
  readsWalletFromConsole?: boolean
  /** False when copying a Cookie would break the provider's rotating session. */
  supportsStoredCookie?: boolean
  allowedAuthTypes: readonly AuthTypeEnum[]
  defaultAuthType: AuthTypeEnum
  defaultAuthHostnames: readonly string[]
}

export type AccountSiteAuthSessionProfile = {
  kind: AccountSiteSupplementalAuthKind
  /**
   * Whether the supplemental credential is a second static key that callers read
   * from storage instead of an expiring session they must renew.
   */
  secondaryCredential?: "api-key"
}

export type AccountSiteCreatedTokenProfile = {
  secretHandling: AccountSiteCreatedTokenSecretHandling
}

export type AccountSiteTokenFormProfile = {
  networkLimitPolicy: AccountSiteTokenFormNetworkLimitPolicy
}

export const MODEL_LIST_ROUTE_DETAILS = { SELECTED: "selected" } as const

export type AccountSiteModelListProfile = {
  /** Name of a site-wide reference catalog served by the direct account pricing route. */
  sharedReferenceCatalog?: string
  statusScope: AccountSiteModelListStatusScope
  displayCapabilitiesSource: AccountSiteModelListDisplayCapabilitySource
  groupSemantics: AccountSiteModelListGroupSemantics
  /** Compare routes in one list and show only the active schedule below it. */
  routeDetails?: typeof MODEL_LIST_ROUTE_DETAILS.SELECTED
  presentation?: AccountSiteModelListPresentation
}

export type AccountSiteMetricProfile = {
  deferredTodayStatsAvailability: AccountTodayStatsAvailability
  legacyTodayStatsAvailability: AccountTodayStatsAvailability
}

export type AccountSiteProductProfile = {
  siteType: AccountSiteType
  auth: AccountSiteAuthProfile
  authSession: AccountSiteAuthSessionProfile
  createdToken: AccountSiteCreatedTokenProfile
  identity: AccountSiteIdentityProfile
  modelList: AccountSiteModelListProfile
  metrics: AccountSiteMetricProfile
  tokenForm: AccountSiteTokenFormProfile
  urls: AccountSiteUrlProfile
}

type AccountSiteProductProfileOverrideSource = Omit<
  AccountSiteProductProfile,
  "siteType"
>

export type AccountSiteProductProfileOverride = {
  [
    Key in keyof AccountSiteProductProfileOverrideSource
  ]?: AccountSiteProductProfileOverrideSource[Key] extends readonly (infer Item)[]
    ? readonly Item[]
    : AccountSiteProductProfileOverrideSource[Key] extends object
      ? Partial<AccountSiteProductProfileOverrideSource[Key]>
      : AccountSiteProductProfileOverrideSource[Key]
}

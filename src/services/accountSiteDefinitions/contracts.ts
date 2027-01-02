import type {
  AccountLoginMethodId,
  AccountPasswordIdentity,
} from "~/constants/accountLogin"
import type { AccountSiteProductProfileOverride } from "~/services/accounts/accountSiteProfile/contracts"
import type { RedemptionCodeKind } from "~/services/redemption/utils/redemptionCode"

import type { BROWSER_USER_STORES, SiteType } from "./identifiers"
import type { NewApiAccountLoginProtocolConfig } from "./loginProtocols/newApi"

type AccountSitePagePath = `/${string}`

/** Every page is explicit. Null means this integration provides no page navigation. */
export interface AccountSiteRouteConfig {
  /** Verified human-readable pricing page; absent means no known destination. */
  pricingPath?: AccountSitePagePath
  /** Optional upstream search parameter; old versions may safely ignore it. */
  pricingSearchParam?: string
  loginPath: AccountSitePagePath
  usagePath: AccountSitePagePath | null
  checkInPath: AccountSitePagePath | null
  adminCredentialsPath: AccountSitePagePath | null
  accessTokenPath: AccountSitePagePath | null
  redeemPath: AccountSitePagePath | null
  siteAnnouncementsPath: AccountSitePagePath | null
}

export interface AccountSiteDetectionMetadata {
  titlePatterns?: readonly RegExp[]
  hostnames?: readonly string[]
  compatUserIdHeaderNames?: readonly string[]
}

export const ACCOUNT_SITE_MANUAL_ADD_GUIDE_ANCHORS = {
  NewApi: "manual-new-api",
  Sub2Api: "manual-sub2api",
  OpenRouter: "manual-openrouter",
  VercelAiGateway: "manual-vercel-ai-gateway",
} as const

export type AccountSiteManualAddGuideAnchor =
  (typeof ACCOUNT_SITE_MANUAL_ADD_GUIDE_ANCHORS)[keyof typeof ACCOUNT_SITE_MANUAL_ADD_GUIDE_ANCHORS]

export const ACCOUNT_SITE_ADAPTER_FAMILIES = {
  NewApiFamily: "newApiFamily",
  ShellApiFamily: "shellApiFamily",
  Sub2Api: "sub2api",
  VoApiV2: "voapiV2",
  Aihubmix: "aihubmix",
  SharedChat: "sharedchat",
  FreeModel: "freemodel",
  Dahl: "dahl",
  FoxCode: "foxcode",
  Xiaoen: "xiaoen",
  Weiwan: "weiwan",
  Pmplan: "pmplan",
  Emrank: "emrank",
  Krill: "krill",
  Apione: "apione",
  Daya: "daya",
  Pmapi: "pmapi",
  Cubence: "cubence",
  RightCode: "rightcode",
  RelayFor: "relayfor",
  Requesty: "requesty",
  OpenRouter: "openrouter",
  TrustedRouter: "trustedrouter",
  KimiOpenPlatform: "kimiOpenPlatform",
  Grsai: "grsai",
  VercelAiGateway: "vercelAiGateway",
  Novita: "novita",
  AiMlApi: "aimlapi",
  NanoGPT: "nanogpt",
  Bananarouter: "bananarouter",
  GptGod: "gptgod",
  TeamRouter: "teamRouter",
  Refable: "refable",
  Midcode: "midcode",
  Nofxone: "nofxone",
  WorkBuddy: "workbuddy",
  RouterPark: "routerpark",
  Unsupported: "unsupported",
} as const

export type AccountSiteBackendFamily =
  (typeof ACCOUNT_SITE_ADAPTER_FAMILIES)[keyof typeof ACCOUNT_SITE_ADAPTER_FAMILIES]

/** Shared protocol membership does not imply interchangeable credentials. */
export function isCompatibleAccountFamily(
  family: AccountSiteBackendFamily | undefined,
): boolean {
  return (
    family === ACCOUNT_SITE_ADAPTER_FAMILIES.NewApiFamily ||
    family === ACCOUNT_SITE_ADAPTER_FAMILIES.ShellApiFamily
  )
}

export const ACCOUNT_SITE_DEFINITION_SCOPES = {
  Account: "account",
  Managed: "managed",
} as const

export type AccountSiteDefinitionScope =
  (typeof ACCOUNT_SITE_DEFINITION_SCOPES)[keyof typeof ACCOUNT_SITE_DEFINITION_SCOPES]

export const MANAGED_RESOURCE_KINDS = {
  Channel: "channel",
} as const

export type ManagedResourceKind =
  (typeof MANAGED_RESOURCE_KINDS)[keyof typeof MANAGED_RESOURCE_KINDS]

export type ManagedSiteLabelKey =
  | "settings:managedSite.cliProxyApi"
  | "settings:managedSite.newApi"
  | "settings:managedSite.doneHub"
  | "settings:managedSite.veloera"
  | "settings:managedSite.octopus"
  | "settings:managedSite.axonHub"
  | "settings:managedSite.claudeCodeHub"
  | "settings:managedSite.sub2api"
  | "settings:managedSite.omniroute"
  | "settings:managedSite.gptLoad"
  | "settings:managedSite.magpie"

export type ManagedSiteMessagesKey =
  | "cliProxyApi"
  | "newapi"
  | "donehub"
  | "veloera"
  | "octopus"
  | "axonhub"
  | "claudecodehub"
  | "sub2api"
  | "omniroute"
  | "gptLoad"
  | "magpie"

export interface ManagedResourceProductPolicy {
  /** Whether native ids can identify released numeric channel-config records. */
  legacyNumericChannelConfig: boolean
  /** Official upstream installation or quick-start guide. */
  getStartedUrl: `https://${string}`
  labelKey: ManagedSiteLabelKey
  messagesKey: ManagedSiteMessagesKey
  primaryKind: ManagedResourceKind
  itemLabelKey: "managedSiteChannels:table.columns.name"
  tableFieldIds: readonly string[]
  detailFieldIds: readonly string[]
  consoleRoutes: {
    channels: AccountSitePagePath
    tokens: AccountSitePagePath
  }
  settingsTarget: {
    tabId: "managedSite"
    anchor?: string
  }
}

export const ACCOUNT_SITE_ACCESS_TOKEN_GUIDES = {
  Security: "security",
  ApiYi: "apiyi",
  ShellApi: "shellApi",
  LaoZhang: "laozhang",
  Vercel: "vercel",
  Novita: "novita",
  AiMlApi: "aimlapi",
  NanoGpt: "nanogpt",
  TeamRouter: "teamorouter",
  Midcode: "midcode",
} as const

/** Presentation choices for completing site-owned account credential verification. */
export interface AccountSiteAccessTokenVerificationGuide {
  copy: (typeof ACCOUNT_SITE_ACCESS_TOKEN_GUIDES)[keyof typeof ACCOUNT_SITE_ACCESS_TOKEN_GUIDES]
  showRotationWarning: boolean
}

export interface AccountSiteDefinitionOnboardingMetadata {
  displayName?: string
  /** Offer the console login when detection cannot confirm a browser identity. */
  offerLoginOnMissingIdentity?: boolean
  /** Personal balance readers have no gateway keys, external links or monetary settings. */
  balanceOnly?: boolean
  accountForm?: {
    fixedSiteUrl?: string
    defaultSiteName?: string
    /**
     * CNY per USD used until the user changes it. For sites that bill in USD and
     * publish no recharge rate, so a pasted key is enough to save the account.
     */
    defaultExchangeRate?: number
    /** Detection supplies a provider rate default rather than remote settings. */
    preserveUserExchangeRateOnDetection?: boolean
    /** Provider-specific credential bundles must not become another site's token. */
    clearAccessTokenOnSiteChange?: boolean
    accessTokenLabelKey?:
      | "form.credentials.openrouter.label"
      | "form.credentials.trustedrouter.label"
      | "form.credentials.aimlApi.managementKey.label"
      | "form.credentials.requesty.managementKey.label"
      | "form.credentials.vercel.accessToken.label"
      | "form.credentials.novita.label"
      | "form.credentials.nanoGpt.label"
      | "form.credentials.teamoRouter.label"
      | "form.credentials.midcode.label"
    accessTokenGuidanceTitleKey?:
      | "form.credentials.openrouter.guidanceTitle"
      | "form.credentials.trustedrouter.guidanceTitle"
      | "form.credentials.aimlApi.managementKey.guidanceTitle"
      | "form.credentials.requesty.managementKey.guidanceTitle"
      | "form.credentials.vercel.accessToken.guidanceTitle"
      | "form.credentials.novita.guidanceTitle"
      | "form.credentials.nanoGpt.guidanceTitle"
      | "form.credentials.teamoRouter.guidanceTitle"
      | "form.credentials.midcode.guidanceTitle"
    accessTokenGuidanceKey?:
      | "form.credentials.openrouter.guidance"
      | "form.credentials.trustedrouter.guidance"
      | "form.credentials.aimlApi.managementKey.guidance"
      | "form.credentials.requesty.managementKey.guidance"
      | "form.credentials.vercel.accessToken.guidance"
      | "form.credentials.novita.guidance"
      | "form.credentials.nanoGpt.guidance"
      | "form.credentials.teamoRouter.guidance"
      | "form.credentials.midcode.guidance"
    /**
     * Opt-in automatic credential creation from the site's own console
     * session. The action must degrade to the manual guidance path.
     */
    autoCreateAccessToken?: boolean
  }
  detection?: AccountSiteDetectionMetadata
  routes: AccountSiteRouteConfig
  /** Offer the native task page even without an executable method. */
  manualCheckInOnly?: boolean
  manualAddGuideAnchor?: AccountSiteManualAddGuideAnchor
  accessTokenVerificationGuide?: AccountSiteAccessTokenVerificationGuide
  /** Primary dashboard identity store; absent keeps the compatible `user` store. */
  browserUserStorage?: (typeof BROWSER_USER_STORES)[keyof typeof BROWSER_USER_STORES]
}

/** Static login adoption; methods and their execution semantics belong to the registered adapter. */
export interface AccountSiteLoginConfig {
  /** Accepted identifier for the native password protocol, independent of its JSON field name. */
  passwordIdentity?: AccountPasswordIdentity
  methods: readonly AccountLoginMethodId[]
  /** Explicit product adoption of recovery for failed account operations. */
  supportsCredentialRecovery?: boolean
  /** Only protocols needing per-site overrides declare options here. */
  protocols?: {
    newApi?: NewApiAccountLoginProtocolConfig
  }
}

export interface AccountSiteDefinition {
  siteType: SiteType
  /** Code-type routing independent of automatic redemption; absent uses the generic format bucket. */
  redemptionCodeKinds?: readonly RedemptionCodeKind[]
  /** Provider-owned wording for native monetary balance details. */
  balanceDetailsCopy?: "novita"
  /** Released account-token locators map to this native scope, independently of the current adapter family. */
  legacyAccountTokenScope?: "account"
  scopes: readonly AccountSiteDefinitionScope[]
  adapterFamily: AccountSiteBackendFamily
  /** Token identity/auth formatting; absent means opaque keys with no prefix rewriting. */
  tokenKey?: { optionalSkPrefix: boolean }
  accountLogin?: AccountSiteLoginConfig
  managedResource?: ManagedResourceProductPolicy
  onboarding?: AccountSiteDefinitionOnboardingMetadata
  /** Verified check-in page defaults for individual console origins. */
  checkInPathsByOrigin?: Readonly<Partial<Record<string, AccountSitePagePath>>>
  productProfile?: AccountSiteProductProfileOverride
}

/** Account registrations must own a complete route declaration. Null means no supported page navigation. */
export type RegisteredAccountSiteDefinition = AccountSiteDefinition & {
  onboarding: AccountSiteDefinitionOnboardingMetadata
}

import type { AccountSiteType } from "~/constants/siteType"
import type { ContentSessionTransientAuth } from "~/services/accountSiteOnboarding/contracts"
import type { AccountDetectionDiagnostics } from "~/services/accountSiteOnboarding/diagnostics"
import type {
  ApiServiceFetchContext,
  ApiTransportBrowserFetchContext,
} from "~/services/apiTransport/type"
import type { ProtectionBypassExecution } from "~/services/protectionBypass/contracts"
import type { KimiOpenPlatformAuthConfig, Sub2ApiAuthConfig } from "~/types"
import type { TempWindowRequestSource } from "~/types/tempWindowFetch"

export const ACCOUNT_BROWSER_SESSION_SOURCES = {
  CURRENT_TAB: "current_tab",
  EXISTING_TAB: "existing_tab",
  TEMP_WINDOW: "temp_window",
} as const

export type AccountBrowserSessionSource =
  (typeof ACCOUNT_BROWSER_SESSION_SOURCES)[keyof typeof ACCOUNT_BROWSER_SESSION_SOURCES]

export type AccountBrowserSessionFetchContext = ApiServiceFetchContext

export type AccountBrowserSessionScope = ApiTransportBrowserFetchContext & {
  /** With no explicit cookie store, accept only the browser's default partition. */
  defaultCookieStoreOnly?: boolean
}

export type AccountBrowserSession = {
  source: AccountBrowserSessionSource
  siteType: AccountSiteType
  siteTypeHint?: AccountSiteType
  userId: string
  user: Record<string, unknown>
  accessToken?: string
  transientAuth?: ContentSessionTransientAuth
  sub2apiAuth?: Sub2ApiAuthConfig
  sub2apiWebsiteSessionBound?: true
  kimiOpenPlatformAuth?: KimiOpenPlatformAuthConfig
  fetchContext?: AccountBrowserSessionFetchContext
}

export type AccountBrowserSessionPredicate = (
  session: AccountBrowserSession,
) => boolean

export type AccountBrowserSessionErrorContext = {
  source: AccountBrowserSessionSource
}

export type AccountBrowserSessionErrorHandler = (
  error: unknown,
  context: AccountBrowserSessionErrorContext,
) => void

export type ReadAccountBrowserSessionFromTabOptions = {
  /** Rechecked locally before each tab message, including receiver retries. */
  isCurrent?: () => boolean
  diagnostics?: AccountDetectionDiagnostics
  tabId: number
  baseUrl: string
  siteType: AccountSiteType
  source: Extract<
    AccountBrowserSessionSource,
    | typeof ACCOUNT_BROWSER_SESSION_SOURCES.CURRENT_TAB
    | typeof ACCOUNT_BROWSER_SESSION_SOURCES.EXISTING_TAB
  >
  fetchContext?: AccountBrowserSessionFetchContext
  /** Enables registered unknown-site session probes for explicit current-tab onboarding. */
  allowSessionProbe?: boolean
  /** Bind a recovered tab read to the origin selected before script injection. */
  expectedOrigin?: string
  /** Carries caller intent for downstream temp-context workflows; tab reads do not consume it. */
  protectionBypassExecution?: ProtectionBypassExecution
  onError?: AccountBrowserSessionErrorHandler
}

export type ReadAccountBrowserSessionFromExistingTabsOptions = {
  diagnostics?: AccountDetectionDiagnostics
  baseUrl: string
  siteType: AccountSiteType
  browserContext?: AccountBrowserSessionScope
  /** Reuse a tab query snapshot; origin and browser context are still checked. */
  candidateTabs?: readonly browser.tabs.Tab[]
  /** Stops the local candidate scan when its caller abandons the request. */
  isCurrent?: () => boolean
  isUsableSession?: AccountBrowserSessionPredicate
  protectionBypassExecution?: ProtectionBypassExecution
  onError?: AccountBrowserSessionErrorHandler
}

/** Reads one authorized temp session; callers own fallback selection. */
export type ReadAccountBrowserSessionFromTempWindowOptions = {
  diagnostics?: AccountDetectionDiagnostics
  baseUrl: string
  siteType: AccountSiteType
  browserContext?: ApiTransportBrowserFetchContext
  fetchContext?: AccountBrowserSessionFetchContext
  /** Enables registered unknown-site session probes for explicit onboarding. */
  allowSessionProbe?: boolean
  protectionBypassExecution?: ProtectionBypassExecution
  suppressMinimize?: boolean
  requestIdPrefix?: string
  onError?: AccountBrowserSessionErrorHandler
}

export type ResolveAccountBrowserSessionOptions = {
  diagnostics?: AccountDetectionDiagnostics
  baseUrl: string
  siteType: AccountSiteType
  currentTab?: ApiTransportBrowserFetchContext & { tabId: number }
  browserContext?: AccountBrowserSessionScope
  useExistingTabs?: boolean
  useTempWindow?: boolean
  tempWindowRequestSource?: TempWindowRequestSource
  protectionBypassExecution?: ProtectionBypassExecution
  suppressMinimize?: boolean
  requestIdPrefix?: string
  isUsableSession?: AccountBrowserSessionPredicate
  onError?: AccountBrowserSessionErrorHandler
}

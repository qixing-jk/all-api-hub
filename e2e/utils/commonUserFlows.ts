import {
  expect,
  type BrowserContext,
  type ConsoleMessage,
  type Frame,
  type Page,
  type Worker,
} from "@playwright/test"

import { CURRENCIES } from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import {
  SPONSOR_CATALOG_SCHEMA_VERSION,
  SPONSOR_REMOTE_CATALOG_V5_URL,
} from "~/features/AccountManagement/sponsors/constants"
import {
  createDefaultAccountStorageConfig,
  normalizeAccountStorageConfigForWrite,
  normalizeSiteAccount,
} from "~/services/accounts/editing/accountDefaults"
import { CURRENT_CONFIG_VERSION } from "~/services/accounts/migrations/accountDataMigration"
import type { NewApiToken } from "~/services/apiService/newApiFamily/tokenTypes"
import {
  I18NEXT_LANGUAGE_STORAGE_KEY,
  STORAGE_KEYS,
  STORAGE_LOCKS,
} from "~/services/core/storageKeys"
import { USAGE_HISTORY_STORAGE_KEYS } from "~/services/history/usageHistory/constants"
import {
  LDOH_ORIGIN,
  LDOH_SITES_ENDPOINT,
} from "~/services/integrations/ldohSiteLookup/constants"
import type { ModelPricing } from "~/services/modelList/pricingModel"
import { MODEL_METADATA_URL } from "~/services/models/modelMetadata/constants"
import { PRODUCT_ANNOUNCEMENT_REMOTE_URL } from "~/services/productAnnouncements/remoteFeed"
import { AutoCheckinMessageTypes } from "~/services/runtimeMessaging/messageTypes"
import { SITE_ANNOUNCEMENTS_STORE_SCHEMA_VERSION } from "~/services/siteAnnouncements/constants"
import { API_TYPES } from "~/services/verification/aiApiVerification/types"
import {
  AuthTypeEnum,
  SiteHealthStatus,
  type AccountStorageConfig,
  type SiteAccount,
  type SiteBookmark,
} from "~/types"
import {
  API_CREDENTIAL_PROFILES_CONFIG_VERSION,
  type ApiCredentialProfile,
  type ApiCredentialProfileLink,
} from "~/types/apiCredentialProfiles"
import type {
  AutoCheckinStatus,
  CheckinAccountResult,
} from "~/types/autoCheckin"
import type { DailyBalanceHistoryCaptureSource } from "~/types/dailyBalanceHistory"
import type { SiteAnnouncementStoreState } from "~/types/siteAnnouncements"
import {
  USAGE_HISTORY_STORE_SCHEMA_VERSION,
  type UsageHistoryAccountStore,
  type UsageHistoryStore,
} from "~/types/usageHistory"
import type { DeepPartial } from "~/types/utils"
import { deepOverride } from "~/utils"
import { sendTypedRuntimeMessageFromPage } from "~~/e2e/utils/runtimeMessaging"
import bundledAnnouncements from "~~/public/product-announcements.json" with { type: "json" }
import { atIndex } from "~~/tests/test-utils/indexedAccess"

import { setPlasmoStorageValue } from "./extensionState"

type StoredAccountOverrides = DeepPartial<SiteAccount>

type StoredApiCredentialProfileOverrides = Partial<ApiCredentialProfile>
type StoredBookmarkOverrides = Partial<SiteBookmark>

type WaitForExtensionPageParams = {
  extensionId: string
  path: string
  hash?: string
  searchParams?: Record<string, string>
  timeoutMs?: number
  reuseExistingPage?: boolean
}

type StubNewApiSiteRoutesOptions = {
  baseUrl?: string
  title?: string
  systemName?: string
  exchangeRate?: number
  /** Quota total returned by the lightweight today-usage stat endpoint. */
  todayQuotaConsumption?: number
  /** Initial quota returned by the mocked account self endpoint. */
  initialQuota?: number
  /** Quota credited by the mocked redemption-code top-up endpoint. */
  redemptionCreditQuota?: number
  onRedeemCode?: (code: string) => void | Promise<void>
  userId?: string | number
  username?: string
  accessToken?: string
  models?: string[]
  pricingModels?: ModelPricing[]
  initialTokens?: NewApiToken[]
  createTokenError?: {
    status?: number
    message: string
  }
  deleteTokenError?: {
    status?: number
    message: string
  }
  groups?: Record<string, { desc: string; ratio: number }>
  dashboardAuthMode?: "legacy" | "auth-bundle"
}

export const E2E_NEW_API_RC22_AUTH = {
  dashboardToken: "dashboard-jwt",
  managementPat: "management-pat",
  refreshCookie: "new-api-refresh=refresh-cookie",
  sessionId: "rc22-session",
} as const

/** Scenario-specific filtering and source reporting for console errors. */
export type ExtensionPageGuardOptions = {
  /** Keep configured provider paths out of real-site failure logs. */
  omitConsoleErrorSource?: boolean
  ignoreConsoleErrorPatterns?: RegExp[]
  ignoreConsoleError?: (message: ConsoleMessage) => boolean
}

const E2E_SPONSOR_CATALOG_PAYLOAD = {
  schemaVersion: SPONSOR_CATALOG_SCHEMA_VERSION,
  items: [],
}

const AUTO_CHECKIN_STATUS_STORAGE_KEY = "autoCheckin_status"

/**
 * Surface unexpected runtime errors immediately instead of letting the popup or
 * options page fail silently in the background.
 */
export function installExtensionPageGuards(
  page: Page,
  options: ExtensionPageGuardOptions = {},
) {
  page.on("pageerror", (error) => {
    throw error
  })

  page.on("console", (message) => {
    if (message.type() !== "error") {
      return
    }

    const text = message.text()
    if (
      options.ignoreConsoleError?.(message) ||
      options.ignoreConsoleErrorPatterns?.some((pattern) => pattern.test(text))
    ) {
      return
    }

    const { url, lineNumber, columnNumber } = message.location?.() ?? {}
    const source =
      url && !options.omitConsoleErrorSource
        ? ` (${url}:${lineNumber ?? 0}:${columnNumber ?? 0})`
        : ""

    throw new Error(`${text}${source}`)
  })
}

/**
 * Lock the extension to a known locale before the page bootstraps so text
 * selectors stay stable across machines and CI.
 */
export async function forceExtensionLanguage(page: Page, language = "en") {
  await page.addInitScript(
    ([languageStorageKey, nextLanguage]) => {
      window.localStorage.setItem(languageStorageKey!, nextLanguage!)
    },
    [I18NEXT_LANGUAGE_STORAGE_KEY, language],
  )
}

/**
 * Reuse deterministic external catalog payloads so unrelated background
 * refreshes do not reach the network during these user-flow specs.
 */
export async function stubLlmMetadataIndex(
  context: BrowserContext,
  {
    rejectUnmatchedRequests = false,
  }: { rejectUnmatchedRequests?: boolean } = {},
) {
  if (rejectUnmatchedRequests) {
    // Register first so the exact fixture below wins; other paths on the
    // metadata origin must fail locally without exposing request queries.
    const origin = new URL(MODEL_METADATA_URL).origin
    await context.route(
      (url) => url.origin === origin,
      async (route) => {
        await route.abort("blockedbyclient")
        const url = new URL(route.request().url())
        throw new Error(
          `Unstubbed model metadata request: ${url.origin}${url.pathname}`,
        )
      },
    )
  }
  await Promise.all([
    context.route(MODEL_METADATA_URL, (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ models: [] }),
      }),
    ),
    stubSponsorRemoteCatalog(context),
    stubCommunityRemoteCatalog(context),
  ])
}

/**
 * Reuse a deterministic sponsor catalog payload so background recommendation
 * refreshes do not depend on a PR branch asset already existing on main.
 */
export async function stubSponsorRemoteCatalog(context: BrowserContext) {
  await Promise.all([
    context.route(SPONSOR_REMOTE_CATALOG_V5_URL, (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(E2E_SPONSOR_CATALOG_PAYLOAD),
      }),
    ),
    context.route(
      "https://raw.githubusercontent.com/qixing-jk/all-api-hub/main/resources/partners/icons/**",
      (route) =>
        route.fulfill({
          status: 404,
          contentType: "text/plain",
          body: "Not Found",
        }),
    ),
  ])
}

/** Keeps community preloading independent of remote availability in unrelated E2E flows. */
export async function stubCommunityRemoteCatalog(context: BrowserContext) {
  await context.route(
    "https://raw.githubusercontent.com/qixing-jk/all-api-hub/main/public/community-resources.v1.json",
    (route) => route.fulfill({ json: { schemaVersion: 1, channels: [] } }),
  )
}

/** Keep incidental feed refreshes local; scenario routes registered later override these. */
export async function stubBackgroundRemoteFeeds(context: BrowserContext) {
  await Promise.all([
    context.route(PRODUCT_ANNOUNCEMENT_REMOTE_URL, (route) =>
      route.fulfill({ json: bundledAnnouncements }),
    ),
    context.route(`${LDOH_ORIGIN}${LDOH_SITES_ENDPOINT}`, (route) =>
      route.fulfill({ json: { sites: [] } }),
    ),
  ])
}

/** Block and record non-fixture HTTP traffic from every tab and the service worker. */
export async function stubIsolatedPreviewNetwork(context: BrowserContext) {
  const calls: string[] = []
  // Playwright checks the last registered handler first. Register the guard
  // and every shell fixture before yielding to in-flight startup requests.
  await Promise.all([
    context.route(/^https?:/, (route) => {
      calls.push(new URL(route.request().url()).origin)
      return route.abort()
    }),
    stubBackgroundRemoteFeeds(context),
    stubLlmMetadataIndex(context),
  ])
  return calls
}

/**
 * Build the minimal persisted account record needed by popup/options flows.
 */
export function createStoredAccount(
  overrides: StoredAccountOverrides = {},
): SiteAccount {
  const now = Date.now()
  const baseAccount: SiteAccount = {
    id: "e2e-account-1",
    site_name: "E2E Example",
    site_url: "https://example.com",
    health: { status: SiteHealthStatus.Healthy },
    site_type: SITE_TYPES.NEW_API,
    exchange_rate: 7,
    account_info: {
      id: "1",
      access_token: "e2e-token",
      username: "e2e-user",
      quota: 1000,
      today_prompt_tokens: 0,
      today_completion_tokens: 0,
      today_quota_consumption: 0,
      today_requests_count: 0,
      today_income: 0,
    },
    last_sync_time: now,
    updated_at: now,
    user_updated_at: now,
    created_at: now,
    notes: "",
    tagIds: [],
    disabled: false,
    excludeFromTotalBalance: false,
    excludeFromTodayIncome: false,
    authType: AuthTypeEnum.AccessToken,
    configVersion: CURRENT_CONFIG_VERSION,
    checkIn: {
      automaticExecutionEnabled: false,
      methodKnowledge: { methods: {} },
      selection: { mode: "automatic" },
    },
  }

  const account = deepOverride(baseAccount, overrides)
  for (const [field, value] of Object.entries(overrides.account_info ?? {})) {
    if (value === undefined)
      delete account.account_info[field as keyof typeof account.account_info]
  }
  return normalizeSiteAccount(account)
}

/** Reads the USD observation from a saved account without converting native quota. */
export function getStoredAccountUsdObservation(
  account: SiteAccount | undefined,
) {
  return account?.account_info.balance?.positions.find(
    ({ asset }) => asset.kind === "currency" && asset.code === CURRENCIES.USD,
  )?.amount
}

/** All fixtures replacing the shared account and bookmark payload join the account lock. */
export async function seedStoredAccountConfig(
  serviceWorker: Worker,
  config: Partial<AccountStorageConfig>,
) {
  const now = Date.now()
  await setPlasmoStorageValue(
    serviceWorker,
    STORAGE_KEYS.ACCOUNTS,
    normalizeAccountStorageConfigForWrite(
      {
        ...createDefaultAccountStorageConfig(now),
        ...config,
      },
      now,
    ),
    { lock: STORAGE_LOCKS.ACCOUNT_STORAGE },
  )
}

/**
 * Persist a canonical account-storage payload through the service worker so
 * popup, options, and background all observe the same seeded accounts.
 */
export async function seedStoredAccounts(
  serviceWorker: Worker,
  accounts: SiteAccount[],
) {
  await seedStoredAccountConfig(serviceWorker, { accounts })
}

/**
 * Build the minimal persisted bookmark record needed by popup/options flows.
 */
export function createStoredBookmark(
  overrides: StoredBookmarkOverrides = {},
): SiteBookmark {
  const now = Date.now()

  return {
    id: "e2e-bookmark-1",
    name: "E2E Bookmark",
    url: "https://example.com/docs",
    tagIds: [],
    notes: "",
    created_at: now,
    updated_at: now,
    ...overrides,
  }
}

/**
 * Persist bookmarks through the shared account-storage payload so options and
 * popup bookmark views start from a deterministic saved state.
 */
export async function seedStoredBookmarks(
  serviceWorker: Worker,
  bookmarks: SiteBookmark[],
) {
  await seedStoredAccountConfig(serviceWorker, { bookmarks })
}

/**
 * Persist the global tag store used by account/bookmark filter chips.
 */
export async function seedTagStore(
  serviceWorker: Worker,
  tags: Array<{ id: string; name: string }>,
) {
  const now = Date.now()
  await setPlasmoStorageValue(serviceWorker, STORAGE_KEYS.TAG_STORE, {
    version: 1,
    tagsById: Object.fromEntries(
      tags.map((tag) => [
        tag.id,
        {
          id: tag.id,
          name: tag.name,
          createdAt: now,
          updatedAt: now,
        },
      ]),
    ),
  })
}

/**
 * Persist daily balance snapshots for Balance History E2E scenarios.
 */
export type ArchivedBalanceHistorySeed = Record<
  string,
  Record<
    string,
    {
      quota: number
      today_income: number | null
      today_quota_consumption: number | null
      capturedAt: number
      source: DailyBalanceHistoryCaptureSource
    }
  >
>

export async function seedDailyBalanceHistoryStore(
  serviceWorker: Worker,
  snapshotsByAccountId: ArchivedBalanceHistorySeed,
) {
  await setPlasmoStorageValue(
    serviceWorker,
    STORAGE_KEYS.DAILY_BALANCE_HISTORY_STORE,
    {
      schemaVersion: 3,
      snapshotsByAccountId,
    },
    { lock: STORAGE_LOCKS.DAILY_BALANCE_HISTORY },
  )
}

function createEmptyUsageHistoryAccountStore(
  overrides: Partial<UsageHistoryAccountStore> = {},
): UsageHistoryAccountStore {
  return {
    cursor: {
      lastSeenCreatedAt: 0,
      fingerprintsAtLastSeenCreatedAt: [],
    },
    status: {
      state: "success",
      lastSyncAt: Date.now(),
      lastSuccessAt: Date.now(),
    },
    daily: {},
    hourly: {},
    dailyByModel: {},
    tokenNamesById: {},
    dailyByToken: {},
    hourlyByToken: {},
    dailyByTokenByModel: {},
    latencyDaily: {},
    latencyDailyByModel: {},
    latencyDailyByToken: {},
    latencyDailyByTokenByModel: {},
    ...overrides,
  }
}

/**
 * Build a complete per-account usage-history store while keeping scenarios terse.
 */
export function createUsageHistoryAccountStore(
  overrides: Partial<UsageHistoryAccountStore> = {},
): UsageHistoryAccountStore {
  return createEmptyUsageHistoryAccountStore(overrides)
}

/**
 * Persist usage analytics aggregates for Usage Analytics E2E scenarios.
 */
export async function seedUsageHistoryStore(
  serviceWorker: Worker,
  accounts: Record<string, UsageHistoryAccountStore>,
) {
  await setPlasmoStorageValue(
    serviceWorker,
    USAGE_HISTORY_STORAGE_KEYS.STORE,
    {
      schemaVersion: USAGE_HISTORY_STORE_SCHEMA_VERSION,
      accounts,
    } satisfies UsageHistoryStore,
    { lock: STORAGE_LOCKS.USAGE_HISTORY },
  )
}

/**
 * Persist cached provider-site announcements for Site Announcements E2E scenarios.
 */
export async function seedSiteAnnouncementsStore(
  serviceWorker: Worker,
  sites: SiteAnnouncementStoreState["sites"],
) {
  await setPlasmoStorageValue(
    serviceWorker,
    STORAGE_KEYS.SITE_ANNOUNCEMENTS_STORE,
    {
      schemaVersion: SITE_ANNOUNCEMENTS_STORE_SCHEMA_VERSION,
      sites,
      identityLedger: {},
    } satisfies SiteAnnouncementStoreState,
  )
}

/**
 * Build a merged user-preferences snapshot while preserving repo defaults for
 * fields unrelated to the current scenario.
 */
function createStoredUserPreferences(overrides: Record<string, unknown> = {}) {
  return {
    lastUpdated: Date.now(),
    ...overrides,
  }
}

/**
 * Persist user preferences through the service worker for duplicate-warning and
 * other preference-gated runtime flows.
 */
export async function seedUserPreferences(
  serviceWorker: Worker,
  overrides: Record<string, unknown> = {},
) {
  await setPlasmoStorageValue(
    serviceWorker,
    STORAGE_KEYS.USER_PREFERENCES,
    createStoredUserPreferences(overrides),
  )
}

/** Use the scheduler's locked same-day command instead of seeding alarm/state separately. */
export async function seedTodayDailyRunTarget(page: Page) {
  const response = await sendTypedRuntimeMessageFromPage<{
    success: boolean
    scheduledTime?: number
    error?: string
  }>(page, AutoCheckinMessageTypes.DebugScheduleDailyAlarmForToday, {
    minutesFromNow: 60,
  })
  expect(response).toMatchObject({ success: true })
}

/** Preserve result-status discriminants when fixture identity is added later. */
export type AutoCheckinAccountResultFixture<T = CheckinAccountResult> =
  T extends CheckinAccountResult
    ? Omit<T, "accountId" | "accountName" | "timestamp">
    : never

/**
 * Persist the auto check-in status through the service worker.
 *
 * The background scheduler rewrites the schedule fields on this key during
 * startup and on alarm changes, using a locked read-modify-write. Seeding
 * through {@link setPlasmoStorageValue} alone bypasses that lock, so a cycle
 * that read the status just before the seed can write its snapshot back just
 * after it and silently discard the seeded results. Taking the same lock keeps
 * the seed ordered with those cycles.
 */
export async function seedAutoCheckinStatus(
  serviceWorker: Worker,
  status: AutoCheckinStatus,
  options?: { lockRequestEvent?: string },
) {
  await setPlasmoStorageValue(
    serviceWorker,
    AUTO_CHECKIN_STATUS_STORAGE_KEY,
    status,
    {
      lock: STORAGE_LOCKS.AUTO_CHECKIN_STATUS,
      lockRequestEvent: options?.lockRequestEvent,
    },
  )
}

/**
 * Build a normalized API credential profile record for popup verification flows.
 */
export function createStoredApiCredentialProfile(
  overrides: StoredApiCredentialProfileOverrides = {},
): ApiCredentialProfile {
  const now = Date.now()

  return {
    id: "api-profile-1",
    name: "E2E Profile",
    apiType: API_TYPES.OPENAI_COMPATIBLE,
    baseUrl: "https://api.example.com",
    apiKey: "sk-e2e-profile",
    tagIds: [],
    notes: "",
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

/**
 * Persist profile storage directly so popup tests can start from an existing
 * profile without exercising the creation flow first.
 */
export async function seedApiCredentialProfiles(
  serviceWorker: Worker,
  profiles: ApiCredentialProfile[],
  links?: ApiCredentialProfileLink[],
) {
  await setPlasmoStorageValue(
    serviceWorker,
    STORAGE_KEYS.API_CREDENTIAL_PROFILES,
    {
      version: API_CREDENTIAL_PROFILES_CONFIG_VERSION,
      profiles,
      ...(links ? { links } : {}),
      lastUpdated: Date.now(),
    },
    { lock: STORAGE_LOCKS.API_CREDENTIAL_PROFILES },
  )
}

/**
 * Match an extension URL against the expected path, hash, and
 * optional query parameters used by popup quick-action navigations.
 */
function isMatchingExtensionUrl(
  pageUrl: string,
  params: WaitForExtensionPageParams,
): boolean {
  try {
    const url = new URL(pageUrl)
    if (url.protocol !== "chrome-extension:") {
      return false
    }

    if (url.host !== params.extensionId) {
      return false
    }

    if (url.pathname !== `/${params.path}`) {
      return false
    }

    if (params.hash && url.hash !== params.hash) {
      return false
    }

    for (const [key, value] of Object.entries(params.searchParams ?? {})) {
      if (url.searchParams.get(key) !== value) {
        return false
      }
    }

    return true
  } catch {
    return false
  }
}

/**
 * Register this wait before clicking popup navigation controls. Popup-triggered
 * routes often close the source page immediately after creating the target tab.
 */
export async function waitForExtensionPage(
  context: BrowserContext,
  params: WaitForExtensionPageParams,
) {
  const excludedPages = new Set(
    params.reuseExistingPage === false ? context.pages() : [],
  )
  const observedMatches = new Set<Page>()
  const navigationListeners = new Map<Page, (frame: Frame) => void>()
  const observePage = (page: Page) => {
    if (excludedPages.has(page) || navigationListeners.has(page)) return
    const observeNavigation = (frame: Frame) => {
      if (
        frame === page.mainFrame() &&
        isMatchingExtensionUrl(frame.url(), params)
      ) {
        observedMatches.add(page)
      }
    }
    navigationListeners.set(page, observeNavigation)
    page.on("framenavigated", observeNavigation)
    observeNavigation(page.mainFrame())
  }
  context.on("page", observePage)
  context.pages().forEach(observePage)
  const findMatchingPage = () =>
    context
      .pages()
      .find(
        (page) =>
          !excludedPages.has(page) &&
          !page.isClosed() &&
          isMatchingExtensionUrl(
            page.url(),
            observedMatches.has(page)
              ? { ...params, searchParams: {} }
              : params,
          ),
      )

  try {
    // A route may consume action parameters before polling sees them. Remember
    // the matching navigation, while still requiring the current destination.
    await expect
      .poll(() => Boolean(findMatchingPage()), {
        timeout: params.timeoutMs ?? 15_000,
        message: `Waiting for extension page ${params.path}${params.hash ?? ""}`,
      })
      .toBe(true)

    const page = findMatchingPage()
    if (!page)
      throw new Error("Matching extension page closed before it was ready")
    await page.waitForLoadState("domcontentloaded")
    return page
  } finally {
    context.off("page", observePage)
    for (const [page, listener] of navigationListeners) {
      page.off("framenavigated", listener)
    }
  }
}

/** Default synthetic New API row for key-management workflows. */
export function createStubApiToken(
  overrides: Partial<NewApiToken> = {},
): NewApiToken {
  const nowSeconds = Math.floor(Date.now() / 1000)

  return {
    id: 1,
    user_id: 1,
    key: "sk-existing-token",
    status: 1,
    name: "Existing Key",
    created_time: nowSeconds,
    accessed_time: nowSeconds,
    expired_time: -1,
    remain_quota: -1,
    unlimited_quota: true,
    model_limits_enabled: false,
    model_limits: "",
    allow_ips: "",
    used_quota: 0,
    group: "default",
    ...overrides,
  }
}

/**
 * Create a stable token payload that matches the subset of fields rendered by
 * Key Management after a successful create-token round trip.
 */
function buildStubToken(input: {
  id: number
  userId: number
  name: string
  key: string
  group: string
  remainQuota: number
  unlimitedQuota: boolean
  expiredTime: number
  modelLimitsEnabled: boolean
  modelLimits: string
  allowIps: string
}): NewApiToken {
  const nowSeconds = Math.floor(Date.now() / 1000)

  return {
    id: input.id,
    user_id: input.userId,
    key: input.key,
    status: 1,
    name: input.name,
    created_time: nowSeconds,
    accessed_time: nowSeconds,
    expired_time: input.expiredTime,
    remain_quota: input.remainQuota,
    unlimited_quota: input.unlimitedQuota,
    model_limits_enabled: input.modelLimitsEnabled,
    model_limits: input.modelLimits,
    allow_ips: input.allowIps,
    used_quota: 0,
    group: input.group,
  }
}

/**
 * Create deterministic pricing rows for the model-management page from the
 * same model-id list used by key-management mocks.
 */
function buildStubPricingModels(models: string[]): ModelPricing[] {
  return models.map((modelName, index) => ({
    model_name: modelName,
    model_description: `E2E model catalog entry for ${modelName}`,
    quota_type: 0,
    model_ratio: index + 1,
    model_price: 0,
    owner_by: "e2e",
    completion_ratio: 1,
    enable_groups: index % 2 === 0 ? ["default", "vip"] : ["default"],
    supported_endpoint_types: ["chat_completions"],
  }))
}

/**
 * Stub the small New-API-compatible surface used by onboarding and key
 * management without replacing the extension's own orchestration logic.
 */
export async function stubNewApiSiteRoutes(
  context: BrowserContext,
  options: StubNewApiSiteRoutesOptions = {},
) {
  const baseUrl = options.baseUrl ?? "https://example.com"
  const origin = new URL(baseUrl).origin
  const userId = options.userId ?? 1
  const username = options.username ?? "e2e-user"
  const accessToken = options.accessToken ?? "e2e-token"
  const exchangeRate = options.exchangeRate ?? 7
  const todayQuotaConsumption = options.todayQuotaConsumption ?? 0
  const redemptionCreditQuota = options.redemptionCreditQuota ?? 100_000
  const title = options.title ?? SITE_TYPES.NEW_API
  const systemName = options.systemName ?? "E2E New API"
  const models = options.models ?? ["gpt-4o-mini", "gpt-4.1-mini"]
  const pricingModels = options.pricingModels ?? buildStubPricingModels(models)
  const groups = options.groups ?? {
    default: { desc: "Default", ratio: 1 },
    vip: { desc: "VIP", ratio: 1.5 },
  }
  const usesAuthBundle = options.dashboardAuthMode === "auth-bundle"
  let dashboardSessionActive = usesAuthBundle

  let nextTokenId =
    Math.max(0, ...(options.initialTokens ?? []).map((token) => token.id)) + 1
  const tokens = [...(options.initialTokens ?? [])]
  let accountQuota = options.initialQuota ?? 1000

  await context.route(`${origin}/**`, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const method = request.method()
    const isDashboardAuthorized =
      dashboardSessionActive &&
      request.headers()["authorization"] ===
        `Bearer ${E2E_NEW_API_RC22_AUTH.dashboardToken}`

    if (method === "GET" && url.pathname === "/") {
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        ...(usesAuthBundle
          ? {
              headers: {
                "set-cookie": `${E2E_NEW_API_RC22_AUTH.refreshCookie}; HttpOnly; Secure; SameSite=Lax; Path=/`,
              },
            }
          : {}),
        body: `<!doctype html><html><head><title>${title}</title></head><body>${systemName}</body></html>`,
      })
      return
    }

    if (method === "GET" && url.pathname === "/favicon.ico") {
      await route.fulfill({
        status: 204,
        body: "",
      })
      return
    }

    if (
      method === "GET" &&
      (url.pathname === "/api/user/info" ||
        url.pathname === "/api/v1/auth/me" ||
        url.pathname === "/api/health")
    ) {
      await route.fulfill({
        status: 204,
        body: "",
      })
      return
    }

    if (
      usesAuthBundle &&
      method === "POST" &&
      url.pathname === "/api/user/auth/refresh"
    ) {
      const hasRefreshCookie = request
        .headers()
        ["cookie"]?.includes(E2E_NEW_API_RC22_AUTH.refreshCookie)

      if (!dashboardSessionActive || !hasRefreshCookie) {
        await route.fulfill({
          status: 401,
          contentType: "application/json",
          body: JSON.stringify({
            success: false,
            code: "AUTH_REQUIRED",
            message: "Dashboard session is unavailable",
          }),
        })
        return
      }

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: {
            access_token: E2E_NEW_API_RC22_AUTH.dashboardToken,
            token_type: "Bearer",
            access_expires_at: Math.floor(Date.now() / 1000) + 900,
            user: {
              id: userId,
              username,
              quota: accountQuota,
            },
            session: {
              sid: E2E_NEW_API_RC22_AUTH.sessionId,
              current: true,
            },
          },
        }),
      })
      return
    }

    if (
      usesAuthBundle &&
      method === "POST" &&
      url.pathname === "/api/user/auth/logout"
    ) {
      const headers = request.headers()
      const isOwnedSession =
        isDashboardAuthorized &&
        headers["x-auth-session"] === E2E_NEW_API_RC22_AUTH.sessionId &&
        headers["origin"] === origin

      if (!isOwnedSession) {
        await route.fulfill({
          status: 401,
          contentType: "application/json",
          body: JSON.stringify({
            success: false,
            code: "AUTH_REQUIRED",
            message: "Dashboard session is unavailable",
          }),
        })
        return
      }

      dashboardSessionActive = false
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, message: "logged out" }),
      })
      return
    }

    if (method === "GET" && url.pathname === "/api/user/self") {
      if (usesAuthBundle) {
        const authorization = request.headers()["authorization"]
        const isPatRequest = authorization === `Bearer ${accessToken}`

        if (!isDashboardAuthorized && !isPatRequest) {
          await route.fulfill({
            status: 401,
            contentType: "application/json",
            body: JSON.stringify({
              success: false,
              message: "Authentication required",
            }),
          })
          return
        }

        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            success: true,
            message: "ok",
            data: {
              id: userId,
              username,
              ...(isPatRequest ? { access_token: accessToken } : {}),
              quota: accountQuota,
            },
          }),
        })
        return
      }

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          message: "ok",
          data: {
            id: userId,
            username,
            access_token: accessToken,
            quota: accountQuota,
          },
        }),
      })
      return
    }

    if (
      usesAuthBundle &&
      method === "GET" &&
      url.pathname === "/api/user/token"
    ) {
      await route.fulfill(
        isDashboardAuthorized
          ? {
              status: 200,
              contentType: "application/json",
              body: JSON.stringify({
                success: true,
                message: "ok",
                data: accessToken,
              }),
            }
          : {
              status: 401,
              contentType: "application/json",
              body: JSON.stringify({
                success: false,
                message: "Dashboard authentication required",
              }),
            },
      )
      return
    }

    if (method === "GET" && url.pathname === "/api/status") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          message: "ok",
          data: {
            system_name: systemName,
            price: exchangeRate,
            checkin_enabled: false,
          },
        }),
      })
      return
    }

    if (
      usesAuthBundle &&
      request.headers()["authorization"] !== `Bearer ${accessToken}`
    ) {
      await route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({
          success: false,
          message: "Management PAT required",
        }),
      })
      return
    }

    if (method === "GET" && url.pathname === "/api/user/xingya-checkin") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: false, message: "Unsupported route" }),
      })
      return
    }

    if (method === "GET" && url.pathname === "/api/user/checkin") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          message: "ok",
          data: {
            stats: {
              checked_in_today: false,
            },
          },
        }),
      })
      return
    }

    if (method === "GET" && url.pathname === "/api/log/self") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          message: "ok",
          data: {
            page: Number(url.searchParams.get("p") ?? "1"),
            page_size: Number(url.searchParams.get("page_size") ?? "100"),
            total: 0,
            items: [],
          },
        }),
      })
      return
    }

    if (method === "GET" && url.pathname === "/api/log/self/stat") {
      // Keep the E2E backend mock aligned with the production fast path.
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          message: "ok",
          data: {
            quota: todayQuotaConsumption,
            rpm: 0,
            tpm: 0,
          },
        }),
      })
      return
    }

    if (method === "GET" && url.pathname === "/api/token/") {
      const page = Number(url.searchParams.get("p") ?? "0")
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          message: "ok",
          // New API aliases p=0 and p=1 to the first page. This legacy
          // array-shaped stub owns completion through the next empty page.
          data: page <= 1 ? tokens : [],
        }),
      })
      return
    }

    if (method === "GET" && /^\/api\/token\/\d+$/.test(url.pathname)) {
      const tokenId = Number(url.pathname.split("/").pop())
      const token = tokens.find((item) => item.id === tokenId)
      await route.fulfill({
        status: token ? 200 : 404,
        json: {
          success: Boolean(token),
          message: token ? "ok" : "Token not found",
          data: token,
        },
      })
      return
    }

    if (method === "POST" && url.pathname === "/api/token/") {
      if (options.createTokenError) {
        await route.fulfill({
          status: options.createTokenError.status ?? 400,
          contentType: "application/json",
          body: JSON.stringify({
            success: false,
            message: options.createTokenError.message,
          }),
        })
        return
      }

      const payload = request.postDataJSON() as {
        name?: string
        remain_quota?: number
        unlimited_quota?: boolean
        expired_time?: number
        model_limits_enabled?: boolean
        model_limits?: string
        allow_ips?: string
        group?: string
      }

      tokens.push(
        buildStubToken({
          id: nextTokenId,
          userId: Number(userId),
          name: payload.name?.trim() || `e2e-token-${nextTokenId}`,
          key: `sk-created-${nextTokenId}`,
          group: payload.group ?? "",
          remainQuota: payload.remain_quota ?? -1,
          unlimitedQuota: payload.unlimited_quota !== false,
          expiredTime: payload.expired_time ?? -1,
          modelLimitsEnabled: payload.model_limits_enabled === true,
          modelLimits: payload.model_limits ?? "",
          allowIps: payload.allow_ips ?? "",
        }),
      )
      nextTokenId += 1

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          message: "created",
        }),
      })
      return
    }

    if (method === "POST" && url.pathname === "/api/user/topup") {
      const payload = request.postDataJSON() as {
        key?: string
      }
      await options.onRedeemCode?.(payload.key ?? "")
      accountQuota += redemptionCreditQuota

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          message: "redeemed",
          data: redemptionCreditQuota,
        }),
      })
      return
    }

    if (method === "PUT" && url.pathname === "/api/token/") {
      const payload = request.postDataJSON() as {
        id?: number
        name?: string
        remain_quota?: number
        unlimited_quota?: boolean
        expired_time?: number
        model_limits_enabled?: boolean
        model_limits?: string
        allow_ips?: string
        group?: string
      }

      const tokenIndex = tokens.findIndex((token) => token.id === payload.id)
      if (tokenIndex === -1) {
        await route.fulfill({
          status: 404,
          contentType: "application/json",
          body: JSON.stringify({
            success: false,
            message: `Token ${payload.id ?? "unknown"} not found`,
          }),
        })
        return
      }

      const current = atIndex(tokens, tokenIndex)
      tokens[tokenIndex] = {
        ...current,
        name: payload.name?.trim() || current.name,
        remain_quota: payload.remain_quota ?? current.remain_quota,
        unlimited_quota: payload.unlimited_quota ?? current.unlimited_quota,
        expired_time: payload.expired_time ?? current.expired_time,
        model_limits_enabled:
          payload.model_limits_enabled ?? current.model_limits_enabled,
        model_limits: payload.model_limits ?? current.model_limits,
        allow_ips: payload.allow_ips ?? current.allow_ips,
        group: payload.group ?? current.group,
      }

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          message: "updated",
        }),
      })
      return
    }

    if (method === "DELETE" && /^\/api\/token\/\d+$/.test(url.pathname)) {
      if (options.deleteTokenError) {
        await route.fulfill({
          status: options.deleteTokenError.status ?? 400,
          contentType: "application/json",
          body: JSON.stringify({
            success: false,
            message: options.deleteTokenError.message,
          }),
        })
        return
      }

      const tokenId = Number(url.pathname.split("/").pop())
      const tokenIndex = tokens.findIndex((token) => token.id === tokenId)

      if (tokenIndex === -1) {
        await route.fulfill({
          status: 404,
          contentType: "application/json",
          body: JSON.stringify({
            success: false,
            message: `Token ${tokenId} not found`,
          }),
        })
        return
      }

      tokens.splice(tokenIndex, 1)

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          message: "deleted",
        }),
      })
      return
    }

    if (method === "GET" && url.pathname === "/api/user/models") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          message: "ok",
          data: models,
        }),
      })
      return
    }

    if (method === "GET" && url.pathname === "/v1/models") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: models.map((id) => ({ id })),
        }),
      })
      return
    }

    if (method === "GET" && url.pathname === "/api/pricing") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: pricingModels,
          group_ratio: Object.fromEntries(
            Object.entries(groups).map(([group, info]) => [group, info.ratio]),
          ),
          usable_group: Object.fromEntries(
            Object.entries(groups).map(([group, info]) => [group, info.desc]),
          ),
        }),
      })
      return
    }

    if (method === "GET" && url.pathname === "/api/user/self/groups") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          message: "ok",
          data: groups,
        }),
      })
      return
    }

    await route.fulfill({
      status: 404,
      contentType: "application/json",
      body: JSON.stringify({
        success: false,
        message: `Unhandled E2E route: ${method} ${url.pathname}`,
      }),
    })
  })
}

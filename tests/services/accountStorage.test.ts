import { http, HttpResponse } from "msw"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ACCOUNT_LOGIN_METHODS } from "~/constants/accountLogin"
import { ACCOUNT_USAGE_SCOPES } from "~/constants/accountUsage"
import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { CURRENCIES, QUOTA_PER_USD } from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import { isSelectedCheckInStatusCurrent } from "~/features/AccountManagement/checkInStatus"
import { ACCOUNT_BROWSER_SESSION_SOURCES } from "~/services/accountBrowserSession"
import { accountCheckInState } from "~/services/accounts/accountStorage/accountCheckInState"
import { accountMutations } from "~/services/accounts/accountStorage/accountMutations"
import {
  accountBalanceScope,
  accountBalanceSnapshot,
  getAccountBalanceSnapshots,
} from "~/services/accounts/balanceSnapshot"
import { AccountUpdateUserTimestampMode } from "~/services/accounts/editing/accountDefaults"
import { getDisplayBalancePortfolio } from "~/services/accounts/metrics/balanceProjection"
import { migrateAccountFinancialInfo } from "~/services/accounts/migrations/accountFinancialMigration"
import { balancePosition } from "~/services/amounts/balance"
import {
  ASSET_KINDS,
  BALANCE_NATURES,
  BALANCE_VALIDITY_KINDS,
  EVIDENCE_KINDS,
  FINANCIAL_COVERAGE,
  FINANCIAL_ENUMERATION,
  FINANCIAL_SETTLEMENT_STATUSES,
  OBSERVATION_STATUSES,
  SCOPE_SELECTION_KINDS,
  WALLET_BALANCE_COLLECTION_KEY,
} from "~/services/amounts/financialConstants"
import { dayaCapabilities } from "~/services/apiAdapters/daya"
import { pmApiCapabilities } from "~/services/apiAdapters/pmapi"
import { refreshAccountData as refreshNewApiAccountData } from "~/services/apiService/newApiFamily/default/accountRefresh"
import { getSub2ApiAuthSession } from "~/services/apiService/sub2api/auth/authSession"
import { refreshAccountData as refreshVoApiV2AccountData } from "~/services/apiService/voapiV2/accountData"
import * as postSaveDiscovery from "~/services/checkin/autoCheckin/discovery/postSaveDiscovery"
import { mergeCheckInDiscoveryResults } from "~/services/checkin/autoCheckin/domain"
import { replaceCheckInMethodStatus } from "~/services/checkin/autoCheckin/state"
import { AccountWriteRejectedError } from "~/services/core/accountWriteGuard"
import {
  ACCOUNT_STORAGE_KEYS,
  STORAGE_KEYS,
  USER_PREFERENCES_STORAGE_KEYS,
} from "~/services/core/storageKeys"
import * as dailyBalanceCapture from "~/services/history/dailyBalanceHistory/capture"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import { userPreferences } from "~/services/preferences/userPreferences"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { tagStorage } from "~/services/tags/tagStorage"
import { API_TYPES } from "~/services/verification/aiApiVerification"
import {
  createAccountModelVerificationHistoryTarget,
  createVerificationHistorySummary,
  verificationResultHistoryStorage,
} from "~/services/verification/verificationResultHistory"
import {
  AuthTypeEnum,
  SiteHealthStatus,
  TEMP_WINDOW_HEALTH_STATUS_CODES,
  type AccountStorageConfig,
  type SiteAccount,
  type SiteBookmark,
} from "~/types"
import {
  ACCOUNT_TODAY_METRIC_REASONS,
  ACCOUNT_TODAY_METRIC_STATUSES,
} from "~/types/accountTodayStats"
import {
  DAILY_BALANCE_HISTORY_CAPTURE_SOURCES,
  type DailyBalanceHistoryStore,
} from "~/types/dailyBalanceHistory"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { getDayKeyFromUnixSeconds } from "~/utils/core/dayKey"
import { server } from "~~/tests/msw/server"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { accountStorageTestSurface as accountStorage } from "~~/tests/test-utils/accountStorageTestSurface"
import {
  buildCompleteTodayStatsAvailability,
  buildFinancialIncomeFact,
  buildFinancialPeriodFact,
  buildTodayStatsAvailabilityReplacementCases,
} from "~~/tests/test-utils/accountTodayStats"
import { installCookieTransport } from "~~/tests/test-utils/cookieTransport"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { requireHistoryTarget } from "~~/tests/test-utils/history"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

const storageData = new Map<string, any>()

const storageHooks: {
  beforeGet: (key: string) => Promise<void>
  afterGet: (key: string, value: any) => Promise<void>
  beforeSet: (key: string, value: any) => Promise<void>
  beforeRemove: (key: string) => Promise<void>
} = {
  beforeGet: async () => {},
  afterGet: async () => {},
  beforeSet: async () => {},
  beforeRemove: async () => {},
}
const {
  mockFetchSupportCheckIn,
  mockGetAccountSiteType,
  mockgetSiteTypeCapabilities,
  mockRefreshAccountData,
  markAccountDisabledInStatusMock,
  markAccountsDisabledInStatusMock,
  mockLoggerError,
  pruneStatusForAccountIdsMock,
  mockResolveAccountBrowserSession,
} = vi.hoisted(() => ({
  mockFetchSupportCheckIn: vi.fn(),
  mockGetAccountSiteType: vi.fn(),
  mockgetSiteTypeCapabilities: vi.fn(),
  mockRefreshAccountData: vi.fn(),
  markAccountDisabledInStatusMock: vi.fn(),
  markAccountsDisabledInStatusMock: vi.fn(),
  mockLoggerError: vi.fn(),
  pruneStatusForAccountIdsMock: vi.fn(),
  mockResolveAccountBrowserSession: vi.fn(),
}))

vi.mock("@plasmohq/storage", () => {
  class Storage {
    async set(key: string, value: any) {
      await storageHooks.beforeSet(key, value)
      storageData.set(key, value)
    }

    async get(key: string) {
      await storageHooks.beforeGet(key)
      const value = storageData.get(key)
      await storageHooks.afterGet(key, value)
      return value
    }

    async remove(key: string) {
      await storageHooks.beforeRemove(key)
      storageData.delete(key)
    }
  }

  return { Storage }
})

vi.mock("~/services/apiAdapters/registry", () => ({
  getSiteTypeCapabilities: mockgetSiteTypeCapabilities,
  getAccountLoginCapability: () => null,
}))

// History coordination is covered at the refresh boundary; storage tests must
// not leave detached log requests running against their account fixtures.
vi.mock("~/services/history/usageHistory/scheduler", () => ({
  usageHistoryScheduler: {
    runAfterRefreshSync: vi.fn().mockResolvedValue(null),
  },
}))

vi.mock("~/services/accountBrowserSession", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/services/accountBrowserSession")>()
  return {
    ...actual,
    resolveAccountBrowserSession: mockResolveAccountBrowserSession,
  }
})

vi.mock("~/services/siteDetection/detectSiteType", () => ({
  getAccountSiteType: mockGetAccountSiteType,
}))

vi.mock("~/services/checkin/autoCheckin/storage", () => ({
  autoCheckinStorage: {
    markAccountDisabledInStatus: markAccountDisabledInStatusMock,
    markAccountsDisabledInStatus: markAccountsDisabledInStatusMock,
    pruneStatusForAccountIds: pruneStatusForAccountIdsMock,
  },
}))

vi.mock("~/utils/core/logger", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/utils/core/logger")>()
  return {
    ...actual,
    createLogger: vi.fn(() => ({
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: mockLoggerError,
    })),
  }
})

const seedStorage = (
  accounts: SiteAccount[],
  pinnedAccountIds: string[] = [],
) => {
  storageData.set(ACCOUNT_STORAGE_KEYS.ACCOUNTS, {
    accounts,
    pinnedAccountIds,
    last_updated: Date.now(),
  })
}

const createCanonicalCheckIn = () => ({
  automaticExecutionEnabled: true,
  methodKnowledge: { methods: {} },
  selection: { mode: "automatic" as const },
})

const createAccount = (overrides: Partial<SiteAccount> = {}): SiteAccount => {
  const numericId = overrides.id?.replace(/\D/g, "") || "1"
  const updatedAt = overrides.updated_at ?? Date.now()

  const account: SiteAccount = {
    id: overrides.id || "account-1",
    configVersion: overrides.configVersion ?? 9,
    disabled: overrides.disabled === true,
    excludeFromTotalBalance: overrides.excludeFromTotalBalance === true,
    excludeFromTodayIncome: overrides.excludeFromTodayIncome === true,
    site_name: overrides.site_name || "Test Site",
    site_url: overrides.site_url || "https://test.example.com",
    health: overrides.health || { status: SiteHealthStatus.Healthy },
    site_type: overrides.site_type || SITE_TYPES.UNKNOWN,
    exchange_rate: overrides.exchange_rate ?? 7.2,
    account_info: {
      id: String(overrides.account_info?.id ?? numericId),
      access_token: overrides.account_info?.access_token || "token",
      username: overrides.account_info?.username || "tester",
      quota: overrides.account_info?.quota ?? 1_000_000,
      today_prompt_tokens: overrides.account_info?.today_prompt_tokens ?? 1_234,
      today_completion_tokens:
        overrides.account_info?.today_completion_tokens ?? 2_345,
      today_quota_consumption:
        overrides.account_info?.today_quota_consumption ?? 250_000,
      today_requests_count: overrides.account_info?.today_requests_count ?? 10,
      today_income: overrides.account_info?.today_income ?? 500_000,
      todayStatsAvailability:
        overrides.account_info?.todayStatsAvailability ??
        buildCompleteTodayStatsAvailability(),
      balanceUnavailable: overrides.account_info?.balanceUnavailable,
      balance: overrides.account_info?.balance,
      allowances: overrides.account_info?.allowances,
      nativeBalance: overrides.account_info?.nativeBalance,
      legacyFinancial: overrides.account_info?.legacyFinancial,
      usage: overrides.account_info?.usage,
      subscription: overrides.account_info?.subscription,
      recentUsageRecords: overrides.account_info?.recentUsageRecords,
    },
    last_sync_time: overrides.last_sync_time ?? Date.now(),
    updated_at: updatedAt,
    user_updated_at: overrides.user_updated_at ?? updatedAt,
    created_at: overrides.created_at ?? Date.now(),
    notes: overrides.notes ?? "",
    manualBalanceUsd: overrides.manualBalanceUsd,
    login: overrides.login,
    cookieAuth: overrides.cookieAuth,
    sub2apiAuth: overrides.sub2apiAuth,
    aimlApiAuth: overrides.aimlApiAuth,
    kimiOpenPlatformAuth: overrides.kimiOpenPlatformAuth,
    tagIds: overrides.tagIds ?? [],
    tags: overrides.tags,
    authType: overrides.authType ?? AuthTypeEnum.AccessToken,
    checkIn: overrides.checkIn || createCanonicalCheckIn(),
  }
  // Ordinary storage scenarios start migrated; explicit versions exercise read migration.
  return overrides.configVersion === undefined
    ? {
        ...account,
        account_info: migrateAccountFinancialInfo(account.account_info, {
          accountId: account.id,
          siteUrl: account.site_url,
          capturedAt: account.last_sync_time,
        }),
      }
    : account
}

const createBookmark = (
  overrides: Partial<SiteBookmark> = {},
): SiteBookmark => {
  return {
    id: overrides.id ?? "bookmark-1",
    name: overrides.name ?? "Bookmark 1",
    url: overrides.url ?? "https://bookmark.example.com",
    tagIds: overrides.tagIds ?? [],
    notes: overrides.notes ?? "",
    created_at: overrides.created_at ?? Date.now(),
    updated_at: overrides.updated_at ?? Date.now(),
  }
}

const availabilityReplacementCases =
  buildTodayStatsAvailabilityReplacementCases()

describe("accountStorage core behaviors", () => {
  it("retains last known values when a failed field returns an equivalent reordered scope", async () => {
    const account = createAccount()
    const scope = accountBalanceScope({
      baseUrl: account.site_url,
      accountId: account.id,
      auth: { authType: account.authType },
    })
    const source = {
      adapter: "fixture",
      operation: "wallet",
      contractVersion: "1",
      kind: EVIDENCE_KINDS.Reported,
    } as const
    const previous = balancePosition({
      id: "balance",
      scope: {
        ...scope,
        projects: { kind: SCOPE_SELECTION_KINDS.Restricted, ids: ["a", "b"] },
      },
      value: "20",
      observedAt: 100,
      asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
      source,
    })
    account.account_info.balance = accountBalanceSnapshot(
      scope,
      [previous],
      100,
      FINANCIAL_COVERAGE.Complete,
    )
    seedStorage([account])
    const invalid = balancePosition({
      id: "balance",
      scope: {
        ...scope,
        projects: { kind: SCOPE_SELECTION_KINDS.Restricted, ids: ["b", "a"] },
      },
      value: undefined,
      observedAt: 200,
      asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
      source,
    })
    const result = await accountMutations.updateAccountFromRefresh(
      account.id,
      {},
      undefined,
      account,
      {
        quota: 0,
        balanceRefreshParts: [
          {
            collectionKey: WALLET_BALANCE_COLLECTION_KEY,
            source,
            enumeration: FINANCIAL_ENUMERATION.Complete,
            positions: [invalid],
          },
        ],
      },
    )
    expect(result?.account_info.balance?.positions[0]?.amount).toMatchObject({
      status: "stale",
      value: "20",
      observedAt: 100,
    })
  })
  it("preserves omitted wallets sharing a field name in a partial collection", async () => {
    const account = createAccount()
    const scope = accountBalanceScope({
      baseUrl: account.site_url,
      accountId: account.id,
      auth: { authType: account.authType },
    })
    const source = {
      adapter: "fixture",
      operation: "wallets",
      contractVersion: "1",
      kind: EVIDENCE_KINDS.Reported,
    } as const
    const position = (walletId: string, value: string) =>
      balancePosition({
        id: "available",
        scope: { ...scope, walletId },
        value,
        observedAt: 100,
        asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
        source,
      })
    account.account_info.balance = accountBalanceSnapshot(
      scope,
      [position("A", "20"), position("B", "30")],
      100,
      FINANCIAL_COVERAGE.Complete,
    )
    seedStorage([account])
    const generation = await accountMutations.beginBalanceRefresh(
      account.id,
      account,
    )
    const result = await accountMutations.updateAccountFromRefresh(
      account.id,
      {},
      undefined,
      account,
      {
        quota: 0,
        balanceRefreshParts: [
          {
            collectionKey: "wallets",
            source,
            enumeration: FINANCIAL_ENUMERATION.Partial,
            positions: [position("B", "40")],
          },
        ],
      },
      generation!,
    )
    expect(
      result?.account_info.balance?.positions.map((p) => [
        p.scope.walletId,
        p.amount.status,
        "value" in p.amount ? p.amount.value : undefined,
      ]),
    ).toEqual([
      ["B", "known", "40"],
      ["A", "stale", "20"],
    ])
  })
  it.each(["organization", "token"] as const)(
    "guards Kimi financial refresh by organization without rejecting a %s change",
    async (change) => {
      const account = createAccount({
        site_type: SITE_TYPES.KIMI_GLOBAL,
        site_url: "https://platform.kimi.ai",
        kimiOpenPlatformAuth: {
          organizationId: "org-a",
          refreshToken: "refresh-a",
        },
      })
      const makeBalance = (value: string) => {
        const scope = {
          ...accountBalanceScope(
            {
              baseUrl: account.site_url,
              accountId: account.id,
              auth: { authType: account.authType },
            },
            { organizationId: "org-a" },
          ),
          models: { kind: SCOPE_SELECTION_KINDS.All } as const,
          groups: { kind: SCOPE_SELECTION_KINDS.All } as const,
          projects: { kind: SCOPE_SELECTION_KINDS.All } as const,
          keys: { kind: SCOPE_SELECTION_KINDS.All } as const,
        }
        return accountBalanceSnapshot(
          scope,
          [
            balancePosition({
              id: "wallet",
              scope,
              value,
              observedAt: 100,
              asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
              nature: BALANCE_NATURES.Prepaid,
              validity: { kind: BALANCE_VALIDITY_KINDS.NoExpiry },
              source: {
                adapter: "kimi",
                operation: "console",
                contractVersion: "1",
                kind: EVIDENCE_KINDS.Reported,
              },
            }),
          ],
          100,
          FINANCIAL_COVERAGE.Complete,
        )
      }
      account.account_info.balance = makeBalance("20")
      seedStorage([account])
      const generation = await accountMutations.beginBalanceRefresh(
        account.id,
        account,
      )
      await accountStorage.updateAccount(
        account.id,
        {
          notes: "edited during refresh",
          manualBalanceUsd: "7",
          account_info: { access_token: "rotated-access" },
          kimiOpenPlatformAuth: {
            organizationId: change === "organization" ? "org-b" : "org-a",
            refreshToken: "rotated-refresh",
          },
        },
        { userTimestampMode: AccountUpdateUserTimestampMode.Touch },
      )
      const saved = await accountMutations.updateAccountFromRefresh(
        account.id,
        {
          account_info: {
            balance: makeBalance("30"),
            access_token: "stale-token",
          },
          kimiOpenPlatformAuth: {
            organizationId: "org-a",
            refreshToken: "stale-refresh",
          },
        },
        undefined,
        account,
        undefined,
        generation!,
      )
      if (change === "organization") expect(saved).toBeNull()
      else
        expect(saved?.account_info.balance?.positions[0]?.amount).toMatchObject(
          { status: "known", value: "30" },
        )
      const latest = await accountStorage.getAccountById(account.id)
      expect(latest?.notes).toBe("edited during refresh")
      expect(latest?.manualBalanceUsd).toBe("7")
      if (change === "organization")
        expect(
          latest?.account_info.balance?.positions[0]?.amount,
        ).toMatchObject({ status: "stale", value: "20", observedAt: 100 })
      expect(latest?.account_info.access_token).toBe("rotated-access")
      expect(latest?.kimiOpenPlatformAuth).toMatchObject({
        organizationId: change === "organization" ? "org-b" : "org-a",
        refreshToken: "rotated-refresh",
      })
    },
  )
  it("keeps a replaced source as last known without treating it as a new current observation", async () => {
    const account = createAccount()
    const scope = accountBalanceScope({
      baseUrl: account.site_url,
      accountId: account.id,
      auth: { authType: account.authType },
    })
    const make = (operation: string, value: string) =>
      accountBalanceSnapshot(
        scope,
        [
          balancePosition({
            id: "available",
            scope,
            value,
            observedAt: 100,
            asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
            source: {
              adapter: "fixture",
              operation,
              contractVersion: "1",
              kind: EVIDENCE_KINDS.Reported,
            },
          }),
        ],
        100,
        FINANCIAL_COVERAGE.Complete,
      )
    account.account_info.balance = make("console", "8")
    seedStorage([account])
    const generation = await accountMutations.beginBalanceRefresh(
      account.id,
      account,
    )
    const saved = await accountMutations.updateAccountFromRefresh(
      account.id,
      { account_info: { balance: make("inference", "10") } },
      undefined,
      account,
      undefined,
      generation!,
    )
    expect(
      saved?.account_info.balance?.positions.map((p) => [
        p.amount.source.operation,
        p.amount.status,
      ]),
    ).toEqual([
      ["console", "stale"],
      ["inference", "known"],
    ])
  })
  it("binds fetched financial facts to the new local account without replacing their upstream scope", async () => {
    const account = createAccount()
    const scope = accountBalanceScope(
      { baseUrl: account.site_url, auth: { authType: account.authType } },
      { organizationId: "org" },
    )
    account.account_info.balance = accountBalanceSnapshot(
      scope,
      [
        balancePosition({
          id: "wallet",
          scope,
          value: "20",
          observedAt: 100,
          asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
          source: {
            adapter: "fixture",
            operation: "wallet",
            contractVersion: "1",
            kind: EVIDENCE_KINDS.Reported,
          },
        }),
      ],
      100,
      FINANCIAL_COVERAGE.Complete,
    )
    const id = await accountMutations.addAccount(account)
    const saved = await accountStorage.getAccountById(id)
    expect(saved?.account_info.balance?.subject).toEqual({
      kind: "account",
      accountId: id,
    })
    expect(saved?.account_info.balance?.positions[0]?.scope).toMatchObject({
      subject: { kind: "account", accountId: id },
      organizationId: "org",
    })
  })
  it("preserves the previous value and observation time when a fresh snapshot field is unreadable", async () => {
    const account = createAccount()
    const scope = accountBalanceScope({
      baseUrl: account.site_url,
      accountId: account.id,
      auth: { authType: account.authType },
    })
    const make = (value: unknown) =>
      accountBalanceSnapshot(
        scope,
        [
          balancePosition({
            id: "wallet",
            scope,
            value,
            observedAt: 100,
            asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
            source: {
              adapter: "fixture",
              operation: "wallet",
              contractVersion: "1",
              kind: EVIDENCE_KINDS.Reported,
            },
          }),
        ],
        100,
        FINANCIAL_COVERAGE.Complete,
      )
    account.account_info.balance = make("20")
    seedStorage([account])
    const generation = await accountMutations.beginBalanceRefresh(
      account.id,
      account,
    )
    const saved = await accountMutations.updateAccountFromRefresh(
      account.id,
      { account_info: { balance: make(undefined) } },
      undefined,
      account,
      undefined,
      generation!,
    )
    expect(saved?.account_info.balance?.positions[0]?.amount).toMatchObject({
      status: "stale",
      value: "20",
      observedAt: 100,
    })
  })
  it("keeps failed collections stale and only removes members after a complete empty enumeration", async () => {
    const account = createAccount()
    seedStorage([account])
    const scope = accountBalanceScope({
      baseUrl: account.site_url,
      accountId: account.id,
      auth: { authType: account.authType },
    })
    const position = (id: string, value: string) =>
      balancePosition({
        id,
        collectionKey: id,
        scope,
        value,
        observedAt: 100,
        asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
        source: {
          adapter: "fixture",
          operation: id,
          contractVersion: "1",
          kind: EVIDENCE_KINDS.Reported,
        },
      })
    const wallet = position("wallet", "20"),
      plan = position("plan", "5")
    const initial = accountBalanceSnapshot(
      scope,
      [wallet, plan],
      100,
      FINANCIAL_COVERAGE.Complete,
    )
    await accountMutations.updateAccountFromRefresh(
      account.id,
      { account_info: { balance: initial } },
      undefined,
      account,
    )
    const generation = await accountMutations.beginBalanceRefresh(
      account.id,
      account,
    )
    const result = await accountMutations.updateAccountFromRefresh(
      account.id,
      {},
      undefined,
      account,
      {
        quota: 0,
        balanceRefreshParts: [
          {
            collectionKey: WALLET_BALANCE_COLLECTION_KEY,
            source: wallet.amount.source,
            enumeration: FINANCIAL_ENUMERATION.Complete,
            positions: [position("wallet", "30")],
          },
          {
            collectionKey: "plan",
            source: plan.amount.source,
            enumeration: FINANCIAL_ENUMERATION.Unavailable,
            positions: [],
          },
        ],
      },
      generation!,
    )
    expect(
      result?.account_info.balance?.positions.map((p) => [
        p.id,
        p.amount.status,
        "value" in p.amount ? p.amount.value : undefined,
      ]),
    ).toEqual([
      ["wallet", "known", "30"],
      ["plan", "stale", "5"],
    ])
    const next = await accountMutations.beginBalanceRefresh(account.id, account)
    const ended = await accountMutations.updateAccountFromRefresh(
      account.id,
      {},
      undefined,
      account,
      {
        quota: 0,
        balanceRefreshParts: [
          {
            collectionKey: WALLET_BALANCE_COLLECTION_KEY,
            source: wallet.amount.source,
            enumeration: FINANCIAL_ENUMERATION.Unavailable,
            positions: [],
          },
          {
            collectionKey: "plan",
            source: plan.amount.source,
            enumeration: FINANCIAL_ENUMERATION.Complete,
            positions: [],
          },
        ],
      },
      next!,
    )
    expect(
      ended?.account_info.balance?.positions.map((p) => [
        p.id,
        p.amount.status,
      ]),
    ).toEqual([["wallet", "stale"]])
  })
  it("registers financial refresh order before network work and rejects a late thrown request", async () => {
    const account = createAccount()
    seedStorage([account])
    const first = createDeferred<never>()
    mockRefreshAccountData.mockImplementationOnce(() => first.promise)
    const older = accountStorage.refreshAccount(account.id, true)
    await vi.waitFor(() =>
      expect(mockRefreshAccountData).toHaveBeenCalledTimes(1),
    )
    mockRefreshAccountData.mockResolvedValueOnce({
      success: true,
      healthStatus: { status: SiteHealthStatus.Healthy, message: "newest" },
      data: { quota: 20, checkIn: account.checkIn },
    })
    await accountStorage.refreshAccount(account.id, true)
    first.reject(new Error("late-old-failure"))
    await older
    const saved = await accountStorage.getAccountById(account.id)
    expect(saved?.health.reason).toBe("newest")
    expect(saved?.balanceRefreshGeneration).toBe(2)
  })
  it("accepts only the latest financial request and preserves the accepted balance after a newer failure", async () => {
    const account = createAccount()
    seedStorage([account])
    const scope = accountBalanceScope({
      baseUrl: account.site_url,
      accountId: account.id,
      auth: { authType: account.authType },
    })
    const snapshot = (value: string) =>
      accountBalanceSnapshot(
        scope,
        [
          balancePosition({
            id: "wallet",
            scope,
            asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
            value,
            observedAt: 100,
            source: {
              adapter: "fixture",
              operation: "wallet",
              contractVersion: "1",
              kind: EVIDENCE_KINDS.Reported,
            },
          }),
        ],
        100,
        FINANCIAL_COVERAGE.Complete,
      )
    const first = await accountMutations.beginBalanceRefresh(
      account.id,
      account,
    )
    const second = await accountMutations.beginBalanceRefresh(
      account.id,
      account,
    )
    expect(second).toBeGreaterThan(first!)
    const accepted = await accountMutations.updateAccountFromRefresh(
      account.id,
      { account_info: { balance: snapshot("20") } },
      undefined,
      account,
      undefined,
      second!,
    )
    expect(
      accepted?.account_info.balance?.positions.find(
        ({ id, amount }) =>
          id === "wallet" && amount.source.kind === EVIDENCE_KINDS.Reported,
      )?.amount,
    ).toMatchObject({
      status: "known",
      value: "20",
    })
    expect(
      await accountMutations.updateAccountFromRefresh(
        account.id,
        { account_info: { balance: snapshot("10") } },
        undefined,
        account,
        undefined,
        first!,
      ),
    ).toBeNull()
    const third = await accountMutations.beginBalanceRefresh(
      account.id,
      account,
    )
    await accountMutations.updateAccountFromRefresh(
      account.id,
      { health: { status: SiteHealthStatus.Error } },
      undefined,
      account,
      undefined,
      third!,
    )
    expect(
      (
        await accountStorage.getAccountById(account.id)
      )?.account_info.balance?.positions.find(
        ({ id, amount }) =>
          id === "wallet" && amount.source.kind === EVIDENCE_KINDS.Reported,
      )?.amount,
    ).toMatchObject({ status: "stale", value: "20", observedAt: 100 })
    expect(
      await accountMutations.updateAccountFromRefresh(
        account.id,
        { account_info: { balance: snapshot("10") } },
        undefined,
        account,
        undefined,
        first!,
      ),
    ).toBeNull()
  })

  it("remembers a verified native destination separately and drops it after a manual path edit", async () => {
    const account = createAccount({
      site_type: SITE_TYPES.NEW_API,
      checkIn: { ...createCanonicalCheckIn(), nativePagePath: "/broken" },
    })
    seedStorage([account])
    expect(
      await accountCheckInState.rememberNativeCheckInPage(
        account,
        account.site_url + "/invite",
      ),
    ).toBe(true)
    const saved = await accountStorage.getAccountById(account.id)
    expect(saved?.checkIn).toMatchObject({
      nativePagePath: "/broken",
      nativePageHint: {
        path: "/invite",
        configuredPath: "/broken",
        origin: account.site_url,
        userId: account.account_info.id,
        siteType: SITE_TYPES.NEW_API,
      },
    })
    await accountMutations.updateAccountWithCheckInDraft(
      account.id,
      {},
      { ...saved!.checkIn, nativePagePath: "/manual" },
      { userTimestampMode: AccountUpdateUserTimestampMode.Touch },
    )
    expect(
      (await accountStorage.getAccountById(account.id))?.checkIn.nativePageHint,
    ).toBeUndefined()
    expect(
      await accountCheckInState.rememberNativeCheckInPage(
        account,
        account.site_url + "/late",
      ),
    ).toBe(false)
    expect(
      (await accountStorage.getAccountById(account.id))?.checkIn.nativePageHint,
    ).toBeUndefined()
  })

  it("stores a same-origin destination without a configured path and refuses cross-origin updates", async () => {
    const account = createAccount({ site_type: SITE_TYPES.NEW_API })
    seedStorage([account])
    expect(
      await accountCheckInState.rememberNativeCheckInPage(
        account,
        account.site_url + "/rewards?tab=daily#/checkin",
      ),
    ).toBe(true)
    for (const invalidUrl of [
      "/relative",
      "https://other.example.test/confirm",
    ])
      expect(
        await accountCheckInState.rememberNativeCheckInPage(
          account,
          invalidUrl,
        ),
      ).toBe(false)
    const hint = (await accountStorage.getAccountById(account.id))?.checkIn
      .nativePageHint
    expect(hint?.path).toBe("/rewards?tab=daily#/checkin")
    expect(hint).not.toHaveProperty("configuredPath")
  })
  it("preserves newly configured credentials when saving an old check-in draft", async () => {
    const login = {
      methodId: ACCOUNT_LOGIN_METHODS.Password,
      credentials: { username: "alice", password: "new-secret" },
    }
    const account = createAccount({ login })
    seedStorage([account])
    expect(
      await accountMutations.updateAccountWithCheckInDraft(
        account.id,
        { notes: "edited note" },
        { ...account.checkIn, loginCheckIn: { provider: "github" } },
        { userTimestampMode: AccountUpdateUserTimestampMode.Touch },
      ),
    ).toBe(true)
    const saved = await accountStorage.getAccountById(account.id)
    expect(saved?.notes).toBe("edited note")
    expect(saved?.login).toEqual(login)
  })
  it("preserves saved password login during unrelated check-in edits", async () => {
    const login = {
      methodId: ACCOUNT_LOGIN_METHODS.Password,
      credentials: { username: "alice", password: "secret" },
    }
    const account = createAccount({ login })
    seedStorage([account])
    expect(
      await accountMutations.updateAccountCheckInDraft(account.id, {
        ...account.checkIn,
        automaticExecutionEnabled: false,
      }),
    ).toBe(true)
    expect((await accountStorage.getAccountById(account.id))?.login).toEqual(
      login,
    )
  })

  it("persists explicit account login edits independently of check-in", async () => {
    const account = createAccount({ login: { methodId: "github" } })
    seedStorage([account])
    for (const login of [{ methodId: "linuxdo" }, undefined]) {
      expect(
        await accountMutations.updateAccountWithCheckInDraft(
          account.id,
          { login },
          account.checkIn,
          { userTimestampMode: AccountUpdateUserTimestampMode.Touch },
        ),
      ).toBe(true)
      const changed = await accountStorage.getAccountById(account.id)
      expect(changed?.login).toEqual(login)
      expect(changed?.checkIn.loginCheckIn).toBeUndefined()
    }
  })

  it.each(
    [false, true].flatMap((replace) =>
      ["access", "refresh", "organization"].map((change) => ({
        replace,
        change,
      })),
    ),
  )(
    "preserves a changed Kimi session while saving an unchanged draft ($change, replacement=$replace)",
    async ({ replace, change }) => {
      const account = createAccount({
        site_type: SITE_TYPES.KIMI_GLOBAL,
        site_url: "https://platform.kimi.ai",
        account_info: {
          ...createAccount().account_info,
          id: "user",
          access_token:
            change === "access" ? "rotated-access" : "loaded-access",
          username: "user",
        },
        kimiOpenPlatformAuth: {
          refreshToken:
            change === "refresh" ? "rotated-refresh" : "loaded-refresh",
          organizationId: change === "organization" ? "new-org" : "org",
        },
      })
      seedStorage([account])
      const saved = await accountMutations.updateAccountWithCheckInDraft(
        account.id,
        {
          notes: "edited note",
          account_info: {
            access_token: replace ? "replacement-access" : "loaded-access",
          },
          kimiOpenPlatformAuth: {
            refreshToken: replace ? "replacement-refresh" : "loaded-refresh",
            organizationId: "org",
          },
        },
        account.checkIn,
        {
          loadedKimiAuth: {
            accessToken: "loaded-access",
            refreshToken: "loaded-refresh",
            organizationId: "org",
          },
          userTimestampMode: AccountUpdateUserTimestampMode.Touch,
        },
      )
      expect(saved).toBe(true)
      const latest = await accountStorage.getAccountById(account.id)
      expect(latest?.notes).toBe("edited note")
      expect(latest?.account_info.access_token).toBe(
        replace ? "replacement-access" : account.account_info.access_token,
      )
      expect(latest?.kimiOpenPlatformAuth?.refreshToken).toBe(
        replace
          ? "replacement-refresh"
          : account.kimiOpenPlatformAuth?.refreshToken,
      )
      expect(latest?.kimiOpenPlatformAuth?.organizationId).toBe(
        replace ? "org" : account.kimiOpenPlatformAuth?.organizationId,
      )
    },
  )
  it.each([false, true])(
    "preserves recovered Sub2API credentials from an unchanged draft (renewable=%s)",
    async (renewable) => {
      const account = createAccount({
        site_type: SITE_TYPES.SUB2API,
        account_info: {
          ...createAccount().account_info,
          access_token: "recovered-access",
        },
        sub2apiAuth: {
          refreshToken: "recovered-refresh",
          tokenExpiresAt: 2000000000000,
        },
      })
      seedStorage([account])
      const loadedSub2ApiAuth = {
        siteUrl: account.site_url,
        userId: account.account_info.id,
        accessToken: "loaded-access",
        ...(renewable
          ? { refreshToken: "loaded-refresh", tokenExpiresAt: 1000000000000 }
          : {}),
      }
      expect(
        await accountMutations.updateAccountWithCheckInDraft(
          account.id,
          {
            notes: "edited note",
            account_info: { access_token: "loaded-access" },
            ...(renewable
              ? {
                  sub2apiAuth: {
                    refreshToken: "loaded-refresh",
                    tokenExpiresAt: 1000000000000,
                  },
                }
              : {}),
          },
          account.checkIn,
          {
            loadedSub2ApiAuth,
            userTimestampMode: AccountUpdateUserTimestampMode.Touch,
          },
        ),
      ).toBe(true)
      const latest = await accountStorage.getAccountById(account.id)
      expect(latest?.notes).toBe("edited note")
      expect(latest?.account_info.access_token).toBe("recovered-access")
      expect(latest?.sub2apiAuth).toEqual(account.sub2apiAuth)
    },
  )

  it.each([
    { siteUrl: "https://previous.example.com" },
    { userId: "previous-user" },
    { accessToken: "previous-access" },
    { refreshToken: "previous-refresh" },
    { tokenExpiresAt: 1000000000000 },
  ])(
    "rejects a Browser switch with a stale Sub2API snapshot (%j)",
    async (previous) => {
      const account = createAccount({
        site_type: SITE_TYPES.SUB2API,
        sub2apiAuth: {
          refreshToken: "current-refresh",
          tokenExpiresAt: 2000000000000,
        },
      })
      seedStorage([account])
      const loadedSub2ApiAuth = {
        siteUrl: account.site_url,
        userId: account.account_info.id,
        accessToken: account.account_info.access_token,
        ...account.sub2apiAuth,
        ...previous,
      }
      await expect(
        accountMutations.updateAccountWithCheckInDraft(
          account.id,
          {
            site_url: loadedSub2ApiAuth.siteUrl,
            account_info: {
              id: loadedSub2ApiAuth.userId,
              access_token: loadedSub2ApiAuth.accessToken,
            },
          },
          account.checkIn,
          {
            userTimestampMode: AccountUpdateUserTimestampMode.Touch,
            loadedSub2ApiAuth,
            clearSub2ApiRefreshCredentials: true,
          },
        ),
      ).rejects.toBeInstanceOf(AccountWriteRejectedError)
      const latest = await accountStorage.getAccountById(account.id)
      expect(latest?.sub2apiAuth).toEqual(account.sub2apiAuth)
      expect(latest?.account_info.access_token).toBe(
        account.account_info.access_token,
      )
    },
  )

  it.each([
    "access",
    "refresh",
    "expiry",
    "url",
    "identity",
    "siteType",
    "authType",
  ])("retains explicit Sub2API draft changes (%s)", async (field) => {
    const account = createAccount({
      site_type: SITE_TYPES.SUB2API,
      account_info: {
        ...createAccount().account_info,
        access_token: "recovered-access",
      },
      sub2apiAuth: {
        refreshToken: "recovered-refresh",
        tokenExpiresAt: 2000000000000,
      },
    })
    seedStorage([account])
    const submittedAuth = {
      refreshToken:
        field === "refresh" ? "replacement-refresh" : "loaded-refresh",
      tokenExpiresAt: field === "expiry" ? 3000000000000 : 1000000000000,
    }
    const accessToken =
      field === "access" ? "replacement-access" : "loaded-access"
    await accountMutations.updateAccountWithCheckInDraft(
      account.id,
      {
        account_info: {
          access_token: accessToken,
          id: field === "identity" ? "other-user" : account.account_info.id,
        },
        site_url: field === "url" ? "https://other.example" : account.site_url,
        site_type:
          field === "siteType" ? SITE_TYPES.NEW_API : SITE_TYPES.SUB2API,
        authType:
          field === "authType" ? AuthTypeEnum.Cookie : AuthTypeEnum.AccessToken,
        sub2apiAuth: submittedAuth,
      },
      account.checkIn,
      {
        userTimestampMode: AccountUpdateUserTimestampMode.Touch,
        loadedSub2ApiAuth: {
          siteUrl: account.site_url,
          userId: account.account_info.id,
          accessToken: "loaded-access",
          refreshToken: "loaded-refresh",
          tokenExpiresAt: 1000000000000,
        },
      },
    )
    const latest = await accountStorage.getAccountById(account.id)
    expect(latest?.account_info.access_token).toBe(accessToken)
    if (field !== "siteType") expect(latest?.sub2apiAuth).toEqual(submittedAuth)
  })

  it.each([0, -1])(
    "preserves rotated credentials when save drops loaded expiry %s",
    async (tokenExpiresAt) => {
      const account = createAccount({
        site_type: SITE_TYPES.SUB2API,
        account_info: {
          ...createAccount().account_info,
          access_token: "rotated-access",
        },
        sub2apiAuth: {
          refreshToken: "rotated-refresh",
          tokenExpiresAt: 2000000000000,
        },
      })
      seedStorage([account])
      await accountMutations.updateAccountWithCheckInDraft(
        account.id,
        {
          notes: "edited note",
          account_info: { access_token: "loaded-access" },
          sub2apiAuth: { refreshToken: "loaded-refresh" },
        },
        account.checkIn,
        {
          userTimestampMode: AccountUpdateUserTimestampMode.Touch,
          loadedSub2ApiAuth: {
            siteUrl: account.site_url,
            userId: account.account_info.id,
            accessToken: "loaded-access",
            refreshToken: "loaded-refresh",
            tokenExpiresAt,
          },
        },
      )
      const latest = await accountStorage.getAccountById(account.id)
      expect(latest?.notes).toBe("edited note")
      expect(latest?.account_info.access_token).toBe("rotated-access")
      expect(latest?.sub2apiAuth).toEqual(account.sub2apiAuth)
    },
  )

  beforeEach(() => {
    storageData.clear()
    storageHooks.beforeGet = async () => {}
    storageHooks.beforeSet = async () => {}
    storageHooks.beforeRemove = async () => {}
    mockFetchSupportCheckIn.mockReset()
    mockGetAccountSiteType.mockReset()
    mockgetSiteTypeCapabilities.mockReset()
    mockRefreshAccountData.mockReset()
    mockResolveAccountBrowserSession.mockReset()
    mockResolveAccountBrowserSession.mockResolvedValue(null)
    markAccountDisabledInStatusMock.mockReset()
    markAccountsDisabledInStatusMock.mockReset()
    mockLoggerError.mockReset()
    pruneStatusForAccountIdsMock.mockReset()
    markAccountDisabledInStatusMock.mockResolvedValue(true)
    markAccountsDisabledInStatusMock.mockResolvedValue(true)
    pruneStatusForAccountIdsMock.mockResolvedValue(true)

    mockRefreshAccountData.mockImplementation(async (request) => ({
      success: true,
      data: {
        quota: 0,
        today_prompt_tokens: 0,
        today_completion_tokens: 0,
        today_quota_consumption: 0,
        today_requests_count: 0,
        today_income: 0,
        checkIn: request.checkIn,
      },
      healthStatus: {
        status: SiteHealthStatus.Healthy,
        message: "",
        code: undefined,
      },
    }))

    mockgetSiteTypeCapabilities.mockReturnValue({
      siteType: SITE_TYPES.NEW_API,
      account: {
        refresh: {
          fetchCheckInSupport: mockFetchSupportCheckIn,
          refreshAccount: mockRefreshAccountData,
        },
      },
    })
  })

  describe("updateSub2ApiAuth", () => {
    const authUpdate = {
      accessToken: "rotated-access-token",
      refreshToken: "rotated-refresh-token",
      tokenExpiresAt: 1_800_000_000_000,
      expectedOrigin: "https://auth.example.invalid/dashboard",
      expectedUserId: "user-1",
    }

    it.each(["access", "refresh"])(
      "preserves a Sub2API session edited during rotation (%s)",
      async (changed) => {
        const account = createAccount({
          id: "sub2-account",
          site_type: SITE_TYPES.SUB2API,
          site_url: "https://auth.example.invalid",
          account_info: {
            id: "user-1",
            access_token: changed === "access" ? "newer-access" : "old-access",
          } as SiteAccount["account_info"],
          sub2apiAuth: {
            refreshToken:
              changed === "refresh" ? "newer-refresh" : "old-refresh",
          },
        })
        seedStorage([account])
        await expect(
          accountStorage.updateSub2ApiAuth(account.id, {
            ...authUpdate,
            expectedAuth: {
              accessToken: "old-access",
              refreshToken: "old-refresh",
            },
          }),
        ).resolves.toEqual({ status: "identity_mismatch" })
        const saved = await accountStorage.getAccountById(account.id)
        expect(saved?.account_info.access_token).toBe(
          account.account_info.access_token,
        )
        expect(saved?.sub2apiAuth?.refreshToken).toBe(
          account.sub2apiAuth?.refreshToken,
        )
      },
    )

    it("persists a complete rotation only when the locked account identity still matches", async () => {
      seedStorage([
        createAccount({
          id: "sub2-account",
          site_type: SITE_TYPES.SUB2API,
          site_url: "https://auth.example.invalid",
          account_info: { id: "user-1" } as SiteAccount["account_info"],
          sub2apiAuth: {
            refreshToken: "stored-refresh-token",
            tokenExpiresAt: 1_700_000_000_000,
          },
        }),
      ])

      await expect(
        accountStorage.updateSub2ApiAuth("sub2-account", authUpdate, {
          userTimestampMode: AccountUpdateUserTimestampMode.Preserve,
        }),
      ).resolves.toEqual({ status: "persisted" })

      await expect(
        accountStorage.getAccountById("sub2-account"),
      ).resolves.toMatchObject({
        account_info: {
          id: "user-1",
          access_token: "rotated-access-token",
        },
        sub2apiAuth: {
          refreshToken: "rotated-refresh-token",
          tokenExpiresAt: 1_800_000_000_000,
        },
      })
    })

    it("clears stale refresh credentials after access-token-only browser recovery", async () => {
      seedStorage([
        createAccount({
          id: "sub2-account",
          site_type: SITE_TYPES.SUB2API,
          site_url: "https://auth.example.invalid",
          account_info: { id: "user-1" } as SiteAccount["account_info"],
          sub2apiAuth: {
            refreshToken: "consumed-refresh-token",
            tokenExpiresAt: 1_700_000_000_000,
          },
        }),
      ])

      await expect(
        accountStorage.updateSub2ApiAuth("sub2-account", {
          accessToken: "browser-recovered-access-token",
          clearRefreshCredentials: true,
          expectedOrigin: "https://auth.example.invalid",
          expectedUserId: "user-1",
        }),
      ).resolves.toEqual({ status: "persisted" })

      const account = await accountStorage.getAccountById("sub2-account")
      expect(account?.account_info.access_token).toBe(
        "browser-recovered-access-token",
      )
      expect(account).not.toHaveProperty("sub2apiAuth")
    })

    it("returns typed non-success outcomes for deletion, identity drift, and write failure", async () => {
      await expect(
        accountStorage.updateSub2ApiAuth("missing", authUpdate, {
          userTimestampMode: AccountUpdateUserTimestampMode.Preserve,
        }),
      ).resolves.toEqual({ status: "account_missing" })

      seedStorage([
        createAccount({
          id: "sub2-account",
          site_type: SITE_TYPES.SUB2API,
          site_url: "https://other.example.invalid",
          account_info: { id: "user-1" } as SiteAccount["account_info"],
        }),
      ])
      await expect(
        accountStorage.updateSub2ApiAuth("sub2-account", authUpdate, {
          userTimestampMode: AccountUpdateUserTimestampMode.Preserve,
        }),
      ).resolves.toEqual({ status: "identity_mismatch" })

      seedStorage([
        createAccount({
          id: "sub2-account",
          site_type: SITE_TYPES.SUB2API,
          site_url: "https://auth.example.invalid",
          account_info: { id: "other-user" } as SiteAccount["account_info"],
        }),
      ])
      await expect(
        accountStorage.updateSub2ApiAuth("sub2-account", authUpdate, {
          userTimestampMode: AccountUpdateUserTimestampMode.Preserve,
        }),
      ).resolves.toEqual({ status: "identity_mismatch" })

      seedStorage([
        createAccount({
          id: "sub2-account",
          site_type: SITE_TYPES.SUB2API,
          site_url: "https://auth.example.invalid",
          account_info: { id: "user-1" } as SiteAccount["account_info"],
        }),
      ])
      storageHooks.beforeSet = async () => {
        throw new Error("storage unavailable")
      }
      await expect(
        accountStorage.updateSub2ApiAuth("sub2-account", authUpdate, {
          userTimestampMode: AccountUpdateUserTimestampMode.Preserve,
        }),
      ).resolves.toEqual({ status: "write_failed" })
    })

    it("requires a non-empty expected identity before writing credentials", async () => {
      seedStorage([
        createAccount({
          id: "sub2-account",
          site_type: SITE_TYPES.SUB2API,
          site_url: "https://auth.example.invalid",
          account_info: { id: "" } as SiteAccount["account_info"],
        }),
      ])

      await expect(
        accountStorage.updateSub2ApiAuth(
          "sub2-account",
          { ...authUpdate, expectedUserId: "   " },
          { userTimestampMode: AccountUpdateUserTimestampMode.Preserve },
        ),
      ).resolves.toEqual({ status: "identity_mismatch" })
    })

    it("rejects a credential update whose returned identity differs from the expected account", async () => {
      seedStorage([
        createAccount({
          id: "sub2-account",
          site_type: SITE_TYPES.SUB2API,
          site_url: "https://auth.example.invalid",
          account_info: { id: "user-1" } as SiteAccount["account_info"],
        }),
      ])

      await expect(
        accountStorage.updateSub2ApiAuth(
          "sub2-account",
          { ...authUpdate, userId: "user-2" },
          { userTimestampMode: AccountUpdateUserTimestampMode.Preserve },
        ),
      ).resolves.toEqual({ status: "identity_mismatch" })

      await expect(
        accountStorage.getAccountById("sub2-account"),
      ).resolves.toMatchObject({
        account_info: {
          id: "user-1",
        },
      })
    })

    it("does not recreate credentials when deletion wins the storage lock race", async () => {
      seedStorage([
        createAccount({
          id: "sub2-account",
          site_type: SITE_TYPES.SUB2API,
          site_url: "https://auth.example.invalid",
          account_info: { id: "user-1" } as SiteAccount["account_info"],
        }),
      ])

      const deletion = accountStorage.deleteAccount("sub2-account")
      const persistence = accountStorage.updateSub2ApiAuth(
        "sub2-account",
        authUpdate,
        { userTimestampMode: AccountUpdateUserTimestampMode.Preserve },
      )

      await expect(deletion).resolves.toBe(true)
      await expect(persistence).resolves.toEqual({ status: "account_missing" })
      await expect(
        accountStorage.getAccountById("sub2-account"),
      ).resolves.toBeNull()
    })

    it("preserves stored refresh metadata when a verified resync supplies only an access token", async () => {
      seedStorage([
        createAccount({
          id: "sub2-account",
          site_type: SITE_TYPES.SUB2API,
          site_url: "https://auth.example.invalid",
          account_info: { id: "user-1" } as SiteAccount["account_info"],
          sub2apiAuth: {
            refreshToken: "stored-refresh-token",
            tokenExpiresAt: 1_700_000_000_000,
          },
        }),
      ])

      await accountStorage.updateSub2ApiAuth(
        "sub2-account",
        {
          accessToken: "resynced-access-token",
          expectedOrigin: "https://auth.example.invalid",
          expectedUserId: "user-1",
        },
        { userTimestampMode: AccountUpdateUserTimestampMode.Preserve },
      )

      await expect(
        accountStorage.getAccountById("sub2-account"),
      ).resolves.toMatchObject({
        sub2apiAuth: {
          refreshToken: "stored-refresh-token",
          tokenExpiresAt: 1_700_000_000_000,
        },
      })
    })

    it("preserves the latest valid expiry when resync supplies a new refresh token without one", async () => {
      seedStorage([
        createAccount({
          id: "sub2-account",
          site_type: SITE_TYPES.SUB2API,
          site_url: "https://auth.example.invalid",
          account_info: { id: "user-1" } as SiteAccount["account_info"],
          sub2apiAuth: {
            refreshToken: "stored-refresh-token",
            tokenExpiresAt: 1_700_000_000_000,
          },
        }),
      ])

      await accountStorage.updateSub2ApiAuth(
        "sub2-account",
        {
          accessToken: "resynced-access-token",
          refreshToken: "resynced-refresh-token",
          expectedOrigin: "https://auth.example.invalid",
          expectedUserId: "user-1",
          userId: " user-1 ",
        },
        { userTimestampMode: AccountUpdateUserTimestampMode.Preserve },
      )

      await expect(
        accountStorage.getAccountById("sub2-account"),
      ).resolves.toMatchObject({
        account_info: {
          id: "user-1",
          access_token: "resynced-access-token",
        },
        sub2apiAuth: {
          refreshToken: "resynced-refresh-token",
          tokenExpiresAt: 1_700_000_000_000,
        },
      })
    })
  })

  it("migrates legacy string tags on reads (account.tags -> tagIds + global tag store)", async () => {
    const account = createAccount({
      id: "with-legacy-tags",
      tags: [" Work "] as any,
    })

    seedStorage([account])

    const accounts = await accountStorage.getAllAccounts()
    expect(accounts).toHaveLength(1)
    expect(atIndex(accounts, 0).tagIds).toHaveLength(1)
    expect((accounts[0] as any).tags).toBeUndefined()

    const persistedConfig = storageData.get(
      ACCOUNT_STORAGE_KEYS.ACCOUNTS,
    ) as AccountStorageConfig
    expect(atIndex(persistedConfig.accounts, 0).tagIds).toHaveLength(1)
    expect((persistedConfig.accounts[0] as any).tags).toBeUndefined()

    const persistedTagStore = storageData.get("global_tag_store") as any
    expect(
      Object.values(persistedTagStore.tagsById).map((t: any) => t.name),
    ).toEqual(["Work"])
  })

  it("preserves concurrent account writes while persisting read migrations", async () => {
    const legacyAccount = createAccount({
      id: "legacy",
      configVersion: 5,
    })
    const concurrentAccount = createAccount({
      id: "concurrent",
      site_name: "Concurrent Site",
    })
    let injectedConcurrentWrite = false
    let accountStorageReadCount = 0

    seedStorage([legacyAccount])
    storageHooks.afterGet = async (key) => {
      if (key !== ACCOUNT_STORAGE_KEYS.ACCOUNTS) return

      accountStorageReadCount += 1
      if (!injectedConcurrentWrite && accountStorageReadCount === 2) {
        injectedConcurrentWrite = true
        await accountStorage.addAccount(concurrentAccount)
      }
    }

    try {
      await accountStorage.getAllAccounts()

      const persistedConfig = storageData.get(
        ACCOUNT_STORAGE_KEYS.ACCOUNTS,
      ) as AccountStorageConfig
      expect(persistedConfig.accounts).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: "legacy" }),
          expect.objectContaining({ site_name: concurrentAccount.site_name }),
        ]),
      )
      expect(
        persistedConfig.accounts.find((account) => account.id === "legacy")
          ?.configVersion,
      ).toBe(9)
    } finally {
      storageHooks.afterGet = async () => {}
    }
  })

  it.each(["config", "tags"])(
    "keeps readable accounts visible when %s migration cannot be persisted",
    async (kind) => {
      const account = createAccount({
        id: "readable-legacy",
        ...(kind === "config" ? { configVersion: 5 } : { tags: ["Work"] }),
      })
      seedStorage([account])
      const original = structuredClone(
        storageData.get(ACCOUNT_STORAGE_KEYS.ACCOUNTS),
      )
      storageHooks.beforeSet = async () => {
        throw new Error("write unavailable")
      }
      try {
        const accounts = await accountStorage.getAllAccounts()
        expect(accounts).toEqual([
          expect.objectContaining({ id: account.id, configVersion: 9 }),
        ])
        expect(storageData.get(ACCOUNT_STORAGE_KEYS.ACCOUNTS)).toEqual(original)
        expect(await accountStorage.getEnabledAccounts()).toHaveLength(1)
      } finally {
        storageHooks.beforeSet = async () => {}
      }
      // A later successful read retries the migration without discarding accounts.
      const recoveredAccounts = await accountStorage.getAllAccounts()
      expect(recoveredAccounts).toHaveLength(1)
      const persistedConfig = storageData.get(
        ACCOUNT_STORAGE_KEYS.ACCOUNTS,
      ) as AccountStorageConfig
      const persistedAccount = atIndex(persistedConfig.accounts, 0)
      expect(persistedAccount.configVersion).toBe(9)
      if (kind === "tags") {
        const tags = await tagStorage.listTags()
        expect(tags.map(({ name }) => name)).toEqual(["Work"])
        const workTag = atIndex(tags, 0)
        expect(atIndex(recoveredAccounts, 0).tagIds).toEqual([workTag.id])
        expect(persistedAccount.tagIds).toEqual([workTag.id])
      }
    },
  )

  it("canonicalizes legacy accounts before unrelated storage mutations", async () => {
    const legacyAccount = createAccount({
      id: "legacy-account",
      configVersion: 6,
      checkIn: {
        enableDetection: true,
        autoCheckInEnabled: false,
        siteStatus: { isCheckedInToday: false },
      } as any,
    })
    seedStorage([legacyAccount])

    await accountStorage.setPinnedList([legacyAccount.id])

    const persistedConfig = storageData.get(
      ACCOUNT_STORAGE_KEYS.ACCOUNTS,
    ) as AccountStorageConfig
    const persistedAccount = persistedConfig.accounts[0] as any
    expect(persistedAccount.configVersion).toBe(9)
    expect(persistedAccount.checkIn).toMatchObject({
      automaticExecutionEnabled: false,
      selection: { mode: "automatic" as const },
    })
    expect(persistedAccount.checkIn).not.toHaveProperty("enableDetection")
    expect(persistedAccount.checkIn).not.toHaveProperty("autoCheckInEnabled")
    expect(persistedAccount.checkIn).not.toHaveProperty("siteStatus")
  })

  it("convertToDisplayData should normalize currency values", () => {
    const empty = createAccount({ exchange_rate: 6.5 })
    setReportedUsd(empty, "0")
    expect(accountStorage.convertToDisplayData(empty)).toMatchObject({
      exchangeRate: 6.5,
      balanceSnapshot: empty.account_info.balance,
    })
    const account = createAccount({
      created_at: 1_700_000_000_000,
      exchange_rate: 7,
      account_info: {
        id: "1",
        access_token: "token",
        username: "tester",
        quota: 1_500_000,
        today_prompt_tokens: 600,
        today_completion_tokens: 400,
        today_quota_consumption: 500_000,
        today_requests_count: 8,
        today_income: 250_000,
      },
    })
    setReportedUsd(account, "3", { consumption: "1", income: "0.5" })
    Object.assign(account, {
      can_check_in: true,
      supports_check_in: true,
    })

    const display = accountStorage.convertToDisplayData(account)

    expect(display.balanceSnapshot?.positions[0]?.amount).toMatchObject({
      status: "known",
      value: "3",
    })
    expect(display.exchangeRate).toBe(7)
    expect(display.todayConsumption.USD).toBeCloseTo(1)
    expect(display.todayIncome.USD).toBeCloseTo(0.5)
    expect(display.todayTokens.upload).toBe(600)
    expect(display.todayTokens.download).toBe(400)
    expect(display.created_at).toBe(1_700_000_000_000)
    expect(display).not.toHaveProperty("can_check_in")
    expect(display).not.toHaveProperty("supports_check_in")
  })

  it("preserves AIMLAPI supplemental credentials through presentation and background refresh", async () => {
    const account = createAccount({
      id: "aimlapi-refresh",
      site_type: SITE_TYPES.AIMLAPI,
      site_url: "https://aimlapi.com",
      aimlApiAuth: { apiKey: "regular" },
    })
    seedStorage([account])
    expect(accountStorage.convertToDisplayData(account)).toMatchObject({
      aimlApiKey: "regular",
    })
    await accountStorage.refreshAccount(account.id, true)
    expect(mockRefreshAccountData).toHaveBeenCalledWith(
      expect.objectContaining({ aimlApiKey: "regular" }),
    )
  })

  it("excludes native credits from monetary totals while preserving their units", () => {
    const account = createAccount({ excludeFromTotalBalance: false })
    account.account_info.nativeBalance = {
      unit: "credits",
      total: 36000,
      permanent: 34000,
      daily: 2000,
    }
    delete account.account_info.balance
    const display = accountStorage.convertToDisplayData(account)
    expect(display.balanceSnapshot?.positions[0]?.amount).toMatchObject({
      status: "stale",
      value: "36000",
    })
    expect(display.balanceSnapshot?.positions[0]?.asset).toMatchObject({
      kind: "quota",
      label: "credits",
    })
    expect(display.excludeFromTotalBalance).toBe(false)
    expect(display.balanceSnapshot?.positions[0]?.amount.source.kind).toBe(
      "legacy",
    )
    expect(account.excludeFromTotalBalance).toBe(false)
    const cash = createAccount({ id: "cash", site_type: SITE_TYPES.NEW_API })
    const scope = accountBalanceScope({
      baseUrl: cash.site_url,
      accountId: cash.id,
    })
    cash.account_info.balance = accountBalanceSnapshot(
      scope,
      [
        balancePosition({
          id: "wallet",
          scope,
          asset: { kind: "currency", code: "USD" },
          value: "5",
          observedAt: Date.now(),
          source: {
            adapter: "new-api",
            operation: "wallet",
            contractVersion: "1",
            kind: "reported",
          },
        }),
      ],
      Date.now(),
      "complete",
    )
    expect(
      getDisplayBalancePortfolio([
        display,
        accountStorage.convertToDisplayData(cash),
      ]).amounts,
    ).toEqual([{ asset: { kind: "currency", code: "USD" }, value: "5" }])
  })

  it("projects missing availability through generic and AIHubMix legacy policies", () => {
    const generic = createAccount({ site_type: SITE_TYPES.NEW_API })
    const aihubmix = createAccount({ site_type: SITE_TYPES.AIHUBMIX })
    delete generic.account_info.todayStatsAvailability
    delete aihubmix.account_info.todayStatsAvailability

    const destructuredSource0 = accountStorage.convertToDisplayData([
      generic,
      aihubmix,
    ])
    const [genericDisplay, aihubmixDisplay] = [
      atIndex(destructuredSource0, 0),
      atIndex(destructuredSource0, 1),
    ]

    expect(genericDisplay.todayStatsAvailability).toEqual({
      consumption: {
        status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
        reason: ACCOUNT_TODAY_METRIC_REASONS.LegacyUnclassified,
      },
      requests: {
        status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
        reason: ACCOUNT_TODAY_METRIC_REASONS.LegacyUnclassified,
      },
      tokens: {
        status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
        reason: ACCOUNT_TODAY_METRIC_REASONS.LegacyUnclassified,
      },
      income: {
        status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
        reason: ACCOUNT_TODAY_METRIC_REASONS.LegacyUnclassified,
      },
    })
    expect(aihubmixDisplay.todayStatsAvailability).toEqual({
      consumption: {
        status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
        reason: ACCOUNT_TODAY_METRIC_REASONS.WrongPeriod,
      },
      requests: {
        status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
        reason: ACCOUNT_TODAY_METRIC_REASONS.WrongPeriod,
      },
      tokens: {
        status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
        reason: ACCOUNT_TODAY_METRIC_REASONS.Unsupported,
      },
      income: {
        status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
        reason: ACCOUNT_TODAY_METRIC_REASONS.Unsupported,
      },
    })
  })

  it("convertToDisplayData should expose account usage extensions to presentation data", () => {
    const usage = {
      scope: "current_period" as const,
      totalRequests: 42,
      totalTokens: 12_345,
      totalCost: 6.5,
      lastRequestTime: "2026-07-01T12:00:00.000Z",
    }
    const subscription = {
      name: "Codex Pro",
      remainingAmount: 13.5,
      remainingCount: 8,
      isActive: true,
    }
    const recentUsageRecords = [
      {
        requestTime: "2026-07-01T12:00:00.000Z",
        model: "codex",
        totalTokens: 123,
        status: "success",
      },
    ]
    const account = createAccount({
      account_info: {
        id: "1",
        access_token: "token",
        username: "tester",
        quota: 1_500_000,
        today_prompt_tokens: 600,
        today_completion_tokens: 400,
        today_quota_consumption: 500_000,
        today_requests_count: 8,
        today_income: 250_000,
        usage,
        subscription,
        recentUsageRecords,
      },
    })

    const display = accountStorage.convertToDisplayData(account)

    expect(display.usage).toEqual(usage)
    expect(display.subscription).toEqual(subscription)
    expect(display.recentUsageRecords).toEqual(recentUsageRecords)
  })

  it("convertToDisplayData retains the old SharedChat display denomination as stale without inferring a current balance", () => {
    const account = createAccount({
      site_type: SITE_TYPES.SHAREDCHAT,
      exchange_rate: 7,
      account_info: {
        id: "1",
        access_token: "token",
        username: "tester",
        quota: 88 * QUOTA_PER_USD,
        today_prompt_tokens: 0,
        today_completion_tokens: 12_345,
        today_quota_consumption: 1.23 * QUOTA_PER_USD,
        today_requests_count: 10,
        today_income: 0,
        usage: {
          scope: ACCOUNT_USAGE_SCOPES.RollingWindow,
          totalRequests: 10,
          totalTokens: 12_345,
          totalCost: 1.23,
        },
        subscription: {
          billingType: "amount",
          remainingAmount: 88,
        },
      },
    })

    const display = accountStorage.convertToDisplayData(account)

    expect(display.balanceSnapshot?.positions[0]?.amount).toMatchObject({
      status: "stale",
      value: "88",
      source: { kind: "legacy" },
    })
    expect(display.balanceSnapshot?.positions[0]?.asset).toMatchObject({
      kind: "currency",
      code: "USD",
    })
    expect(display.exchangeRate).toBe(7)
    expect(display.todayConsumption).toEqual({ USD: 1.23, CNY: 8.61 })
    expect(display.referenceConsumption?.amount.USD).toBe(1.23)
    expect(display.consumptionProjection?.groups).toEqual([])
    expect(display.todayStatsAvailability.consumption.status).toBe(
      "unavailable",
    )
    expect(display.usage?.totalCost).toBe(1.23)
    expect(display.subscription?.remainingAmount).toBe(88)
  })

  it("keeps a missing release income empty through the real storage read model while preserving saved consumption", async () => {
    const account = createAccount({
      configVersion: 9,
      site_type: SITE_TYPES.NEW_API,
    })
    account.account_info.today_quota_consumption = 1_625_000
    Reflect.deleteProperty(account.account_info, "today_income")
    seedStorage([account])
    const snapshot = await accountStorage.getAccountManagementSnapshot()
    expect(snapshot.displayAccounts).toHaveLength(1)
    expect(snapshot.displayAccounts[0]?.referenceConsumption?.amount.USD).toBe(
      3.25,
    )
    expect(snapshot.displayAccounts[0]?.referenceIncome).toBeUndefined()
    expect(
      snapshot.displayAccounts[0]?.incomeProjection?.references,
    ).toBeUndefined()
  })

  it("does not manufacture cashflow zero references when a release stored no financial fields", async () => {
    const account = createAccount({
      configVersion: 9,
      site_type: SITE_TYPES.NEW_API,
    })
    for (const field of ["quota", "today_quota_consumption", "today_income"])
      Reflect.deleteProperty(account.account_info, field)
    seedStorage([account])
    const snapshot = await accountStorage.getAccountManagementSnapshot()
    expect(snapshot.displayAccounts).toHaveLength(1)
    const [displayed] = snapshot.displayAccounts
    expect(displayed?.id).toBe(account.id)
    expect(displayed!.referenceConsumption).toBeUndefined()
    expect(displayed!.referenceIncome).toBeUndefined()
  })

  it("convertToDisplayData should preserve cookie auth session cookies", () => {
    const account = createAccount({
      authType: AuthTypeEnum.Cookie,
      account_info: {
        id: "201",
        access_token: "",
        username: "cookie-user",
        quota: 1_000_000,
        today_prompt_tokens: 0,
        today_completion_tokens: 0,
        today_quota_consumption: 0,
        today_requests_count: 0,
        today_income: 0,
      },
      cookieAuth: {
        sessionCookie: "session=user-a",
      },
    })

    const display = accountStorage.convertToDisplayData(account)

    expect(display.cookieAuthSessionCookie).toBe("session=user-a")
  })

  it("convertToDisplayData should handle arrays", () => {
    const accounts = [
      createAccount({ id: "account-1" }),
      createAccount({ id: "account-2" }),
    ]

    const displayData = accountStorage.convertToDisplayData(accounts)

    expect(Array.isArray(displayData)).toBe(true)
    expect(displayData as any[]).toHaveLength(2)
    expect((displayData as any[])[0].id).toBe("account-1")
    expect((displayData as any[])[1].id).toBe("account-2")
  })

  it("convertToDisplayData should disambiguate duplicate names only for list conversions", () => {
    const duplicateNamed = createAccount({
      id: "duplicate-a",
      site_name: "My Site",
      account_info: {
        id: "1",
        access_token: "token-a",
        username: "alice",
        quota: 100,
        today_prompt_tokens: 0,
        today_completion_tokens: 0,
        today_quota_consumption: 0,
        today_requests_count: 0,
        today_income: 0,
      },
    })
    const duplicateWithoutUsername = createAccount({
      id: "duplicate-b",
      site_name: "ｍｙ　 site",
      account_info: {
        id: "2",
        access_token: "token-b",
        username: "   ",
        quota: 100,
        today_prompt_tokens: 0,
        today_completion_tokens: 0,
        today_quota_consumption: 0,
        today_requests_count: 0,
        today_income: 0,
      },
    })
    const uniqueNamed = createAccount({
      id: "unique-c",
      site_name: "Unique Site",
      account_info: {
        id: "3",
        access_token: "token-c",
        username: "carol",
        quota: 100,
        today_prompt_tokens: 0,
        today_completion_tokens: 0,
        today_quota_consumption: 0,
        today_requests_count: 0,
        today_income: 0,
      },
    })

    const displayData = accountStorage.convertToDisplayData([
      duplicateNamed,
      duplicateWithoutUsername,
      uniqueNamed,
    ]) as any[]

    expect(displayData.map((account) => account.name)).toEqual([
      "My Site · alice",
      "ｍｙ　 site",
      "Unique Site",
    ])
  })

  it("convertToDisplayData should honor a broader duplicate-name context", () => {
    const visibleAccount = createAccount({
      id: "visible-a",
      site_name: "Shared Site",
      account_info: {
        id: "1",
        access_token: "token-a",
        username: "alice",
        quota: 100,
        today_prompt_tokens: 0,
        today_completion_tokens: 0,
        today_quota_consumption: 0,
        today_requests_count: 0,
        today_income: 0,
      },
    })
    const hiddenDuplicate = createAccount({
      id: "hidden-b",
      site_name: " shared   site ",
      disabled: true,
      account_info: {
        id: "2",
        access_token: "token-b",
        username: "bob",
        quota: 100,
        today_prompt_tokens: 0,
        today_completion_tokens: 0,
        today_quota_consumption: 0,
        today_requests_count: 0,
        today_income: 0,
      },
    })

    const displayData = accountStorage.convertToDisplayData(
      [visibleAccount],
      [visibleAccount, hiddenDuplicate],
    ) as any[]

    expect(displayData.map((account) => account.name)).toEqual([
      "Shared Site · alice",
    ])
  })

  it("convertToDisplayData single-account overload should preserve the base name", () => {
    const account = createAccount({
      site_name: "My Site",
      account_info: {
        id: "1",
        access_token: "token",
        username: "alice",
        quota: 100,
        today_prompt_tokens: 0,
        today_completion_tokens: 0,
        today_quota_consumption: 0,
        today_requests_count: 0,
        today_income: 0,
      },
    })

    const display = accountStorage.convertToDisplayData(account)

    expect(display.name).toBe("My Site")
  })

  it("pinAccount should move ids to the front without duplicates", async () => {
    const accounts = [
      createAccount({ id: "a-1" }),
      createAccount({ id: "a-2" }),
      createAccount({ id: "a-3" }),
    ]
    seedStorage(accounts, ["a-2"])

    await accountStorage.pinAccount("a-3")
    expect(await accountStorage.getPinnedList()).toEqual(["a-3", "a-2"])

    await accountStorage.pinAccount("a-3")
    expect(await accountStorage.getPinnedList()).toEqual(["a-3", "a-2"])

    await accountStorage.pinAccount("a-1")
    expect(await accountStorage.getPinnedList()).toEqual(["a-1", "a-3", "a-2"])
  })

  it("pinAccount preserves every id across concurrent mutations", async () => {
    const accounts = Array.from({ length: 8 }, (_, index) =>
      createAccount({ id: `pin-${index + 1}` }),
    )
    seedStorage(accounts)

    await Promise.all(
      accounts.map((account) => accountStorage.pinAccount(account.id)),
    )

    const pinnedIds = await accountStorage.getPinnedList()

    expect(pinnedIds).toHaveLength(accounts.length)
    expect(new Set(pinnedIds)).toEqual(
      new Set(accounts.map((account) => account.id)),
    )
  })

  it("setPinnedList should drop invalid ids and keep order", async () => {
    const accounts = [
      createAccount({ id: "valid-1" }),
      createAccount({ id: "valid-2" }),
    ]
    seedStorage(accounts)

    await accountStorage.setPinnedList([
      "valid-1",
      "missing",
      "valid-2",
      "valid-2",
    ])

    expect(await accountStorage.getPinnedList()).toEqual(["valid-1", "valid-2"])
  })

  it("setPinnedList should fail closed when reading storage fails", async () => {
    const accounts = [createAccount({ id: "valid-1" })]
    seedStorage(accounts, ["valid-1"])

    const originalConfig = JSON.parse(
      JSON.stringify(storageData.get(ACCOUNT_STORAGE_KEYS.ACCOUNTS)),
    ) as AccountStorageConfig

    storageHooks.beforeGet = async (key) => {
      if (key === ACCOUNT_STORAGE_KEYS.ACCOUNTS) {
        throw new Error("storage get failed")
      }
    }

    const success = await accountStorage.setPinnedList(["missing"])

    expect(success).toBe(false)
    expect(storageData.get(ACCOUNT_STORAGE_KEYS.ACCOUNTS)).toEqual(
      originalConfig,
    )
  })

  it("getPinnedList should keep a safe default when reading storage fails", async () => {
    storageHooks.beforeGet = async (key) => {
      if (key === ACCOUNT_STORAGE_KEYS.ACCOUNTS) {
        throw new Error("storage get failed")
      }
    }

    expect(await accountStorage.getPinnedList()).toEqual([])
  })

  it("getOrderedList should keep a safe default when reading storage fails", async () => {
    storageHooks.beforeGet = async (key) => {
      if (key === ACCOUNT_STORAGE_KEYS.ACCOUNTS) {
        throw new Error("storage get failed")
      }
    }

    expect(await accountStorage.getOrderedList()).toEqual([])
  })

  it("setOrderedList should dedupe and drop invalid ids then persist", async () => {
    const accounts = [
      createAccount({ id: "a-1" }),
      createAccount({ id: "a-2" }),
      createAccount({ id: "a-3" }),
    ]
    seedStorage(accounts)

    await accountStorage.setOrderedList([
      "a-2",
      "missing",
      "a-1",
      "a-2", // duplicate
    ])

    expect(await accountStorage.getOrderedList()).toEqual(["a-2", "a-1"])

    // After deleting an account, ordered ids should be cleaned
    await accountStorage.deleteAccount("a-2")
    expect(await accountStorage.getOrderedList()).toEqual(["a-1"])
  })

  it.each([
    {
      label: "ordered list",
      run: () => accountStorage.setOrderedList(["a-2", "a-1"]),
    },
    {
      label: "pin",
      run: () => accountStorage.pinAccount("a-2"),
    },
    {
      label: "unpin",
      run: () => accountStorage.unpinAccount("a-1"),
    },
  ])("fails closed when an $label write fails", async ({ run }) => {
    seedStorage(
      [createAccount({ id: "a-1" }), createAccount({ id: "a-2" })],
      ["a-1"],
    )
    const originalConfig = structuredClone(
      storageData.get(ACCOUNT_STORAGE_KEYS.ACCOUNTS),
    )
    storageHooks.beforeSet = async (key) => {
      if (key === ACCOUNT_STORAGE_KEYS.ACCOUNTS) {
        throw new Error("layout write failed")
      }
    }

    await expect(run()).resolves.toBe(false)
    expect(storageData.get(ACCOUNT_STORAGE_KEYS.ACCOUNTS)).toEqual(
      originalConfig,
    )
  })

  it.each([
    {
      label: "pinned account subset",
      run: () =>
        accountStorage.setPinnedListSubset({
          entryType: "account",
          ids: ["a-2"],
        }),
      message: "设置置顶列表失败",
    },
    {
      label: "ordered bookmark subset",
      run: () =>
        accountStorage.setOrderedListSubset({
          entryType: "bookmark",
          ids: ["b-1"],
        }),
      message: "设置排序列表失败",
    },
  ])("fails closed when an $label write fails", async ({ run, message }) => {
    storageData.set(ACCOUNT_STORAGE_KEYS.ACCOUNTS, {
      accounts: [createAccount({ id: "a-1" }), createAccount({ id: "a-2" })],
      bookmarks: [createBookmark({ id: "b-1" })],
      pinnedAccountIds: ["a-1"],
      orderedAccountIds: ["a-1"],
      last_updated: Date.now(),
    } satisfies AccountStorageConfig)
    storageHooks.beforeSet = async (key) => {
      if (key === ACCOUNT_STORAGE_KEYS.ACCOUNTS) {
        throw new Error("subset write failed")
      }
    }

    await expect(run()).resolves.toBe(false)
    expect(mockLoggerError).toHaveBeenCalledWith(message, {
      entryType: expect.any(String),
      error: expect.any(Error),
    })
  })

  it("updateAccount should allow clearing tagIds array", async () => {
    const account = createAccount({
      id: "with-tags",
      tagIds: ["tag-1", "tag-2"],
    })
    seedStorage([account])

    const success = await accountStorage.updateAccount(
      "with-tags",
      {
        tagIds: [],
      },
      { userTimestampMode: AccountUpdateUserTimestampMode.Touch },
    )
    expect(success).toBe(true)

    const accounts = await accountStorage.getAllAccounts()
    const updated = accounts.find((acc) => acc.id === "with-tags")

    expect(updated?.tagIds).toEqual([])
  })

  it("addAccounts publishes one complete batch and preserves existing accounts", async () => {
    const existing = createAccount({ id: "keep", notes: "user data" })
    seedStorage([existing])
    const published: string[][] = []
    storageHooks.beforeSet = async (key, value) => {
      if (key === ACCOUNT_STORAGE_KEYS.ACCOUNTS) {
        published.push(
          value.accounts.map((account: SiteAccount) => account.site_name),
        )
      }
    }
    const source = [
      createAccount({ site_name: "Batch A" }),
      createAccount({ site_name: "Batch B" }),
    ]
    const sourceBefore = structuredClone(source)
    const ids = await accountMutations.addAccounts(source)
    expect(ids).toHaveLength(2)
    expect(new Set(ids).size).toBe(2)
    expect(ids).not.toContain(existing.id)
    expect(published).toEqual([[existing.site_name, "Batch A", "Batch B"]])
    const saved = await accountStorage.getAllAccounts()
    expect(saved.find((account) => account.id === existing.id)).toEqual(
      existing,
    )
    expect(
      ids.map((id) => saved.find((account) => account.id === id)?.site_name),
    ).toEqual(["Batch A", "Batch B"])
    expect(source).toEqual(sourceBefore)
  })

  it("addAccounts rejects the entire batch when a later account violates the guard", async () => {
    seedStorage([createAccount({ id: "keep" })])
    const before = structuredClone(
      storageData.get(ACCOUNT_STORAGE_KEYS.ACCOUNTS),
    )
    const write = vi.fn()
    storageHooks.beforeSet = write
    const seenNames: string[][] = []
    await expect(
      accountMutations.addAccounts(
        [
          createAccount({ site_name: "Duplicate" }),
          createAccount({ site_name: "Duplicate" }),
        ],
        {
          guard: (config, next) => {
            seenNames.push(config.accounts.map((account) => account.site_name))
            if (
              config.accounts.some(
                (account) => account.site_name === next.site_name,
              )
            )
              throw new AccountWriteRejectedError("duplicate")
          },
        },
      ),
    ).rejects.toBeInstanceOf(AccountWriteRejectedError)
    expect(seenNames).toEqual([["Test Site"], ["Test Site", "Duplicate"]])
    expect(write).not.toHaveBeenCalled()
    expect(storageData.get(ACCOUNT_STORAGE_KEYS.ACCOUNTS)).toEqual(before)
  })

  it.each(["read", "write"])(
    "addAccounts leaves saved data untouched on a %s failure",
    async (operation) => {
      seedStorage([createAccount({ id: "keep" })])
      const before = structuredClone(
        storageData.get(ACCOUNT_STORAGE_KEYS.ACCOUNTS),
      )
      const error = new Error(`batch ${operation} failed`)
      const fail = async (key: string) => {
        if (key === ACCOUNT_STORAGE_KEYS.ACCOUNTS) throw error
      }
      if (operation === "read") storageHooks.beforeGet = fail
      else storageHooks.beforeSet = fail
      await expect(
        accountMutations.addAccounts([
          createAccount({ site_name: "A" }),
          createAccount({ site_name: "B" }),
        ]),
      ).rejects.toBe(error)
      expect(storageData.get(ACCOUNT_STORAGE_KEYS.ACCOUNTS)).toEqual(before)
    },
  )

  it("addAccounts preserves a concurrent single-account save", async () => {
    seedStorage([createAccount({ id: "keep" })])
    const writing = createDeferred<void>()
    const release = createDeferred<void>()
    storageHooks.beforeSet = async (key) => {
      if (key === ACCOUNT_STORAGE_KEYS.ACCOUNTS) {
        writing.resolve()
        await release.promise
      }
    }
    const batch = accountMutations.addAccounts([
      createAccount({ site_name: "A" }),
      createAccount({ site_name: "B" }),
    ])
    await writing.promise
    const single = accountMutations.addAccount(
      createAccount({ site_name: "Concurrent" }),
    )
    release.resolve()
    const [ids, singleId] = await Promise.all([batch, single])
    const accounts = await accountStorage.getAllAccounts()
    expect(accounts.map((account) => account.id)).toEqual([
      "keep",
      ...ids,
      singleId,
    ])
    expect(accounts.map((account) => account.site_name)).toEqual([
      "Test Site",
      "A",
      "B",
      "Concurrent",
    ])
  })

  it("addAccounts treats an empty batch as a no-op even when storage is unavailable", async () => {
    storageHooks.beforeGet = async () => {
      throw new Error("unavailable")
    }
    const write = vi.fn()
    storageHooks.beforeSet = write
    await expect(accountMutations.addAccounts([])).resolves.toEqual([])
    expect(write).not.toHaveBeenCalled()
  })

  it("addAccount runs the write guard inside the transaction and aborts on rejection", async () => {
    seedStorage([])
    const seenAccountIds: string[][] = []

    await expect(
      accountStorage.addAccount(createAccount({ site_name: "Guarded" }), {
        guard: (config, nextAccount) => {
          seenAccountIds.push(config.accounts.map((account) => account.id))
          if (nextAccount.site_name === "Guarded") {
            throw new AccountWriteRejectedError("rejected")
          }
        },
      }),
    ).rejects.toBeInstanceOf(AccountWriteRejectedError)

    // The guard saw the pre-write snapshot, and nothing was persisted.
    expect(seenAccountIds).toEqual([[]])
    expect(
      (storageData.get(ACCOUNT_STORAGE_KEYS.ACCOUNTS) as AccountStorageConfig)
        .accounts,
    ).toEqual([])
  })

  it("mutateAccount evaluates the guard against the pending update", async () => {
    seedStorage([createAccount({ id: "guarded", site_name: "Before" })])
    const observed: Array<{ id: string; siteName: string }> = []

    const updated = await accountMutations.updateAccountWithCheckInDraft(
      "guarded",
      { site_name: "After" },
      createCanonicalCheckIn(),
      {
        userTimestampMode: AccountUpdateUserTimestampMode.Touch,
        // The guard receives the update as it would be written, so a rule is
        // evaluated against the new value rather than the stored one.
        guard: (config, nextAccount) => {
          observed.push({ id: nextAccount.id, siteName: nextAccount.site_name })
          expect(
            config.accounts.find((account) => account.id === "guarded")
              ?.site_name,
          ).toBe("Before")
        },
      },
    )

    expect(updated).toBe(true)
    expect(observed).toEqual([{ id: "guarded", siteName: "After" }])
  })

  it("mutateAccount leaves the account untouched when its guard rejects", async () => {
    seedStorage([createAccount({ id: "guarded", site_name: "Before" })])

    await expect(
      accountMutations.updateAccountWithCheckInDraft(
        "guarded",
        { site_name: "After" },
        createCanonicalCheckIn(),
        {
          userTimestampMode: AccountUpdateUserTimestampMode.Touch,
          guard: () => {
            throw new AccountWriteRejectedError("rejected")
          },
        },
      ),
    ).rejects.toBeInstanceOf(AccountWriteRejectedError)

    // The rejection is decided, so it must not be swallowed into a save failure
    // that the caller would report as an unrelated storage error.
    const persisted = storageData.get(
      ACCOUNT_STORAGE_KEYS.ACCOUNTS,
    ) as AccountStorageConfig
    expect(atIndex(persisted.accounts, 0).site_name).toBe("Before")
  })

  it("addAccount preserves its rejection when the storage write fails", async () => {
    const error = new Error("add write failed")
    seedStorage([])
    storageHooks.beforeSet = async (key) => {
      if (key === ACCOUNT_STORAGE_KEYS.ACCOUNTS) throw error
    }

    await expect(accountStorage.addAccount(createAccount())).rejects.toBe(error)
    expect(
      (storageData.get(ACCOUNT_STORAGE_KEYS.ACCOUNTS) as AccountStorageConfig)
        .accounts,
    ).toEqual([])
  })

  it("updateAccount fails closed when the storage write fails", async () => {
    const account = createAccount({ id: "update-write-failure", notes: "old" })
    seedStorage([account])
    storageHooks.beforeSet = async (key) => {
      if (key === ACCOUNT_STORAGE_KEYS.ACCOUNTS) {
        throw new Error("update write failed")
      }
    }

    await expect(
      accountStorage.updateAccount(
        account.id,
        { notes: "new" },
        { userTimestampMode: AccountUpdateUserTimestampMode.Touch },
      ),
    ).resolves.toBe(false)
    expect(
      (storageData.get(ACCOUNT_STORAGE_KEYS.ACCOUNTS) as AccountStorageConfig)
        .accounts[0]?.notes,
    ).toBe("old")
  })

  it("updateAccount advances user timestamp while refreshAccount preserves it", async () => {
    vi.useFakeTimers()
    try {
      const initialNow = new Date(2026, 0, 2, 10, 0, 0)
      const manualNow = new Date(2026, 0, 2, 11, 0, 0)
      const refreshNow = new Date(2026, 0, 2, 12, 0, 0)
      vi.setSystemTime(initialNow)

      const account = {
        ...createAccount({
          id: "timestamp-split",
          site_type: "one-api",
          site_url: "https://timestamp.example.com",
          updated_at: initialNow.getTime(),
        }),
        user_updated_at: initialNow.getTime(),
      } as SiteAccount & { user_updated_at: number }
      seedStorage([account])

      vi.setSystemTime(manualNow)
      const manualSuccess = await accountStorage.updateAccount(
        "timestamp-split",
        {
          notes: "manual edit",
        },
        { userTimestampMode: AccountUpdateUserTimestampMode.Touch },
      )

      expect(manualSuccess).toBe(true)
      const manuallyUpdated = (await accountStorage.getAccountById(
        "timestamp-split",
      )) as (SiteAccount & { user_updated_at: number }) | null
      expect(manuallyUpdated?.updated_at).toBe(manualNow.getTime())
      expect(manuallyUpdated?.user_updated_at).toBe(manualNow.getTime())

      mockRefreshAccountData.mockResolvedValueOnce({
        success: true,
        data: {
          quota: 42,
          today_prompt_tokens: 0,
          today_completion_tokens: 0,
          today_quota_consumption: 0,
          today_requests_count: 0,
          today_income: 0,
          checkIn: createCanonicalCheckIn(),
        },
        healthStatus: {
          status: SiteHealthStatus.Healthy,
          message: "",
        },
      })

      vi.setSystemTime(refreshNow)
      await accountStorage.refreshAccount("timestamp-split", true)

      const refreshed = (await accountStorage.getAccountById(
        "timestamp-split",
      )) as (SiteAccount & { user_updated_at: number }) | null
      expect(refreshed?.updated_at).toBe(refreshNow.getTime())
      expect(refreshed?.user_updated_at).toBe(manualNow.getTime())
    } finally {
      vi.useRealTimers()
    }
  })

  it("updateAccount should not lose parallel updates to different accounts", async () => {
    /**
     * Concurrency stress test:
     * - If accountStorage performs a naive read-modify-write without a lock/queue,
     *   concurrent updates will overwrite each other (last write wins).
     * - The production implementation uses an exclusive lock/queue around mutations,
     *   so all updates should be preserved even when callers fire them in parallel.
     */
    const parallelUpdates = 10

    const accounts = Array.from({ length: parallelUpdates }, (_, index) =>
      createAccount({ id: `a-${index + 1}` }),
    )
    seedStorage(accounts)

    const expectedNotesById = new Map(
      accounts.map((account, index) => [account.id, `note-${index + 1}`]),
    )

    await Promise.all(
      accounts.map((account) =>
        accountStorage.updateAccount(
          account.id,
          {
            notes: expectedNotesById.get(account.id),
          },
          { userTimestampMode: AccountUpdateUserTimestampMode.Touch },
        ),
      ),
    )

    const saved = storageData.get(ACCOUNT_STORAGE_KEYS.ACCOUNTS)
    expect(saved?.accounts).toHaveLength(parallelUpdates)
    for (const account of saved?.accounts ?? []) {
      if (!expectedNotesById.has(account.id)) continue
      expect(account.notes).toBe(expectedNotesById.get(account.id))
    }
  })

  it("markAccountAsSiteCheckedIn should persist today's check-in state", async () => {
    vi.useFakeTimers()
    const fixedNow = new Date(2026, 0, 2, 10, 0, 0)
    vi.setSystemTime(fixedNow)

    const account = createAccount({
      id: "check-1",
      site_type: SITE_TYPES.NEW_API,
      checkIn: {
        automaticExecutionEnabled: true,
        methodKnowledge: {
          methods: {
            "new-api:daily-checkin": {
              detection: {
                outcome: "matched",
                evidence: { source: "compatibility_registration" },
              },
            },
          },
        },
        selection: {
          mode: "automatic",
          methodId: "new-api:daily-checkin",
        },
      },
    })
    seedStorage([account])

    try {
      const success = await accountStorage.markAccountAsSiteCheckedIn("check-1")

      expect(success).toBe(true)

      const updatedConfig = storageData.get(ACCOUNT_STORAGE_KEYS.ACCOUNTS)
      const updatedAccount = updatedConfig?.accounts.find(
        (acc: { id: string }) => acc.id === "check-1",
      )

      expect(
        updatedAccount?.checkIn?.methodKnowledge.methods[
          "new-api:daily-checkin"
        ]?.status,
      ).toEqual({
        outcome: "known",
        today: "checked",
        evidence: {
          source: "execution",
          observedAt: fixedNow.getTime(),
        },
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it.each(
    [false, true].flatMap((reused) =>
      [-1_000, 0, 1_000].map((probeOffset) => ({ reused, probeOffset })),
    ),
  )(
    "persists a dated provider success with a same-day unchecked probe (reused: $reused, probe offset: $probeOffset)",
    async ({ reused, probeOffset }) => {
      const { executeAccountCheckin } =
        await import("~/services/checkin/autoCheckin/execution/accountExecution")
      const methods = await import("~/services/checkin/autoCheckin/methods")
      const { sub2apiProProvider } =
        await import("~/services/checkin/autoCheckin/providers/sub2apiPro")
      const { confirmCheckInAttempt } =
        await import("~/services/checkin/autoCheckin/confirmation")
      const observedAt = new Date(2026, 0, 2, 12).getTime()
      const completedAt = observedAt - 2_000
      const storedProbeAt = observedAt + probeOffset
      const admissionAt = Math.min(storedProbeAt, observedAt)
      vi.useFakeTimers({ toFake: ["Date"] })
      vi.setSystemTime(observedAt)
      const statusProof = {
        outcome: "known" as const,
        availability: "enabled" as const,
        today: "not_checked" as const,
        evidence: { source: "probe" as const, observedAt: admissionAt },
      }
      const account = createAccount({
        id: "dated-provider-success",
        site_type: SITE_TYPES.SUB2API,
        checkIn: {
          automaticExecutionEnabled: true,
          selection: {
            mode: "automatic",
            methodId: "sub2api-pro:daily-checkin",
          },
          methodKnowledge: {
            methods: {
              "sub2api-pro:daily-checkin": {
                detection: {
                  outcome: "matched",
                  evidence: { source: "probe", observedAt: admissionAt },
                },
                status: {
                  ...statusProof,
                  evidence: { source: "probe", observedAt: storedProbeAt },
                },
              },
            },
          },
        },
      })
      seedStorage([account])
      server.use(
        http.post(`${account.site_url}/api/v1/redeem/checkin`, () =>
          HttpResponse.json({
            code: 0,
            message: "success",
            data: {
              message: "checked in",
              reward_amount: 1,
              new_balance: 10,
              checked_in_at: new Date(completedAt).toISOString(),
            },
          }),
        ),
      )
      const execution = vi
        .spyOn(methods, "executeSelectedCheckIn")
        .mockImplementation(async ({ context }) => {
          const providerResult = await sub2apiProProvider.checkIn(account, {
            ...context,
            statusProof,
          })
          const confirmed = await confirmCheckInAttempt({
            account,
            result: providerResult,
            startedAt: admissionAt,
          })
          vi.setSystemTime(Math.max(storedProbeAt, observedAt))
          return {
            kind: "executed",
            methodId: "sub2api-pro:daily-checkin",
            ...confirmed,
            retryable: false,
            completedAt:
              confirmed.confirmation.kind === "response"
                ? confirmed.confirmation.completedAt
                : undefined,
            ...(reused ? { reused: true as const } : {}),
          }
        })
      try {
        const outcome = await executeAccountCheckin(
          account,
          account.site_name,
          TEMP_WINDOW_REQUEST_SOURCES.Background,
          userCommandExecution(PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin),
        )
        expect(outcome).toMatchObject({
          ...(reused ? { reused: true } : {}),
          result: {
            status: "success",
            timestamp: observedAt,
            accountStateDurability: "persisted",
          },
        })
        const saved = await accountStorage.getAccountById(account.id)
        expect(
          saved?.checkIn.methodKnowledge.methods["sub2api-pro:daily-checkin"]
            ?.status,
        ).toMatchObject({
          today: probeOffset > 0 ? "not_checked" : "checked",
          evidence:
            probeOffset > 0
              ? { source: "probe", observedAt: storedProbeAt }
              : { source: "execution", observedAt },
        })
      } finally {
        execution.mockRestore()
        vi.useRealTimers()
      }
    },
  )

  it("keeps safe endpoint request facts on a failed execution result", async () => {
    const { executeAccountCheckin } =
      await import("~/services/checkin/autoCheckin/execution/accountExecution")
    const methods = await import("~/services/checkin/autoCheckin/methods")
    const account = createAccount({
      id: "endpoint-diagnostic-account",
      site_type: SITE_TYPES.ANYROUTER,
      checkIn: {
        automaticExecutionEnabled: true,
        selection: {
          mode: "automatic",
          methodId: AUTO_CHECKIN_METHOD_IDS.AnyrouterDailyCheckIn,
        },
        methodKnowledge: {
          methods: {
            [AUTO_CHECKIN_METHOD_IDS.AnyrouterDailyCheckIn]: {
              detection: {
                outcome: "matched",
                evidence: { source: "probe", observedAt: 1 },
              },
            },
          },
        },
      },
    })
    seedStorage([account])
    const execution = vi
      .spyOn(methods, "executeSelectedCheckIn")
      .mockResolvedValue({
        kind: "executed",
        methodId: AUTO_CHECKIN_METHOD_IDS.AnyrouterDailyCheckIn,
        result: {
          status: "failed",
          reasonCode: "endpoint_unavailable",
          requestFailure: { httpStatus: 404, stage: "claim" },
        },
        confirmation: {
          kind: "not_required",
          accountId: account.id,
          siteUrl: account.site_url,
          userId: String(account.account_info.id),
          observedAt: Date.now(),
        },
        retryable: false,
      })

    try {
      const context = userCommandExecution(
        PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
      )
      const outcome = await executeAccountCheckin(
        account,
        account.site_name,
        TEMP_WINDOW_REQUEST_SOURCES.Background,
        context,
      )

      expect(outcome.result).toMatchObject({
        status: "failed",
        reasonCode: "endpoint_unavailable",
        requestFailure: { httpStatus: 404, stage: "claim" },
      })
    } finally {
      execution.mockRestore()
    }
  })

  it.each(
    ([undefined, "checked", "not_checked"] as const).flatMap((newerToday) =>
      [false, true].flatMap((reused) =>
        [false, true].map((observedAfterMidnight) => ({
          newerToday,
          reused,
          observedAfterMidnight,
        })),
      ),
    ),
  )(
    "keeps a check-in completion on its original day across midnight (reused: $reused, newer status: $newerToday, observed after midnight: $observedAfterMidnight)",
    async ({ newerToday, reused, observedAfterMidnight }) => {
      const { executeAccountCheckin } =
        await import("~/services/checkin/autoCheckin/execution/accountExecution")
      const methods = await import("~/services/checkin/autoCheckin/methods")
      const completedAt = new Date(2026, 0, 2, 23, 59, 59).getTime()
      vi.useFakeTimers()
      vi.setSystemTime(new Date(2026, 0, 3, 0, 0, 1))
      const observedAt = observedAfterMidnight ? Date.now() : completedAt
      const account = createAccount({
        id: "reused-midnight",
        site_type: SITE_TYPES.ANYROUTER,
        checkIn: {
          automaticExecutionEnabled: true,
          selection: { mode: "automatic", methodId: "anyrouter:daily-checkin" },
          methodKnowledge: {
            methods: {
              "anyrouter:daily-checkin": {
                detection: {
                  outcome: "matched",
                  evidence: { source: "probe", observedAt: completedAt - 1 },
                },
                ...(newerToday
                  ? {
                      status: {
                        outcome: OBSERVATION_STATUSES.Known,
                        today: newerToday,
                        evidence: {
                          source: "probe" as const,
                          observedAt: Date.now(),
                        },
                      },
                    }
                  : {}),
              },
            },
          },
        },
      })
      seedStorage([account])
      const execution = vi
        .spyOn(methods, "executeSelectedCheckIn")
        .mockResolvedValue({
          kind: "executed",
          methodId: "anyrouter:daily-checkin",
          result: { status: "success" },
          confirmation: {
            kind: "response",
            accountId: account.id,
            siteUrl: account.site_url,
            userId: String(account.account_info.id),
            observedAt,
            completedAt,
          },
          retryable: false,
          completedAt,
          ...(reused ? { reused: true as const } : {}),
        })
      try {
        const outcome = await executeAccountCheckin(
          account,
          account.site_name,
          TEMP_WINDOW_REQUEST_SOURCES.Background,
          userCommandExecution(PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin),
        )
        expect(outcome).toMatchObject({
          ...(reused ? { reused: true } : {}),
          result: {
            status: "success",
            timestamp: observedAt,
            accountStateDurability: "persisted",
          },
        })
        const saved = await accountStorage.getAccountById(account.id)
        expect(
          saved?.checkIn.methodKnowledge.methods["anyrouter:daily-checkin"]
            ?.status,
        ).toMatchObject({
          today: newerToday ?? "checked",
          evidence: newerToday
            ? { source: "probe", observedAt: Date.now() }
            : { source: "execution", observedAt: completedAt },
        })
        expect(
          isSelectedCheckInStatusCurrent({
            checkIn: saved!.checkIn,
            siteType: SITE_TYPES.ANYROUTER,
          }),
        ).toBe(newerToday !== undefined)
      } finally {
        execution.mockRestore()
        vi.useRealTimers()
      }
    },
  )

  it.each([
    ["probe", "not_checked", "checked"],
    ["probe", "checked", "not_checked"],
    ["execution", "checked", "not_checked"],
  ] as const)(
    "retains stored %s %s against an equal-time %s probe",
    async (source, storedToday, probeToday) => {
      const observedAt = new Date(2026, 0, 2, 12).getTime()
      const methodId = "new-api:daily-checkin" as const
      const storedStatus = {
        outcome: "known" as const,
        today: storedToday,
        evidence: { source, observedAt },
      }
      const account = createAccount({
        id: "equal-probe",
        site_type: SITE_TYPES.NEW_API,
        checkIn: {
          automaticExecutionEnabled: true,
          selection: { mode: "automatic", methodId },
          methodKnowledge: {
            methods: {
              [methodId]: {
                detection: {
                  outcome: "matched",
                  evidence: { source: "compatibility_registration" },
                },
                status: storedStatus,
              },
            },
          },
        },
      })
      seedStorage([account])
      await accountStorage.prepareAccountForSelectedCheckIn(account.id, {
        ...account.checkIn,
        methodKnowledge: {
          methods: {
            [methodId]: {
              ...account.checkIn.methodKnowledge.methods[methodId]!,
              status: {
                outcome: "known",
                today: probeToday,
                evidence: { source: "probe", observedAt },
              },
            },
          },
        },
      })
      const saved = await accountStorage.getAccountById(account.id)
      expect(saved?.checkIn.methodKnowledge.methods[methodId]?.status).toEqual(
        storedStatus,
      )
    },
  )

  it("persists preflight status without overwriting current user intent", async () => {
    const account = createAccount({
      id: "preflight-check-in",
      site_type: SITE_TYPES.NEW_API,
      checkIn: {
        automaticExecutionEnabled: false,
        methodKnowledge: {
          methods: {
            "new-api:daily-checkin": {
              detection: {
                outcome: "matched",
                evidence: { source: "compatibility_registration" },
              },
              status: {
                outcome: "known",
                availability: "enabled",
                today: "not_checked",
                evidence: { source: "probe", observedAt: 100 },
              },
            },
          },
        },
        selection: {
          mode: "manual",
          methodId: "new-api:daily-checkin",
        },
        customCheckIn: { url: "https://check-in.example.invalid" },
      },
    })
    seedStorage([account])
    const refreshed = {
      ...account.checkIn,
      automaticExecutionEnabled: true,
      selection: { mode: "automatic" as const },
      customCheckIn: undefined,
      methodKnowledge: {
        ...account.checkIn.methodKnowledge,
        methods: {
          ...account.checkIn.methodKnowledge.methods,
          "new-api:daily-checkin": {
            ...account.checkIn.methodKnowledge.methods[
              "new-api:daily-checkin"
            ]!,
            status: {
              outcome: "known" as const,
              availability: "disabled" as const,
              today: "not_checked" as const,
              evidence: {
                source: "probe" as const,
                observedAt: 200,
              },
            },
          },
        },
      },
    }

    const prepared = await accountStorage.prepareAccountForSelectedCheckIn(
      account.id,
      refreshed,
    )
    const persisted = await accountStorage.getAccountById(account.id)

    expect(prepared?.checkIn.automaticExecutionEnabled).toBe(false)
    expect(prepared?.checkIn.selection).toEqual(account.checkIn.selection)
    expect(prepared?.checkIn.customCheckIn).toMatchObject({
      url: "https://check-in.example.invalid",
    })
    expect(
      persisted?.checkIn.methodKnowledge.methods["new-api:daily-checkin"]
        ?.status,
    ).toEqual(
      refreshed.methodKnowledge.methods["new-api:daily-checkin"]?.status,
    )
  })

  it.each([
    [100, "matched", "unsupported"],
    [300, "matched", "matched"],
    [100, "unknown", "unsupported"],
    [300, "unknown", "unknown"],
  ] as const)(
    "persists only newer unsupported evidence while retaining manual intent (latest %s, %s)",
    async (observedAt, latestOutcome, expectedOutcome) => {
      const methodId = "new-api:daily-checkin" as const
      const account = createAccount({
        id: "unsupported-execution",
        checkIn: {
          automaticExecutionEnabled: true,
          selection: { mode: "manual", methodId },
          customCheckIn: { url: "https://check-in.example.invalid" },
          methodKnowledge: {
            methods: {
              [methodId]: {
                detection:
                  latestOutcome === "unknown"
                    ? {
                        outcome: "unknown",
                        reason: "network",
                        attemptedAt: observedAt,
                      }
                    : {
                        outcome: "matched",
                        evidence: { source: "probe", observedAt },
                      },
              },
            },
          },
        },
      })
      seedStorage([account])
      await accountStorage.prepareAccountForSelectedCheckIn(account.id, {
        ...account.checkIn,
        selection: { mode: "automatic" },
        automaticExecutionEnabled: false,
        customCheckIn: undefined,
        methodKnowledge: {
          methods: {
            [methodId]: {
              detection: {
                outcome: "unsupported",
                evidence: { source: "probe", observedAt: 200 },
              },
            },
          },
        },
      })
      const persisted = await accountStorage.getAccountById(account.id)
      expect(persisted?.checkIn).toMatchObject({
        selection: account.checkIn.selection,
        automaticExecutionEnabled: true,
        customCheckIn: account.checkIn.customCheckIn,
        methodKnowledge: {
          methods: {
            [methodId]: {
              detection: {
                outcome: expectedOutcome,
              },
            },
          },
        },
      })
    },
  )

  it("prepares the current account without writing when no refreshed check-in is provided", async () => {
    const account = createAccount({ id: "prepare-current" })
    seedStorage([account])
    let accountWrites = 0
    storageHooks.beforeSet = async (key) => {
      if (key === ACCOUNT_STORAGE_KEYS.ACCOUNTS) accountWrites += 1
    }

    const prepared = await accountStorage.prepareAccountForSelectedCheckIn(
      account.id,
    )

    expect(prepared).toEqual(account)
    expect(accountWrites).toBe(0)
  })

  it("returns null when preparing a selected check-in cannot read storage", async () => {
    storageHooks.beforeGet = async (key) => {
      if (key === ACCOUNT_STORAGE_KEYS.ACCOUNTS) {
        throw new Error("prepare read failed")
      }
    }

    await expect(
      accountStorage.prepareAccountForSelectedCheckIn("missing"),
    ).resolves.toBeNull()
  })

  it("clears stale custom check-in status merged from a refresh", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-09-04T12:00:00Z"))
    const account = createAccount({
      id: "stale-refreshed-check-in",
      checkIn: {
        ...createCanonicalCheckIn(),
        customCheckIn: {
          url: "https://example.invalid/check-in",
          isCheckedInToday: true,
          lastCheckInDate: "2026-09-03",
        },
      },
    })
    seedStorage([account])

    try {
      await expect(
        accountStorage.updateAccountFromRefresh(
          account.id,
          {},
          account.checkIn,
        ),
      ).resolves.toMatchObject({ id: account.id })

      const updated = await accountStorage.getAccountById(account.id)
      expect(updated?.checkIn.customCheckIn).toMatchObject({
        url: "https://example.invalid/check-in",
        isCheckedInToday: false,
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it("markAccountAsCustomCheckedIn should persist today's custom check-in state", async () => {
    const account = createAccount({
      id: "custom-1",
      checkIn: {
        ...createCanonicalCheckIn(),
        customCheckIn: {
          url: "https://example.com/check",
          isCheckedInToday: false,
        },
      },
    })
    seedStorage([account])

    const today = getDayKeyFromUnixSeconds(Math.floor(Date.now() / 1000))
    const success =
      await accountStorage.markAccountAsCustomCheckedIn("custom-1")

    expect(success).toBe(true)

    const accounts = await accountStorage.getAllAccounts()
    const updatedAccount = accounts.find((acc) => acc.id === "custom-1")

    expect(updatedAccount?.checkIn?.customCheckIn?.isCheckedInToday).toBe(true)
    expect(updatedAccount?.checkIn?.customCheckIn?.lastCheckInDate).toBe(today)
  })

  it("markAccountAsSiteCheckedIn returns false for missing or disabled accounts", async () => {
    seedStorage([
      createAccount({
        id: "disabled-check-in",
        disabled: true,
      }),
    ])

    await expect(
      accountStorage.markAccountAsSiteCheckedIn("missing-account"),
    ).resolves.toBe(false)
    await expect(
      accountStorage.markAccountAsSiteCheckedIn("disabled-check-in"),
    ).resolves.toBe(false)
  })

  it.each(["selection", "identity"] as const)(
    "keeps a completed claim scoped to its original method and identity after a concurrent %s edit",
    async (edit) => {
      const methodId = AUTO_CHECKIN_METHOD_IDS.ApiKeyCasaDailyCheckIn
      const other = AUTO_CHECKIN_METHOD_IDS.Sub2ApiProDailyCheckIn
      const matched = {
        detection: {
          outcome: "matched",
          evidence: { source: "probe", observedAt: 100 },
        },
      } as const
      const account = createAccount({
        site_type: SITE_TYPES.SUB2API,
        site_url: "https://apikey.casa",
        checkIn: {
          automaticExecutionEnabled: true,
          selection: { mode: "manual", methodId },
          methodKnowledge: {
            methods: { [methodId]: matched, [other]: matched },
          },
        },
      })
      const updated = structuredClone(account)
      if (edit === "selection")
        updated.checkIn.selection = { mode: "manual", methodId: other }
      else updated.site_url = "https://replacement.example"
      seedStorage([updated])
      const saved = await accountStorage.markAccountAsSiteCheckedIn(
        account.id,
        200,
        { methodId, account },
      )
      const methods = (await accountStorage.getAccountById(account.id))?.checkIn
        .methodKnowledge.methods
      expect(methods?.[other]?.status).toBeUndefined()
      if (edit === "selection") {
        expect(saved).toBe(true)
        expect(methods?.[methodId]?.status).toMatchObject({
          today: "checked",
          evidence: { observedAt: 200 },
        })
      } else {
        expect(saved).toBe(false)
        expect(methods?.[methodId]?.status).toBeUndefined()
      }
    },
  )

  it("markAccountAsSiteCheckedIn returns false without a selected method", async () => {
    const account = createAccount({
      id: "no-selected-method",
      checkIn: createCanonicalCheckIn(),
    })
    seedStorage([account])

    await expect(
      accountStorage.markAccountAsSiteCheckedIn(account.id),
    ).resolves.toBe(false)
    expect(await accountStorage.getAccountById(account.id)).toEqual(account)
  })

  it("markAccountAsCustomCheckedIn returns false for missing, disabled, or invalid custom URLs", async () => {
    seedStorage([
      createAccount({
        id: "disabled-custom-check-in",
        disabled: true,
        checkIn: {
          ...createCanonicalCheckIn(),
          customCheckIn: {
            url: "https://example.com/check",
            isCheckedInToday: false,
          },
        },
      }),
      createAccount({
        id: "empty-custom-url",
        checkIn: {
          ...createCanonicalCheckIn(),
          customCheckIn: {
            url: "   ",
            isCheckedInToday: false,
          },
        },
      }),
    ])

    await expect(
      accountStorage.markAccountAsCustomCheckedIn("missing-account"),
    ).resolves.toBe(false)
    await expect(
      accountStorage.markAccountAsCustomCheckedIn("disabled-custom-check-in"),
    ).resolves.toBe(false)
    await expect(
      accountStorage.markAccountAsCustomCheckedIn("empty-custom-url"),
    ).resolves.toBe(false)
  })

  it("refreshAllAccounts summarizes refreshed, reused, and failed refreshes", async () => {
    seedStorage([
      createAccount({ id: "refresh-1" }),
      createAccount({ id: "refresh-2" }),
      createAccount({ id: "refresh-3" }),
    ])
    storageData.set(USER_PREFERENCES_STORAGE_KEYS.USER_PREFERENCES, {
      showTodayCashflow: false,
    })

    const popupExecution = userCommandExecution(
      PROTECTION_BYPASS_USER_COMMANDS.RefreshAllAccounts,
      TEMP_WINDOW_REQUEST_SOURCES.Popup,
    )
    const refreshAccountSpy = vi
      .spyOn(accountStorage, "refreshAccount")
      .mockResolvedValueOnce({
        refreshed: true,
        account: { last_sync_time: 100 },
      } as any)
      .mockResolvedValueOnce({
        refreshed: false,
        account: { last_sync_time: 250 },
      } as any)
      .mockRejectedValueOnce(new Error("refresh exploded"))

    try {
      const result = await accountStorage.refreshAllAccounts(false, {
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
        protectionBypassExecution: popupExecution,
      })

      expect(refreshAccountSpy).toHaveBeenNthCalledWith(1, "refresh-1", false, {
        batch: expect.any(Object),
        matchesBatchAccount: expect.any(Function),
        includeTodayCashflow: false,
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
        protectionBypassExecution: popupExecution,
      })
      expect(refreshAccountSpy).toHaveBeenNthCalledWith(2, "refresh-2", false, {
        batch: expect.any(Object),
        matchesBatchAccount: expect.any(Function),
        includeTodayCashflow: false,
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
        protectionBypassExecution: popupExecution,
      })
      expect(refreshAccountSpy).toHaveBeenNthCalledWith(3, "refresh-3", false, {
        batch: expect.any(Object),
        matchesBatchAccount: expect.any(Function),
        includeTodayCashflow: false,
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
        protectionBypassExecution: popupExecution,
      })
      expect(
        refreshAccountSpy.mock.calls.map(
          ([, , options]) => options?.protectionBypassExecution,
        ),
      ).toEqual([popupExecution, popupExecution, popupExecution])
      expect(result).toEqual({
        success: 2,
        failed: 1,
        latestSyncTime: 250,
        refreshedCount: 1,
      })
    } finally {
      refreshAccountSpy.mockRestore()
    }
  })

  it("carries a popup bulk-refresh source through VoAPI resync to the browser-session seam", async () => {
    seedStorage([
      createAccount({
        id: "voapi-refresh",
        site_type: SITE_TYPES.VO_API_V2,
        site_url: "https://example.invalid",
        account_info: {
          id: "7",
          username: "owner",
          access_token: "expired-dashboard-token",
          quota: 1_000_000,
          today_prompt_tokens: 0,
          today_completion_tokens: 0,
          today_quota_consumption: 0,
          today_requests_count: 0,
          today_income: 0,
        },
      }),
    ])
    mockgetSiteTypeCapabilities.mockReturnValue({
      siteType: SITE_TYPES.VO_API_V2,
      account: {
        refresh: {
          refreshAccount: refreshVoApiV2AccountData,
        },
      },
    })
    mockResolveAccountBrowserSession.mockResolvedValueOnce({
      source: ACCOUNT_BROWSER_SESSION_SOURCES.EXISTING_TAB,
      siteType: SITE_TYPES.VO_API_V2,
      siteTypeHint: SITE_TYPES.VO_API_V2,
      userId: "8",
      user: { username: "resynced-owner" },
      accessToken: "resynced-dashboard-token",
    })
    server.use(
      http.get("https://example.invalid/api/user/info", ({ request }) => {
        if (
          request.headers.get("authorization") === "expired-dashboard-token"
        ) {
          return HttpResponse.json({ code: 2, data: null, msg: "Auth expire" })
        }
        return HttpResponse.json({
          code: 0,
          data: {
            id: 8,
            username: "resynced-owner",
            basicBalance: "2",
            bindBalance: "0",
          },
        })
      }),
      http.get("https://example.invalid/api/dash/statistics", () =>
        HttpResponse.json({
          code: 0,
          data: { d: { requests: 1, usedBasicBalance: "0" } },
        }),
      ),
      http.get("https://example.invalid/api/check_in/stats", () =>
        HttpResponse.json({
          code: 0,
          data: { todaySigned: false },
        }),
      ),
    )

    const popupExecution = userCommandExecution(
      PROTECTION_BYPASS_USER_COMMANDS.RefreshAllAccounts,
      TEMP_WINDOW_REQUEST_SOURCES.Popup,
    )

    await accountStorage.refreshAllAccounts(true, {
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
      protectionBypassExecution: popupExecution,
    })

    expect(mockResolveAccountBrowserSession).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: "https://example.invalid",
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
        protectionBypassExecution: popupExecution,
      }),
    )
    expect(
      mockResolveAccountBrowserSession.mock.calls[0]?.[0]
        .protectionBypassExecution,
    ).toEqual(popupExecution)
  })

  it("refreshDisabledAccounts only probes disabled accounts and summarizes restored results", async () => {
    seedStorage([
      createAccount({ id: "disabled-a", disabled: true }),
      createAccount({ id: "enabled-b", disabled: false }),
      createAccount({ id: "disabled-c", disabled: true }),
    ])
    storageData.set(USER_PREFERENCES_STORAGE_KEYS.USER_PREFERENCES, {
      showTodayCashflow: true,
    })

    const refreshAccountSpy = vi
      .spyOn(accountStorage, "refreshAccount")
      .mockResolvedValueOnce({
        refreshed: true,
        reEnabled: true,
        account: { last_sync_time: 111 },
      } as any)
      .mockResolvedValueOnce({
        refreshed: true,
        reEnabled: false,
        account: { last_sync_time: 222 },
      } as any)

    const popupExecution = userCommandExecution(
      PROTECTION_BYPASS_USER_COMMANDS.RefreshDisabledAccounts,
      TEMP_WINDOW_REQUEST_SOURCES.Popup,
    )

    try {
      const result = await accountStorage.refreshDisabledAccounts(true, {
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
        protectionBypassExecution: popupExecution,
      })

      expect(refreshAccountSpy).toHaveBeenCalledTimes(2)
      expect(refreshAccountSpy).toHaveBeenNthCalledWith(1, "disabled-a", true, {
        batch: expect.any(Object),
        matchesBatchAccount: expect.any(Function),
        includeTodayCashflow: true,
        allowDisabled: true,
        reEnableOnSuccess: true,
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
        protectionBypassExecution: popupExecution,
      })
      expect(refreshAccountSpy).toHaveBeenNthCalledWith(2, "disabled-c", true, {
        batch: expect.any(Object),
        matchesBatchAccount: expect.any(Function),
        includeTodayCashflow: true,
        allowDisabled: true,
        reEnableOnSuccess: true,
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
        protectionBypassExecution: popupExecution,
      })
      expect(
        refreshAccountSpy.mock.calls.map(
          ([, , options]) => options?.protectionBypassExecution,
        ),
      ).toEqual([popupExecution, popupExecution])
      expect(result).toEqual({
        processedCount: 2,
        failedCount: 0,
        reEnabledCount: 1,
        latestSyncTime: 222,
      })
    } finally {
      refreshAccountSpy.mockRestore()
    }
  })

  it("refreshDisabledAccounts counts failed probes separately from restored accounts", async () => {
    seedStorage([
      createAccount({ id: "disabled-a", disabled: true }),
      createAccount({ id: "enabled-b", disabled: false }),
      createAccount({ id: "disabled-c", disabled: true }),
    ])
    storageData.set(USER_PREFERENCES_STORAGE_KEYS.USER_PREFERENCES, {
      showTodayCashflow: false,
    })

    const refreshAccountSpy = vi
      .spyOn(accountStorage, "refreshAccount")
      .mockResolvedValueOnce({
        refreshed: true,
        reEnabled: false,
        account: { last_sync_time: 111 },
      } as any)
      .mockRejectedValueOnce(new Error("probe failed"))

    try {
      const result = await accountStorage.refreshDisabledAccounts(true)

      expect(refreshAccountSpy).toHaveBeenCalledTimes(2)
      expect(refreshAccountSpy).toHaveBeenNthCalledWith(1, "disabled-a", true, {
        batch: expect.any(Object),
        matchesBatchAccount: expect.any(Function),
        includeTodayCashflow: false,
        allowDisabled: true,
        reEnableOnSuccess: true,
      })
      expect(refreshAccountSpy).toHaveBeenNthCalledWith(2, "disabled-c", true, {
        batch: expect.any(Object),
        matchesBatchAccount: expect.any(Function),
        includeTodayCashflow: false,
        allowDisabled: true,
        reEnableOnSuccess: true,
      })
      expect(result).toEqual({
        processedCount: 1,
        failedCount: 1,
        reEnabledCount: 0,
        latestSyncTime: 111,
      })
    } finally {
      refreshAccountSpy.mockRestore()
    }
  })

  it("refreshDisabledAccounts defaults cashflow inclusion and ignores skipped probes", async () => {
    seedStorage([
      createAccount({ id: "disabled-a", disabled: true }),
      createAccount({ id: "enabled-b", disabled: false }),
      createAccount({ id: "disabled-c", disabled: true }),
    ])

    const refreshAccountSpy = vi
      .spyOn(accountStorage, "refreshAccount")
      .mockResolvedValueOnce({
        refreshed: false,
        reEnabled: false,
        account: { last_sync_time: 999 },
      } as any)
      .mockResolvedValueOnce({
        refreshed: true,
        reEnabled: true,
        account: { last_sync_time: 222 },
      } as any)

    try {
      const result = await accountStorage.refreshDisabledAccounts()

      expect(refreshAccountSpy).toHaveBeenCalledTimes(2)
      expect(refreshAccountSpy).toHaveBeenNthCalledWith(
        1,
        "disabled-a",
        false,
        {
          batch: expect.any(Object),
          matchesBatchAccount: expect.any(Function),
          includeTodayCashflow: true,
          allowDisabled: true,
          reEnableOnSuccess: true,
        },
      )
      expect(refreshAccountSpy).toHaveBeenNthCalledWith(
        2,
        "disabled-c",
        false,
        {
          batch: expect.any(Object),
          matchesBatchAccount: expect.any(Function),
          includeTodayCashflow: true,
          allowDisabled: true,
          reEnableOnSuccess: true,
        },
      )
      expect(result).toEqual({
        processedCount: 1,
        failedCount: 0,
        reEnabledCount: 1,
        latestSyncTime: 222,
      })
    } finally {
      refreshAccountSpy.mockRestore()
    }
  })

  /** Statistics fixtures declare authoritative wallets independently of old quota. */
  function setReportedUsd(
    account: SiteAccount,
    value: string,
    flows?: {
      consumption: string
      income: string
      consumptionCoverage?: "complete" | "partial"
    },
  ) {
    if (flows) {
      account.account_info.settledConsumption = [
        buildFinancialPeriodFact({
          accountId: account.id,
          value: flows.consumption,
          coverage: flows.consumptionCoverage,
        }),
      ]
      account.account_info.reportedIncome = [
        buildFinancialIncomeFact({
          accountId: account.id,
          value: flows.income,
        }),
      ]
    }
    const scope = {
      ...accountBalanceScope({
        baseUrl: account.site_url,
        accountId: account.id,
        auth: { authType: account.authType },
      }),
      walletId: account.id,
      models: { kind: SCOPE_SELECTION_KINDS.All } as const,
      groups: { kind: SCOPE_SELECTION_KINDS.All } as const,
      keys: { kind: SCOPE_SELECTION_KINDS.All } as const,
      projects: { kind: SCOPE_SELECTION_KINDS.All } as const,
    }
    account.account_info.balance = accountBalanceSnapshot(
      scope,
      [
        balancePosition({
          id: "wallet",
          scope,
          value,
          observedAt: 100,
          asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
          nature: BALANCE_NATURES.Prepaid,
          validity: { kind: BALANCE_VALIDITY_KINDS.NoExpiry },
          source: {
            adapter: "fixture",
            operation: "wallet",
            contractVersion: "1",
            kind: EVIDENCE_KINDS.Reported,
          },
        }),
      ],
      100,
      FINANCIAL_COVERAGE.Complete,
    )
    return account.account_info.balance
  }

  it.each(["/api/log/self/stat:quota", "/api/log/self:consumption"])(
    "reconciles the persisted Shell usage contract for %s with a verified USD wallet",
    (operation) => {
      const account = createAccount({ site_type: SITE_TYPES.SHELL_API })
      const { positions } = setReportedUsd(account, "3", {
        consumption: "1",
        income: "0.5",
      })
      const wallet = positions[0]!
      const usage = account.account_info.settledConsumption![0]!
      usage.scope = wallet.scope
      Object.assign(wallet.amount.source, {
        adapter: SITE_TYPES.SHELL_API,
        operation: "/api/user/self:balance",
        contractVersion: "usd-balance/v1",
      })
      Object.assign(usage.amount.source, {
        adapter: SITE_TYPES.SHELL_API,
        operation,
        contractVersion: "standard-usd/v1",
      })

      const result = migrateAccountFinancialInfo(account.account_info, {
        accountId: account.id,
        siteType: account.site_type,
        siteUrl: account.site_url,
        capturedAt: 100,
      })
      expect(result.settledConsumption?.[0]?.amount).toMatchObject({
        value: "1",
        source: { contractVersion: "usd-balance/v1" },
      })
    },
  )

  it("getAccountStats should aggregate numeric fields across accounts", async () => {
    const accountA = createAccount({
      id: "stats-a",
      account_info: {
        id: "1",
        access_token: "token",
        username: "userA",
        quota: 1_000_000,
        today_prompt_tokens: 100,
        today_completion_tokens: 200,
        today_quota_consumption: 50_000,
        today_requests_count: 5,
        today_income: 10_000,
      },
    })

    const accountB = createAccount({
      id: "stats-b",
      account_info: {
        id: "2",
        access_token: "token",
        username: "userB",
        quota: 2_500_000,
        today_prompt_tokens: 300,
        today_completion_tokens: 400,
        today_quota_consumption: 75_000,
        today_requests_count: 7,
        today_income: 5_000,
      },
    })

    setReportedUsd(accountA, "2", { consumption: "0.1", income: "0.02" })
    setReportedUsd(accountB, "5", { consumption: "0.15", income: "0.01" })
    seedStorage([accountA, accountB])

    const stats = await accountStorage.getAccountStats()

    expect(stats).toMatchObject({
      total_quota: 3_500_000,
      balancePortfolio: {
        conflicts: [],
        conflictCount: 0,
        amounts: [{ asset: { kind: "currency", code: "USD" }, value: "7" }],
        includedCount: 2,
        eligibleCount: 2,
        duplicateCount: 0,
        potentialDuplicateCount: 0,
        manualCount: 0,
        coverage: "complete",
      },
      today_total_consumption: 125_000,
      today_total_requests: 12,
      today_total_prompt_tokens: 400,
      today_total_completion_tokens: 600,
      today_total_income: 15_000,
      todayStatsCoverage: {
        consumption: {
          status: ACCOUNT_TODAY_METRIC_STATUSES.Complete,
          completeCount: 2,
          partialCount: 0,
          eligibleCount: 2,
          legacyUnclassifiedCount: 0,
        },
        requests: {
          status: ACCOUNT_TODAY_METRIC_STATUSES.Complete,
          completeCount: 2,
          partialCount: 0,
          eligibleCount: 2,
          legacyUnclassifiedCount: 0,
        },
        tokens: {
          status: ACCOUNT_TODAY_METRIC_STATUSES.Complete,
          completeCount: 2,
          partialCount: 0,
          eligibleCount: 2,
          legacyUnclassifiedCount: 0,
        },
        income: {
          status: ACCOUNT_TODAY_METRIC_STATUSES.Complete,
          completeCount: 2,
          partialCount: 0,
          eligibleCount: 2,
          legacyUnclassifiedCount: 0,
        },
      },
    })
  })

  it("getAccountStats should exclude disabled accounts", async () => {
    const disabledAccount = createAccount({
      id: "stats-disabled",
      disabled: true,
      account_info: {
        id: "1",
        access_token: "token",
        username: "userDisabled",
        quota: 1_000_000,
        today_prompt_tokens: 100,
        today_completion_tokens: 200,
        today_quota_consumption: 50_000,
        today_requests_count: 5,
        today_income: 10_000,
      },
    })

    const enabledAccount = createAccount({
      id: "stats-enabled",
      account_info: {
        id: "2",
        access_token: "token",
        username: "userEnabled",
        quota: 2_500_000,
        today_prompt_tokens: 300,
        today_completion_tokens: 400,
        today_quota_consumption: 75_000,
        today_requests_count: 7,
        today_income: 5_000,
      },
    })

    setReportedUsd(disabledAccount, "2", { consumption: "0.1", income: "0.02" })
    setReportedUsd(enabledAccount, "5", { consumption: "0.15", income: "0.01" })
    seedStorage([disabledAccount, enabledAccount])

    const stats = await accountStorage.getAccountStats()

    expect(stats).toMatchObject({
      total_quota: 2_500_000,
      balancePortfolio: {
        conflicts: [],
        conflictCount: 0,
        amounts: [{ asset: { kind: "currency", code: "USD" }, value: "5" }],
        includedCount: 1,
        eligibleCount: 1,
        duplicateCount: 0,
        potentialDuplicateCount: 0,
        manualCount: 0,
        coverage: "complete",
      },
      today_total_consumption: 75_000,
      today_total_requests: 7,
      today_total_prompt_tokens: 300,
      today_total_completion_tokens: 400,
      today_total_income: 5_000,
      todayStatsCoverage: {
        consumption: {
          status: ACCOUNT_TODAY_METRIC_STATUSES.Complete,
          completeCount: 1,
          partialCount: 0,
          eligibleCount: 1,
          legacyUnclassifiedCount: 0,
        },
        requests: {
          status: ACCOUNT_TODAY_METRIC_STATUSES.Complete,
          completeCount: 1,
          partialCount: 0,
          eligibleCount: 1,
          legacyUnclassifiedCount: 0,
        },
        tokens: {
          status: ACCOUNT_TODAY_METRIC_STATUSES.Complete,
          completeCount: 1,
          partialCount: 0,
          eligibleCount: 1,
          legacyUnclassifiedCount: 0,
        },
        income: {
          status: ACCOUNT_TODAY_METRIC_STATUSES.Complete,
          completeCount: 1,
          partialCount: 0,
          eligibleCount: 1,
          legacyUnclassifiedCount: 0,
        },
      },
    })
  })

  it("retains unavailable balance facts through storage and excludes their placeholder from monetary totals", async () => {
    const missing = createAccount({
      id: "missing-cash",
      account_info: {
        ...createAccount().account_info,
        quota: 9_000_000,
        balanceUnavailable: true,
        balance: undefined,
        legacyFinancial: undefined,
      },
    })
    seedStorage([missing])
    const account = await accountStorage.getAccountById("missing-cash")
    expect(account?.account_info.legacyFinancial?.balanceUnavailable).toBe(true)
    expect((await accountStorage.getAccountStats()).total_quota).toBe(0)
    expect(
      accountStorage.convertToDisplayData(missing).balanceSnapshot?.positions[0]
        ?.amount.status,
    ).toBe("unavailable")
    await accountStorage.updateAccount(
      "missing-cash",
      {
        account_info: {
          ...missing.account_info,
          quota: 1_000_000,
          balanceUnavailable: false,
        },
      },
      { userTimestampMode: AccountUpdateUserTimestampMode.Touch },
    )
    const legacyStats = await accountStorage.getAccountStats()
    expect(legacyStats.total_quota).toBe(0)
    expect(legacyStats.balancePortfolio).toMatchObject({
      amounts: [],
      includedCount: 0,
      eligibleCount: 1,
      coverage: "partial",
    })
    const balance = setReportedUsd(missing, "2")
    await accountStorage.updateAccount(
      "missing-cash",
      {
        account_info: {
          ...missing.account_info,
          balance,
          balanceUnavailable: false,
        },
      },
      { userTimestampMode: AccountUpdateUserTimestampMode.Touch },
    )
    expect((await accountStorage.getAccountStats()).total_quota).toBe(1_000_000)
  })

  it("getAccountStats should exclude opted-out balances without excluding today metrics", async () => {
    const includedAccount = createAccount({
      id: "balance-included",
      account_info: {
        ...createAccount().account_info,
        quota: 1_000_000,
        today_quota_consumption: 25_000,
      },
    })
    const excludedAccount = createAccount({
      id: "balance-excluded",
      excludeFromTotalBalance: true,
      account_info: {
        ...createAccount().account_info,
        quota: 2_000_000,
        today_quota_consumption: 75_000,
      },
    })

    setReportedUsd(includedAccount, "2", { consumption: "0.05", income: "1" })
    setReportedUsd(excludedAccount, "4", { consumption: "0.15", income: "1" })
    seedStorage([includedAccount, excludedAccount])

    const stats = await accountStorage.getAccountStats()

    expect(stats.total_quota).toBe(1_000_000)
    expect(stats.today_total_consumption).toBe(100_000)
    expect(stats.todayStatsCoverage.consumption.eligibleCount).toBe(2)
  })

  it.each([
    {
      label: "prompt token count is non-finite",
      promptTokens: Number.NaN,
      completionTokens: 600,
    },
    {
      label: "completion token count is non-finite",
      promptTokens: 500,
      completionTokens: Number.POSITIVE_INFINITY,
    },
  ])(
    "uses one token contributor set when a runtime $label",
    async ({ promptTokens, completionTokens }) => {
      const validAccount = createAccount({
        id: "stats-valid-tokens",
        account_info: {
          ...createAccount().account_info,
          today_prompt_tokens: 100,
          today_completion_tokens: 200,
        },
      })
      const malformedAccount = createAccount({
        id: "stats-malformed-tokens",
        account_info: {
          ...createAccount().account_info,
          today_prompt_tokens: promptTokens,
          today_completion_tokens: completionTokens,
          todayStatsAvailability: buildCompleteTodayStatsAvailability(),
        },
      })
      const enabledAccountsSpy = vi
        .spyOn(accountStorage, "getEnabledAccounts")
        .mockResolvedValue([validAccount, malformedAccount])

      try {
        const stats = await accountStorage.getAccountStats()

        expect(stats.today_total_prompt_tokens).toBe(100)
        expect(stats.today_total_completion_tokens).toBe(200)
        expect(Number.isFinite(stats.today_total_prompt_tokens)).toBe(true)
        expect(Number.isFinite(stats.today_total_completion_tokens)).toBe(true)
        expect(stats.todayStatsCoverage.tokens).toEqual({
          status: ACCOUNT_TODAY_METRIC_STATUSES.Partial,
          completeCount: 1,
          partialCount: 0,
          eligibleCount: 2,
          legacyUnclassifiedCount: 0,
        })
      } finally {
        enabledAccountsSpy.mockRestore()
      }
    },
  )

  it("reports token coverage unavailable when no runtime token pair is finite", async () => {
    const malformedAccount = createAccount({
      id: "stats-only-malformed-tokens",
      account_info: {
        ...createAccount().account_info,
        today_prompt_tokens: Number.NaN,
        today_completion_tokens: 200,
        todayStatsAvailability: buildCompleteTodayStatsAvailability(),
      },
    })
    const enabledAccountsSpy = vi
      .spyOn(accountStorage, "getEnabledAccounts")
      .mockResolvedValue([malformedAccount])

    try {
      const stats = await accountStorage.getAccountStats()

      expect(stats.today_total_prompt_tokens).toBe(0)
      expect(stats.today_total_completion_tokens).toBe(0)
      expect(stats.todayStatsCoverage.tokens).toEqual({
        status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
        completeCount: 0,
        partialCount: 0,
        eligibleCount: 1,
        legacyUnclassifiedCount: 0,
      })
    } finally {
      enabledAccountsSpy.mockRestore()
    }
  })

  it("aggregates only available today metrics and reports partial coverage", async () => {
    const complete = createAccount({
      id: "stats-complete",
      account_info: {
        ...createAccount().account_info,
        quota: -100,
        today_quota_consumption: 10,
        today_requests_count: 1,
        today_prompt_tokens: 2,
        today_completion_tokens: 3,
        today_income: 4,
      },
    })
    const partial = createAccount({
      id: "stats-partial",
      account_info: {
        ...createAccount().account_info,
        quota: 50,
        today_quota_consumption: 20,
        today_requests_count: 2,
        today_prompt_tokens: 4,
        today_completion_tokens: 5,
        today_income: 6,
        todayStatsAvailability: buildCompleteTodayStatsAvailability({
          consumption: {
            status: ACCOUNT_TODAY_METRIC_STATUSES.Partial,
            reason: ACCOUNT_TODAY_METRIC_REASONS.SourcePartial,
          },
        }),
      },
    })
    const unavailable = createAccount({
      id: "stats-unavailable",
      account_info: {
        ...createAccount().account_info,
        quota: 25,
        today_quota_consumption: 999,
        todayStatsAvailability: buildCompleteTodayStatsAvailability({
          consumption: {
            status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
            reason: ACCOUNT_TODAY_METRIC_REASONS.Unsupported,
          },
        }),
      },
    })

    setReportedUsd(complete, "-0.0002", {
      consumption: "0.00002",
      income: "0.000008",
    })
    setReportedUsd(partial, "0.0001", {
      consumption: "0.00004",
      income: "0.000012",
      consumptionCoverage: "partial",
    })
    setReportedUsd(unavailable, "0.00005")
    seedStorage([complete, partial, unavailable])

    const stats = await accountStorage.getAccountStats()

    expect(stats.total_quota).toBe(-25)
    expect(stats.today_total_consumption).toBe(30)
    expect(stats.todayStatsCoverage.consumption).toEqual({
      status: ACCOUNT_TODAY_METRIC_STATUSES.Partial,
      completeCount: 1,
      partialCount: 1,
      eligibleCount: 3,
      legacyUnclassifiedCount: 0,
    })
  })

  it("excludes disabled and opted-out accounts from income eligibility", async () => {
    const included = createAccount({ id: "income-included" })
    included.account_info.reportedIncome = [
      buildFinancialIncomeFact({ accountId: included.id, value: "1" }),
    ]
    seedStorage([
      included,
      createAccount({ id: "income-disabled", disabled: true }),
      createAccount({
        id: "income-excluded",
        excludeFromTodayIncome: true,
      }),
    ])

    const stats = await accountStorage.getAccountStats()

    expect(stats.today_total_income).toBe(500_000)
    expect(stats.todayStatsCoverage.income.eligibleCount).toBe(1)
  })

  it("reports empty aggregate coverage as unavailable", async () => {
    seedStorage([])

    const stats = await accountStorage.getAccountStats()

    expect(stats.todayStatsCoverage.consumption).toEqual({
      status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
      completeCount: 0,
      partialCount: 0,
      eligibleCount: 0,
      legacyUnclassifiedCount: 0,
    })
  })

  it("returns an empty aggregate and logs when enabled-account loading fails", async () => {
    const error = new Error("enabled account read failed")
    const enabledAccountsSpy = vi
      .spyOn(accountStorage, "getEnabledAccounts")
      .mockRejectedValue(error)

    try {
      await expect(accountStorage.getAccountStats()).resolves.toEqual({
        total_quota: 0,
        today_total_consumption: 0,
        today_total_requests: 0,
        today_total_prompt_tokens: 0,
        today_total_completion_tokens: 0,
        today_total_income: 0,
        todayStatsCoverage: {
          consumption: {
            status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
            completeCount: 0,
            partialCount: 0,
            eligibleCount: 0,
            legacyUnclassifiedCount: 0,
          },
          requests: {
            status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
            completeCount: 0,
            partialCount: 0,
            eligibleCount: 0,
            legacyUnclassifiedCount: 0,
          },
          tokens: {
            status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
            completeCount: 0,
            partialCount: 0,
            eligibleCount: 0,
            legacyUnclassifiedCount: 0,
          },
          income: {
            status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
            completeCount: 0,
            partialCount: 0,
            eligibleCount: 0,
            legacyUnclassifiedCount: 0,
          },
        },
      })
      expect(mockLoggerError).toHaveBeenCalledWith("计算统计信息失败", error)
    } finally {
      enabledAccountsSpy.mockRestore()
    }
  })

  it("checkUrlExists should match accounts by origin and ignore paths", async () => {
    const account = createAccount({
      id: "origin-match",
      site_url: "https://foo.example.com/dashboard",
    })
    const otherAccount = createAccount({
      id: "origin-miss",
      site_url: "https://bar.example.com",
    })
    seedStorage([account, otherAccount])

    const match = await accountStorage.checkUrlExists(
      "https://foo.example.com/settings/profile",
    )
    const miss = await accountStorage.checkUrlExists("https://baz.example.com")

    expect(match?.id).toBe("origin-match")
    expect(miss).toBeNull()
  })

  it("checkUrlExists should fail closed for blank and malformed URLs", async () => {
    seedStorage([createAccount({ id: "origin-match" })])

    await expect(accountStorage.checkUrlExists("")).resolves.toBeNull()
    await expect(accountStorage.checkUrlExists("not a url")).resolves.toBeNull()
  })

  it("getAccountByBaseUrlAndUserId should find matching account and return null otherwise", async () => {
    const targetAccount = createAccount({
      id: "target",
      site_url: "https://foo.example.com/api",
      account_info: {
        id: "123",
        access_token: "token",
        username: "target-user",
        quota: 100,
        today_prompt_tokens: 0,
        today_completion_tokens: 0,
        today_quota_consumption: 0,
        today_requests_count: 0,
        today_income: 0,
      },
    })
    const otherAccount = createAccount({
      id: "other",
      site_url: "https://bar.example.com",
      account_info: {
        id: "999",
        access_token: "token",
        username: "other",
        quota: 200,
        today_prompt_tokens: 0,
        today_completion_tokens: 0,
        today_quota_consumption: 0,
        today_requests_count: 0,
        today_income: 0,
      },
    })

    seedStorage([targetAccount, otherAccount])

    const found = await accountStorage.getAccountByBaseUrlAndUserId(
      "https://foo.example.com/api",
      "123",
    )
    const missing = await accountStorage.getAccountByBaseUrlAndUserId(
      "https://foo.example.com/api",
      "999",
    )

    expect(found?.id).toBe("target")
    expect(missing).toBeNull()
  })

  it("getAccountByBaseUrlAndUserId should match AIHubMix canonical web origins", async () => {
    seedStorage([
      createAccount({
        id: "aihubmix-target",
        site_url: "https://aihubmix.com",
        site_type: SITE_TYPES.AIHUBMIX,
        account_info: {
          id: "123",
          access_token: "token",
          username: "aihubmix-user",
          quota: 100,
          today_prompt_tokens: 0,
          today_completion_tokens: 0,
          today_quota_consumption: 0,
          today_requests_count: 0,
          today_income: 0,
        },
      }),
    ])

    const found = await accountStorage.getAccountByBaseUrlAndUserId(
      "https://console.aihubmix.com/statistics?tab=detail",
      "123",
    )
    const canonicalWebFound = await accountStorage.getAccountByBaseUrlAndUserId(
      "https://aihubmix.com/statistics",
      "123",
    )

    expect(found?.id).toBe("aihubmix-target")
    expect(found?.site_url).toBe("https://console.aihubmix.com")
    expect(canonicalWebFound).toMatchObject({
      site_type: SITE_TYPES.AIHUBMIX,
    })
  })

  it("getAccountByBaseUrlAndUserId normalizes string account identities before matching", async () => {
    seedStorage([
      createAccount({
        id: "aihubmix-username-target",
        site_url: "https://aihubmix.com",
        site_type: SITE_TYPES.AIHUBMIX,
        account_info: {
          id: "aihubmix-user",
          access_token: "token",
          username: "aihubmix-user",
          quota: 100,
          today_prompt_tokens: 0,
          today_completion_tokens: 0,
          today_quota_consumption: 0,
          today_requests_count: 0,
          today_income: 0,
        },
      }),
    ])

    const found = await accountStorage.getAccountByBaseUrlAndUserId(
      "https://console.aihubmix.com/statistics?tab=detail",
      " aihubmix-user ",
    )

    expect(found?.id).toBe("aihubmix-username-target")
  })

  it("getAccountByBaseUrlAndUserId contains unexpected account-loader failures", async () => {
    const error = new Error("account loader failed")
    const getAllAccountsSpy = vi
      .spyOn(accountStorage, "getAllAccounts")
      .mockRejectedValue(error)

    try {
      await expect(
        accountStorage.getAccountByBaseUrlAndUserId(
          "https://example.invalid",
          "user-1",
        ),
      ).resolves.toBeNull()
      expect(mockLoggerError).toHaveBeenCalledWith(
        "Failed to get account by baseUrl and userId",
        expect.objectContaining({ error }),
      )
    } finally {
      getAllAccountsSpy.mockRestore()
    }
  })

  it("refreshAllAccounts defaults cashflow collection for incomplete preferences", async () => {
    const account = createAccount({ id: "default-cashflow" })
    seedStorage([account])
    const getPreferencesSpy = vi
      .spyOn(userPreferences, "getPreferences")
      .mockResolvedValue({
        ...DEFAULT_PREFERENCES,
        showTodayCashflow: undefined,
      } as any)
    const refreshAccountSpy = vi
      .spyOn(accountStorage, "refreshAccount")
      .mockResolvedValue({ refreshed: false, account } as any)

    try {
      await accountStorage.refreshAllAccounts(true)

      expect(refreshAccountSpy).toHaveBeenCalledWith(account.id, true, {
        batch: expect.any(Object),
        matchesBatchAccount: expect.any(Function),
        includeTodayCashflow: true,
      })
    } finally {
      refreshAccountSpy.mockRestore()
      getPreferencesSpy.mockRestore()
    }
  })

  it("checkUrlExists skips malformed stored URLs and keeps searching", async () => {
    const malformed = createAccount({
      id: "malformed-stored-url",
      site_url: "not a url",
    })
    const matching = createAccount({
      id: "valid-stored-url",
      site_url: "https://match.example.invalid/path",
    })
    seedStorage([malformed, matching])

    await expect(
      accountStorage.checkUrlExists("https://match.example.invalid/settings"),
    ).resolves.toMatchObject({ id: matching.id })
  })

  it("deleteAccount should remove account data and pinned references", async () => {
    vi.useFakeTimers()
    const deletedAt = new Date("2026-05-22T01:00:00Z")

    try {
      vi.setSystemTime(deletedAt)

      const account = createAccount({ id: "to-delete" })
      seedStorage([account], ["to-delete"])

      await accountStorage.deleteAccount("to-delete")

      const config = storageData.get(ACCOUNT_STORAGE_KEYS.ACCOUNTS)
      expect(config?.accounts).toHaveLength(0)
      expect(config?.pinnedAccountIds).toEqual([])
      expect(config?.deletedEntryRecords?.["to-delete"]).toEqual({
        kind: "account",
        deletedAt: deletedAt.getTime(),
        entryUpdatedAt: account.updated_at,
      })
      expect(pruneStatusForAccountIdsMock).toHaveBeenCalledWith(["to-delete"])
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([false, true])(
    "runs provider cleanup after committed account deletion (bulk: %s)",
    async (bulk) => {
      const account = createAccount({ id: "provider-cleanup" })
      seedStorage([account])
      let accountsDuringCleanup: unknown
      const cleanupDeletedAccount = vi.fn(async () => {
        accountsDuringCleanup = structuredClone(
          storageData.get(ACCOUNT_STORAGE_KEYS.ACCOUNTS).accounts,
        )
      })
      mockgetSiteTypeCapabilities.mockReturnValue({
        account: { persistence: { cleanupDeletedAccount } },
      })
      if (bulk) await accountStorage.deleteAccounts([account.id])
      else await accountStorage.deleteAccount(account.id)
      expect(cleanupDeletedAccount).toHaveBeenCalledWith(account)
      expect(accountsDuringCleanup).toEqual([])
    },
  )

  it("preserves successful deletion when provider credential cleanup fails", async () => {
    const account = createAccount({ id: "cleanup-failure" })
    seedStorage([account])
    mockgetSiteTypeCapabilities.mockReturnValue({
      account: {
        persistence: {
          cleanupDeletedAccount: vi
            .fn()
            .mockRejectedValue(new Error("storage unavailable")),
        },
      },
    })
    await expect(accountStorage.deleteAccount(account.id)).resolves.toBe(true)
    expect(storageData.get(ACCOUNT_STORAGE_KEYS.ACCOUNTS).accounts).toEqual([])
  })

  it("deleteAccount records deletion without user timestamp and ignores async status cleanup failure", async () => {
    vi.useFakeTimers()
    const deletedAt = new Date("2026-05-22T02:00:00Z")

    try {
      vi.setSystemTime(deletedAt)
      pruneStatusForAccountIdsMock.mockRejectedValueOnce(
        new Error("status cleanup failed"),
      )

      const account = createAccount({
        id: "delete-no-user-timestamp",
        updated_at: 123,
        user_updated_at: undefined as any,
      })
      delete (account as Partial<SiteAccount>).user_updated_at
      seedStorage([account])

      await expect(
        accountStorage.deleteAccount("delete-no-user-timestamp"),
      ).resolves.toBe(true)

      const config = storageData.get(
        ACCOUNT_STORAGE_KEYS.ACCOUNTS,
      ) as AccountStorageConfig
      expect(config.deletedEntryRecords?.["delete-no-user-timestamp"]).toEqual({
        kind: "account",
        deletedAt: deletedAt.getTime(),
        entryUpdatedAt: 123,
      })
      await Promise.resolve()
      expect(pruneStatusForAccountIdsMock).toHaveBeenCalledWith([
        "delete-no-user-timestamp",
      ])
    } finally {
      vi.useRealTimers()
    }
  })

  it("deleteAccount should surface a missing-account error", async () => {
    seedStorage([createAccount({ id: "present" })])

    await expect(accountStorage.deleteAccount("missing")).rejects.toThrow(
      "messages:storage.accountNotFound",
    )
  })

  it("deleteAccount should drop the account's verification results", async () => {
    seedStorage([
      createAccount({ id: "verify-live" }),
      createAccount({ id: "verify-gone" }),
    ])

    const seedResults = async (accountId: string, modelId: string) => {
      const target = requireHistoryTarget(
        createAccountModelVerificationHistoryTarget(accountId, modelId),
      )
      await verificationResultHistoryStorage.upsertLatestSummary(
        requireHistoryTarget(
          createVerificationHistorySummary({
            target,
            apiType: API_TYPES.OPENAI,
            results: [
              {
                id: "models",
                status: "pass",
                latencyMs: 1,
                summary: "Available",
              },
            ],
          }),
        ),
      )
    }
    await seedResults("verify-live", "m-1")
    await seedResults("verify-gone", "m-1")

    await accountStorage.deleteAccount("verify-gone")

    await expect(
      verificationResultHistoryStorage.listSummaries(),
    ).resolves.toEqual([
      expect.objectContaining({
        targetKey: "account:verify-live:model:m-1",
      }),
    ])
  })

  it("deleteAccount should stay committed when verification cleanup fails", async () => {
    seedStorage([createAccount({ id: "cleanup-failure" })])
    const cleanupError = new Error("verification storage unavailable")
    const reconcileSpy = vi
      .spyOn(verificationResultHistoryStorage, "reconcileOwners")
      .mockRejectedValueOnce(cleanupError)

    await expect(accountStorage.deleteAccount("cleanup-failure")).resolves.toBe(
      true,
    )
    await expect(
      accountStorage.getAccountById("cleanup-failure"),
    ).resolves.toBeNull()
    expect(mockLoggerError).toHaveBeenCalledWith("清理账号验证结果失败", {
      accountIds: ["cleanup-failure"],
      error: cleanupError,
    })

    reconcileSpy.mockRestore()
  })

  it("deleteAccounts should drop verification results for every deleted id", async () => {
    seedStorage([
      createAccount({ id: "bulk-verify-live" }),
      createAccount({ id: "bulk-verify-a" }),
      createAccount({ id: "bulk-verify-b" }),
    ])

    await verificationResultHistoryStorage.upsertLatestSummaries(
      ["bulk-verify-a", "bulk-verify-b", "bulk-verify-live"].map((accountId) =>
        requireHistoryTarget(
          createVerificationHistorySummary({
            target: requireHistoryTarget(
              createAccountModelVerificationHistoryTarget(accountId, "m-1"),
            ),
            apiType: API_TYPES.OPENAI,
            results: [
              {
                id: "models",
                status: "pass",
                latencyMs: 1,
                summary: "Available",
              },
            ],
          }),
        ),
      ),
    )

    await accountStorage.deleteAccounts(["bulk-verify-a", "bulk-verify-b"])

    await expect(
      verificationResultHistoryStorage.listSummaries(),
    ).resolves.toEqual([
      expect.objectContaining({
        targetKey: "account:bulk-verify-live:model:m-1",
      }),
    ])
  })

  it("deleteAccounts should de-dupe ids and prune pinned and ordered references", async () => {
    const accounts = [
      createAccount({ id: "bulk-a" }),
      createAccount({ id: "bulk-b" }),
      createAccount({ id: "bulk-c" }),
    ]
    storageData.set(ACCOUNT_STORAGE_KEYS.ACCOUNTS, {
      accounts,
      bookmarks: [],
      pinnedAccountIds: ["bulk-b", "bulk-c", "stale", "unrequested"],
      orderedAccountIds: ["bulk-a", "bulk-b", "bulk-c", "stale", "unrequested"],
      last_updated: Date.now(),
    } satisfies AccountStorageConfig)

    const result = await accountStorage.deleteAccounts([
      "bulk-b",
      "bulk-c",
      "bulk-b",
      "stale",
      "",
    ])

    expect(result).toEqual({
      deletedCount: 2,
      deletedIds: ["bulk-b", "bulk-c"],
    })

    const config = storageData.get(
      ACCOUNT_STORAGE_KEYS.ACCOUNTS,
    ) as AccountStorageConfig
    expect(config.accounts.map((account) => account.id)).toEqual(["bulk-a"])
    expect(config.pinnedAccountIds).toEqual(["unrequested"])
    expect(config.orderedAccountIds).toEqual(["bulk-a", "unrequested"])
    expect(pruneStatusForAccountIdsMock).toHaveBeenCalledWith([
      "bulk-b",
      "bulk-c",
    ])
  })

  it("deleteAccounts still returns deleted ids when async status cleanup fails", async () => {
    const accounts = [
      createAccount({ id: "bulk-cleanup-a" }),
      createAccount({ id: "bulk-cleanup-b" }),
    ]
    storageData.set(ACCOUNT_STORAGE_KEYS.ACCOUNTS, {
      accounts,
      bookmarks: [],
      pinnedAccountIds: [],
      orderedAccountIds: [],
      last_updated: Date.now(),
    } satisfies AccountStorageConfig)
    pruneStatusForAccountIdsMock.mockRejectedValueOnce(
      new Error("bulk cleanup failed"),
    )

    await expect(
      accountStorage.deleteAccounts(["bulk-cleanup-a", "bulk-cleanup-b"]),
    ).resolves.toEqual({
      deletedCount: 2,
      deletedIds: ["bulk-cleanup-a", "bulk-cleanup-b"],
    })

    await Promise.resolve()
    expect(pruneStatusForAccountIdsMock).toHaveBeenCalledWith([
      "bulk-cleanup-a",
      "bulk-cleanup-b",
    ])
  })

  it("deleteAccounts should no-op when no surviving account ids match", async () => {
    const accounts = [createAccount({ id: "bulk-a" })]
    const existingConfig: AccountStorageConfig = {
      accounts,
      bookmarks: [],
      pinnedAccountIds: ["bulk-a"],
      orderedAccountIds: ["bulk-a"],
      last_updated: 123,
    }
    storageData.set(ACCOUNT_STORAGE_KEYS.ACCOUNTS, existingConfig)

    const result = await accountStorage.deleteAccounts(["missing", "missing"])

    expect(result).toEqual({ deletedCount: 0, deletedIds: [] })
    expect(storageData.get(ACCOUNT_STORAGE_KEYS.ACCOUNTS)).toEqual(
      existingConfig,
    )
  })

  it("setAccountDisabled should persist disable and re-enable state", async () => {
    const account = createAccount({
      id: "toggle-disabled",
      disabled: false,
    })
    seedStorage([account])

    expect(
      await accountStorage.setAccountDisabled("toggle-disabled", true),
    ).toBe(true)
    expect(
      (await accountStorage.getAccountById("toggle-disabled"))?.disabled,
    ).toBe(true)
    expect(markAccountDisabledInStatusMock).toHaveBeenCalledWith(
      "toggle-disabled",
    )

    expect(
      await accountStorage.setAccountDisabled("toggle-disabled", false),
    ).toBe(true)
    expect(
      (await accountStorage.getAccountById("toggle-disabled"))?.disabled,
    ).toBe(false)
    expect(markAccountDisabledInStatusMock).toHaveBeenCalledTimes(1)
  })

  it("setAccountDisabled should still persist when auto check-in marking fails", async () => {
    const account = createAccount({
      id: "toggle-disabled-warning",
      disabled: false,
    })
    seedStorage([account])
    markAccountDisabledInStatusMock.mockResolvedValueOnce(false)

    expect(
      await accountStorage.setAccountDisabled("toggle-disabled-warning", true),
    ).toBe(true)
    expect(
      (await accountStorage.getAccountById("toggle-disabled-warning"))
        ?.disabled,
    ).toBe(true)
    expect(markAccountDisabledInStatusMock).toHaveBeenCalledWith(
      "toggle-disabled-warning",
    )
  })

  it("setAccountsDisabled should update only matching accounts that need changes", async () => {
    const accounts = [
      createAccount({ id: "disable-a", disabled: false }),
      createAccount({ id: "disable-b", disabled: true }),
      createAccount({ id: "disable-c", disabled: false }),
    ]
    seedStorage(accounts)

    const result = await accountStorage.setAccountsDisabled(
      ["disable-a", "disable-b", "disable-a", "missing", ""],
      true,
    )

    expect(result).toEqual({
      updatedCount: 1,
      updatedIds: ["disable-a"],
    })
    expect((await accountStorage.getAccountById("disable-a"))?.disabled).toBe(
      true,
    )
    expect((await accountStorage.getAccountById("disable-b"))?.disabled).toBe(
      true,
    )
    expect((await accountStorage.getAccountById("disable-c"))?.disabled).toBe(
      false,
    )
    expect(markAccountsDisabledInStatusMock).toHaveBeenCalledWith([
      { accountId: "disable-a" },
    ])
  })

  it("setAccountsDisabled should still return updates when bulk auto check-in marking fails", async () => {
    const accounts = [
      createAccount({ id: "disable-warning-a", disabled: false }),
      createAccount({ id: "disable-warning-b", disabled: false }),
    ]
    seedStorage(accounts)
    markAccountsDisabledInStatusMock.mockResolvedValueOnce(false)

    const result = await accountStorage.setAccountsDisabled(
      ["disable-warning-a", "disable-warning-b"],
      true,
    )

    expect(result).toEqual({
      updatedCount: 2,
      updatedIds: ["disable-warning-a", "disable-warning-b"],
    })
    expect(markAccountsDisabledInStatusMock).toHaveBeenCalledWith([
      { accountId: "disable-warning-a" },
      { accountId: "disable-warning-b" },
    ])
  })

  it("setAccountsDisabled should not mutate auto check-in status when re-enabling accounts", async () => {
    const accounts = [
      createAccount({ id: "enable-a", disabled: true }),
      createAccount({ id: "enable-b", disabled: false }),
    ]
    seedStorage(accounts)

    const result = await accountStorage.setAccountsDisabled(
      ["enable-a", "enable-b"],
      false,
    )

    expect(result).toEqual({
      updatedCount: 1,
      updatedIds: ["enable-a"],
    })
    expect(markAccountsDisabledInStatusMock).not.toHaveBeenCalled()
  })

  it("setAccountsDisabled should no-op for empty id input", async () => {
    expect(await accountStorage.setAccountsDisabled([], true)).toEqual({
      updatedCount: 0,
      updatedIds: [],
    })
    expect(markAccountsDisabledInStatusMock).not.toHaveBeenCalled()
  })

  it("setAccountsDisabled returns an empty result when the storage write fails", async () => {
    const account = createAccount({ id: "bulk-disable-write-failure" })
    seedStorage([account])
    storageHooks.beforeSet = async (key) => {
      if (key === ACCOUNT_STORAGE_KEYS.ACCOUNTS) {
        throw new Error("bulk disable write failed")
      }
    }

    await expect(
      accountStorage.setAccountsDisabled([account.id], true),
    ).resolves.toEqual({ updatedCount: 0, updatedIds: [] })
    expect(markAccountsDisabledInStatusMock).not.toHaveBeenCalled()
    expect(
      (storageData.get(ACCOUNT_STORAGE_KEYS.ACCOUNTS) as AccountStorageConfig)
        .accounts[0]?.disabled,
    ).toBe(false)
  })

  it("deleteAccounts preserves its rejection when the storage write fails", async () => {
    const error = new Error("bulk delete write failed")
    const account = createAccount({ id: "bulk-delete-write-failure" })
    seedStorage([account], [account.id])
    storageHooks.beforeSet = async (key) => {
      if (key === ACCOUNT_STORAGE_KEYS.ACCOUNTS) throw error
    }

    await expect(accountStorage.deleteAccounts([account.id])).rejects.toBe(
      error,
    )
    expect(pruneStatusForAccountIdsMock).not.toHaveBeenCalled()
    expect(
      (storageData.get(ACCOUNT_STORAGE_KEYS.ACCOUNTS) as AccountStorageConfig)
        .accounts,
    ).toEqual([account])
  })

  it("setAccountDisabled should fail closed for missing accounts", async () => {
    seedStorage([createAccount({ id: "present" })])

    await expect(
      accountStorage.setAccountDisabled("missing", true),
    ).resolves.toBe(false)
    expect(markAccountDisabledInStatusMock).not.toHaveBeenCalled()
  })

  it("updateSyncTime should persist a fresh last_sync_time for the target account", async () => {
    vi.useFakeTimers()
    const fixedNow = new Date("2026-03-30T12:34:56.000Z")

    try {
      const account = createAccount({
        id: "sync-target",
        last_sync_time: 1000,
        updated_at: 2000,
      })
      const otherAccount = createAccount({
        id: "sync-other",
        last_sync_time: 3000,
        updated_at: 4000,
      })
      seedStorage([account, otherAccount])

      vi.setSystemTime(fixedNow)

      expect(await accountStorage.updateSyncTime("sync-target")).toBe(true)

      const updatedTarget = await accountStorage.getAccountById("sync-target")
      const untouchedOther = await accountStorage.getAccountById("sync-other")

      expect(updatedTarget?.last_sync_time).toBe(fixedNow.getTime())
      expect(updatedTarget?.updated_at).toBe(fixedNow.getTime())
      expect(untouchedOther?.last_sync_time).toBe(3000)
      expect(untouchedOther?.updated_at).toBe(4000)
    } finally {
      vi.useRealTimers()
    }
  })

  it("getAllAccounts should fail closed when storage reads throw", async () => {
    storageHooks.beforeGet = async (key) => {
      if (key === ACCOUNT_STORAGE_KEYS.ACCOUNTS) {
        throw new Error("read failed")
      }
    }

    await expect(accountStorage.getAllAccounts()).resolves.toEqual([])
  })

  it("getAccountById should return null when the underlying read fails", async () => {
    storageHooks.beforeGet = async (key) => {
      if (key === ACCOUNT_STORAGE_KEYS.ACCOUNTS) {
        throw new Error("read failed")
      }
    }

    await expect(accountStorage.getAccountById("missing")).resolves.toBeNull()
  })

  it("isPinned should reflect pinned state after setPinnedList changes", async () => {
    const account = createAccount({ id: "pinned" })
    seedStorage([account])

    expect(await accountStorage.isPinned("pinned")).toBe(false)

    await accountStorage.setPinnedList(["pinned"])
    expect(await accountStorage.isPinned("pinned")).toBe(true)

    await accountStorage.unpinAccount("pinned")
    expect(await accountStorage.isPinned("pinned")).toBe(false)
  })

  it("unpinAccount should be a no-op when the account is already absent from the pinned list", async () => {
    storageData.set(ACCOUNT_STORAGE_KEYS.ACCOUNTS, {
      accounts: [createAccount({ id: "a-1" }), createAccount({ id: "a-2" })],
      bookmarks: [],
      pinnedAccountIds: ["a-1"],
      orderedAccountIds: [],
      last_updated: Date.now(),
    } satisfies AccountStorageConfig)

    await expect(accountStorage.unpinAccount("a-2")).resolves.toBe(true)
    expect(await accountStorage.getPinnedList()).toEqual(["a-1"])
  })

  it("resetExpiredCheckIns should clear outdated custom check-in flags", async () => {
    const staleAccount = createAccount({
      id: "stale",
      checkIn: {
        ...createCanonicalCheckIn(),
        customCheckIn: {
          url: "https://example.com/check",
          isCheckedInToday: true,
          lastCheckInDate: "2000-01-01",
        },
      },
    })

    const freshAccount = createAccount({
      id: "fresh",
      checkIn: {
        ...createCanonicalCheckIn(),
        customCheckIn: {
          url: "https://example.com/check",
          isCheckedInToday: true,
          lastCheckInDate: getDayKeyFromUnixSeconds(
            Math.floor(Date.now() / 1000),
          ),
        },
      },
    })

    seedStorage([staleAccount, freshAccount])

    await accountStorage.resetExpiredCheckIns()

    const accounts = await accountStorage.getAllAccounts()
    const updatedStale = accounts.find((acc) => acc.id === "stale")
    const updatedFresh = accounts.find((acc) => acc.id === "fresh")

    expect(updatedStale?.checkIn?.customCheckIn?.isCheckedInToday).toBe(false)
    expect(updatedStale?.checkIn?.customCheckIn?.lastCheckInDate).toBe(
      staleAccount.checkIn.customCheckIn?.lastCheckInDate,
    )
    expect(updatedFresh?.checkIn?.customCheckIn?.isCheckedInToday).toBe(true)
    expect(updatedFresh?.checkIn?.customCheckIn?.lastCheckInDate).toBe(
      freshAccount.checkIn.customCheckIn?.lastCheckInDate,
    )
  })

  it("resetExpiredCheckIns contains storage read failures", async () => {
    storageHooks.beforeGet = async (key) => {
      if (key === ACCOUNT_STORAGE_KEYS.ACCOUNTS) {
        throw new Error("reset read failed")
      }
    }

    await expect(accountStorage.resetExpiredCheckIns()).resolves.toBeUndefined()
    expect(mockLoggerError).toHaveBeenCalledWith(
      "重置签到状态失败",
      expect.any(Error),
    )
  })

  it("refreshAccount returns null for a missing account without calling an adapter", async () => {
    seedStorage([])

    await expect(
      accountStorage.refreshAccount("missing-refresh-account", true),
    ).resolves.toBeNull()
    expect(mockRefreshAccountData).not.toHaveBeenCalled()
  })

  it("refreshAccount should re-detect unknown site type and pass canonical check-in context", async () => {
    const protectionBypassExecution = userCommandExecution(
      PROTECTION_BYPASS_USER_COMMANDS.RefreshAccount,
    )
    const account = createAccount({
      id: "needs-detect",
      site_url: "https://foo.example.com",
      site_type: "unknown",
      cookieAuth: { sessionCookie: "stored-session-cookie" },
      checkIn: {} as any,
    })
    seedStorage([account])

    mockGetAccountSiteType.mockResolvedValue("one-api")
    await accountStorage.refreshAccount("needs-detect", true, {
      protectionBypassExecution,
    })

    const updatedAccount = await accountStorage.getAccountById("needs-detect")

    expect(mockGetAccountSiteType).toHaveBeenCalledWith(
      "https://foo.example.com",
      protectionBypassExecution,
    )
    expect(mockgetSiteTypeCapabilities).toHaveBeenCalledWith("one-api")
    expect(mockgetSiteTypeCapabilities).not.toHaveBeenCalledWith(
      SITE_TYPES.UNKNOWN,
    )
    expect(mockFetchSupportCheckIn).not.toHaveBeenCalled()
    expect(mockRefreshAccountData).toHaveBeenCalledWith(
      expect.objectContaining({
        protectionBypassExecution,
        siteType: "one-api",
        checkIn: expect.objectContaining({
          automaticExecutionEnabled: true,
          selection: { mode: "automatic" as const },
        }),
      }),
    )
    expect(updatedAccount?.site_type).toBe("one-api")
    expect(updatedAccount?.checkIn).not.toHaveProperty("enableDetection")
    expect(updatedAccount).not.toHaveProperty("protectionBypassExecution")
    expect(updatedAccount).not.toHaveProperty("tempWindowRequestSource")
  })

  it.each([
    { site_type: SITE_TYPES.ONE_API },
    { site_url: "https://corrected.example.invalid" },
  ])(
    "discards detection after a concurrent correction to %o",
    async (correction) => {
      const account = createAccount({
        id: "stale-detection",
        site_url: "https://detect.example.invalid",
        site_type: SITE_TYPES.UNKNOWN,
      })
      seedStorage([account])
      const detection = createDeferred<string>()
      mockGetAccountSiteType.mockReturnValueOnce(detection.promise)
      const pending = accountStorage.refreshAccount(account.id, true)
      await vi.waitFor(() =>
        expect(mockGetAccountSiteType).toHaveBeenCalledOnce(),
      )
      await accountStorage.updateAccount(account.id, correction, {
        userTimestampMode: AccountUpdateUserTimestampMode.Touch,
      })
      detection.resolve(SITE_TYPES.NEW_API)
      expect(await pending).toMatchObject({ refreshed: false })
      expect(await accountStorage.getAccountById(account.id)).toMatchObject({
        site_type: account.site_type,
        site_url: account.site_url,
        ...correction,
      })
      expect(mockRefreshAccountData).not.toHaveBeenCalled()
    },
  )

  it.each([SITE_TYPES.UNKNOWN, SITE_TYPES.NEW_API])(
    "skips adapter requests when disabled during detection returning %s",
    async (detectedType) => {
      const account = createAccount({
        id: "disabled-during-detection",
        site_url: "https://detect.example.invalid",
        site_type: SITE_TYPES.UNKNOWN,
      })
      seedStorage([account])
      mockGetAccountSiteType.mockImplementationOnce(async () => {
        await accountStorage.setAccountDisabled(account.id, true)
        return detectedType
      })
      const result = await accountStorage.refreshAccount(account.id, true)
      expect(mockRefreshAccountData).not.toHaveBeenCalled()
      expect(result?.refreshed).toBe(false)
      expect((await accountStorage.getAccountById(account.id))?.disabled).toBe(
        true,
      )
    },
  )

  it("continues the requested discovery and capture when another refresh persists the same detected type", async () => {
    const account = createAccount({
      id: "shared-detection",
      site_url: "https://detect.example.invalid",
      site_type: SITE_TYPES.UNKNOWN,
    })
    seedStorage([account])
    mockGetAccountSiteType.mockImplementationOnce(async () => {
      await accountStorage.updateAccount(
        account.id,
        { site_type: SITE_TYPES.NEW_API },
        {
          userTimestampMode: AccountUpdateUserTimestampMode.Preserve,
        },
      )
      return SITE_TYPES.NEW_API
    })
    const discover = vi
      .spyOn(postSaveDiscovery, "discoverSavedAccountCheckIn")
      .mockImplementationOnce(async (saved) => saved)
    const capture = vi
      .spyOn(dailyBalanceCapture, "maybeCaptureDailyBalanceSnapshot")
      .mockResolvedValueOnce(true)
    try {
      const result = await accountStorage.refreshAccount(account.id, true, {
        discoverCheckInAfterSave: true,
        includeTodayCashflow: true,
        balanceHistoryCaptureSource:
          DAILY_BALANCE_HISTORY_CAPTURE_SOURCES.Alarm,
      })
      expect(result?.refreshed).toBe(true)
      expect(mockRefreshAccountData).toHaveBeenCalledWith(
        expect.objectContaining({ includeTodayCashflow: true }),
      )
      expect(discover).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          id: account.id,
          site_type: SITE_TYPES.NEW_API,
        }),
        expect.anything(),
      )
      expect(capture).toHaveBeenCalledWith(
        expect.objectContaining({
          accountId: account.id,
          source: DAILY_BALANCE_HISTORY_CAPTURE_SOURCES.Alarm,
        }),
      )
    } finally {
      discover.mockRestore()
      capture.mockRestore()
    }
  })

  it("does not start a financial request when detected identity cannot be persisted", async () => {
    const account = createAccount({
      id: "detected-metadata-write-failure",
      site_url: "https://detect.example.invalid/path",
      site_type: SITE_TYPES.UNKNOWN,
    })
    seedStorage([account])
    mockGetAccountSiteType.mockResolvedValue(SITE_TYPES.NEW_API)
    const updateAccountSpy = vi
      .spyOn(accountStorage, "updateAccount")
      .mockResolvedValueOnce(false)

    try {
      const result = await accountStorage.refreshAccount(account.id, true)

      expect(result).toMatchObject({ refreshed: false })
      expect(mockRefreshAccountData).not.toHaveBeenCalled()
    } finally {
      updateAccountSpy.mockRestore()
    }
  })

  it("refreshAccount should skip disabled accounts and avoid network calls", async () => {
    const account = createAccount({
      id: "disabled-refresh",
      disabled: true,
      site_url: "https://disabled.example.com",
      site_type: "unknown",
      checkIn: {} as any,
    })
    seedStorage([account])

    const result = await accountStorage.refreshAccount("disabled-refresh", true)

    expect(result).toEqual(
      expect.objectContaining({
        refreshed: false,
        skippedReason: "account_disabled",
      }),
    )
    expect(mockGetAccountSiteType).not.toHaveBeenCalled()
    expect(mockgetSiteTypeCapabilities).not.toHaveBeenCalled()
    expect(mockFetchSupportCheckIn).not.toHaveBeenCalled()
    expect(mockRefreshAccountData).not.toHaveBeenCalled()
  })

  it("refreshAccount should probe disabled accounts when explicitly allowed and re-enable them on success", async () => {
    const account = createAccount({
      id: "disabled-revive",
      disabled: true,
      site_url: "https://revive.example.com",
      site_type: SITE_TYPES.UNKNOWN,
    })
    seedStorage([account])

    const result = await accountStorage.refreshAccount(
      "disabled-revive",
      true,
      {
        allowDisabled: true,
        reEnableOnSuccess: true,
      },
    )

    expect(mockFetchSupportCheckIn).not.toHaveBeenCalled()
    expect(mockRefreshAccountData).toHaveBeenCalledTimes(1)
    expect(result).toEqual(
      expect.objectContaining({
        refreshed: true,
        reEnabled: true,
      }),
    )
    const updatedAccount =
      await accountStorage.getAccountById("disabled-revive")
    expect(updatedAccount?.disabled).toBe(false)
  })

  it("refreshAccount should not report re-enabled when the persistence write fails", async () => {
    const account = createAccount({
      id: "disabled-persist-fail",
      disabled: true,
      site_url: "https://persist.example.com",
      site_type: SITE_TYPES.UNKNOWN,
      checkIn: createCanonicalCheckIn(),
    })
    seedStorage([account])

    let rejectedCommit = false
    storageHooks.beforeSet = async (key) => {
      if (
        key === ACCOUNT_STORAGE_KEYS.ACCOUNTS &&
        mockRefreshAccountData.mock.calls.length > 0
      ) {
        rejectedCommit = true
        throw new Error("storage write failed")
      }
    }

    try {
      const result = await accountStorage.refreshAccount(
        "disabled-persist-fail",
        true,
        {
          allowDisabled: true,
          reEnableOnSuccess: true,
        },
      )

      expect(mockRefreshAccountData).toHaveBeenCalledOnce()
      expect(rejectedCommit).toBe(true)
      expect(result).toBeNull()
      expect(
        (await accountStorage.getAccountById("disabled-persist-fail"))
          ?.disabled,
      ).toBe(true)
    } finally {
      storageHooks.beforeSet = async () => {}
    }
  })

  it("refreshAccount should skip network refreshes when the min interval has not elapsed", async () => {
    const fixedNow = new Date("2026-03-30T12:00:00.000Z")
    vi.useFakeTimers()

    try {
      vi.setSystemTime(fixedNow)
      storageData.set(USER_PREFERENCES_STORAGE_KEYS.USER_PREFERENCES, {
        ...DEFAULT_PREFERENCES,
        accountAutoRefresh: {
          ...DEFAULT_PREFERENCES.accountAutoRefresh,
          minInterval: 60,
        },
      })

      const account = createAccount({
        id: "too-soon",
        last_sync_time: fixedNow.getTime() - 15_000,
      })
      seedStorage([account])

      const result = await accountStorage.refreshAccount("too-soon", false)

      expect(result).toEqual(
        expect.objectContaining({
          refreshed: false,
          skippedReason: "interval_not_elapsed",
          account: expect.objectContaining({ id: "too-soon" }),
        }),
      )
      expect(mockRefreshAccountData).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it("refreshAccount should skip re-detection when site metadata is complete", async () => {
    const account = createAccount({
      id: "known-site",
      site_url: "https://bar.example.com",
      site_type: "one-api",
      checkIn: {
        automaticExecutionEnabled: true,
        methodKnowledge: { methods: {} },
        selection: { mode: "automatic" as const },
      },
    })
    seedStorage([account])

    await accountStorage.refreshAccount("known-site", true)

    expect(mockGetAccountSiteType).not.toHaveBeenCalled()
    expect(mockgetSiteTypeCapabilities).toHaveBeenCalledWith("one-api")
    expect(mockFetchSupportCheckIn).not.toHaveBeenCalled()
    expect(mockRefreshAccountData).toHaveBeenCalledWith(
      expect.objectContaining({ siteType: "one-api" }),
    )
    const updatedAccount = await accountStorage.getAccountById("known-site")
    expect(updatedAccount?.site_type).toBe("one-api")
    expect(updatedAccount?.checkIn).not.toHaveProperty("enableDetection")
  })

  it("updateAccountCheckInDraft preserves concurrently refreshed method knowledge and custom daily status", async () => {
    const latestAccount = createAccount({
      id: "check-in-draft",
      site_type: SITE_TYPES.NEW_API,
      configVersion: 7,
      checkIn: {
        automaticExecutionEnabled: true,
        methodKnowledge: {
          methods: {
            "new-api:daily-checkin": {
              detection: {
                outcome: "matched",
                evidence: { source: "compatibility_registration" },
              },
              status: {
                outcome: "known",
                today: "checked",
                evidence: { source: "probe", observedAt: 200 },
              },
            },
          },
        },
        selection: {
          mode: "automatic",
          methodId: "new-api:daily-checkin",
        },
        customCheckIn: {
          url: "https://old.example.invalid/check-in",
          isCheckedInToday: true,
          lastCheckInDate: "2026-08-10",
        },
      },
    } as any)
    latestAccount.configVersion = 7
    seedStorage([latestAccount])

    const success = await accountStorage.updateAccountCheckInDraft(
      latestAccount.id,
      {
        automaticExecutionEnabled: false,
        methodKnowledge: { methods: {} },
        selection: { mode: "manual" },
        customCheckIn: {
          url: "https://new.example.invalid/check-in",
          isCheckedInToday: false,
        },
      } as any,
    )

    expect(success).toBe(true)
    const updated = await accountStorage.getAccountById(latestAccount.id)
    expect(updated?.checkIn.automaticExecutionEnabled).toBe(false)
    expect(updated?.checkIn.selection).toEqual(latestAccount.checkIn.selection)
    expect(updated?.checkIn.methodKnowledge).toEqual(
      latestAccount.checkIn.methodKnowledge,
    )
    expect(updated?.checkIn.customCheckIn).toMatchObject({
      url: "https://new.example.invalid/check-in",
      isCheckedInToday: true,
      lastCheckInDate: "2026-08-10",
    })
  })

  it("commits trusted redetection knowledge and its automatic selection under the account lock", async () => {
    const account = createAccount({
      id: "redetected-check-in",
      site_type: SITE_TYPES.NEW_API,
      configVersion: 7,
      checkIn: {
        automaticExecutionEnabled: true,
        methodKnowledge: { methods: {} },
        selection: { mode: "automatic" },
      },
    } as any)
    seedStorage([account])

    const discovered = {
      ...account.checkIn,
      methodKnowledge: {
        lastFullDiscoveryAt: 200,
        methods: {
          "new-api:daily-checkin": {
            detection: {
              outcome: "matched" as const,
              evidence: { source: "probe" as const, observedAt: 200 },
            },
          },
        },
      },
      selection: {
        mode: "automatic" as const,
        methodId: "new-api:daily-checkin" as const,
      },
    }

    await expect(
      accountStorage.updateAccountCheckInDraft(account.id, discovered, {
        discoveryBaseSelection: { mode: "automatic" },
      }),
    ).resolves.toBe(true)

    const updated = await accountStorage.getAccountById(account.id)
    expect(updated?.checkIn.methodKnowledge).toEqual(discovered.methodKnowledge)
    expect(updated?.checkIn.selection).toEqual(discovered.selection)
  })

  it("commits redetection knowledge without replacing a concurrent manual selection", async () => {
    const account = createAccount({
      id: "concurrent-manual-check-in",
      site_type: SITE_TYPES.NEW_API,
      configVersion: 7,
      checkIn: {
        automaticExecutionEnabled: true,
        methodKnowledge: {
          methods: {
            "veloera:daily-checkin": {
              detection: {
                outcome: "matched",
                evidence: { source: "probe", observedAt: 250 },
              },
              status: {
                outcome: "known",
                today: "checked",
                evidence: { source: "probe", observedAt: 350 },
              },
            },
          },
        },
        selection: {
          mode: "manual",
          methodId: "veloera:daily-checkin",
        },
      },
    } as any)
    seedStorage([account])

    await expect(
      accountStorage.updateAccountCheckInDraft(
        account.id,
        {
          ...account.checkIn,
          methodKnowledge: {
            lastFullDiscoveryAt: 300,
            methods: {
              "new-api:daily-checkin": {
                detection: {
                  outcome: "unsupported",
                  evidence: { source: "probe", observedAt: 300 },
                },
              },
            },
          },
          selection: { mode: "automatic" },
        },
        { discoveryBaseSelection: { mode: "automatic" } },
      ),
    ).resolves.toBe(true)

    const updated = await accountStorage.getAccountById(account.id)
    expect(updated?.checkIn.methodKnowledge.lastFullDiscoveryAt).toBe(300)
    expect(
      updated?.checkIn.methodKnowledge.methods["veloera:daily-checkin"],
    ).toEqual(account.checkIn.methodKnowledge.methods["veloera:daily-checkin"])
    expect(updated?.checkIn.selection).toEqual(account.checkIn.selection)
  })

  it("does not apply an older automatic selection over newer discovery", async () => {
    const account = createAccount({
      id: "newer-concurrent-discovery",
      site_type: SITE_TYPES.NEW_API,
      configVersion: 7,
      checkIn: {
        automaticExecutionEnabled: true,
        methodKnowledge: {
          lastFullDiscoveryAt: 400,
          methods: {
            "new-api:daily-checkin": {
              detection: {
                outcome: "matched",
                evidence: { source: "probe", observedAt: 400 },
              },
            },
          },
        },
        selection: {
          mode: "automatic",
          methodId: "new-api:daily-checkin",
        },
      },
    } as any)
    seedStorage([account])

    await expect(
      accountStorage.updateAccountCheckInDraft(
        account.id,
        {
          ...account.checkIn,
          methodKnowledge: {
            lastFullDiscoveryAt: 300,
            methods: {
              "new-api:daily-checkin": {
                detection: {
                  outcome: "unsupported",
                  evidence: { source: "probe", observedAt: 300 },
                },
              },
            },
          },
          selection: {
            mode: "automatic",
            methodId: "veloera:daily-checkin",
          },
        },
        { discoveryBaseSelection: account.checkIn.selection },
      ),
    ).resolves.toBe(true)

    const updated = await accountStorage.getAccountById(account.id)
    expect(updated?.checkIn.methodKnowledge).toEqual(
      account.checkIn.methodKnowledge,
    )
    expect(updated?.checkIn.selection).toEqual(account.checkIn.selection)
  })

  it("updateAccountCheckInDraft removes a cleared custom check-in URL", async () => {
    const account = createAccount({
      id: "remove-custom-check-in",
      site_type: SITE_TYPES.NEW_API,
      checkIn: {
        automaticExecutionEnabled: true,
        methodKnowledge: { methods: {} },
        selection: { mode: "automatic" },
        customCheckIn: {
          url: "https://example.invalid/check-in",
          isCheckedInToday: true,
        },
      },
    })
    seedStorage([account])

    await expect(
      accountStorage.updateAccountCheckInDraft(account.id, {
        ...account.checkIn,
        customCheckIn: undefined,
      }),
    ).resolves.toBe(true)

    const updated = await accountStorage.getAccountById(account.id)
    expect(updated?.checkIn.customCheckIn).toBeUndefined()
  })

  it.each(["clear", "manual"] as const)(
    "preserves a route %s made after saved-account discovery started",
    async (edit) => {
      const methodId = "new-api:daily-checkin" as const
      const account = createAccount({
        site_type: SITE_TYPES.NEW_API,
        checkIn: {
          automaticExecutionEnabled: true,
          selection: { mode: "automatic" },
          methodKnowledge: { methods: {}, lastFullDiscoveryAt: 100 },
          routeOverrides: {
            [methodId]: {
              path: "/api/user/old",
              source: "discovery",
              observedAt: 1,
            },
          },
        },
      })
      seedStorage([account])
      const routes =
        edit === "clear"
          ? undefined
          : {
              [methodId]: {
                path: "/api/user/manual",
                source: "manual" as const,
                observedAt: 3,
              },
            }
      await accountStorage.updateAccountCheckInDraft(account.id, {
        ...account.checkIn,
        routeOverrides: routes,
      })
      await accountStorage.completeUserCheckInDiscovery(account, {
        ...account.checkIn,
        methodKnowledge: { methods: {}, lastFullDiscoveryAt: 200 },
        routeOverrides: {
          [methodId]: {
            path: "/api/user/new",
            source: "discovery",
            observedAt: 2,
          },
        },
      })
      expect(
        (await accountStorage.getAccountById(account.id))?.checkIn
          .routeOverrides,
      ).toEqual(routes)
    },
  )

  it("commits a verified route from foreground discovery and rejects obsolete route observations", async () => {
    const account = createAccount({
      site_type: SITE_TYPES.NEW_API,
      configVersion: 7,
      checkIn: {
        automaticExecutionEnabled: true,
        selection: { mode: "automatic" },
        methodKnowledge: { methods: {}, lastFullDiscoveryAt: 100 },
      },
    })
    seedStorage([account])
    const discovered = {
      ...account.checkIn,
      methodKnowledge: { methods: {}, lastFullDiscoveryAt: 200 },
      routeOverrides: {
        "new-api:daily-checkin": {
          path: "/api/learned",
          source: "discovery" as const,
          observedAt: 2,
        },
      },
    }
    const completed = await accountStorage.completeUserCheckInDiscovery(
      account,
      discovered,
    )
    expect(completed?.applied).toBe(true)
    expect(
      (await accountStorage.getAccountById(account.id))?.checkIn.routeOverrides,
    ).toEqual(discovered.routeOverrides)
    const snapshot = completed!.account
    for (const edit of [
      { path: "/api/learned", source: "manual" as const, observedAt: 2 },
      { path: "/api/learned", source: "discovery" as const, observedAt: 3 },
    ]) {
      await accountStorage.updateAccountCheckInDraft(account.id, {
        ...snapshot.checkIn,
        routeOverrides: { "new-api:daily-checkin": edit },
      })
      expect(
        (
          await accountStorage.completeUserCheckInDiscovery(snapshot, {
            ...discovered,
            methodKnowledge: { methods: {}, lastFullDiscoveryAt: 300 },
          })
        )?.applied,
      ).toBe(false)
      expect(
        (await accountStorage.getAccountById(account.id))?.checkIn
          .routeOverrides?.["new-api:daily-checkin"],
      ).toEqual(edit)
    }
  })

  it("persists a native page edit and clear through the atomic account editor save", async () => {
    const account = createAccount({ site_type: SITE_TYPES.NEW_API })
    seedStorage([account])
    await accountStorage.updateAccountWithCheckInDraft(
      account.id,
      {},
      { ...account.checkIn, nativePagePath: "/invite" },
      { userTimestampMode: AccountUpdateUserTimestampMode.Touch },
    )
    const saved = await accountStorage.getAccountById(account.id)
    expect(saved?.checkIn.nativePagePath).toBe("/invite")
    await accountStorage.updateAccountWithCheckInDraft(
      account.id,
      {},
      { ...saved!.checkIn, nativePagePath: undefined },
      { userTimestampMode: AccountUpdateUserTimestampMode.Touch },
    )
    expect(
      (await accountStorage.getAccountById(account.id))?.checkIn.nativePagePath,
    ).toBeUndefined()
  })

  describe("Xiaoen check-in evidence after an account edit", () => {
    const methodId = AUTO_CHECKIN_METHOD_IDS.XiaoenDailyCheckIn
    const free = "https://free.supxh.xin"
    const go = "https://go.toter.me"
    const checkIn: SiteAccount["checkIn"] = {
      automaticExecutionEnabled: false,
      selection: { mode: "manual", methodId },
      methodKnowledge: {
        lastFullDiscoveryAt: 100,
        methods: {
          [methodId]: {
            detection: {
              outcome: "matched",
              evidence: { source: "probe", observedAt: 100 },
            },
            status: {
              outcome: "known",
              today: "checked",
              evidence: { source: "probe", observedAt: 100 },
            },
          },
        },
      },
    }

    async function edit(
      from: string,
      to: string,
      original: SiteAccount["checkIn"],
      discovery?: SiteAccount["checkIn"],
      refreshed?: SiteAccount["checkIn"],
    ) {
      const account = createAccount({
        site_type: SITE_TYPES.XIAOEN,
        site_url: from,
        authType: AuthTypeEnum.Cookie,
        checkIn: original,
      })
      seedStorage([account])
      expect(
        await accountMutations.updateAccountWithCheckInDraft(
          account.id,
          { site_url: to },
          discovery ?? original,
          {
            userTimestampMode: AccountUpdateUserTimestampMode.Touch,
            discoveryBaseSelection: discovery && original.selection,
            refreshed,
          },
        ),
      ).toBe(true)
      return (await accountStorage.getAccountById(account.id))?.checkIn
    }

    it.each([
      [free + ":443/dashboard?view=account", true],
      ["free.supxh.xin", true],
      ["go.toter.me", false],
      ["http://free.supxh.xin", false],
      [free + ":8443", false],
    ] as const)(
      "scopes the last confirmed result to the saved origin of %s",
      async (url, sameOrigin) => {
        const original = replaceCheckInMethodStatus({
          config: checkIn,
          methodId,
          status: { outcome: "unknown", attemptedAt: 200, reason: "network" },
        })
        expect(
          original.methodKnowledge.methods[methodId]?.status,
        ).toMatchObject({ lastKnown: { today: "checked" } })
        expect(await edit(free, url, original)).toEqual({
          ...original,
          methodKnowledge: sameOrigin
            ? original.methodKnowledge
            : { methods: {} },
        })
      },
    )

    it.each([true, false])(
      "keeps only confirmed destination evidence after redetection (confirmed: %s)",
      async (confirmed) => {
        const evidence = { source: "probe", observedAt: 200 } as const
        const draft = mergeCheckInDiscoveryResults({
          config: checkIn,
          candidateMethodIds: [methodId],
          completedAt: evidence.observedAt,
          detections: {
            [methodId]: confirmed
              ? { outcome: "matched", evidence }
              : {
                  outcome: "unknown",
                  attemptedAt: evidence.observedAt,
                  reason: "network",
                },
          },
          statuses: confirmed
            ? {
                [methodId]: {
                  outcome: "known",
                  today: "not_checked",
                  evidence,
                },
              }
            : {},
        })
        const refreshed = replaceCheckInMethodStatus({
          config: draft,
          methodId,
          status: {
            outcome: "known",
            today: "checked",
            evidence: { source: "probe", observedAt: 300 },
          },
        })
        expect(await edit(go, free, checkIn, draft, refreshed)).toEqual({
          ...checkIn,
          methodKnowledge: {
            lastFullDiscoveryAt: 200,
            methods: {
              [methodId]: {
                detection: {
                  outcome: "matched",
                  evidence: {
                    source: "probe",
                    observedAt: confirmed ? 200 : 300,
                  },
                },
                status: refreshed.methodKnowledge.methods[methodId]?.status,
              },
            },
          },
        })
        if (!confirmed) {
          expect(await edit(go, free, checkIn, draft, checkIn)).toEqual({
            ...checkIn,
            methodKnowledge: { methods: {} },
          })
        }
        expect(await edit(go, free, checkIn, draft)).toEqual({
          ...checkIn,
          methodKnowledge: confirmed ? draft.methodKnowledge : { methods: {} },
        })
      },
    )
  })

  it("keeps account fields and the check-in draft unchanged when their atomic save fails", async () => {
    const account = createAccount({
      id: "atomic-dialog-save",
      notes: "before",
      site_type: SITE_TYPES.NEW_API,
      checkIn: {
        automaticExecutionEnabled: true,
        methodKnowledge: {
          methods: {
            "new-api:daily-checkin": {
              detection: {
                outcome: "matched",
                evidence: { source: "compatibility_registration" },
              },
            },
          },
        },
        selection: {
          mode: "automatic",
          methodId: "new-api:daily-checkin",
        },
      },
    } as any)
    seedStorage([account])
    storageHooks.beforeSet = async (key) => {
      if (key === ACCOUNT_STORAGE_KEYS.ACCOUNTS) {
        throw new Error("storage unavailable")
      }
    }

    const success = await accountStorage.updateAccountWithCheckInDraft(
      account.id,
      { notes: "after" },
      {
        automaticExecutionEnabled: false,
        methodKnowledge: { methods: {} },
        selection: { mode: "automatic" },
      },
      { userTimestampMode: AccountUpdateUserTimestampMode.Touch },
    )

    expect(success).toBe(false)
    const persisted = storageData.get(ACCOUNT_STORAGE_KEYS.ACCOUNTS)
      .accounts[0] as SiteAccount
    expect(persisted.notes).toBe("before")
    expect(persisted.checkIn.automaticExecutionEnabled).toBe(true)
    expect(persisted.checkIn.methodKnowledge).toEqual(
      account.checkIn.methodKnowledge,
    )
  })

  it.each([
    { account_info: { access_token: "replacement-token" } },
    { account_info: { id: "another-user" } },
    { site_url: "https://another.example" },
    { site_type: SITE_TYPES.VELOERA },
    {
      authType: AuthTypeEnum.Cookie,
      cookieAuth: { sessionCookie: "replacement-session" },
    },
  ])(
    "invalidates discovery completion when saved check-in credentials change (%j)",
    async (updates) => {
      const account = createAccount({
        site_type: SITE_TYPES.NEW_API,
        checkIn: {
          automaticExecutionEnabled: true,
          selection: { mode: "manual", methodId: "new-api:daily-checkin" },
          routeOverrides: {
            "new-api:daily-checkin": {
              path: "/api/manual",
              source: "manual",
              observedAt: 1,
            },
            "veloera:daily-checkin": {
              path: "/api/learned",
              source: "discovery",
              observedAt: 1,
            },
          },
          methodKnowledge: {
            methods: {
              [AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn]: {
                detection: {
                  outcome: "matched",
                  evidence: { source: "probe", observedAt: 100 },
                },
                status: {
                  outcome: "known",
                  today: "checked",
                  evidence: { source: "probe", observedAt: 100 },
                },
              },
            },
            lastFullDiscoveryAt: 100,
            lastAutomaticDiscoveryAttemptAt: 100,
          },
        },
      })
      seedStorage([account])
      await accountMutations.updateAccountWithCheckInDraft(
        account.id,
        updates,
        account.checkIn,
        { userTimestampMode: AccountUpdateUserTimestampMode.Touch },
      )
      const updated = await accountStorage.getAccountById(account.id)
      expect(
        updated?.checkIn.methodKnowledge.lastFullDiscoveryAt,
      ).toBeUndefined()
      expect(
        updated?.checkIn.methodKnowledge.lastAutomaticDiscoveryAttemptAt,
      ).toBeUndefined()
      expect(updated?.checkIn.methodKnowledge.methods).toEqual(
        account.checkIn.methodKnowledge.methods,
      )
      expect(updated?.checkIn.selection).toEqual(account.checkIn.selection)
      expect(updated?.checkIn.routeOverrides).toEqual(
        "site_url" in updates
          ? undefined
          : {
              "new-api:daily-checkin": {
                path: "/api/manual",
                source: "manual",
                observedAt: 1,
              },
            },
      )
    },
  )

  it("refreshAccount merges status into a newer dialog save inside the storage lock", async () => {
    const account = createAccount({
      id: "refresh-dialog-race",
      site_type: SITE_TYPES.NEW_API,
      checkIn: {
        automaticExecutionEnabled: true,
        methodKnowledge: {
          methods: {
            "new-api:daily-checkin": {
              detection: {
                outcome: "matched",
                evidence: { source: "compatibility_registration" },
              },
              status: {
                outcome: "known",
                today: "not_checked",
                evidence: { source: "probe", observedAt: 100 },
              },
            },
          },
        },
        selection: {
          mode: "automatic",
          methodId: "new-api:daily-checkin",
        },
        customCheckIn: { url: "https://old.example.invalid/check-in" },
      },
    } as any)
    account.configVersion = 7
    seedStorage([account])

    // A failed readback must retain the adapter's observation and newer edits.
    server.use(
      http.get(`${account.site_url}/api/user/checkin`, () =>
        HttpResponse.json({}, { status: 503 }),
      ),
      http.get(`${account.site_url}/api/status`, () =>
        HttpResponse.json({ success: true, data: { checkin_enabled: true } }),
      ),
    )

    const deferred = createDeferred<any>()
    mockRefreshAccountData.mockReturnValueOnce(deferred.promise)
    const refreshPromise = accountStorage.refreshAccount(account.id, true)
    await vi.waitFor(() => expect(mockRefreshAccountData).toHaveBeenCalled())

    await accountStorage.updateAccountCheckInDraft(account.id, {
      ...account.checkIn,
      automaticExecutionEnabled: false,
      customCheckIn: { url: "https://new.example.invalid/check-in" },
    })

    deferred.resolve({
      success: true,
      data: {
        quota: 0,
        today_prompt_tokens: 0,
        today_completion_tokens: 0,
        today_quota_consumption: 0,
        today_requests_count: 0,
        today_income: 0,
        checkIn: {
          ...account.checkIn,
          methodKnowledge: {
            methods: {
              "new-api:daily-checkin": {
                ...account.checkIn.methodKnowledge.methods[
                  "new-api:daily-checkin"
                ],
                status: {
                  outcome: "known",
                  today: "checked",
                  evidence: { source: "probe", observedAt: 300 },
                },
              },
            },
          },
        },
      },
      healthStatus: {
        status: SiteHealthStatus.Healthy,
        message: "",
      },
    })
    await refreshPromise

    const updated = await accountStorage.getAccountById(account.id)
    expect(updated?.checkIn.automaticExecutionEnabled).toBe(false)
    expect(updated?.checkIn.customCheckIn?.url).toBe(
      "https://new.example.invalid/check-in",
    )
    expect(
      updated?.checkIn.methodKnowledge.methods["new-api:daily-checkin"]?.status,
    ).toMatchObject({
      outcome: "unknown",
      lastKnown: {
        outcome: "known",
        today: "checked",
        evidence: { observedAt: 300 },
      },
    })
  })

  it.each([
    { automaticExecutionEnabled: false, adapterReadsStatus: false },
    { automaticExecutionEnabled: true, adapterReadsStatus: false },
    { automaticExecutionEnabled: false, adapterReadsStatus: true },
  ])(
    "refreshAccount persists today's selected status (automatic: $automaticExecutionEnabled, adapter readback: $adapterReadsStatus)",
    async ({ automaticExecutionEnabled, adapterReadsStatus }) => {
      const observedAt = Date.now() - 86_400_000
      const account = createAccount({
        id: "common-checkin-refresh",
        site_type: SITE_TYPES.NEW_API,
        checkIn: {
          automaticExecutionEnabled,
          selection: { mode: "automatic", methodId: "new-api:daily-checkin" },
          methodKnowledge: {
            methods: {
              "new-api:daily-checkin": {
                detection: {
                  outcome: "matched",
                  evidence: { source: "probe", observedAt },
                },
                status: {
                  outcome: "known",
                  availability: "enabled",
                  today: "not_checked",
                  evidence: { source: "probe", observedAt },
                },
              },
            },
          },
        },
      })
      seedStorage([account])
      if (adapterReadsStatus) {
        mockgetSiteTypeCapabilities.mockReturnValue({
          account: { refresh: { refreshAccount: refreshNewApiAccountData } },
        })
      }
      const readStatus = vi.fn(() =>
        HttpResponse.json({
          success: true,
          data: { enabled: true, stats: { checked_in_today: true } },
        }),
      )
      const claim = vi.fn(() => HttpResponse.json({ success: true }))
      server.use(
        http.get(`${account.site_url}/api/user/self`, () =>
          HttpResponse.json({ success: true, data: { quota: 123 } }),
        ),
        http.get(`${account.site_url}/api/user/checkin`, readStatus),
        http.post(`${account.site_url}/api/user/checkin`, claim),
      )
      expect(
        isSelectedCheckInStatusCurrent({
          checkIn: account.checkIn,
          siteType: account.site_type,
        }),
      ).toBe(false)
      const result = await accountStorage.refreshAccount(account.id, true, {
        includeTodayCashflow: false,
      })
      const updated = await accountStorage.getAccountById(account.id)
      expect(result?.refreshed).toBe(true)
      expect(
        updated?.checkIn.methodKnowledge.methods["new-api:daily-checkin"]
          ?.status,
      ).toMatchObject({ outcome: "known", today: "checked" })
      expect(
        isSelectedCheckInStatusCurrent({
          checkIn: updated!.checkIn,
          siteType: account.site_type,
        }),
      ).toBe(true)
      expect(updated?.checkIn.automaticExecutionEnabled).toBe(
        automaticExecutionEnabled,
      )
      expect(readStatus).toHaveBeenCalledOnce()
      expect(claim).not.toHaveBeenCalled()
    },
  )

  it.each([false, true])(
    "refreshAccount reads Daya status once without automatic execution (read failure: %s)",
    async (readFails) => {
      installCookieTransport("daya_sid", "api.dayaai.com")
      try {
        const observedAt = Date.now() - 86_400_000
        const account = createAccount({
          id: "daya-common-refresh",
          site_url: "https://api.dayaai.com",
          site_type: SITE_TYPES.DAYA,
          authType: AuthTypeEnum.Cookie,
          checkIn: {
            automaticExecutionEnabled: false,
            selection: { mode: "automatic", methodId: "daya:daily-checkin" },
            methodKnowledge: {
              methods: {
                "daya:daily-checkin": {
                  detection: {
                    outcome: "matched",
                    evidence: { source: "probe", observedAt },
                  },
                  status: {
                    outcome: "known",
                    availability: "enabled",
                    today: "not_checked",
                    evidence: { source: "probe", observedAt },
                  },
                },
              },
            },
          },
        })
        seedStorage([account])
        mockgetSiteTypeCapabilities.mockReturnValue(dayaCapabilities)
        const overview = vi.fn(() =>
          readFails
            ? HttpResponse.json({}, { status: 503 })
            : HttpResponse.json({
                code: 0,
                data: { daily_check_in: { claimable: false } },
              }),
        )
        const claim = vi.fn(() => HttpResponse.json({ code: 0, data: {} }))
        server.use(
          http.get(`${account.site_url}/api/v1/auth/me`, () =>
            HttpResponse.json({
              code: 0,
              data: {
                id: 1,
                username: "tester",
                balance: 3.5,
                status: "active",
              },
            }),
          ),
          http.get(`${account.site_url}/api/v1/rewards/overview`, overview),
          http.post(`${account.site_url}/api/v1/rewards/check-in`, claim),
        )
        const refreshResult = await accountStorage.refreshAccount(
          account.id,
          true,
          {
            includeTodayCashflow: false,
          },
        )
        expect(refreshResult?.checkInStatusRefreshOutcome).toBe(
          readFails ? "unavailable" : "read",
        )
        const updated = await accountStorage.getAccountById(account.id)
        expect(
          updated?.checkIn.methodKnowledge.methods["daya:daily-checkin"]
            ?.status,
        ).toMatchObject(
          readFails
            ? { outcome: "unknown", reason: "source_unavailable" }
            : { outcome: "known", today: "checked" },
        )
        expect(
          isSelectedCheckInStatusCurrent(
            accountStorage.convertToDisplayData(updated!),
          ),
        ).toBe(!readFails)
        expect(
          updated?.account_info.balance?.positions[0]?.amount,
        ).toMatchObject({ status: "known", value: "3.5" })
        expect(updated?.account_info.balance?.positions[0]?.asset).toEqual({
          kind: "currency",
          code: "USD",
        })
        expect(overview).toHaveBeenCalledOnce()
        expect(claim).not.toHaveBeenCalled()
        expect(updated?.checkIn.automaticExecutionEnabled).toBe(false)
      } finally {
        vi.restoreAllMocks()
        // The cookie fixture spies on a mock; restore its default permission state too.
        vi.mocked(browser.permissions.contains).mockResolvedValue(false)
      }
    },
  )

  it.each([false, true])(
    "refreshAccount reads PM-API status once without automatic execution (read failure: %s)",
    async (readFails) => {
      try {
        const observedAt = Date.now() - 86_400_000
        const account = createAccount({
          id: "pmapi-common-refresh",
          site_url: "https://pmcat.top",
          site_type: SITE_TYPES.PMAPI,
          authType: AuthTypeEnum.AccessToken,
          account_info: {
            ...createAccount({
              id: "pmapi-common-refresh",
              site_url: "https://pmcat.top",
              site_type: SITE_TYPES.PMAPI,
            }).account_info,
            id: "10171",
            access_token: "pm-console-token",
          },
          checkIn: {
            automaticExecutionEnabled: false,
            selection: { mode: "automatic", methodId: "pmapi:daily-checkin" },
            methodKnowledge: {
              methods: {
                "pmapi:daily-checkin": {
                  detection: {
                    outcome: "matched",
                    evidence: { source: "probe", observedAt },
                  },
                  status: {
                    outcome: "known",
                    availability: "enabled",
                    today: "not_checked",
                    evidence: { source: "probe", observedAt },
                  },
                },
              },
            },
          },
        })
        seedStorage([account])
        mockgetSiteTypeCapabilities.mockReturnValue(pmApiCapabilities)
        // The identity route serves both account data and the status readback;
        // a read failure is injected only from the status probe onward.
        let identityCalls = 0
        const identity = vi.fn(() => {
          identityCalls += 1
          return readFails && identityCalls > 1
            ? HttpResponse.json({}, { status: 503 })
            : HttpResponse.json({
                success: true,
                message: "",
                data: {
                  id: 10171,
                  username: "tester",
                  quota: 1_250_000,
                  used_quota: 0,
                  checked_in_today: false,
                },
              })
        })
        const claim = vi.fn(() =>
          HttpResponse.json({ success: true, data: { quota: 50_000 } }),
        )
        server.use(
          // The status readback is a two-step probe: the deployment's status
          // first, then the account's own identity.
          http.get(`${account.site_url}/api/status`, () =>
            HttpResponse.json({
              success: true,
              data: { checkin_enabled: true },
            }),
          ),
          http.get(`${account.site_url}/api/me`, identity),
          http.post(`${account.site_url}/api/me/checkin`, claim),
        )
        const refreshResult = await accountStorage.refreshAccount(
          account.id,
          true,
          {
            includeTodayCashflow: false,
          },
        )
        expect(refreshResult?.checkInStatusRefreshOutcome).toBe(
          readFails ? "unavailable" : "read",
        )
        const updated = await accountStorage.getAccountById(account.id)
        expect(
          updated?.checkIn.methodKnowledge.methods["pmapi:daily-checkin"]
            ?.status,
        ).toMatchObject(
          readFails
            ? { outcome: "unknown", reason: "source_unavailable" }
            : { outcome: "known", today: "not_checked" },
        )
        expect(
          isSelectedCheckInStatusCurrent(
            accountStorage.convertToDisplayData(updated!),
          ),
        ).toBe(!readFails)
        // The adapter records the documented USD amount, independently of check-in status.
        expect(
          updated?.account_info.balance?.positions[0]?.amount,
        ).toMatchObject({ status: "known", value: "2.5" })
        expect(updated?.account_info.balance?.positions[0]?.asset).toEqual({
          kind: "currency",
          code: "USD",
        })
        expect(claim).not.toHaveBeenCalled()
        expect(updated?.checkIn.automaticExecutionEnabled).toBe(false)
      } finally {
        vi.restoreAllMocks()
      }
    },
  )

  it("refreshAccount reads a Sub2API method with the recovered credentials before persisting status", async () => {
    const observedAt = Date.now() - 86_400_000
    const account = createAccount({
      id: "sub2api-status-recovery",
      site_type: SITE_TYPES.SUB2API,
      checkIn: {
        automaticExecutionEnabled: false,
        selection: {
          mode: "manual",
          methodId: "freeapi:daily-checkin",
        },
        methodKnowledge: {
          methods: {
            "freeapi:daily-checkin": {
              detection: {
                outcome: "matched",
                evidence: { source: "probe", observedAt },
              },
              status: {
                outcome: "known",
                availability: "enabled",
                today: "not_checked",
                evidence: { source: "probe", observedAt },
              },
            },
          },
        },
      },
    })
    seedStorage([account])
    mockRefreshAccountData.mockImplementationOnce(async (request) => {
      // Native recovery persists its pair through the supplied session before
      // returning account data; status readback must observe that same pair.
      await getSub2ApiAuthSession(request)?.persistAuthUpdate(account.id, {
        accessToken: "recovered-token",
        refreshToken: "recovered-refresh",
        expectedOrigin: account.site_url,
        expectedUserId: account.account_info.id,
      })
      return {
        success: true,
        data: { quota: 123, checkIn: request.checkIn },
        authUpdate: {
          accessToken: "recovered-token",
          sub2apiAuth: { refreshToken: "recovered-refresh" },
        },
        healthStatus: { status: SiteHealthStatus.Healthy, message: "" },
      }
    })
    let authorization: string | null = null
    const readStatus = vi.fn(({ request }: { request: Request }) => {
      authorization = request.headers.get("authorization")
      return HttpResponse.json({
        code: 0,
        message: "success",
        data: {
          enabled: true,
          checked_in_today: true,
          min_amount: 0.01,
          max_amount: 0.1,
        },
      })
    })
    const claim = vi.fn(() => HttpResponse.json({ code: 0, data: {} }))
    server.use(
      http.get(`${account.site_url}/api/v1/user/checkin`, readStatus),
      http.post(`${account.site_url}/api/v1/user/checkin`, claim),
    )
    const refreshResult = await accountStorage.refreshAccount(account.id, true)
    const updated = await accountStorage.getAccountById(account.id)
    expect(updated?.health).toMatchObject({ status: SiteHealthStatus.Healthy })
    expect(refreshResult?.refreshed).toBe(true)
    expect(readStatus).toHaveBeenCalledOnce()
    expect(authorization).toBe("Bearer recovered-token")
    expect(
      updated?.checkIn.methodKnowledge.methods["freeapi:daily-checkin"]?.status,
    ).toMatchObject({ outcome: "known", today: "checked" })
    expect(updated?.checkIn.selection).toEqual(account.checkIn.selection)
    expect(updated?.checkIn.automaticExecutionEnabled).toBe(false)
    expect(updated?.account_info.access_token).toBe("recovered-token")
    expect(updated?.sub2apiAuth?.refreshToken).toBe("recovered-refresh")
    expect(claim).not.toHaveBeenCalled()
  })

  it.each(["no-selection", "no-readback", "failed-account-refresh"])(
    "refreshAccount does not issue a check-in request for %s",
    async (scenario) => {
      const observedAt = Date.now() - 86_400_000
      const account = createAccount({
        id: "unavailable-status-refresh",
        site_type: SITE_TYPES.ANYROUTER,
        checkIn: {
          automaticExecutionEnabled: false,
          selection: {
            mode: "automatic",
            ...(scenario === "no-selection"
              ? {}
              : { methodId: "anyrouter:daily-checkin" as const }),
          },
          methodKnowledge: {
            methods:
              scenario === "no-selection"
                ? {}
                : {
                    "anyrouter:daily-checkin": {
                      detection: {
                        outcome: "matched",
                        evidence: { source: "probe", observedAt },
                      },
                      status: {
                        outcome: "known",
                        availability: "enabled",
                        today: "checked",
                        evidence: { source: "probe", observedAt },
                      },
                    },
                  },
          },
        },
      })
      seedStorage([account])
      if (scenario === "failed-account-refresh") {
        mockRefreshAccountData.mockResolvedValueOnce({
          success: false,
          healthStatus: { status: SiteHealthStatus.Error, message: "Failed" },
        })
      }
      const unexpectedRequest = vi.fn(() =>
        HttpResponse.json({}, { status: 500 }),
      )
      server.use(http.all("*", unexpectedRequest))
      await accountStorage.refreshAccount(account.id, true)
      const updated = await accountStorage.getAccountById(account.id)
      expect(updated?.checkIn).toEqual(account.checkIn)
      expect(
        isSelectedCheckInStatusCurrent(
          accountStorage.convertToDisplayData(updated!),
        ),
      ).toBe(false)
      expect(unexpectedRequest).not.toHaveBeenCalled()
    },
  )

  it("refreshAccount should not invoke the legacy check-in support probe", async () => {
    const account = createAccount({
      id: "support-check-fails",
      site_url: "https://support.example.com",
      site_type: "one-api",
      checkIn: createCanonicalCheckIn(),
    })
    seedStorage([account])

    const result = await accountStorage.refreshAccount(
      "support-check-fails",
      true,
    )
    const updatedAccount = await accountStorage.getAccountById(
      "support-check-fails",
    )

    expect(result).toEqual(
      expect.objectContaining({
        refreshed: true,
      }),
    )
    expect(mockFetchSupportCheckIn).not.toHaveBeenCalled()
    expect(mockRefreshAccountData).toHaveBeenCalledWith(
      expect.objectContaining({
        checkIn: expect.objectContaining({
          automaticExecutionEnabled: true,
        }),
        siteType: "one-api",
      }),
    )
    expect(updatedAccount?.health?.status).toBe(SiteHealthStatus.Healthy)
  })

  it.each([SITE_TYPES.NEW_API, SITE_TYPES.SUB2API, SITE_TYPES.KIMI_GLOBAL])(
    "refresh preserves newer credentials for %s",
    async (siteType) => {
      const account = createAccount({ site_type: siteType })
      seedStorage([account])
      const deferred = createDeferred<any>()
      mockRefreshAccountData.mockReturnValueOnce(deferred.promise)
      const pending = accountStorage.refreshAccount(account.id, true)
      await vi.waitFor(() => expect(mockRefreshAccountData).toHaveBeenCalled())
      expect(
        await accountStorage.updateAccount(
          account.id,
          {
            account_info: {
              access_token: "newer-token",
              username: "edited-name",
            },
          },
          { userTimestampMode: AccountUpdateUserTimestampMode.Touch },
        ),
      ).toBe(true)
      const balance = setReportedUsd(createAccount(), "0.000246")
      const inputBalance = structuredClone(balance)
      deferred.resolve({
        success: true,
        data: { balance },
        healthStatus: { status: SiteHealthStatus.Healthy, message: "ok" },
        authUpdate: {
          accessToken: "obsolete-token",
          username: "obsolete-name",
        },
      })
      await pending
      const updated = await accountStorage.getAccountById(account.id)
      expect(updated?.account_info.access_token).toBe("newer-token")
      expect(updated?.account_info.username).toBe("edited-name")
      expect(updated?.account_info.balance).toMatchObject({
        ...balance,
        coverage: FINANCIAL_COVERAGE.Partial,
        positions: expect.arrayContaining(balance.positions),
      })
      expect(
        updated?.account_info.balance?.positions.filter(
          ({ amount }) => amount.source.kind !== EVIDENCE_KINDS.Legacy,
        ),
      ).toEqual(balance.positions)
      expect(balance).toEqual(inputBalance)
    },
  )

  it("refresh preserves a username edited without changing credentials", async () => {
    const account = createAccount()
    seedStorage([account])
    const deferred = createDeferred<any>()
    mockRefreshAccountData.mockReturnValueOnce(deferred.promise)
    const pending = accountStorage.refreshAccount(account.id, true)
    await vi.waitFor(() => expect(mockRefreshAccountData).toHaveBeenCalled())
    await accountStorage.updateAccount(
      account.id,
      { account_info: { username: "edited-name" } },
      { userTimestampMode: AccountUpdateUserTimestampMode.Touch },
    )
    deferred.resolve({
      success: true,
      data: { quota: 123 },
      healthStatus: { status: SiteHealthStatus.Healthy, message: "ok" },
      authUpdate: { accessToken: "rotated-token", username: "old-name" },
    })
    await pending
    const updated = await accountStorage.getAccountById(account.id)
    expect(updated?.account_info.username).toBe("edited-name")
    expect(updated?.account_info.access_token).toBe("rotated-token")
  })

  it.each([
    [
      "https://pathful.example.com/dashboard?tab=usage",
      "https://pathful.example.com",
    ],
    [
      "https://pathful.example.com:8443/dashboard?tab=usage#details",
      "https://pathful.example.com:8443",
    ],
    ["http://localhost:3000/dashboard/", "http://localhost:3000"],
  ])("refreshAccount routes %s to origin %s", async (siteUrl, origin) => {
    const account = createAccount({
      id: "pathful-refresh-url",
      site_url: siteUrl,
      site_type: SITE_TYPES.NEW_API,
      checkIn: {
        automaticExecutionEnabled: true,
        methodKnowledge: { methods: {} },
        selection: { mode: "automatic" as const },
      },
    })
    seedStorage([account])

    await accountStorage.refreshAccount("pathful-refresh-url", true)

    expect(mockFetchSupportCheckIn).not.toHaveBeenCalled()
    expect(mockRefreshAccountData).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: origin,
        siteType: SITE_TYPES.NEW_API,
      }),
    )
  })

  it("refreshAccount preserves an invalid stored URL for the adapter boundary", async () => {
    const account = createAccount({
      id: "invalid-refresh-url",
      site_url: "not a url",
      site_type: SITE_TYPES.NEW_API,
    })
    seedStorage([account])

    await accountStorage.refreshAccount(account.id, true)

    expect(mockRefreshAccountData).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: "not a url",
        siteType: SITE_TYPES.NEW_API,
      }),
    )
  })

  it.each(["null", "throw"])(
    "preserves a successful refresh when post-save discovery returns %s",
    async (failure) => {
      const account = createAccount({ site_type: SITE_TYPES.NEW_API })
      seedStorage([account])
      const discover = vi.spyOn(
        postSaveDiscovery,
        "discoverSavedAccountCheckIn",
      )
      if (failure === "null") discover.mockResolvedValueOnce(null)
      else
        discover.mockRejectedValueOnce(new Error("optional discovery failed"))
      try {
        const result = await accountStorage.refreshAccount(account.id, true, {
          discoverCheckInAfterSave: true,
        })
        expect(result?.refreshed).toBe(true)
        expect(result?.account?.id).toBe(account.id)
        expect(result?.account?.health.status).toBe(SiteHealthStatus.Healthy)
        expect(
          (await accountStorage.getAccountById(account.id))?.health.status,
        ).toBe(SiteHealthStatus.Healthy)
      } finally {
        discover.mockRestore()
      }
    },
  )

  it("allows a second Sub2API refresh while post-save discovery is still pending", async () => {
    const account = createAccount({
      site_type: SITE_TYPES.SUB2API,
      sub2apiAuth: { refreshToken: "refresh-token", tokenExpiresAt: 123 },
    })
    seedStorage([account])
    const entered = createDeferred<void>()
    const discovery = createDeferred<SiteAccount | null>()
    const discover = vi
      .spyOn(postSaveDiscovery, "discoverSavedAccountCheckIn")
      .mockImplementation(() => {
        entered.resolve()
        return discovery.promise
      })
    const first = accountStorage.refreshAccount(account.id, true, {
      discoverCheckInAfterSave: true,
    })
    await entered.promise
    const second = accountStorage.refreshAccount(account.id, true)
    try {
      await vi.waitFor(() =>
        expect(mockRefreshAccountData).toHaveBeenCalledTimes(2),
      )
      expect((await second)?.refreshed).toBe(true)
    } finally {
      discovery.resolve(null)
      await Promise.allSettled([first, second])
      discover.mockRestore()
    }
  })

  it.each([
    { enabled: true, success: true, probes: true },
    { enabled: false, success: true, probes: false },
    { enabled: true, success: false, probes: false },
  ])(
    "runs post-save discovery only for an opted-in successful refresh ($enabled, $success)",
    async ({ enabled, success, probes }) => {
      const account = createAccount({ site_type: SITE_TYPES.NEW_API })
      seedStorage([account])
      const discover = vi
        .spyOn(postSaveDiscovery, "discoverSavedAccountCheckIn")
        .mockImplementation(async (snapshot) => snapshot)
      const originalRefresh = mockRefreshAccountData.getMockImplementation()!
      mockRefreshAccountData.mockImplementation(async (request) => ({
        ...(await originalRefresh(request)),
        success,
        authUpdate: { accessToken: "final-refreshed-token" },
      }))
      const execution = userCommandExecution(
        PROTECTION_BYPASS_USER_COMMANDS.AddAccount,
        TEMP_WINDOW_REQUEST_SOURCES.Popup,
      )
      try {
        const result = await accountStorage.refreshAccount(account.id, true, {
          discoverCheckInAfterSave: enabled,
          tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
          protectionBypassExecution: execution,
        })
        if (success) expect(result?.refreshed).toBe(true)
        else expect(result).toBeNull()
        if (probes) {
          expect(discover).toHaveBeenCalledWith(
            expect.objectContaining({
              account_info: expect.objectContaining({
                access_token: "final-refreshed-token",
              }),
              health: expect.objectContaining({
                status: SiteHealthStatus.Healthy,
              }),
            }),
            {
              tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
              protectionBypassExecution: execution,
            },
          )
        } else expect(discover).not.toHaveBeenCalled()
      } finally {
        discover.mockRestore()
      }
    },
  )

  it("refreshAccount preserves the temp window source for data refresh", async () => {
    const account = createAccount({
      id: "temp-window",
      site_url: "https://refresh.example.invalid/dashboard",
      site_type: SITE_TYPES.NEW_API,
      checkIn: {
        automaticExecutionEnabled: true,
        methodKnowledge: { methods: {} },
        selection: { mode: "automatic" as const },
      },
    })
    seedStorage([account])

    await accountStorage.refreshAccount("temp-window", true, {
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
    })

    expect(mockFetchSupportCheckIn).not.toHaveBeenCalled()
    expect(mockRefreshAccountData).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: "temp-window",
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
      }),
    )
  })

  it("refreshAccount should persist an unhealthy state when account refresh is unsupported", async () => {
    const account = createAccount({
      id: "unsupported-refresh",
      site_url: "https://unsupported.example.com",
      site_type: SITE_TYPES.ONE_API,
      checkIn: createCanonicalCheckIn(),
    })
    seedStorage([account])

    mockgetSiteTypeCapabilities.mockReturnValueOnce({
      siteType: SITE_TYPES.ONE_API,
    })

    const result = await accountStorage.refreshAccount(
      "unsupported-refresh",
      true,
    )
    const updatedAccount = await accountStorage.getAccountById(
      "unsupported-refresh",
    )

    expect(result).toBeNull()
    expect(mockFetchSupportCheckIn).not.toHaveBeenCalled()
    expect(mockRefreshAccountData).not.toHaveBeenCalled()
    expect(updatedAccount?.health).toEqual({
      status: SiteHealthStatus.Unknown,
      reason: "accountRefresh is not implemented for one-api",
      code: undefined,
    })
  })

  it("refreshAccount should persist today_income from refreshAccountData", async () => {
    const account = createAccount({
      id: "income-sync",
      site_url: "https://income.example.com",
      site_type: "one-api",
      exchange_rate: 8.5,
      checkIn: {
        automaticExecutionEnabled: true,
        methodKnowledge: { methods: {} },
        selection: { mode: "automatic" as const },
      },
    })
    seedStorage([account])

    mockRefreshAccountData.mockResolvedValueOnce({
      success: true,
      data: {
        quota: 0,
        today_prompt_tokens: 0,
        today_completion_tokens: 0,
        today_quota_consumption: 0,
        today_requests_count: 0,
        today_income: 123_456,
        todayStatsAvailability: buildCompleteTodayStatsAvailability({
          income: {
            status: ACCOUNT_TODAY_METRIC_STATUSES.Partial,
            reason: ACCOUNT_TODAY_METRIC_REASONS.SourcePartial,
          },
        }),
        checkIn: createCanonicalCheckIn(),
      },
      healthStatus: {
        status: SiteHealthStatus.Healthy,
        message: "",
      },
    })

    await accountStorage.refreshAccount("income-sync", true)

    expect(mockRefreshAccountData).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: "income-sync",
        exchangeRate: 8.5,
      }),
    )
    const updatedAccount = await accountStorage.getAccountById("income-sync")
    expect(updatedAccount?.account_info.today_income).toBe(123_456)
    expect(updatedAccount?.account_info.todayStatsAvailability?.income).toEqual(
      {
        status: ACCOUNT_TODAY_METRIC_STATUSES.Partial,
        reason: ACCOUNT_TODAY_METRIC_REASONS.SourcePartial,
      },
    )
  })

  it.each(availabilityReplacementCases)(
    "refreshAccount replaces old today availability with $label",
    async ({ availability, expected }) => {
      const account = createAccount({
        id: "availability-refresh",
        site_url: "https://refresh.example.invalid",
        site_type: SITE_TYPES.NEW_API,
        account_info: {
          ...createAccount().account_info,
          todayStatsAvailability: buildCompleteTodayStatsAvailability({
            consumption: {
              status: ACCOUNT_TODAY_METRIC_STATUSES.Partial,
              reason: ACCOUNT_TODAY_METRIC_REASONS.SourcePartial,
            },
          }),
        },
      })
      const balance = account.account_info.balance!
      const subject = { kind: "account" as const, accountId: account.id }
      account.account_info.balance = {
        ...balance,
        subject,
        positions: balance.positions.map((position) => ({
          ...position,
          scope: { ...position.scope, subject },
        })),
      }
      seedStorage([account])
      mockRefreshAccountData.mockResolvedValueOnce({
        success: true,
        data: {
          quota: 100,
          today_prompt_tokens: 10,
          today_completion_tokens: 20,
          today_quota_consumption: 30,
          today_requests_count: 40,
          today_income: 50,
          todayStatsAvailability: availability,
          checkIn: {
            automaticExecutionEnabled: false,
            methodKnowledge: { methods: {} },
            selection: { mode: "automatic" as const },
          },
        },
        healthStatus: {
          status: SiteHealthStatus.Healthy,
          message: "",
        },
      })

      const result = await accountStorage.refreshAccount(
        "availability-refresh",
        true,
      )

      expect(result?.refreshed).toBe(true)
      expect(
        (await accountStorage.getAccountById("availability-refresh"))
          ?.account_info.todayStatsAvailability,
      ).toEqual(expected)
    },
  )

  it("refreshAccount persists the complete rotated Kimi session", async () => {
    const account = createAccount({
      id: "kimi-refresh",
      site_url: "https://platform.kimi.ai",
      site_type: SITE_TYPES.KIMI_GLOBAL,
      kimiOpenPlatformAuth: {
        refreshToken: "old-refresh",
        organizationId: "org",
        tokenExpiresAt: 123,
      },
    })
    seedStorage([account])
    const auth = {
      refreshToken: "new-refresh",
      organizationId: "org",
      tokenExpiresAt: 456,
    }
    mockRefreshAccountData.mockResolvedValueOnce({
      success: true,
      data: {
        quota: 42,
        today_prompt_tokens: 0,
        today_completion_tokens: 0,
        today_quota_consumption: 0,
        today_requests_count: 0,
        today_income: 0,
        checkIn: createCanonicalCheckIn(),
      },
      healthStatus: { status: SiteHealthStatus.Healthy, message: "" },
      authUpdate: { accessToken: "new-access", kimiOpenPlatformAuth: auth },
    })
    await accountStorage.refreshAccount("kimi-refresh", true)
    const latest = await accountStorage.getAccountById("kimi-refresh")
    expect(latest?.account_info.access_token).toBe("new-access")
    expect(latest?.kimiOpenPlatformAuth).toEqual(auth)
  })

  it("refreshAccount should persist Sub2API refresh-token auth updates", async () => {
    const account = createAccount({
      id: "sub2api-refresh",
      site_url: "https://sub2.example.com",
      site_type: "sub2api",
      account_info: {
        id: "1",
        username: "alice",
        access_token: "old-jwt",
        quota: 1_000_000,
        today_prompt_tokens: 0,
        today_completion_tokens: 0,
        today_quota_consumption: 0,
        today_requests_count: 0,
        today_income: 0,
      },
      sub2apiAuth: {
        refreshToken: "old-refresh",
        tokenExpiresAt: 123,
      },
    })
    seedStorage([account])

    mockFetchSupportCheckIn.mockResolvedValue(false)
    mockRefreshAccountData.mockResolvedValueOnce({
      success: true,
      data: {
        quota: 42,
        today_prompt_tokens: 0,
        today_completion_tokens: 0,
        today_quota_consumption: 0,
        today_requests_count: 0,
        today_income: 0,
        checkIn: createCanonicalCheckIn(),
      },
      healthStatus: {
        status: SiteHealthStatus.Healthy,
        message: "",
      },
      authUpdate: {
        accessToken: "new-jwt",
        sub2apiAuth: {
          refreshToken: "new-refresh",
          tokenExpiresAt: 456,
        },
        userId: "1",
        username: "alice",
      },
    })

    await accountStorage.refreshAccount("sub2api-refresh", true)

    expect(mockRefreshAccountData).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: "https://sub2.example.com",
        auth: expect.objectContaining({
          refreshToken: "old-refresh",
          tokenExpiresAt: 123,
        }),
      }),
    )

    const updatedAccount =
      await accountStorage.getAccountById("sub2api-refresh")
    expect(updatedAccount?.account_info.access_token).toBe("new-jwt")
    expect(updatedAccount?.sub2apiAuth).toEqual({
      refreshToken: "new-refresh",
      tokenExpiresAt: 456,
    })
  })

  it("refreshAccount should persist VoAPI v2 dashboard JWT re-sync auth updates", async () => {
    const account = createAccount({
      id: "voapi-v2-resync",
      site_url: "https://voapi.example.invalid",
      site_type: SITE_TYPES.VO_API_V2,
      account_info: {
        id: "7",
        username: "old-user",
        access_token: "old-dashboard-jwt",
        quota: 1_000_000,
        today_prompt_tokens: 0,
        today_completion_tokens: 0,
        today_quota_consumption: 0,
        today_requests_count: 0,
        today_income: 0,
      },
    })
    seedStorage([account])

    mockFetchSupportCheckIn.mockResolvedValue(true)
    mockRefreshAccountData.mockResolvedValueOnce({
      success: true,
      data: {
        quota: 42,
        today_prompt_tokens: 0,
        today_completion_tokens: 0,
        today_quota_consumption: 0,
        today_requests_count: 0,
        today_income: 0,
        checkIn: createCanonicalCheckIn(),
      },
      healthStatus: {
        status: SiteHealthStatus.Healthy,
        message: "",
      },
      authUpdate: {
        accessToken: "new-dashboard-jwt",
        userId: "8",
        username: "new-user",
      },
    })

    await accountStorage.refreshAccount("voapi-v2-resync", true)

    const updatedAccount =
      await accountStorage.getAccountById("voapi-v2-resync")
    expect(updatedAccount?.account_info.access_token).toBe("new-dashboard-jwt")
    expect(updatedAccount?.account_info.id).toBe("8")
    expect(updatedAccount?.account_info.username).toBe("new-user")
    expect(updatedAccount?.sub2apiAuth).toBeUndefined()
  })

  it("refreshAccount ignores blank auth updates and invalid Sub2API token refresh payloads", async () => {
    const account = createAccount({
      id: "sub2api-blank-auth",
      site_url: "https://sub2.example.com",
      site_type: "sub2api",
      account_info: {
        id: "7",
        access_token: "old-jwt",
        username: "old-user",
        quota: 1_000_000,
        today_prompt_tokens: 0,
        today_completion_tokens: 0,
        today_quota_consumption: 0,
        today_requests_count: 0,
        today_income: 0,
      },
      sub2apiAuth: {
        refreshToken: "old-refresh",
        tokenExpiresAt: 123,
      },
    })
    seedStorage([account])

    mockFetchSupportCheckIn.mockResolvedValue(false)
    mockRefreshAccountData.mockResolvedValueOnce({
      success: true,
      data: {
        quota: 42,
        today_prompt_tokens: 0,
        today_completion_tokens: 0,
        today_quota_consumption: 0,
        today_requests_count: 0,
        today_income: 0,
        checkIn: createCanonicalCheckIn(),
      },
      healthStatus: {
        status: SiteHealthStatus.Healthy,
        message: "",
      },
      authUpdate: {
        accessToken: "   ",
        userId: Number.NaN,
        username: " ",
        sub2apiAuth: {
          refreshToken: "   ",
          tokenExpiresAt: Number.NaN,
        },
      },
    })

    await accountStorage.refreshAccount("sub2api-blank-auth", true)

    const updatedAccount =
      await accountStorage.getAccountById("sub2api-blank-auth")
    expect(updatedAccount?.account_info.access_token).toBe("old-jwt")
    expect(updatedAccount?.account_info.id).toBe("7")
    expect(updatedAccount?.account_info.username).toBe("old-user")
    expect(updatedAccount?.sub2apiAuth).toEqual({
      refreshToken: "old-refresh",
      tokenExpiresAt: 123,
    })
  })

  it("refreshAccount ignores Sub2API auth updates when profile does not permit supplemental auth", async () => {
    const account = createAccount({
      id: "new-api-sub2api-auth-update",
      site_url: "https://new.example.com",
      site_type: SITE_TYPES.NEW_API,
      account_info: {
        id: "8",
        access_token: "old-token",
        username: "new-api-user",
        quota: 1_000_000,
        today_prompt_tokens: 0,
        today_completion_tokens: 0,
        today_quota_consumption: 0,
        today_requests_count: 0,
        today_income: 0,
      },
    })
    seedStorage([account])

    mockFetchSupportCheckIn.mockResolvedValue(false)
    mockRefreshAccountData.mockResolvedValueOnce({
      success: true,
      data: {
        quota: 42,
        today_prompt_tokens: 0,
        today_completion_tokens: 0,
        today_quota_consumption: 0,
        today_requests_count: 0,
        today_income: 0,
        checkIn: createCanonicalCheckIn(),
      },
      healthStatus: {
        status: SiteHealthStatus.Healthy,
        message: "",
      },
      authUpdate: {
        accessToken: "new-token",
        sub2apiAuth: {
          refreshToken: "new-refresh",
          tokenExpiresAt: 456,
        },
      },
    })

    await accountStorage.refreshAccount("new-api-sub2api-auth-update", true)

    const updatedAccount = await accountStorage.getAccountById(
      "new-api-sub2api-auth-update",
    )
    expect(updatedAccount?.account_info.access_token).toBe("new-token")
    expect(updatedAccount?.sub2apiAuth).toBeUndefined()
  })

  it("refreshAccount should persist health code for actionable UI", async () => {
    const account = createAccount({
      id: "temp-window",
      site_url: "https://baz.example.com",
      site_type: "one-api",
      checkIn: {
        automaticExecutionEnabled: true,
        methodKnowledge: { methods: {} },
        selection: { mode: "automatic" as const },
      },
    })
    seedStorage([account])

    mockRefreshAccountData.mockResolvedValueOnce({
      success: false,
      healthStatus: {
        status: SiteHealthStatus.Warning,
        message:
          "Temp-window protection bypass is disabled. Enable it in Settings > Data Refresh",
        code: TEMP_WINDOW_HEALTH_STATUS_CODES.DISABLED,
      },
    })

    await accountStorage.refreshAccount("temp-window", true)

    const updatedAccount = await accountStorage.getAccountById("temp-window")
    expect(updatedAccount?.health?.code).toBe(
      TEMP_WINDOW_HEALTH_STATUS_CODES.DISABLED,
    )

    mockRefreshAccountData.mockResolvedValueOnce({
      success: true,
      data: {
        quota: 0,
        today_prompt_tokens: 0,
        today_completion_tokens: 0,
        today_quota_consumption: 0,
        today_requests_count: 0,
        today_income: 0,
        checkIn: createCanonicalCheckIn(),
      },
      healthStatus: {
        status: SiteHealthStatus.Healthy,
        message: "",
      },
    })

    await accountStorage.refreshAccount("temp-window", true)
    const clearedAccount = await accountStorage.getAccountById("temp-window")
    expect(clearedAccount?.health?.code).toBeUndefined()
  })

  it.each([
    { initial: undefined, latest: "0", providerQuota: 123, unavailable: true },
    { initial: undefined, latest: "2", providerQuota: 123, unavailable: false },
    { initial: "2", latest: "3", providerQuota: 123, unavailable: true },
    { initial: "2", latest: "", providerQuota: 123, unavailable: false },
    { initial: "0", latest: "", providerQuota: 0, unavailable: true },
    { initial: undefined, latest: "0", providerQuota: 123, unavailable: false },
    { initial: "2", latest: "3", providerQuota: 123, unavailable: false },
    { initial: "0", latest: "", providerQuota: 123, unavailable: false },
  ])(
    "uses the manual balance saved during an in-flight refresh ($initial -> $latest, unavailable=$unavailable)",
    async ({ initial, latest, providerQuota, unavailable }) => {
      vi.useFakeTimers({ toFake: ["Date"] })
      vi.setSystemTime(new Date("2026-09-04T12:00:00Z"))
      try {
        const account = createAccount({ manualBalanceUsd: initial })
        seedStorage([account])
        storageData.set(USER_PREFERENCES_STORAGE_KEYS.USER_PREFERENCES, {
          ...DEFAULT_PREFERENCES,
          balanceHistory: {
            ...DEFAULT_PREFERENCES.balanceHistory,
            enabled: true,
          },
        })
        const deferred = createDeferred<any>()
        mockRefreshAccountData.mockReturnValueOnce(deferred.promise)
        const pending = accountStorage.refreshAccount(account.id, true)
        await vi.waitFor(() =>
          expect(mockRefreshAccountData).toHaveBeenCalled(),
        )
        expect(
          await accountStorage.updateAccount(
            account.id,
            {
              manualBalanceUsd: latest,
            },
            { userTimestampMode: AccountUpdateUserTimestampMode.Touch },
          ),
        ).toBe(true)
        const balance = setReportedUsd(
          createAccount(),
          String(providerQuota / QUOTA_PER_USD),
        )
        if (unavailable) {
          const position = balance.positions[0]!
          position.amount = {
            status: OBSERVATION_STATUSES.Unavailable,
            source: position.amount.source,
            reason: "request-failed",
          }
          balance.coverage = FINANCIAL_COVERAGE.Partial
        }
        deferred.resolve({
          success: true,
          data: {
            balance,
            today_requests_count: 7,
          },
          healthStatus: { status: SiteHealthStatus.Healthy, message: "ok" },
        })
        expect((await pending)?.refreshed).toBe(true)
        const updated = await accountStorage.getAccountById(account.id)
        expect(updated?.manualBalanceUsd).toBe(latest)
        const snapshots = getAccountBalanceSnapshots(updated!)
        if (latest)
          expect(snapshots.manual?.positions[0]?.amount).toMatchObject({
            status: "known",
            value: latest,
            source: { kind: "manual" },
          })
        else expect(snapshots.manual).toBeUndefined()
        expect(
          snapshots.reported.positions.find(
            (position) => position.amount.source.kind === "reported",
          )?.amount,
        ).toMatchObject(
          unavailable
            ? { status: "unavailable" }
            : { status: "known", value: String(providerQuota / QUOTA_PER_USD) },
        )
        expect(updated?.account_info).not.toHaveProperty("quota")
        expect(updated?.account_info.today_requests_count).toBe(7)
        const dayKey = getDayKeyFromUnixSeconds(Math.floor(Date.now() / 1000))
        const history = storageData.get(
          STORAGE_KEYS.DAILY_BALANCE_HISTORY_STORE,
        )
        const snapshot =
          history?.referenceSnapshotsByAccountId?.[account.id]?.[dayKey]
        expect(snapshot).toBeUndefined()
      } finally {
        vi.useRealTimers()
      }
    },
  )

  it("does not infer new history from quota when a legacy native projection is removed", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2026-09-04T12:00:00Z"))
    try {
      const account = createAccount({ site_type: SITE_TYPES.REQUESTY })
      seedStorage([account])
      storageData.set(USER_PREFERENCES_STORAGE_KEYS.USER_PREFERENCES, {
        ...DEFAULT_PREFERENCES,
        balanceHistory: {
          ...DEFAULT_PREFERENCES.balanceHistory,
          enabled: true,
        },
      })
      mockRefreshAccountData.mockResolvedValueOnce({
        success: true,
        data: {
          quota: 123,
          nativeBalance: {
            unit: CURRENCIES.USD,
            total: 2,
            permanent: 2,
            daily: 0,
            components: [],
          },
        },
        healthStatus: { status: SiteHealthStatus.Healthy, message: "ok" },
      })
      await accountStorage.refreshAccount(account.id, true)
      const saved = await accountStorage.getAccountById(account.id)
      expect(saved?.account_info).not.toHaveProperty("quota")
      expect(saved?.account_info.legacyFinancial).toEqual(
        account.account_info.legacyFinancial,
      )
      expect(saved?.account_info.nativeBalance).toBeUndefined()
      const dayKey = getDayKeyFromUnixSeconds(Math.floor(Date.now() / 1000))
      const history = storageData.get(STORAGE_KEYS.DAILY_BALANCE_HISTORY_STORE)
      expect(
        history?.referenceSnapshotsByAccountId?.[account.id]?.[dayKey],
      ).toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })

  it.each(["storage failure", "changed identity"])(
    "does not capture a balance snapshot for an uncommitted refresh (%s)",
    async (reason) => {
      const account = createAccount()
      seedStorage([account])
      storageData.set(USER_PREFERENCES_STORAGE_KEYS.USER_PREFERENCES, {
        ...DEFAULT_PREFERENCES,
        balanceHistory: {
          ...DEFAULT_PREFERENCES.balanceHistory,
          enabled: true,
        },
      })
      const deferred = createDeferred<any>()
      mockRefreshAccountData.mockReturnValueOnce(deferred.promise)
      const pending = accountStorage.refreshAccount(account.id, true)
      await vi.waitFor(() => expect(mockRefreshAccountData).toHaveBeenCalled())
      if (reason === "changed identity") {
        await accountStorage.updateAccount(
          account.id,
          {
            site_url: "https://replacement.example",
          },
          { userTimestampMode: AccountUpdateUserTimestampMode.Touch },
        )
      } else {
        storageHooks.beforeSet = async (key) => {
          if (key === ACCOUNT_STORAGE_KEYS.ACCOUNTS)
            throw new Error("write failed")
        }
      }
      deferred.resolve({
        success: true,
        data: { quota: 123 },
        healthStatus: { status: SiteHealthStatus.Healthy, message: "ok" },
      })
      await pending
      expect(
        storageData.get(STORAGE_KEYS.DAILY_BALANCE_HISTORY_STORE),
      ).toBeUndefined()
    },
  )

  it("refreshAccount preserves the independently selected manual balance", async () => {
    const manualBalanceUsd = "1.23"
    const account = createAccount({
      id: "manual-quota",
      manualBalanceUsd,
    })
    seedStorage([account])

    await accountStorage.refreshAccount("manual-quota", true)

    const updatedAccount = await accountStorage.getAccountById("manual-quota")
    expect(updatedAccount?.manualBalanceUsd).toBe(manualBalanceUsd)
    expect(
      getAccountBalanceSnapshots(updatedAccount!).manual?.positions[0]?.amount,
    ).toMatchObject({
      status: "known",
      value: manualBalanceUsd,
      source: { kind: "manual" },
    })
  })

  it.each([
    DAILY_BALANCE_HISTORY_CAPTURE_SOURCES.Refresh,
    DAILY_BALANCE_HISTORY_CAPTURE_SOURCES.Alarm,
  ] as const)(
    "captures accepted native observations and matching settled consumption through %s refresh",
    async (source) => {
      const account = createAccount({ id: "native-history" })
      seedStorage([account])
      storageData.set(USER_PREFERENCES_STORAGE_KEYS.USER_PREFERENCES, {
        ...DEFAULT_PREFERENCES,
        balanceHistory: {
          ...DEFAULT_PREFERENCES.balanceHistory,
          enabled: true,
        },
      })
      const now = Date.now()
      const scope = accountBalanceScope({
        baseUrl: account.site_url,
        accountId: account.id,
        auth: { authType: account.authType },
      })
      const position = balancePosition({
        id: "tokens",
        scope,
        asset: {
          kind: ASSET_KINDS.Quota,
          id: "test:tokens",
          label: "Token",
          displayLabel: "Token",
          displayScale: 1,
        },
        value: "12345678901234567890",
        observedAt: now - 50,
        source: {
          adapter: "test",
          operation: "wallet",
          contractVersion: "1",
          kind: EVIDENCE_KINDS.Reported,
        },
      })
      const balance = accountBalanceSnapshot(
        scope,
        [position],
        now,
        FINANCIAL_COVERAGE.Complete,
      )
      const settledConsumption = [
        {
          asset: position.asset,
          amount: {
            status: OBSERVATION_STATUSES.Known,
            value: "50",
            observedAt: now,
            source: { ...position.amount.source, operation: "usage" },
          },
          scope,
          window: { start: now - 1000, end: now, timeZone: "UTC" },
          settlement: FINANCIAL_SETTLEMENT_STATUSES.Settled,
          coverage: FINANCIAL_COVERAGE.Complete,
        },
      ]
      const inputObservations = structuredClone({ balance, settledConsumption })
      mockRefreshAccountData.mockResolvedValueOnce({
        success: true,
        data: {
          quota: 0,
          balance,
          settledConsumption,
          checkIn: createCanonicalCheckIn(),
        },
        healthStatus: { status: SiteHealthStatus.Healthy, message: "ok" },
      })
      await accountStorage.refreshAccount(account.id, true, {
        balanceHistoryCaptureSource: source,
      })
      const committed = (await accountStorage.getAccountById(account.id))!
      expect(
        committed.account_info.balance?.positions.filter(
          ({ amount }) => amount.source.kind !== EVIDENCE_KINDS.Legacy,
        ),
      ).toEqual(balance.positions)
      expect({ balance, settledConsumption }).toEqual(inputObservations)
      const history = storageData.get(STORAGE_KEYS.DAILY_BALANCE_HISTORY_STORE)
      expect(history?.financialSnapshotsByAccountId?.[account.id]).toEqual([
        {
          balance: committed.account_info.balance,
          settledConsumption,
          source,
          generation: 1,
        },
      ])
      expect(history?.referenceSnapshotsByAccountId).toEqual({})
    },
  )

  it("does not infer canonical history from legacy quota and today counters", async () => {
    vi.useFakeTimers()
    const fixedNow = new Date(Date.UTC(2026, 1, 7, 12, 0, 0))
    vi.setSystemTime(fixedNow)

    try {
      const account = createAccount({ id: "balance-history" })
      seedStorage([account])

      storageData.set(USER_PREFERENCES_STORAGE_KEYS.USER_PREFERENCES, {
        ...DEFAULT_PREFERENCES,
        showTodayCashflow: true,
        balanceHistory: {
          enabled: true,
          endOfDayCapture: { enabled: false },
          retentionDays: 365,
        },
      })

      mockRefreshAccountData.mockResolvedValueOnce({
        success: true,
        data: {
          quota: 123,
          today_prompt_tokens: 0,
          today_completion_tokens: 0,
          today_quota_consumption: 7,
          today_requests_count: 0,
          today_income: 5,
          todayStatsAvailability: buildCompleteTodayStatsAvailability({
            income: {
              status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
              reason: ACCOUNT_TODAY_METRIC_REASONS.Unsupported,
            },
          }),
          checkIn: createCanonicalCheckIn(),
        },
        healthStatus: {
          status: SiteHealthStatus.Healthy,
          message: "",
          code: undefined,
        },
      })

      await accountStorage.refreshAccount("balance-history", true)

      const nowUnixSeconds = Math.floor(Date.now() / 1000)
      const dayKey = getDayKeyFromUnixSeconds(nowUnixSeconds)
      const stored = storageData.get(
        STORAGE_KEYS.DAILY_BALANCE_HISTORY_STORE,
      ) as DailyBalanceHistoryStore | undefined

      expect(
        stored?.referenceSnapshotsByAccountId?.["balance-history"]?.[dayKey],
      ).toBeUndefined()
      for (const receipt of stored?.financialSnapshotsByAccountId?.[
        "balance-history"
      ] ?? []) {
        expect(receipt.settledConsumption ?? []).toEqual([])
        expect(receipt.reportedIncome ?? []).toEqual([])
        expect(
          (receipt.balance?.positions ?? []).every(
            (position) => position.amount.source.kind === EVIDENCE_KINDS.Legacy,
          ),
        ).toBe(true)
      }
    } finally {
      vi.useRealTimers()
    }
  })

  it("preserves a committed editor update when history capture fails", async () => {
    const account = createAccount({ id: "editor-history-failure" })
    seedStorage([account])
    const requestSnapshot = (await accountStorage.getAccountById(account.id))!
    const generation = (await accountMutations.beginBalanceRefresh(
      account.id,
      requestSnapshot,
    ))!
    const capture = vi
      .spyOn(dailyBalanceCapture, "maybeCaptureDailyBalanceSnapshot")
      .mockRejectedValueOnce(new Error("history write failed"))
    try {
      expect(
        await accountMutations.updateAccountWithCheckInDraft(
          account.id,
          { notes: "Saved from editor" },
          requestSnapshot.checkIn,
          {
            userTimestampMode: AccountUpdateUserTimestampMode.Touch,
            balanceRefresh: { generation, requestSnapshot },
          },
        ),
      ).toBe(true)
      expect(capture).toHaveBeenCalledOnce()
      expect((await accountStorage.getAccountById(account.id))?.notes).toBe(
        "Saved from editor",
      )
    } finally {
      capture.mockRestore()
    }
  })

  it("refreshAccount succeeds when daily balance snapshot persistence fails", async () => {
    const account = createAccount({ id: "balance-history-write-failure" })
    seedStorage([account])
    storageData.set(USER_PREFERENCES_STORAGE_KEYS.USER_PREFERENCES, {
      ...DEFAULT_PREFERENCES,
      balanceHistory: {
        enabled: true,
        endOfDayCapture: { enabled: false },
        retentionDays: 365,
      },
    })
    const captureSpy = vi
      .spyOn(dailyBalanceCapture, "maybeCaptureDailyBalanceSnapshot")
      .mockRejectedValueOnce(new Error("history write failed"))

    try {
      const result = await accountStorage.refreshAccount(account.id, true)

      expect(result).toMatchObject({ refreshed: true })
      expect(
        (await accountStorage.getAccountById(account.id))?.last_sync_time,
      ).toBe(result?.account?.last_sync_time)
    } finally {
      captureSpy.mockRestore()
    }
  })

  it("does not write legacy quota history when showTodayCashflow is disabled", async () => {
    vi.useFakeTimers()
    const fixedNow = new Date(Date.UTC(2026, 1, 7, 12, 0, 0))
    vi.setSystemTime(fixedNow)

    try {
      const account = createAccount({ id: "balance-history-no-cashflow" })
      seedStorage([account])

      storageData.set(USER_PREFERENCES_STORAGE_KEYS.USER_PREFERENCES, {
        ...DEFAULT_PREFERENCES,
        showTodayCashflow: false,
        balanceHistory: {
          enabled: true,
          endOfDayCapture: { enabled: false },
          retentionDays: 365,
        },
      })

      mockRefreshAccountData.mockResolvedValueOnce({
        success: true,
        data: {
          quota: 456,
          today_prompt_tokens: 0,
          today_completion_tokens: 0,
          today_quota_consumption: 0,
          today_requests_count: 0,
          today_income: 0,
          todayStatsAvailability: buildCompleteTodayStatsAvailability({
            consumption: {
              status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
              reason: ACCOUNT_TODAY_METRIC_REASONS.NotCollected,
            },
            income: {
              status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
              reason: ACCOUNT_TODAY_METRIC_REASONS.NotCollected,
            },
          }),
          checkIn: createCanonicalCheckIn(),
        },
        healthStatus: {
          status: SiteHealthStatus.Healthy,
          message: "",
          code: undefined,
        },
      })

      await accountStorage.refreshAccount("balance-history-no-cashflow", true)

      const nowUnixSeconds = Math.floor(Date.now() / 1000)
      const dayKey = getDayKeyFromUnixSeconds(nowUnixSeconds)
      const stored = storageData.get(
        STORAGE_KEYS.DAILY_BALANCE_HISTORY_STORE,
      ) as any

      expect(
        stored?.referenceSnapshotsByAccountId?.[
          "balance-history-no-cashflow"
        ]?.[dayKey],
      ).toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })

  it("records an accepted refresh failure as a history gap without retiming the last amount", async () => {
    const account = createAccount()
    const now = Date.now()
    const scope = accountBalanceScope({
      baseUrl: account.site_url,
      accountId: account.id,
      auth: { authType: account.authType },
    })
    account.account_info.balance = accountBalanceSnapshot(
      scope,
      [
        balancePosition({
          id: "wallet",
          scope,
          asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
          value: "20",
          observedAt: now - 1000,
          source: {
            adapter: "test",
            operation: "wallet",
            contractVersion: "1",
            kind: EVIDENCE_KINDS.Reported,
          },
        }),
      ],
      now - 1000,
      FINANCIAL_COVERAGE.Complete,
    )
    seedStorage([account])
    storageData.set(USER_PREFERENCES_STORAGE_KEYS.USER_PREFERENCES, {
      ...DEFAULT_PREFERENCES,
      balanceHistory: { ...DEFAULT_PREFERENCES.balanceHistory, enabled: true },
    })
    mockRefreshAccountData.mockResolvedValueOnce({
      success: false,
      healthStatus: { status: SiteHealthStatus.Error, message: "offline" },
    })
    const result = await accountStorage.refreshAccount(account.id, true)
    expect(result?.balanceHistoryCaptured ?? false).toBe(false)
    const snapshot = storageData.get(STORAGE_KEYS.DAILY_BALANCE_HISTORY_STORE)
      ?.financialSnapshotsByAccountId?.[account.id]?.[0]
    expect(snapshot?.balance.positions[0].amount).toMatchObject({
      status: "stale",
      value: "20",
      observedAt: now - 1000,
    })
    expect(snapshot.balance.capturedAt).toBeGreaterThanOrEqual(now)
  })

  it("refreshAccount skips snapshot capture when refresh fails without a canonical balance", async () => {
    const account = createAccount({
      id: "balance-history-failed",
      account_info: {
        ...createAccount().account_info,
        todayStatsAvailability: buildCompleteTodayStatsAvailability({
          consumption: {
            status: ACCOUNT_TODAY_METRIC_STATUSES.Partial,
            reason: ACCOUNT_TODAY_METRIC_REASONS.SourcePartial,
          },
        }),
      },
    })
    seedStorage([account])

    storageData.set(USER_PREFERENCES_STORAGE_KEYS.USER_PREFERENCES, {
      ...DEFAULT_PREFERENCES,
      balanceHistory: {
        enabled: true,
        endOfDayCapture: { enabled: false },
        retentionDays: 365,
      },
    })

    mockRefreshAccountData.mockResolvedValueOnce({
      success: false,
      healthStatus: {
        status: SiteHealthStatus.Error,
        message: "fail",
        code: undefined,
      },
    })

    await accountStorage.refreshAccount("balance-history-failed", true)

    const stored = storageData.get(STORAGE_KEYS.DAILY_BALANCE_HISTORY_STORE)
    expect(stored).toBeUndefined()
    expect(
      (await accountStorage.getAccountById("balance-history-failed"))
        ?.account_info.todayStatsAvailability,
    ).toEqual(account.account_info.todayStatsAvailability)
  })

  it("refreshAccount marks the account health as unknown when refresh throws", async () => {
    const originalSyncTime = 1_700_000_000_000
    const account = createAccount({
      id: "refresh-throws",
      last_sync_time: originalSyncTime,
      health: {
        status: SiteHealthStatus.Healthy,
      },
    })
    seedStorage([account])

    mockRefreshAccountData.mockRejectedValueOnce(new Error("network down"))

    const result = await accountStorage.refreshAccount("refresh-throws", true)

    expect(result).toBeNull()

    const stored = storageData.get(ACCOUNT_STORAGE_KEYS.ACCOUNTS) as
      AccountStorageConfig | undefined
    const updated = stored?.accounts.find(
      (item) => item.id === "refresh-throws",
    )

    expect(updated?.health).toEqual({
      status: SiteHealthStatus.Unknown,
      reason: "network down",
      code: undefined,
    })
    expect(updated?.last_sync_time).toBeGreaterThan(originalSyncTime)
  })

  it("refreshAccount contains a health-state persistence rejection", async () => {
    const account = createAccount({ id: "health-write-rejects" })
    seedStorage([account])
    mockRefreshAccountData.mockRejectedValueOnce(new Error("network down"))
    const updateAccountSpy = vi
      .spyOn(accountStorage, "updateAccountFromRefresh")
      .mockRejectedValueOnce(new Error("health write failed"))

    try {
      await expect(
        accountStorage.refreshAccount(account.id, true),
      ).resolves.toBeNull()
      expect(updateAccountSpy).toHaveBeenCalledWith(
        account.id,
        expect.objectContaining({
          health: expect.objectContaining({ status: SiteHealthStatus.Unknown }),
        }),
        undefined,
        expect.objectContaining({ id: account.id }),
        undefined,
        1,
        undefined,
      )
    } finally {
      updateAccountSpy.mockRestore()
    }
  })
})

describe("accountStorage bookmarks", () => {
  beforeEach(() => {
    storageData.clear()
    storageHooks.beforeGet = async () => {}
    storageHooks.beforeSet = async () => {}
  })

  it("getAllBookmarks falls back to an empty list when bookmark reads fail", async () => {
    storageHooks.beforeGet = async (key) => {
      if (key === ACCOUNT_STORAGE_KEYS.ACCOUNTS) {
        throw new Error("bookmark read failed")
      }
    }

    await expect(accountStorage.getAllBookmarks()).resolves.toEqual([])
  })

  it("getBookmarkById returns null for empty ids and missing bookmarks", async () => {
    storageData.set(ACCOUNT_STORAGE_KEYS.ACCOUNTS, {
      accounts: [createAccount({ id: "a-1" })],
      bookmarks: [createBookmark({ id: "b-1" })],
      pinnedAccountIds: [],
      orderedAccountIds: [],
      last_updated: Date.now(),
    } satisfies AccountStorageConfig)

    await expect(accountStorage.getBookmarkById("")).resolves.toBeNull()
    await expect(accountStorage.getBookmarkById("missing")).resolves.toBeNull()
  })

  it("addBookmark persists a bookmark with normalized fields and timestamps", async () => {
    vi.useFakeTimers()
    const fixedNow = new Date(2026, 1, 5, 12, 0, 0)
    vi.setSystemTime(fixedNow)

    try {
      seedStorage([createAccount({ id: "a-1" })])

      const id = await accountStorage.addBookmark({
        name: "  Console  ",
        url: "  https://example.com/console  ",
        tagIds: [" t1 ", "t1", 123 as any, "" as any],
        notes: null as any,
      })

      expect(id).toMatch(/^bookmark-/)

      const saved = storageData.get(ACCOUNT_STORAGE_KEYS.ACCOUNTS) as
        AccountStorageConfig | undefined

      expect(saved?.bookmarks).toHaveLength(1)
      expect(saved?.bookmarks?.[0]).toEqual(
        expect.objectContaining({
          id,
          name: "Console",
          url: "https://example.com/console",
          tagIds: ["t1"],
          notes: "",
          created_at: fixedNow.getTime(),
          updated_at: fixedNow.getTime(),
        }),
      )

      // Persisted config always includes array fields.
      expect(Array.isArray(saved?.bookmarks)).toBe(true)
      expect(Array.isArray(saved?.orderedAccountIds)).toBe(true)
      expect(Array.isArray(saved?.pinnedAccountIds)).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it("addBookmark rejects missing required fields", async () => {
    seedStorage([createAccount({ id: "a-1" })])

    await expect(
      accountStorage.addBookmark({
        name: "   ",
        url: "https://example.com",
      }),
    ).rejects.toThrow("messages:errors.validation.bookmarkNameRequired")

    await expect(
      accountStorage.addBookmark({
        name: "Console",
        url: "   ",
      }),
    ).rejects.toThrow("messages:errors.validation.bookmarkUrlRequired")
  })

  it("addBookmark regenerates the id when the first generated bookmark id already exists", async () => {
    seedStorage([createAccount({ id: "a-1" })])

    storageData.set(ACCOUNT_STORAGE_KEYS.ACCOUNTS, {
      accounts: [createAccount({ id: "a-1" })],
      bookmarks: [createBookmark({ id: "bookmark-existing" })],
      pinnedAccountIds: [],
      orderedAccountIds: [],
      last_updated: Date.now(),
    } satisfies AccountStorageConfig)

    const generateBookmarkIdSpy = vi
      .spyOn(
        accountStorage as unknown as { generateBookmarkId: () => string },
        "generateBookmarkId",
      )
      .mockReturnValueOnce("bookmark-existing")
      .mockReturnValueOnce("bookmark-new")

    try {
      const id = await accountStorage.addBookmark({
        name: "Console",
        url: "https://example.com/console",
      })

      expect(id).toBe("bookmark-new")

      const saved = storageData.get(ACCOUNT_STORAGE_KEYS.ACCOUNTS) as
        AccountStorageConfig | undefined
      expect(saved?.bookmarks.map((bookmark) => bookmark.id)).toEqual([
        "bookmark-existing",
        "bookmark-new",
      ])
    } finally {
      generateBookmarkIdSpy.mockRestore()
    }
  })

  it("updateBookmark preserves created_at and updates updated_at", async () => {
    vi.useFakeTimers()
    const initialNow = new Date(2026, 1, 5, 12, 0, 0)
    vi.setSystemTime(initialNow)

    const bookmark = createBookmark({
      id: "b-1",
      name: "Old",
      url: "https://example.com/old",
      tagIds: ["t1"],
      notes: "old",
      created_at: initialNow.getTime(),
      updated_at: initialNow.getTime(),
    })

    storageData.set(ACCOUNT_STORAGE_KEYS.ACCOUNTS, {
      accounts: [createAccount({ id: "a-1" })],
      bookmarks: [bookmark],
      pinnedAccountIds: [],
      orderedAccountIds: [],
      last_updated: initialNow.getTime(),
    } satisfies AccountStorageConfig)

    try {
      const updatedNow = new Date(2026, 1, 5, 12, 5, 0)
      vi.setSystemTime(updatedNow)

      const success = await accountStorage.updateBookmark("b-1", {
        name: "  New  ",
        url: " https://example.com/new ",
        tagIds: ["t2", "t2", ""],
        notes: "",
      })

      expect(success).toBe(true)

      const saved = storageData.get(ACCOUNT_STORAGE_KEYS.ACCOUNTS) as
        AccountStorageConfig | undefined

      expect(saved?.bookmarks).toHaveLength(1)
      expect(saved?.bookmarks?.[0]).toEqual(
        expect.objectContaining({
          id: "b-1",
          name: "New",
          url: "https://example.com/new",
          tagIds: ["t2"],
          notes: "",
          created_at: initialNow.getTime(),
          updated_at: updatedNow.getTime(),
        }),
      )
    } finally {
      vi.useRealTimers()
    }
  })

  it("deleteBookmark removes bookmark id from pinned and ordered lists", async () => {
    const bookmark = createBookmark({ id: "b-1" })

    storageData.set(ACCOUNT_STORAGE_KEYS.ACCOUNTS, {
      accounts: [createAccount({ id: "a-1" })],
      bookmarks: [bookmark],
      pinnedAccountIds: ["a-1", "b-1"],
      orderedAccountIds: ["b-1", "a-1"],
      last_updated: Date.now(),
    } satisfies AccountStorageConfig)

    const success = await accountStorage.deleteBookmark("b-1")
    expect(success).toBe(true)

    const saved = storageData.get(ACCOUNT_STORAGE_KEYS.ACCOUNTS) as
      AccountStorageConfig | undefined

    expect(saved?.bookmarks).toEqual([])
    expect(saved?.pinnedAccountIds).toEqual(["a-1"])
    expect(saved?.orderedAccountIds).toEqual(["a-1"])
  })

  it("updateBookmark and deleteBookmark fail closed when the bookmark is missing", async () => {
    storageData.set(ACCOUNT_STORAGE_KEYS.ACCOUNTS, {
      accounts: [createAccount({ id: "a-1" })],
      bookmarks: [createBookmark({ id: "b-1" })],
      pinnedAccountIds: [],
      orderedAccountIds: [],
      last_updated: Date.now(),
    } satisfies AccountStorageConfig)

    await expect(
      accountStorage.updateBookmark("missing", { name: "Next" }),
    ).resolves.toBe(false)
    await expect(accountStorage.deleteBookmark("missing")).resolves.toBe(false)
  })

  it("setOrderedListSubset updates bookmark ids without dropping account ids", async () => {
    storageData.set(ACCOUNT_STORAGE_KEYS.ACCOUNTS, {
      accounts: [
        createAccount({ id: "a-1" }),
        createAccount({ id: "a-2" }),
        createAccount({ id: "a-3" }),
      ],
      bookmarks: [createBookmark({ id: "b-1" }), createBookmark({ id: "b-2" })],
      pinnedAccountIds: [],
      orderedAccountIds: ["a-1", "b-1", "a-2", "b-2", "a-3"],
      last_updated: Date.now(),
    } satisfies AccountStorageConfig)

    const success = await accountStorage.setOrderedListSubset({
      entryType: "bookmark",
      ids: ["b-2", "b-1", "missing"],
    })

    expect(success).toBe(true)
    expect(await accountStorage.getOrderedList()).toEqual([
      "a-1",
      "b-2",
      "a-2",
      "b-1",
      "a-3",
    ])
  })

  it("setPinnedListSubset updates bookmark pinned order while preserving account pinned order", async () => {
    storageData.set(ACCOUNT_STORAGE_KEYS.ACCOUNTS, {
      accounts: [createAccount({ id: "a-1" }), createAccount({ id: "a-2" })],
      bookmarks: [createBookmark({ id: "b-1" }), createBookmark({ id: "b-2" })],
      pinnedAccountIds: ["a-1", "b-1", "a-2", "b-2"],
      orderedAccountIds: [],
      last_updated: Date.now(),
    } satisfies AccountStorageConfig)

    const success = await accountStorage.setPinnedListSubset({
      entryType: "bookmark",
      ids: ["b-2", "b-1"],
    })

    expect(success).toBe(true)
    expect(await accountStorage.getPinnedList()).toEqual([
      "a-1",
      "b-2",
      "a-2",
      "b-1",
    ])
  })

  it("setPinnedListSubset updates account pinned order while preserving bookmark pinned order", async () => {
    storageData.set(ACCOUNT_STORAGE_KEYS.ACCOUNTS, {
      accounts: [
        createAccount({ id: "a-1" }),
        createAccount({ id: "a-2" }),
        createAccount({ id: "a-3" }),
      ],
      bookmarks: [createBookmark({ id: "b-1" }), createBookmark({ id: "b-2" })],
      pinnedAccountIds: ["a-1", "b-1", "a-2", "b-2", "a-3"],
      orderedAccountIds: [],
      last_updated: Date.now(),
    } satisfies AccountStorageConfig)

    const success = await accountStorage.setPinnedListSubset({
      entryType: "account",
      ids: ["a-3", "a-1"],
    })

    expect(success).toBe(true)
    expect(await accountStorage.getPinnedList()).toEqual([
      "a-3",
      "b-1",
      "a-1",
      "b-2",
      "a-2",
    ])
  })

  it("setAccountListOrder atomically updates account order while preserving bookmark slots", async () => {
    storageData.set(ACCOUNT_STORAGE_KEYS.ACCOUNTS, {
      accounts: [createAccount({ id: "a-1" }), createAccount({ id: "a-2" })],
      bookmarks: [createBookmark({ id: "b-1" }), createBookmark({ id: "b-2" })],
      pinnedAccountIds: ["a-1", "b-1", "a-2", "b-2"],
      orderedAccountIds: ["a-1", "b-1", "a-2", "b-2"],
      last_updated: Date.now(),
    } satisfies AccountStorageConfig)

    let writeCount = 0
    storageHooks.beforeSet = async () => {
      writeCount += 1
    }

    const success = await accountStorage.setAccountListOrder({
      pinnedIds: ["a-2", "a-1"],
      orderedIds: ["a-2", "a-1"],
    })

    expect(success).toBe(true)
    expect(writeCount).toBe(1)
    expect(await accountStorage.getPinnedList()).toEqual([
      "a-2",
      "b-1",
      "a-1",
      "b-2",
    ])
    expect(await accountStorage.getOrderedList()).toEqual([
      "a-2",
      "b-1",
      "a-1",
      "b-2",
    ])
  })

  it("setAccountListOrder reports a failed atomic storage write", async () => {
    const writeError = new Error("storage unavailable")
    storageData.set(ACCOUNT_STORAGE_KEYS.ACCOUNTS, {
      accounts: [createAccount({ id: "a-1" }), createAccount({ id: "a-2" })],
      bookmarks: [],
      pinnedAccountIds: ["a-1"],
      orderedAccountIds: ["a-1", "a-2"],
      last_updated: Date.now(),
    } satisfies AccountStorageConfig)
    storageHooks.beforeSet = async () => {
      throw writeError
    }

    await expect(
      accountStorage.setAccountListOrder({
        pinnedIds: ["a-2"],
        orderedIds: ["a-2", "a-1"],
      }),
    ).resolves.toBe(false)
    expect(mockLoggerError).toHaveBeenCalledWith("设置账号排序失败", writeError)
  })

  describe("replaceIdListSubset (via set*ListSubset APIs)", () => {
    it("appends subset ids when existingIds is empty", async () => {
      storageData.set(ACCOUNT_STORAGE_KEYS.ACCOUNTS, {
        accounts: [createAccount({ id: "a-1" })],
        bookmarks: [
          createBookmark({ id: "b-1" }),
          createBookmark({ id: "b-2" }),
        ],
        pinnedAccountIds: [],
        orderedAccountIds: [],
        last_updated: Date.now(),
      } satisfies AccountStorageConfig)

      const success = await accountStorage.setOrderedListSubset({
        entryType: "bookmark",
        ids: ["b-2", "b-1"],
      })

      expect(success).toBe(true)
      expect(await accountStorage.getOrderedList()).toEqual(["b-2", "b-1"])
    })

    it("is a no-op when nextSubsetIds is empty", async () => {
      storageData.set(ACCOUNT_STORAGE_KEYS.ACCOUNTS, {
        accounts: [createAccount({ id: "a-1" }), createAccount({ id: "a-2" })],
        bookmarks: [
          createBookmark({ id: "b-1" }),
          createBookmark({ id: "b-2" }),
        ],
        pinnedAccountIds: [],
        orderedAccountIds: ["a-1", "b-1", "a-2", "b-2"],
        last_updated: Date.now(),
      } satisfies AccountStorageConfig)

      const success = await accountStorage.setOrderedListSubset({
        entryType: "bookmark",
        ids: [],
      })

      expect(success).toBe(true)
      expect(await accountStorage.getOrderedList()).toEqual([
        "a-1",
        "b-1",
        "a-2",
        "b-2",
      ])
    })

    it("adds subset ids that are missing from existingIds", async () => {
      storageData.set(ACCOUNT_STORAGE_KEYS.ACCOUNTS, {
        accounts: [createAccount({ id: "a-1" }), createAccount({ id: "a-2" })],
        bookmarks: [
          createBookmark({ id: "b-1" }),
          createBookmark({ id: "b-2" }),
        ],
        pinnedAccountIds: [],
        orderedAccountIds: ["a-1", "a-2"],
        last_updated: Date.now(),
      } satisfies AccountStorageConfig)

      const success = await accountStorage.setOrderedListSubset({
        entryType: "bookmark",
        ids: ["b-2"],
      })

      expect(success).toBe(true)
      expect(await accountStorage.getOrderedList()).toEqual([
        "a-1",
        "a-2",
        "b-2",
      ])
    })

    it("de-dupes duplicates in existingIds and nextSubsetIds", async () => {
      storageData.set(ACCOUNT_STORAGE_KEYS.ACCOUNTS, {
        accounts: [createAccount({ id: "a-1" })],
        bookmarks: [
          createBookmark({ id: "b-1" }),
          createBookmark({ id: "b-2" }),
        ],
        pinnedAccountIds: [],
        orderedAccountIds: ["a-1", "b-1", "a-1", "b-1", "b-1"],
        last_updated: Date.now(),
      } satisfies AccountStorageConfig)

      const success = await accountStorage.setOrderedListSubset({
        entryType: "bookmark",
        ids: ["b-2", "b-2", "b-1", "b-1"],
      })

      expect(success).toBe(true)
      expect(await accountStorage.getOrderedList()).toEqual([
        "a-1",
        "b-2",
        "b-1",
      ])
    })

    it("preserves non-subset ids while replacing subset slots in order", async () => {
      storageData.set(ACCOUNT_STORAGE_KEYS.ACCOUNTS, {
        accounts: [
          createAccount({ id: "a-1" }),
          createAccount({ id: "a-2" }),
          createAccount({ id: "a-3" }),
        ],
        bookmarks: [
          createBookmark({ id: "b-1" }),
          createBookmark({ id: "b-2" }),
        ],
        pinnedAccountIds: [],
        orderedAccountIds: ["a-1", "b-1", "a-2", "b-2", "a-3"],
        last_updated: Date.now(),
      } satisfies AccountStorageConfig)

      const success = await accountStorage.setOrderedListSubset({
        entryType: "account",
        ids: ["a-3", "a-1"],
      })

      expect(success).toBe(true)
      expect(await accountStorage.getOrderedList()).toEqual([
        "a-3",
        "b-1",
        "a-1",
        "b-2",
        "a-2",
      ])
    })
  })

  describe("export and import resilience", () => {
    it("preserves valid explicit availability through export and import", async () => {
      const availability = buildCompleteTodayStatsAvailability({
        income: {
          status: ACCOUNT_TODAY_METRIC_STATUSES.Partial,
          reason: ACCOUNT_TODAY_METRIC_REASONS.SourcePartial,
        },
      })
      seedStorage([
        createAccount({
          id: "availability-roundtrip",
          account_info: {
            ...createAccount().account_info,
            todayStatsAvailability: availability,
          },
        }),
      ])

      const exported = await accountStorage.exportData()
      storageData.clear()
      await accountStorage.importData(exported)

      expect(
        (await accountStorage.getAccountById("availability-roundtrip"))
          ?.account_info.todayStatsAvailability,
      ).toEqual(availability)
    })

    it("getAccountByBaseUrlAndUserId migrates matched legacy accounts before returning", async () => {
      const legacyAccount = createAccount({
        id: "legacy-target",
        configVersion: 6,
        site_url: "https://legacy.example.com",
        checkIn: {
          enableDetection: true,
          autoCheckInEnabled: true,
          siteStatus: { isCheckedInToday: false },
        } as any,
        account_info: {
          id: "321",
          access_token: "token",
          username: "legacy-user",
          quota: 100,
          today_prompt_tokens: 0,
          today_completion_tokens: 0,
          today_quota_consumption: 0,
          today_requests_count: 0,
          today_income: 0,
        },
      })
      delete (legacyAccount as any).disabled
      delete (legacyAccount as any).excludeFromTotalBalance
      seedStorage([legacyAccount])

      const found = await accountStorage.getAccountByBaseUrlAndUserId(
        "https://legacy.example.com",
        321,
      )

      expect(found?.id).toBe("legacy-target")
      expect(found?.disabled).toBe(false)
      expect(found?.excludeFromTotalBalance).toBe(false)

      const persisted = storageData.get(
        ACCOUNT_STORAGE_KEYS.ACCOUNTS,
      ) as AccountStorageConfig
      expect(atIndex(persisted.accounts, 0).disabled).toBe(false)
      expect(atIndex(persisted.accounts, 0).excludeFromTotalBalance).toBe(false)
    })

    it("getAccountById migrates legacy accounts without changing user update time", async () => {
      vi.useFakeTimers()
      const now = new Date("2026-05-23T01:00:00Z")

      try {
        vi.setSystemTime(now)
        const legacyAccount = createAccount({
          id: "legacy-by-id",
          configVersion: 6,
          updated_at: 100,
          user_updated_at: 100,
          checkIn: {
            enableDetection: true,
            autoCheckInEnabled: true,
            siteStatus: { isCheckedInToday: false },
          } as any,
        })
        delete (legacyAccount as any).disabled
        delete (legacyAccount as any).excludeFromTotalBalance
        seedStorage([legacyAccount])

        const found = await accountStorage.getAccountById("legacy-by-id")

        expect(found?.id).toBe("legacy-by-id")
        expect(found?.user_updated_at).toBe(100)
        const persisted = storageData.get(
          ACCOUNT_STORAGE_KEYS.ACCOUNTS,
        ) as AccountStorageConfig
        expect(atIndex(persisted.accounts, 0).updated_at).toBe(100)
        expect(atIndex(persisted.accounts, 0).user_updated_at).toBe(100)
      } finally {
        vi.useRealTimers()
      }
    })

    it("getAccountByBaseUrlAndUserId migrates matches without changing user update time", async () => {
      vi.useFakeTimers()
      const now = new Date("2026-05-23T02:00:00Z")

      try {
        vi.setSystemTime(now)
        const legacyAccount = createAccount({
          id: "legacy-by-url-user",
          configVersion: 6,
          site_url: "https://legacy-user.example.com",
          updated_at: 200,
          user_updated_at: 200,
          checkIn: {
            enableDetection: true,
            autoCheckInEnabled: true,
            siteStatus: { isCheckedInToday: false },
          } as any,
          account_info: {
            id: "987",
            access_token: "token",
            username: "legacy-user",
            quota: 100,
            today_prompt_tokens: 0,
            today_completion_tokens: 0,
            today_quota_consumption: 0,
            today_requests_count: 0,
            today_income: 0,
          },
        })
        delete (legacyAccount as any).disabled
        delete (legacyAccount as any).excludeFromTotalBalance
        seedStorage([legacyAccount])

        const found = await accountStorage.getAccountByBaseUrlAndUserId(
          "https://legacy-user.example.com",
          987,
        )

        expect(found?.id).toBe("legacy-by-url-user")
        expect(found?.user_updated_at).toBe(200)
        const persisted = storageData.get(
          ACCOUNT_STORAGE_KEYS.ACCOUNTS,
        ) as AccountStorageConfig
        expect(atIndex(persisted.accounts, 0).updated_at).toBe(200)
        expect(atIndex(persisted.accounts, 0).user_updated_at).toBe(200)
      } finally {
        vi.useRealTimers()
      }
    })

    it("exportData rejects when storage reads fail rather than exporting an empty backup", async () => {
      seedStorage([createAccount({ id: "existing-1" })])

      let getCalls = 0
      storageHooks.beforeGet = async (key) => {
        if (key === ACCOUNT_STORAGE_KEYS.ACCOUNTS) {
          getCalls += 1
          if (getCalls > 1) {
            throw new Error("storage get failed")
          }
        }
      }

      await expect(accountStorage.exportData()).rejects.toThrow(
        "storage get failed",
      )
    })

    it("importData migrates legacy accounts before persisting them", async () => {
      const legacyAccount = createAccount({
        id: "legacy-import",
        configVersion: 6,
        checkIn: {
          enableDetection: true,
          autoCheckInEnabled: true,
          siteStatus: { isCheckedInToday: false },
        } as any,
      })
      const bookmark = createBookmark({ id: "preserved-bookmark" })

      const result = await accountStorage.importData({
        accounts: [legacyAccount],
        bookmarks: [bookmark],
        pinnedAccountIds: [legacyAccount.id, bookmark.id],
      })

      expect(result).toEqual({ migratedCount: 1 })
      const persisted = storageData.get(
        ACCOUNT_STORAGE_KEYS.ACCOUNTS,
      ) as AccountStorageConfig
      expect(persisted.accounts[0]).toMatchObject({
        id: legacyAccount.id,
        configVersion: 9,
        checkIn: expect.objectContaining({
          automaticExecutionEnabled: true,
          selection: expect.objectContaining({ mode: "automatic" }),
        }),
      })
      expect(persisted.bookmarks).toEqual([bookmark])
      expect(persisted.pinnedAccountIds).toEqual([
        legacyAccount.id,
        bookmark.id,
      ])
    })

    it("restores the backup through the JSON clone fallback", async () => {
      const backupAccount = createAccount({ id: "json-backup" })
      const backupBookmark = createBookmark({ id: "json-bookmark" })
      storageData.set(ACCOUNT_STORAGE_KEYS.ACCOUNTS, {
        accounts: [backupAccount],
        bookmarks: [backupBookmark],
        pinnedAccountIds: [backupAccount.id, backupBookmark.id],
        orderedAccountIds: [backupBookmark.id, backupAccount.id],
        last_updated: Date.now(),
      } satisfies AccountStorageConfig)
      let setCalls = 0
      storageHooks.beforeSet = async (key) => {
        if (key === ACCOUNT_STORAGE_KEYS.ACCOUNTS && ++setCalls === 1) {
          throw new Error("primary JSON-fallback write failed")
        }
      }
      vi.stubGlobal("structuredClone", undefined)

      try {
        await expect(
          accountStorage.importData({
            accounts: [createAccount({ id: "replacement" })],
          }),
        ).rejects.toThrow("primary JSON-fallback write failed")

        expect(storageData.get(ACCOUNT_STORAGE_KEYS.ACCOUNTS)).toMatchObject({
          accounts: [{ id: backupAccount.id }],
          bookmarks: [{ id: backupBookmark.id }],
          pinnedAccountIds: [backupAccount.id, backupBookmark.id],
          orderedAccountIds: [backupBookmark.id, backupAccount.id],
        })
      } finally {
        vi.unstubAllGlobals()
      }
    })

    it("importData restores the backup config when the migrated write fails", async () => {
      storageHooks.beforeGet = async () => {}

      const backupAccount = createAccount({ id: "backup-1" })
      const backupBookmark = createBookmark({ id: "bookmark-1" })
      storageData.set(ACCOUNT_STORAGE_KEYS.ACCOUNTS, {
        accounts: [backupAccount],
        bookmarks: [backupBookmark],
        pinnedAccountIds: ["backup-1", "bookmark-1"],
        orderedAccountIds: ["bookmark-1", "backup-1"],
        last_updated: Date.now(),
      } satisfies AccountStorageConfig)

      let setCalls = 0
      storageHooks.beforeSet = async (key) => {
        if (key === ACCOUNT_STORAGE_KEYS.ACCOUNTS) {
          setCalls += 1
          if (setCalls === 1) {
            throw new Error("primary write failed")
          }
        }
      }

      await expect(
        accountStorage.importData({
          accounts: [createAccount({ id: "imported-1" })],
          pinnedAccountIds: ["imported-1"],
        }),
      ).rejects.toThrow("primary write failed")

      const restored = storageData.get(
        ACCOUNT_STORAGE_KEYS.ACCOUNTS,
      ) as AccountStorageConfig
      expect(restored.accounts).toHaveLength(1)
      expect(atIndex(restored.accounts, 0).id).toBe("backup-1")
      expect(restored.bookmarks).toEqual([backupBookmark])
      expect(restored.pinnedAccountIds).toEqual(["backup-1", "bookmark-1"])
      expect(restored.orderedAccountIds).toEqual(["bookmark-1", "backup-1"])
    })

    it("importData keeps the newest deleted entry record when markers collide", async () => {
      storageData.set(ACCOUNT_STORAGE_KEYS.ACCOUNTS, {
        accounts: [],
        bookmarks: [],
        pinnedAccountIds: [],
        orderedAccountIds: [],
        deletedEntryRecords: {
          "same-id": {
            kind: "account",
            deletedAt: 300,
            entryUpdatedAt: 150,
          },
          "incoming-older": {
            kind: "bookmark",
            deletedAt: 100,
            entryUpdatedAt: 50,
          },
        },
        last_updated: Date.now(),
      } satisfies AccountStorageConfig)

      await accountStorage.importData({
        accounts: [createAccount({ id: "imported-1" })],
        deletedEntryRecords: {
          "same-id": {
            kind: "account",
            deletedAt: 200,
            entryUpdatedAt: 100,
          },
          "incoming-older": {
            kind: "bookmark",
            deletedAt: 400,
            entryUpdatedAt: 350,
          },
        },
      })

      const imported = storageData.get(
        ACCOUNT_STORAGE_KEYS.ACCOUNTS,
      ) as AccountStorageConfig

      expect(imported.deletedEntryRecords).toMatchObject({
        "same-id": {
          kind: "account",
          deletedAt: 300,
          entryUpdatedAt: 150,
        },
        "incoming-older": {
          kind: "bookmark",
          deletedAt: 400,
          entryUpdatedAt: 350,
        },
      })
    })

    it("importData sanitizes bookmarks and filters pinned and ordered ids to surviving entries", async () => {
      const result = await accountStorage.importData({
        accounts: [createAccount({ id: "imported-1" })],
        bookmarks: [
          null as any,
          {
            id: "dup",
            name: " Older ",
            url: " https://old.example.com ",
            tagIds: [" t1 ", "t1", 123 as any],
            notes: 123 as any,
            created_at: 1,
            updated_at: 2,
          },
          {
            id: "dup",
            name: " Newer ",
            url: " https://new.example.com ",
            tagIds: ["t2", "t2", "" as any],
            notes: "note",
            created_at: 3,
            updated_at: 4,
          },
          {
            id: "bookmark-2",
            name: " Bookmark 2 ",
            url: " https://bookmark2.example.com ",
            created_at: 5,
          } as any,
          {
            id: "",
            name: "Missing Id",
            url: "https://skip.example.com",
          } as any,
        ],
        pinnedAccountIds: ["dup", "imported-1", "missing", "dup"],
        orderedAccountIds: [
          "missing",
          "dup",
          "imported-1",
          "bookmark-2",
          "dup",
        ],
      })

      expect(result).toEqual({
        migratedCount: expect.any(Number),
      })

      const imported = storageData.get(
        ACCOUNT_STORAGE_KEYS.ACCOUNTS,
      ) as AccountStorageConfig

      expect(imported.bookmarks).toEqual([
        {
          id: "dup",
          name: "Newer",
          url: "https://new.example.com",
          tagIds: ["t2"],
          notes: "note",
          created_at: 3,
          updated_at: 4,
        },
        {
          id: "bookmark-2",
          name: "Bookmark 2",
          url: "https://bookmark2.example.com",
          tagIds: [],
          notes: "",
          created_at: 5,
          updated_at: 5,
        },
      ])
      expect(imported.pinnedAccountIds).toEqual(["dup", "imported-1"])
      expect(imported.orderedAccountIds).toEqual([
        "dup",
        "imported-1",
        "bookmark-2",
      ])
    })
  })

  it("clearAllData returns false when storage removal fails", async () => {
    seedStorage([createAccount({ id: "to-clear" })])

    storageHooks.beforeRemove = async (key) => {
      if (key === ACCOUNT_STORAGE_KEYS.ACCOUNTS) {
        throw new Error("remove failed")
      }
    }

    await expect(accountStorage.clearAllData()).resolves.toBe(false)
    expect(storageData.get(ACCOUNT_STORAGE_KEYS.ACCOUNTS)).toBeDefined()
  })
})

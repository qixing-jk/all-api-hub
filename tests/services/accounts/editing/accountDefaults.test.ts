import { describe, expect, it } from "vitest"

import { ACCOUNT_LOGIN_METHODS } from "~/constants/accountLogin"
import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
  CHECK_IN_SELECTION_MODES,
} from "~/constants/checkIn"
import {
  CURRENCIES,
  DEFAULT_USD_TO_CNY_RATE,
  QUOTA_PER_USD,
} from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import { calculateAccountStats } from "~/services/accounts/accountStorage/accountStatistics"
import {
  accountBalanceScope,
  accountBalanceSnapshot,
  getAccountBalanceSnapshots,
} from "~/services/accounts/balanceSnapshot"
import {
  AccountUpdateUserTimestampMode,
  applySiteAccountUpdates,
  createDefaultAccountStorageConfig,
  createPersistedSiteAccount,
  normalizeAccountStorageConfigForRead,
  normalizeAccountStorageConfigForWrite,
  normalizeSiteAccount,
} from "~/services/accounts/editing/accountDefaults"
import { CURRENT_CONFIG_VERSION } from "~/services/accounts/migrations/accountDataMigration"
import { ANYROUTER_CONSOLE } from "~/services/accountSiteDefinitions/deployments"
import { balancePosition, observeAmount } from "~/services/amounts/balance"
import {
  ASSET_KINDS,
  BALANCE_NATURES,
  BALANCE_VALIDITY_KINDS,
  EVIDENCE_KINDS,
  FINANCIAL_COVERAGE,
  FINANCIAL_SUBJECT_KINDS,
  SCOPE_SELECTION_KINDS,
} from "~/services/amounts/financialConstants"
import { mergeCheckInDiscoveryResults } from "~/services/checkin/autoCheckin/domain"
import { publicSiteDayUsage } from "~/services/sharing/shareSnapshots/consumptionSummary"
import type { AccountStorageConfig, SiteAccount } from "~/types"
import { AuthTypeEnum, SiteHealthStatus } from "~/types"
import {
  ACCOUNT_TODAY_METRIC_REASONS,
  ACCOUNT_TODAY_METRIC_STATUSES,
} from "~/types/accountTodayStats"

describe("accountDefaults", () => {
  it.each(["matched", "unsupported"] as const)(
    "keeps a definitive %s recheck after saving and reopening a manual choice",
    (outcome) => {
      const methodId = AUTO_CHECKIN_METHOD_IDS.VeloeraDailyCheckIn
      const account = createSiteAccount({ site_type: SITE_TYPES.VELOERA })
      const selection = { mode: CHECK_IN_SELECTION_MODES.Manual, methodId }
      const status = {
        outcome: "known",
        availability: "enabled",
        today: "checked",
        evidence: { source: "probe", observedAt: 400 },
      } as const
      account.checkIn = {
        automaticExecutionEnabled: false,
        selection,
        methodKnowledge: {
          methods: {
            [methodId]: {
              detection: {
                outcome: "matched",
                evidence: { source: "probe", observedAt: 100 },
                lastUnknownAttempt: { reason: "timeout", attemptedAt: 200 },
              },
              status,
            },
          },
        },
      }
      const detection = {
        outcome,
        evidence: { source: "probe", observedAt: 300 },
      } as const
      const checkIn = mergeCheckInDiscoveryResults({
        config: account.checkIn,
        candidateMethodIds: [methodId],
        detections: { [methodId]: detection },
        completedAt: 300,
      })
      const saved = applySiteAccountUpdates({
        account,
        updates: { checkIn },
        now: 500,
        userTimestampMode: AccountUpdateUserTimestampMode.Touch,
      })
      const reopened = normalizeAccountStorageConfigForRead(
        JSON.parse(JSON.stringify({ accounts: [saved] })),
        600,
      ).accounts[0]?.checkIn
      expect(reopened?.methodKnowledge.methods[methodId]).toEqual({
        detection,
        status,
      })
      expect(reopened?.selection).toEqual(selection)
      expect(reopened?.automaticExecutionEnabled).toBe(false)
    },
  )

  it("upgrades a saved hosted check-in selection and keeps the manual mode", () => {
    const legacyMethod = AUTO_CHECKIN_METHOD_IDS.AnyrouterDailyCheckIn
    const method = AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
    const account = createSiteAccount({
      site_type: ANYROUTER_CONSOLE.siteType,
      site_url: ANYROUTER_CONSOLE.origin,
      authType: AuthTypeEnum.AccessToken,
    })
    account.account_info.access_token = "saved-token"
    account.checkIn = {
      ...account.checkIn,
      automaticExecutionEnabled: false,
      selection: {
        mode: CHECK_IN_SELECTION_MODES.Manual,
        methodId: legacyMethod,
      },
    }

    const saved = normalizeSiteAccount(account)

    expect(saved.checkIn).toMatchObject({
      automaticExecutionEnabled: false,
      selection: { mode: "manual", methodId: method },
      methodKnowledge: {
        methods: { [method]: { detection: { outcome: "matched" } } },
      },
    })
    expect(
      saved.checkIn.methodKnowledge.methods[method]?.status,
    ).toBeUndefined()
    expect(normalizeSiteAccount(saved)).toEqual(saved)
    expect(
      normalizeSiteAccount({
        ...account,
        site_url: "https://mirror.example.invalid",
      }).checkIn.selection.methodId,
    ).toBe(legacyMethod)
  })

  it("retains observed New API knowledge when upgrading a saved AnyRouter selection", () => {
    const methodId = AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
    const account = createSiteAccount({
      site_type: ANYROUTER_CONSOLE.siteType,
      site_url: ANYROUTER_CONSOLE.origin,
      authType: AuthTypeEnum.AccessToken,
    })
    account.account_info.access_token = "saved-token"
    const observed = {
      detection: {
        outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched,
        evidence: {
          source: CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.Probe,
          observedAt: 100,
        },
      },
    } as const
    account.checkIn.selection.methodId =
      AUTO_CHECKIN_METHOD_IDS.AnyrouterDailyCheckIn
    account.checkIn.methodKnowledge.methods[methodId] = observed

    const { checkIn } = normalizeSiteAccount(account)

    expect(checkIn.selection.methodId).toBe(methodId)
    expect(checkIn.methodKnowledge.methods[methodId]).toEqual(observed)
  })

  it.each(["usage", "usageObservations"] as const)(
    "preserves partial native cost through saving and sharing %s",
    (field) => {
      const account = createSiteAccount({ last_sync_time: Date.now() })
      const cost = {
        asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
        scope: accountBalanceScope({
          baseUrl: account.site_url,
          accountId: account.id,
        }),
        amount: observeAmount(
          "3",
          {
            adapter: "fixture",
            operation: "stats",
            contractVersion: "1",
            kind: EVIDENCE_KINDS.Reported,
          },
          Date.now(),
        ),
        coverage: FINANCIAL_COVERAGE.Partial,
      }
      const usage = { scope: "site_today" as const, cost }
      if (field === "usage") account.account_info.usage = usage
      else account.account_info.usageObservations = [usage]
      const saved = normalizeSiteAccount(account)
      const readings =
        field === "usage"
          ? [saved.account_info.usage!]
          : saved.account_info.usageObservations!
      expect(publicSiteDayUsage(readings)[0]).toMatchObject({
        cost: { value: "3" },
        costCoverage: "partial",
      })
    },
  )
  it("freezes the legacy manual reference clock without upgrading it to an exact edit time", () => {
    const original = createSiteAccount({
      manualBalanceUsd: "2",
      user_updated_at: 100,
    })
    const saved = applySiteAccountUpdates({
      account: original,
      updates: { notes: "changed" },
      now: 200,
      userTimestampMode: AccountUpdateUserTimestampMode.Touch,
    })
    expect(
      getAccountBalanceSnapshots(saved).manual?.positions[0]?.amount,
    ).toMatchObject({
      observedAt: 100,
      source: { contractVersion: "legacy-clock" },
    })
  })
  it("keeps the manual amount observation clock independent of unrelated edits", () => {
    const original = createSiteAccount()
    const withAmount = applySiteAccountUpdates({
      account: original,
      updates: { manualBalanceUsd: "2.50" },
      now: 100,
      userTimestampMode: AccountUpdateUserTimestampMode.Touch,
    })
    const renamed = applySiteAccountUpdates({
      account: withAmount,
      updates: { notes: "new note", manualBalanceUsd: "2.5" },
      now: 200,
      userTimestampMode: AccountUpdateUserTimestampMode.Touch,
    })
    expect(
      getAccountBalanceSnapshots(renamed).manual?.positions[0]?.amount,
    ).toMatchObject({ value: "2.5", observedAt: 100 })
    const changed = applySiteAccountUpdates({
      account: renamed,
      updates: { manualBalanceUsd: "3" },
      now: 300,
      userTimestampMode: AccountUpdateUserTimestampMode.Touch,
    })
    expect(
      getAccountBalanceSnapshots(changed).manual?.positions[0]?.amount,
    ).toMatchObject({ value: "3", observedAt: 300 })
    const cleared = applySiteAccountUpdates({
      account: changed,
      updates: { manualBalanceUsd: "" },
      now: 400,
      userTimestampMode: AccountUpdateUserTimestampMode.Touch,
    })
    expect(getAccountBalanceSnapshots(cleared).manual).toBeUndefined()
    expect(cleared.manualBalanceObservation).toBeUndefined()
  })
  it.each([
    { site_url: "https://other.example" },
    { account_info: { id: "2" } },
    { site_type: SITE_TYPES.SUB2API },
  ])(
    "retains balances only as last known after saving a changed identity: %j",
    (updates) => {
      const account = createSiteAccount({ notes: "keep note" })
      const scope = {
        subject: {
          kind: FINANCIAL_SUBJECT_KINDS.Account,
          accountId: account.id,
        } as const,
        authority: account.site_url,
        models: { kind: SCOPE_SELECTION_KINDS.All } as const,
        groups: { kind: SCOPE_SELECTION_KINDS.All } as const,
        projects: { kind: SCOPE_SELECTION_KINDS.All } as const,
        keys: { kind: SCOPE_SELECTION_KINDS.All } as const,
      }
      account.account_info.balance = accountBalanceSnapshot(
        scope,
        [
          balancePosition({
            id: "wallet",
            scope,
            value: "20",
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
      expect(calculateAccountStats([account]).total_quota).toBe(10_000_000)
      const saved = applySiteAccountUpdates({
        account,
        updates,
        now: 200,
        userTimestampMode: AccountUpdateUserTimestampMode.Touch,
      })
      expect(saved.account_info.balance?.positions[0]?.amount).toMatchObject({
        status: "stale",
        value: "20",
        observedAt: 100,
      })
      expect(saved.account_info.balance?.positions[0]?.scope.authority).toBe(
        account.site_url,
      )
      expect(saved.notes).toBe("keep note")
      expect(calculateAccountStats([saved]).total_quota).toBe(0)
      expect(account.account_info.balance.positions[0]?.amount.status).toBe(
        "known",
      )
    },
  )
  it("archives Requesty's legacy allowance projection without inferring a current monetary balance", () => {
    const saved = createSiteAccount({ site_type: SITE_TYPES.REQUESTY })
    saved.account_info.quota = 6_250_000
    saved.account_info.nativeBalance = {
      unit: CURRENCIES.USD,
      total: 12.5,
      permanent: 12.5,
      daily: 0,
      components: [{ kind: "permanent", amount: 12.5 }],
    }
    const normalized = normalizeSiteAccount(saved)
    expect(normalized.account_info.nativeBalance).toBeUndefined()
    expect(normalized.account_info.legacyFinancial).toMatchObject({
      quota: 6_250_000,
      nativeBalance: saved.account_info.nativeBalance,
    })
    expect(normalized.account_info.balance?.positions[0]?.amount).toMatchObject(
      { status: "stale", value: "12.5", source: { kind: "legacy" } },
    )
    const stats = calculateAccountStats([normalized])
    expect(stats.total_quota).toBe(0)
    expect(stats.balancePortfolio).toMatchObject({
      amounts: [],
      eligibleCount: 1,
      includedCount: 0,
      coverage: "partial",
    })
    expect(saved.account_info.nativeBalance?.total).toBe(12.5)
  })
  it.each([
    { site_url: "https://other.example" },
    { account_info: { id: "2" } },
    { site_type: SITE_TYPES.SUB2API },
  ])(
    "preserves an explicit replacement login when identity changes: %j",
    (identity) => {
      const login = {
        methodId: ACCOUNT_LOGIN_METHODS.Password,
        credentials: { username: "bob", password: " new secret " },
      }
      const changed = applySiteAccountUpdates({
        account: createSiteAccount({
          login: {
            methodId: ACCOUNT_LOGIN_METHODS.Password,
            credentials: { username: "alice", password: "old secret" },
          },
        }),
        updates: { ...identity, login },
        now: 20,
        userTimestampMode: AccountUpdateUserTimestampMode.Touch,
      })
      expect(changed.login).toEqual(login)
    },
  )
  it("does not carry saved console passwords to a changed account origin or identity", () => {
    const saved = createSiteAccount({
      login: {
        methodId: ACCOUNT_LOGIN_METHODS.Password,
        credentials: { username: "alice", password: " secret " },
      },
    })
    for (const updates of [
      { site_url: "https://other.example" },
      { account_info: { id: "2" } },
      { site_type: SITE_TYPES.SUB2API },
    ]) {
      const changed = applySiteAccountUpdates({
        account: saved,
        updates,
        now: 20,
        userTimestampMode: AccountUpdateUserTimestampMode.Touch,
      })
      expect(changed.login).toBeUndefined()
    }
    expect(normalizeSiteAccount(saved).login?.credentials).toEqual({
      username: "alice",
      password: " secret ",
    })
  })
  const createSiteAccount = (
    overrides: Partial<SiteAccount> = {},
  ): SiteAccount =>
    ({
      id: "test-account-1",
      site_name: "Test Site",
      site_url: "https://test.com",
      health: { status: SiteHealthStatus.Healthy },
      site_type: SITE_TYPES.UNKNOWN,
      exchange_rate: 7,
      account_info: {
        id: "1",
        access_token: "token",
        username: "user",
        quota: 1000,
        today_prompt_tokens: 0,
        today_completion_tokens: 0,
        today_quota_consumption: 0,
        today_requests_count: 0,
        today_income: 0,
      },
      last_sync_time: 0,
      updated_at: 0,
      user_updated_at: 0,
      created_at: 0,
      notes: "",
      authType: AuthTypeEnum.AccessToken,
      disabled: false,
      excludeFromTotalBalance: false,
      checkIn: {
        automaticExecutionEnabled: false,
        methodKnowledge: { methods: {} },
        selection: { mode: "automatic" as const },
      },
      tagIds: [],
      ...overrides,
    }) as SiteAccount

  describe("normalizeAccountStorageConfigForRead", () => {
    it("defaults missing top-level collections and last_updated", () => {
      const normalized = normalizeAccountStorageConfigForRead(undefined, 123)
      expect(normalized).toEqual({
        schemaVersion: 1,
        accounts: [],
        bookmarks: [],
        pinnedAccountIds: [],
        orderedAccountIds: [],
        deletedEntryRecords: {},
        last_updated: 123,
      })
    })

    it("preserves provided top-level collections", () => {
      const raw: AccountStorageConfig = {
        schemaVersion: 1,
        accounts: [createSiteAccount()],
        bookmarks: [] as any,
        pinnedAccountIds: ["a"],
        orderedAccountIds: ["b"],
        deletedEntryRecords: {},
        last_updated: 42,
      }

      expect(normalizeAccountStorageConfigForRead(raw, 999)).toEqual(raw)
    })

    it("drops reserved deletion marker ids into a null-prototype map", () => {
      const persistedDeletedEntryRecords = JSON.parse(`{
        "safe": {
          "kind": "account",
          "deletedAt": 200,
          "entryUpdatedAt": 100
        },
        "__proto__": {
          "kind": "account",
          "deletedAt": 201,
          "entryUpdatedAt": 101
        },
        "constructor": {
          "kind": "bookmark",
          "deletedAt": 202,
          "entryUpdatedAt": 102
        },
        "prototype": {
          "kind": "bookmark",
          "deletedAt": 203,
          "entryUpdatedAt": 103
        }
      }`)

      const normalized = normalizeAccountStorageConfigForRead(
        {
          accounts: [],
          deletedEntryRecords: persistedDeletedEntryRecords,
        } as any,
        999,
      )

      expect(Object.getPrototypeOf(normalized.deletedEntryRecords)).toBeNull()
      expect(normalized.deletedEntryRecords).toEqual({
        safe: {
          kind: "account",
          deletedAt: 200,
          entryUpdatedAt: 100,
        },
      })
      expect(({} as any).safe).toBeUndefined()
    })
  })

  describe("storage helpers", () => {
    it("creates the canonical default storage shape", () => {
      expect(createDefaultAccountStorageConfig(321)).toEqual({
        schemaVersion: 1,
        accounts: [],
        bookmarks: [],
        pinnedAccountIds: [],
        orderedAccountIds: [],
        deletedEntryRecords: {},
        last_updated: 321,
      })
    })

    it("rejects malformed account collections before persistence", () => {
      expect(() =>
        normalizeAccountStorageConfigForWrite(
          { accounts: "bad", bookmarks: [], last_updated: 1 } as any,
          456,
        ),
      ).toThrow("unsupported_or_invalid_account_storage")
    })
    it("normalizes valid write envelopes before persistence", () => {
      expect(
        normalizeAccountStorageConfigForWrite(
          {
            accounts: [],
            bookmarks: [],
            pinnedAccountIds: "bad",
            orderedAccountIds: ["ordered-1"],
            last_updated: 1,
          } as any,
          456,
        ),
      ).toEqual({
        schemaVersion: 1,
        accounts: [],
        bookmarks: [],
        pinnedAccountIds: [],
        orderedAccountIds: ["ordered-1"],
        deletedEntryRecords: {},
        last_updated: 456,
      })
    })
  })

  describe("normalizeSiteAccount", () => {
    it.each([
      { unit: "USD_XNO", total: 0, nanoBalance: -1 },
      { unit: "USD_XNO", total: 0, nanoBalance: Infinity },
      { unit: "USD_XNO", total: 0 },
      { unit: "quota", total: 1, asset: {} },
      {
        unit: "quota",
        total: Infinity,
        asset: {
          id: "token",
          label: "Token",
          displayScale: 1000000,
          displayLabel: "M Token",
        },
      },
    ])(
      "archives malformed legacy balances without exposing a current native projection %j",
      (nativeBalance) => {
        const source = createSiteAccount()
        const normalized = normalizeSiteAccount({
          ...source,
          account_info: {
            ...source.account_info,
            nativeBalance:
              nativeBalance as typeof source.account_info.nativeBalance,
          },
        })
        expect(normalized.account_info.nativeBalance).toBeUndefined()
        expect(normalized.account_info.legacyFinancial?.nativeBalance).toEqual(
          nativeBalance,
        )
        expect(
          calculateAccountStats([normalized]).balancePortfolio?.amounts,
        ).toEqual([])
      },
    )
    it("preserves signed atomic token balances", () => {
      const asset = {
        id: "https://emrank.tech/token",
        label: "Token",
        displayScale: 1000000,
        displayLabel: "M Token",
      }
      const source = createSiteAccount({ site_type: "emrank" })
      source.account_info.nativeBalance = {
        unit: "quota",
        asset,
        total: -1234567,
      }
      const normalized = normalizeSiteAccount(source)
      expect(normalized.account_info.legacyFinancial?.nativeBalance).toEqual(
        source.account_info.nativeBalance,
      )
      expect(normalized.account_info.balance?.positions[0]).toMatchObject({
        asset: { kind: "quota", ...asset },
        amount: {
          status: "stale",
          value: "-1234567",
          source: { kind: "legacy" },
        },
      })
    })

    it("archives original timed allowance details without reinterpreting them", () => {
      const source = createSiteAccount()
      const details = [
        { amount: 2 },
        null,
        { kind: "unknown", amount: 2 },
        { kind: "timed", amount: Infinity },
        {
          kind: "timed",
          amount: 2,
          name: 123,
          scope: null,
          unlockedModels: [null, "gpt-4o"],
          unlimited: "true",
          expiresAt: "2099-01-01",
          resetAt: 123,
        },
      ]
      source.account_info.nativeBalance = {
        unit: CURRENCIES.USD,
        total: 2,
        permanent: 0,
        daily: 2,
        timedDetails: details,
        components: details,
      } as unknown as NonNullable<SiteAccount["account_info"]["nativeBalance"]>
      const normalized = normalizeSiteAccount(source)
      expect(normalized.account_info.nativeBalance).toBeUndefined()
      expect(normalized.account_info.legacyFinancial?.nativeBalance).toEqual(
        source.account_info.nativeBalance,
      )
      expect(
        normalized.account_info.balance?.positions[0]?.amount,
      ).toMatchObject({
        status: "stale",
        value: "2",
        source: { kind: "legacy" },
      })
    })

    it("retains scoped USD allowances through storage normalization", () => {
      const source = createSiteAccount()
      source.account_info.nativeBalance = {
        unit: CURRENCIES.USD,
        total: 6,
        permanent: 1,
        daily: 2,
        components: [
          { kind: "permanent", amount: 1 },
          { kind: "timed", amount: 2 },
          {
            kind: "subscription",
            amount: 3,
            name: "Monthly",
            scope: "premium-only",
            unlockedModels: ["gpt-4o"],
            expiresAt: "2099-01-01",
          },
          { kind: "group", amount: 4, scope: "premium" },
        ],
      }
      expect(
        normalizeSiteAccount(source).account_info.legacyFinancial
          ?.nativeBalance,
      ).toMatchObject(source.account_info.nativeBalance)
    })

    it("archives native credits and preserves that reference through unrelated updates", () => {
      const source = createSiteAccount()
      source.account_info.nativeBalance = {
        unit: "credits",
        total: 36000,
        permanent: 34000,
        daily: 2000,
      }
      const normalized = normalizeSiteAccount(source)
      expect(normalized.account_info.legacyFinancial?.nativeBalance).toEqual(
        source.account_info.nativeBalance,
      )
      const refreshed = applySiteAccountUpdates({
        account: normalized,
        updates: { notes: "changed" },
        now: 12345,
        userTimestampMode: AccountUpdateUserTimestampMode.Preserve,
      })
      expect(refreshed.account_info.legacyFinancial).toEqual(
        normalized.account_info.legacyFinancial,
      )
      expect(refreshed.account_info.balance).toEqual(
        normalized.account_info.balance,
      )
      expect(refreshed.account_info).not.toHaveProperty("nativeBalance")
    })
    it.each([0, 9e15, 100])(
      "rejects invalid clocks or contradictory subscription evidence at %s",
      (observedAt) => {
        const account = createSiteAccount()
        account.account_info.subscription = {
          isActive: observedAt !== 100,
          activation: {
            status: "known",
            observedAt,
            value: true,
            source: {
              adapter: "fixture",
              operation: "subscription",
              contractVersion: "1",
              kind: "reported",
            },
          },
        }
        const saved = normalizeSiteAccount(account).account_info.subscription
        expect(saved?.activation).toBeUndefined()
        expect(saved?.isActive).toBe(observedAt !== 100)
      },
    )
    it("retains token allowances through account normalization without treating them as request counts", () => {
      const normalized = normalizeSiteAccount(
        createSiteAccount({
          account_info: {
            ...createSiteAccount().account_info,
            subscription: {
              name: "Dahl",
              billingType: "tokens",
              remainingTokens: 100000000,
              isActive: true,
            },
          },
        }),
      )
      expect(normalized.account_info.subscription?.remainingTokens).toBe(
        100000000,
      )
      expect(
        normalized.account_info.subscription?.remainingCount,
      ).toBeUndefined()
    })
    it("normalizes V7 check-in config without retaining legacy runtime fields", () => {
      const normalized = normalizeSiteAccount(
        createSiteAccount({
          configVersion: 7,
          checkIn: {
            automaticExecutionEnabled: false,
            methodKnowledge: { methods: {} },
            selection: { mode: "automatic" as const },
            enableDetection: true,
            autoCheckInEnabled: true,
            siteStatus: { isCheckedInToday: true },
          } as any,
        }),
      )

      expect(normalized.checkIn).toEqual({
        automaticExecutionEnabled: false,
        methodKnowledge: { methods: {} },
        selection: { mode: "automatic" as const },
      })
    })

    it("drops legacy identity provenance from persisted account info", () => {
      const legacy = createSiteAccount({
        account_info: {
          ...createSiteAccount().account_info,
          identity_scope: "local",
        } as unknown as SiteAccount["account_info"],
      })

      expect(normalizeSiteAccount(legacy).account_info).not.toHaveProperty(
        "identity_scope",
      )
    })

    it("drops legacy account-level check-in capability flags", () => {
      const legacy = createSiteAccount() as SiteAccount & {
        can_check_in?: boolean
        supports_check_in?: boolean
      }
      legacy.can_check_in = true
      legacy.supports_check_in = true

      const normalized = normalizeSiteAccount(legacy)

      expect(normalized).not.toHaveProperty("can_check_in")
      expect(normalized).not.toHaveProperty("supports_check_in")
    })

    it("preserves legacy numeric statistics without inventing availability", () => {
      const legacy = createSiteAccount({
        account_info: {
          ...createSiteAccount().account_info,
          today_quota_consumption: 123,
        },
      })

      const normalized = normalizeSiteAccount(legacy)

      expect(normalized.account_info.today_quota_consumption).toBe(123)
      expect(normalized.account_info.todayStatsAvailability).toBeUndefined()
    })

    it("normalizes malformed explicit availability closed and preserves valid groups", () => {
      const normalized = normalizeSiteAccount(
        createSiteAccount({
          account_info: {
            ...createSiteAccount().account_info,
            todayStatsAvailability: {
              consumption: {
                status: ACCOUNT_TODAY_METRIC_STATUSES.Partial,
                reason: ACCOUNT_TODAY_METRIC_REASONS.Unsupported,
              },
              requests: { status: ACCOUNT_TODAY_METRIC_STATUSES.Complete },
              tokens: { status: ACCOUNT_TODAY_METRIC_STATUSES.Complete },
              income: { status: ACCOUNT_TODAY_METRIC_STATUSES.Complete },
            },
          },
        }),
      )

      expect(normalized.account_info.todayStatsAvailability).toEqual({
        consumption: {
          status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
          reason: ACCOUNT_TODAY_METRIC_REASONS.LegacyUnclassified,
        },
        requests: { status: ACCOUNT_TODAY_METRIC_STATUSES.Complete },
        tokens: { status: ACCOUNT_TODAY_METRIC_STATUSES.Complete },
        income: { status: ACCOUNT_TODAY_METRIC_STATUSES.Complete },
      })
    })
    it("applies backward-compatible defaults for missing additive fields", () => {
      const legacy = createSiteAccount()
      delete (legacy as any).disabled
      delete (legacy as any).excludeFromTotalBalance
      delete (legacy as any).excludeFromTodayIncome
      delete (legacy as any).tagIds
      delete (legacy as any).tags
      delete (legacy as any).checkIn
      delete (legacy as any).notes

      const normalized = normalizeSiteAccount(legacy as any)

      expect(normalized.disabled).toBe(false)
      expect(normalized.excludeFromTotalBalance).toBe(false)
      expect(normalized.excludeFromTodayIncome).toBe(false)
      expect(normalized.tagIds).toEqual([])
      expect(normalized.tags).toBeUndefined()
      expect(normalized.notes).toBe("")
      expect(normalized.checkIn).toEqual({
        automaticExecutionEnabled: true,
        methodKnowledge: { methods: {} },
        selection: { mode: "automatic" },
      })
    })

    it("falls back legacy user update timestamp to updated_at", () => {
      const legacy = createSiteAccount({
        updated_at: 123,
      })
      delete (legacy as any).user_updated_at

      const normalized = normalizeSiteAccount(legacy as any)

      expect(normalized.updated_at).toBe(123)
      expect(normalized.user_updated_at).toBe(123)
    })

    it("preserves explicit values over defaults", () => {
      const account = createSiteAccount({
        disabled: true,
        excludeFromTotalBalance: true,
        excludeFromTodayIncome: true,
        tagIds: ["t1"],
        tags: ["Legacy"],
        checkIn: {
          automaticExecutionEnabled: false,
          methodKnowledge: { methods: {} },
          selection: { mode: "automatic" },
        },
        notes: "hello",
        updated_at: 456,
        user_updated_at: 123,
      })

      const normalized = normalizeSiteAccount(account)

      expect(normalized.disabled).toBe(true)
      expect(normalized.excludeFromTotalBalance).toBe(true)
      expect(normalized.excludeFromTodayIncome).toBe(true)
      expect(normalized.tagIds).toEqual(["t1"])
      expect(normalized.tags).toEqual(["Legacy"])
      expect(normalized.checkIn.automaticExecutionEnabled).toBe(false)
      expect(normalized.checkIn.selection).toEqual({ mode: "automatic" })
      expect(normalized.notes).toBe("hello")
      expect(normalized.updated_at).toBe(456)
      expect(normalized.user_updated_at).toBe(123)
    })

    it("preserves known legacy auth modes independently of current site policy", () => {
      const normalized = normalizeSiteAccount(
        createSiteAccount({
          site_type: SITE_TYPES.SHAREDCHAT,
          authType: AuthTypeEnum.AccessToken,
        }),
      )

      expect(normalized.site_type).toBe(SITE_TYPES.SHAREDCHAT)
      expect(normalized.authType).toBe(AuthTypeEnum.AccessToken)
    })

    it("canonicalizes AIHubMix accounts to the console web origin", () => {
      const normalized = normalizeSiteAccount(
        createSiteAccount({
          site_type: SITE_TYPES.AIHUBMIX,
          site_url: "https://aihubmix.com/statistics?tab=detail",
        }),
      )

      expect(normalized.site_url).toBe("https://console.aihubmix.com")
    })

    it("coerces invalid persisted values to stable defaults", () => {
      const normalized = normalizeSiteAccount({
        ...createSiteAccount(),
        site_type: "",
        exchange_rate: "bad" as any,
        authType: "invalid-auth" as any,
        account_info: {
          ...createSiteAccount().account_info,
          id: 12 as any,
          quota: "15" as any,
          today_income: "invalid" as any,
        },
        health: {
          status: "invalid-status" as any,
          reason: 123 as any,
          code: "UNHEALTHY" as any,
        },
        checkIn: {
          enableDetection: 1 as any,
          customCheckIn: {
            url: "https://checkin.example",
          },
        } as any,
        tagIds: [" first ", "", 2 as any, "second"],
        tags: "legacy" as any,
      } as any)

      expect(normalized.site_type).toBe(SITE_TYPES.UNKNOWN)
      expect(normalized.exchange_rate).toBe(DEFAULT_USD_TO_CNY_RATE)
      expect(normalized.authType).toBe(AuthTypeEnum.AccessToken)
      expect(normalized.account_info.id).toBe("12")
      expect(normalized.account_info.legacyFinancial?.quota).toBe("15")
      expect(normalized.account_info).not.toHaveProperty("quota")
      expect(normalized.account_info.today_income).toBe(0)
      expect(normalized.health.status).toBe(SiteHealthStatus.Unknown)
      expect(normalized.health.reason).toBeUndefined()
      expect(normalized.health.code).toBe("UNHEALTHY")
      expect(normalized.checkIn.automaticExecutionEnabled).toBe(true)
      expect(normalized.checkIn.methodKnowledge.methods).toEqual({})
      expect(normalized.checkIn.customCheckIn?.openRedeemWithCheckIn).toBe(true)
      expect(normalized.tagIds).toEqual(["first", "second"])
      expect(normalized.tags).toBeUndefined()
    })

    it("preserves string account identity and normalizes legacy numeric ids to strings", () => {
      expect(
        normalizeSiteAccount(
          createSiteAccount({
            account_info: {
              ...createSiteAccount().account_info,
              id: "aihubmix-user" as any,
            },
          }),
        ).account_info.id,
      ).toBe("aihubmix-user")

      expect(
        normalizeSiteAccount(
          createSiteAccount({
            account_info: {
              ...createSiteAccount().account_info,
              id: 42 as any,
            },
          }),
        ).account_info.id,
      ).toBe("42")
    })
  })

  describe("createPersistedSiteAccount", () => {
    it("applies generated ids and timestamps while normalizing nested fields", () => {
      const {
        id: _legacyId,
        created_at: _legacyCreatedAt,
        updated_at: _legacyUpdatedAt,
        user_updated_at: _legacyUserUpdatedAt,
        ...account
      } = createSiteAccount({
        id: "legacy-id" as any,
        created_at: 1 as any,
        updated_at: 2 as any,
        user_updated_at: 3 as any,
        notes: undefined as any,
        checkIn: {
          enableDetection: true,
          customCheckIn: { url: "https://checkin.example" },
        } as any,
        tagIds: [" tag-a ", ""],
      })
      void _legacyId
      void _legacyCreatedAt
      void _legacyUpdatedAt
      void _legacyUserUpdatedAt

      const created = createPersistedSiteAccount({
        id: "persisted-id",
        now: 777,
        account,
      })

      expect(created.id).toBe("persisted-id")
      expect(created.created_at).toBe(777)
      expect(created.updated_at).toBe(777)
      expect(created.user_updated_at).toBe(777)
      expect(created.configVersion).toBe(CURRENT_CONFIG_VERSION)
      expect(created.notes).toBe("")
      expect(created.tagIds).toEqual(["tag-a"])
      expect(created.checkIn.customCheckIn?.openRedeemWithCheckIn).toBe(true)
    })
  })

  describe("applySiteAccountUpdates", () => {
    it.each([
      [{ site_url: "https://TEST.com:443/dashboard" }, "session=original"],
      [{ site_url: "http://test.com" }, undefined],
      [{ site_url: "https://test.com:8443", cookieAuth: {} }, undefined],
      [{ site_type: SITE_TYPES.NOFXONE }, undefined],
      [{ cookieAuth: undefined }, undefined],
      [
        {
          site_url: "https://other.example",
          cookieAuth: { sessionCookie: "session=replaced" },
        },
        "session=replaced",
      ],
    ] as const)(
      "limits Cookie inheritance to the saved origin for %j",
      (updates, expected) => {
        const updated = applySiteAccountUpdates({
          account: createSiteAccount({
            site_type: SITE_TYPES.NEW_API,
            site_url: "https://test.com",
            cookieAuth: { sessionCookie: "session=original" },
          }),
          updates,
          now: 1000,
          userTimestampMode: AccountUpdateUserTimestampMode.Touch,
        })
        expect(updated.cookieAuth?.sessionCookie).toBe(expected)
      },
    )

    it.each([null, 2, true, {}])(
      "allows clearing an imported non-string manual balance %j",
      (manualBalanceUsd) => {
        const account = Object.assign(createSiteAccount(), { manualBalanceUsd })
        account.account_info.quota = 1500000
        const updated = applySiteAccountUpdates({
          account: account as SiteAccount,
          updates: { manualBalanceUsd: "" },
          now: 1000,
          userTimestampMode: AccountUpdateUserTimestampMode.Touch,
        })
        expect(updated.manualBalanceUsd).toBe("")
        expect(updated.account_info.legacyFinancial?.quota).toBe(1500000)
      },
    )
    it.each(["0", "2"])(
      "removes only the independent manual balance %s while retaining legacy reference evidence",
      (manualBalanceUsd) => {
        const account = createSiteAccount()
        account.manualBalanceUsd = manualBalanceUsd
        account.account_info.quota = Number(manualBalanceUsd) * QUOTA_PER_USD
        const updated = applySiteAccountUpdates({
          account,
          updates: { manualBalanceUsd: "" },
          now: 1000,
          userTimestampMode: AccountUpdateUserTimestampMode.Touch,
        })
        expect(getAccountBalanceSnapshots(updated).manual).toBeUndefined()
        expect(updated.account_info.legacyFinancial?.quota).toBe(
          Number(manualBalanceUsd) * QUOTA_PER_USD,
        )
        expect(updated.account_info.balance?.positions[0]?.amount.status).toBe(
          "stale",
        )
      },
    )
    it.each([false, true])(
      "preserves the reported snapshot when manual balance is cleared (replacement=%s)",
      (replacement) => {
        const account = createSiteAccount({ manualBalanceUsd: "2" })
        const scope = accountBalanceScope({
          baseUrl: account.site_url,
          accountId: account.id,
        })
        const wallet = (value: string, observedAt: number) =>
          accountBalanceSnapshot(
            scope,
            [
              balancePosition({
                id: "wallet",
                scope,
                value,
                observedAt,
                asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
                source: {
                  adapter: "fixture",
                  operation: "balance",
                  contractVersion: "1",
                  kind: EVIDENCE_KINDS.Reported,
                },
              }),
            ],
            observedAt,
            FINANCIAL_COVERAGE.Complete,
          )
        const reported = wallet("10", 100)
        const next = wallet("20", 200)
        account.account_info.balance = reported
        const updated = applySiteAccountUpdates({
          account,
          updates: {
            manualBalanceUsd: "",
            ...(replacement ? { account_info: { balance: next } } : {}),
          },
          now: 1000,
          userTimestampMode: AccountUpdateUserTimestampMode.Touch,
        })
        expect(updated.account_info.balance).toEqual(
          replacement ? next : reported,
        )
        expect(getAccountBalanceSnapshots(updated).manual).toBeUndefined()
        expect(updated.account_info).not.toHaveProperty("quota")
      },
    )
    it.each([true, false])(
      "retains archived native credits when an obsolete projection is removed (%s)",
      (explicitRemoval) => {
        const account = createSiteAccount()
        account.account_info.nativeBalance = {
          unit: "credits",
          total: 30,
          permanent: 20,
          daily: 10,
        }
        const normalized = normalizeSiteAccount(account)
        const updated = applySiteAccountUpdates({
          account: normalized,
          updates: {
            account_info: explicitRemoval ? { nativeBalance: undefined } : {},
          },
          now: 100,
          userTimestampMode: AccountUpdateUserTimestampMode.Preserve,
        })
        expect(updated.account_info).not.toHaveProperty("nativeBalance")
        expect(updated.account_info.legacyFinancial).toEqual(
          normalized.account_info.legacyFinancial,
        )
        expect(updated.account_info.balance).toEqual(
          normalized.account_info.balance,
        )
        expect(account.account_info.nativeBalance.total).toBe(30)
      },
    )
    it("deep merges nested updates and preserves sibling fields", () => {
      const current = createSiteAccount({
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
                  evidence: { source: "probe", observedAt: 123 },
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

      const updated = applySiteAccountUpdates({
        account: current as any,
        updates: {
          checkIn: {
            methodKnowledge: {
              methods: {
                "new-api:daily-checkin": {
                  status: {
                    outcome: "known",
                    today: "checked",
                    evidence: { source: "probe", observedAt: 123 },
                  },
                },
              },
            },
          },
        },
        now: 999,
        userTimestampMode: AccountUpdateUserTimestampMode.Touch,
      })

      expect(
        updated.checkIn.methodKnowledge.methods["new-api:daily-checkin"]
          ?.status,
      ).toMatchObject({
        outcome: "known",
        today: "checked",
        evidence: { source: "probe", observedAt: 123 },
      })
      expect(
        updated.checkIn.methodKnowledge.methods["new-api:daily-checkin"]
          ?.detection,
      ).toEqual({
        outcome: "matched",
        evidence: { source: "compatibility_registration" },
      })
    })

    it("replaces arrays instead of concatenating", () => {
      const current = createSiteAccount({ tagIds: ["a"] })

      const updated = applySiteAccountUpdates({
        account: current,
        updates: { tagIds: ["b"] },
        now: 999,
        userTimestampMode: AccountUpdateUserTimestampMode.Touch,
      })

      expect(updated.tagIds).toEqual(["b"])
    })

    it("removes custom check-in when the update explicitly clears it", () => {
      const current = createSiteAccount({
        checkIn: {
          ...createSiteAccount().checkIn,
          customCheckIn: { url: "https://example.invalid/check-in" },
        },
      })

      const updated = applySiteAccountUpdates({
        account: current,
        updates: { checkIn: { customCheckIn: undefined } },
        now: 999,
        userTimestampMode: AccountUpdateUserTimestampMode.Touch,
      })

      expect(updated.checkIn.customCheckIn).toBeUndefined()
    })

    it("removes the account page-assistance override when the update clears it", () => {
      // "Follow the global setting" must persist as absent, not as the previous
      // boolean a deep merge would keep.
      const current = createSiteAccount({
        checkIn: {
          ...createSiteAccount().checkIn,
          continueWhenVerificationRequired: true,
        },
      })

      const updated = applySiteAccountUpdates({
        account: current,
        updates: { checkIn: { continueWhenVerificationRequired: undefined } },
        now: 999,
        userTimestampMode: AccountUpdateUserTimestampMode.Touch,
      })

      expect(updated.checkIn.continueWhenVerificationRequired).toBeUndefined()
    })

    it("advances user update timestamp when requested", () => {
      const current = createSiteAccount({
        updated_at: 111,
        user_updated_at: 100,
      })

      const updated = applySiteAccountUpdates({
        account: current,
        updates: { notes: "manual" },
        now: 999,
        userTimestampMode: AccountUpdateUserTimestampMode.Touch,
      })

      expect(updated.updated_at).toBe(999)
      expect(updated.user_updated_at).toBe(999)
    })

    it("can preserve user update timestamp for automated updates", () => {
      const current = createSiteAccount({
        updated_at: 111,
        user_updated_at: 100,
      })

      const updated = applySiteAccountUpdates({
        account: current,
        updates: { last_sync_time: 999 },
        now: 999,
        userTimestampMode: AccountUpdateUserTimestampMode.Preserve,
      })

      expect(updated.updated_at).toBe(999)
      expect(updated.user_updated_at).toBe(100)
    })

    it("handles legacy stored accounts missing additive fields during partial update", () => {
      const legacy = createSiteAccount()
      delete (legacy as any).tagIds
      delete (legacy as any).checkIn
      delete (legacy as any).user_updated_at

      const updated = applySiteAccountUpdates({
        account: legacy as any,
        updates: { notes: "updated" },
        now: 999,
        userTimestampMode: AccountUpdateUserTimestampMode.Touch,
      })

      expect(updated.notes).toBe("updated")
      expect(updated.tagIds).toEqual([])
      expect(updated.checkIn).toEqual({
        automaticExecutionEnabled: true,
        methodKnowledge: { methods: {} },
        selection: { mode: "automatic" },
      })
      expect(updated.user_updated_at).toBe(999)
    })

    it("preserves explicit cleanup semantics for health.code when update sets it to undefined", () => {
      const current = createSiteAccount({
        health: {
          status: SiteHealthStatus.Warning,
          reason: "needs attention",
          code: "TEMP_WINDOW_DISABLED" as any,
        },
      })

      const updated = applySiteAccountUpdates({
        account: current,
        updates: { health: { code: undefined } } as any,
        now: 999,
        userTimestampMode: AccountUpdateUserTimestampMode.Touch,
      })

      expect(updated.health.code).toBeUndefined()
      expect(Object.prototype.hasOwnProperty.call(updated.health, "code")).toBe(
        false,
      )
      expect(JSON.stringify(updated.health)).not.toContain("code")
    })
  })
})

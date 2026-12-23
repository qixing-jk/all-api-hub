import { describe, expect, it, onTestFinished, vi } from "vitest"

import { Storage } from "@plasmohq/storage"

import { CURRENCIES } from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import { accountDataTransfer } from "~/services/accounts/accountStorage/accountDataTransfer"
import { observeAmount } from "~/services/amounts/balance"
import {
  ASSET_KINDS,
  EVIDENCE_KINDS,
  FINANCIAL_COVERAGE,
  FINANCIAL_SETTLEMENT_STATUSES,
  FINANCIAL_SUBJECT_KINDS,
  SCOPE_SELECTION_KINDS,
} from "~/services/amounts/financialConstants"
import type { FinancialConsumptionFact } from "~/services/amounts/usage"
import * as usageAmounts from "~/services/amounts/usage"
import { newApiFinancialAmount } from "~/services/apiService/newApiFamily/quotaAsset"
import { computeUsageHistoryExport } from "~/services/history/usageHistory/analytics"
import { USAGE_HISTORY_STORAGE_KEYS } from "~/services/history/usageHistory/constants"
import {
  createEmptyUsageHistoryAccountStore,
  fingerprintLogItem,
  ingestConsumeLogItems,
} from "~/services/history/usageHistory/core"
import { usageHistoryStorage } from "~/services/history/usageHistory/storage"
import {
  LogType,
  type LogItem,
} from "~/services/history/usageHistory/usageLogModel"
import { USAGE_HISTORY_STORE_SCHEMA_VERSION } from "~/types/usageHistory"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

const at = Date.UTC(2026, 0, 1, 12)
function consumption(value: string): FinancialConsumptionFact {
  return {
    asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.CNY },
    amount: observeAmount(
      value,
      {
        adapter: "fixture",
        operation: "logs",
        contractVersion: "2",
        kind: EVIDENCE_KINDS.Reported,
      },
      at,
    ),
    scope: {
      subject: { kind: FINANCIAL_SUBJECT_KINDS.Account, accountId: "a" },
      authority: "https://example.com",
      projects: { kind: SCOPE_SELECTION_KINDS.All },
      keys: { kind: SCOPE_SELECTION_KINDS.All },
      groups: { kind: SCOPE_SELECTION_KINDS.All },
      models: { kind: SCOPE_SELECTION_KINDS.All },
    },
    window: { start: at - 1000, end: at, timeZone: "UTC" },
    settlement: FINANCIAL_SETTLEMENT_STATUSES.Settled,
    coverage: FINANCIAL_COVERAGE.Partial,
  }
}

describe("native consumption in usage history", () => {
  it.each([
    [0, 0],
    ["0", 0],
    [undefined, undefined],
    ["", undefined],
  ])(
    "distinguishes recorded zero quota from missing quota (%s)",
    (quota, expected) => {
      const accountStore = createEmptyUsageHistoryAccountStore()
      ingestConsumeLogItems({
        accountStore,
        items: [
          {
            id: 1,
            type: LogType.Consume,
            created_at: at / 1000,
            model_name: "model",
            quota,
          } as unknown as LogItem,
        ],
        startCursor: accountStore.cursor,
        cursorCandidate: {
          lastSeenCreatedAt: 0,
          fingerprintsAtLastSeenCreatedAt: [],
        },
        timeZone: "UTC",
      })

      expect(accountStore.daily["2026-01-01"]?.referenceCostUsd).toBe(expected)
      expect(
        accountStore.dailyByModel.model?.["2026-01-01"]?.referenceCostUsd,
      ).toBe(expected)
    },
  )

  it("retains source, scope, signed exact asset values without deriving coverage from request counts", () => {
    const accountStore = createEmptyUsageHistoryAccountStore()
    const item = (id: number, value: string) =>
      ({
        id,
        type: LogType.Consume,
        created_at: at / 1000,
        model_name: "model",
        token_id: 1,
        prompt_tokens: 2,
        completion_tokens: 3,
        quota: 500_000,
        consumption: consumption(value),
      }) as LogItem
    const first = item(1, "0.1234567890123456789")
    const second = item(2, "-0.0234567890123456789")
    second.created_at += 1
    ingestConsumeLogItems({
      accountStore,
      items: [first, second],
      startCursor: accountStore.cursor,
      cursorCandidate: {
        lastSeenCreatedAt: 0,
        fingerprintsAtLastSeenCreatedAt: [],
      },
      timeZone: "UTC",
    })
    expect(accountStore.daily["2026-01-01"]).toMatchObject({
      requests: 2,
      totalTokens: 10,
      consumption: [
        {
          asset: { kind: "currency", code: "CNY" },
          amount: {
            value: "0.1",
            source: { kind: "derived", adapter: "fixture" },
          },
          scope: consumption("1").scope,
          coverage: "partial",
        },
      ],
    })
    const exported = computeUsageHistoryExport({
      store: {
        schemaVersion: USAGE_HISTORY_STORE_SCHEMA_VERSION,
        accounts: { a: accountStore },
      },
      selection: {
        accountIds: ["a"],
        startDay: "2026-01-01",
        endDay: "2026-01-01",
      },
    })
    expect(
      exported.fused.daily["2026-01-01"]?.consumption?.[0]?.amount,
    ).toMatchObject({ value: "0.1" })
  })
  it("folds each bucket once and retains every unavailable charge", () => {
    const merge = vi.spyOn(usageAmounts, "mergeRecordedConsumption")
    const accountStore = createEmptyUsageHistoryAccountStore()
    const known = consumption("2.5")
    const overflow = consumption("9".repeat(256))
    const unknown = {
      ...known,
      amount: observeAmount(undefined, known.amount.source, at),
    }
    const charges = [
      ...Array<FinancialConsumptionFact>(500).fill(unknown),
      known,
      known,
      {
        ...overflow,
        amount: {
          ...overflow.amount,
          source: { ...overflow.amount.source, operation: "overflow" },
        },
      },
      {
        ...overflow,
        amount: {
          ...overflow.amount,
          source: { ...overflow.amount.source, operation: "overflow" },
        },
      },
    ]
    try {
      ingestConsumeLogItems({
        accountStore,
        items: charges.map(
          (charge, index) =>
            ({
              type: LogType.Consume,
              created_at: at / 1000,
              model_name: "model",
              token_id: 1,
              prompt_tokens: index,
              quota: 0,
              consumption: charge,
            }) as LogItem,
        ),
        startCursor: accountStore.cursor,
        cursorCandidate: accountStore.cursor,
        timeZone: "UTC",
      })
      expect(merge).toHaveBeenCalledTimes(6)
      const day = accountStore.daily["2026-01-01"]
      expect(day).toMatchObject({
        requests: charges.length,
        consumptionIncomplete: true,
      })
      expect(day?.consumption?.[0]?.amount).toMatchObject({ value: "5" })
      expect(day?.consumption?.slice(1, -1)).toEqual(Array(500).fill(unknown))
      expect(day?.consumption?.at(-1)?.amount).toMatchObject({
        status: "unavailable",
        reason: "amount-out-of-range",
      })
    } finally {
      merge.mockRestore()
    }
  })

  it("keeps legacy quota unpriced even with successful complete request ingestion", () => {
    const accountStore = createEmptyUsageHistoryAccountStore()
    const item = {
      type: LogType.Consume,
      created_at: at / 1000,
      model_name: "model",
      token_id: 1,
      prompt_tokens: 2,
      completion_tokens: 3,
      quota: 500_000,
    } as LogItem
    ingestConsumeLogItems({
      accountStore,
      items: [item],
      startCursor: accountStore.cursor,
      cursorCandidate: {
        lastSeenCreatedAt: 0,
        fingerprintsAtLastSeenCreatedAt: [],
      },
      timeZone: "UTC",
    })
    expect(accountStore.daily["2026-01-01"]?.consumption).toBeUndefined()
    expect(accountStore.daily["2026-01-01"]?.consumptionIncomplete).toBe(true)
  })
})

it("keeps asset identity in incremental cursor deduplication while preserving old boundaries", () => {
  const accountStore = createEmptyUsageHistoryAccountStore()
  const first = {
    type: LogType.Consume,
    created_at: at / 1000,
    model_name: "model",
    token_id: 1,
    prompt_tokens: 2,
    completion_tokens: 3,
    quota: 0,
    consumption: consumption("1"),
  } as LogItem
  const initial = ingestConsumeLogItems({
    accountStore,
    items: [first],
    startCursor: accountStore.cursor,
    cursorCandidate: {
      lastSeenCreatedAt: 0,
      fingerprintsAtLastSeenCreatedAt: [],
    },
    timeZone: "UTC",
  })
  const storedCursor = {
    ...initial.cursorCandidate,
    fingerprintsAtLastSeenCreatedAt:
      initial.cursorCandidate.fingerprintsAtLastSeenCreatedAt.map((key) =>
        key.replace(',null,"logs"', ',"fixture","logs"'),
      ),
  }
  const reclassified = structuredClone(first)
  reclassified.consumption!.amount.source.adapter = "recognized-site-type"
  expect(
    ingestConsumeLogItems({
      accountStore,
      items: [reclassified],
      startCursor: storedCursor,
      cursorCandidate: initial.cursorCandidate,
      timeZone: "UTC",
    }).ingestedCount,
  ).toBe(0)

  const second = structuredClone(first)
  second.consumption!.asset = {
    kind: ASSET_KINDS.Currency,
    code: CURRENCIES.USD,
  }
  const added = ingestConsumeLogItems({
    accountStore,
    items: [second],
    startCursor: initial.cursorCandidate,
    cursorCandidate: initial.cursorCandidate,
    timeZone: "UTC",
  })
  expect(added.ingestedCount).toBe(1)
  expect(accountStore.daily["2026-01-01"]?.consumption).toHaveLength(2)
  const legacyCursor = {
    lastSeenCreatedAt: first.created_at,
    fingerprintsAtLastSeenCreatedAt: [
      fingerprintLogItem({ ...first, consumption: undefined }),
    ],
  }
  expect(
    ingestConsumeLogItems({
      accountStore,
      items: [first],
      startCursor: legacyCursor,
      cursorCandidate: legacyCursor,
      timeZone: "UTC",
    }).ingestedCount,
  ).toBe(0)
})

it("recognizes a refetched New API charge after identifying its site type", () => {
  const account = createEmptyUsageHistoryAccountStore()
  const scope = consumption("1").scope
  const makeItem = (
    siteType: typeof SITE_TYPES.UNKNOWN | typeof SITE_TYPES.NEW_API,
  ) => {
    const charge = newApiFinancialAmount(500_000, scope.authority, siteType)
    return {
      type: LogType.Consume,
      created_at: at / 1000,
      quota: 500_000,
      prompt_tokens: 4,
      completion_tokens: 8,
      consumption: usageAmounts.recordedLogCharge(
        charge.asset,
        charge.value,
        scope,
        {
          adapter: siteType,
          operation: "/api/log/self:quota",
          contractVersion: charge.contractVersion,
          kind: EVIDENCE_KINDS.Reported,
        },
        at,
      ),
    } as LogItem
  }
  const initial = ingestConsumeLogItems({
    accountStore: account,
    items: [makeItem(SITE_TYPES.UNKNOWN)],
    startCursor: account.cursor,
    cursorCandidate: account.cursor,
    timeZone: "UTC",
  })
  expect(initial.ingestedCount).toBe(1)
  const refreshed = ingestConsumeLogItems({
    accountStore: account,
    items: [makeItem(SITE_TYPES.NEW_API)],
    startCursor: initial.cursorCandidate,
    cursorCandidate: initial.cursorCandidate,
    timeZone: "UTC",
  })
  expect(refreshed.ingestedCount).toBe(0)
  expect(account.daily["2026-01-01"]).toMatchObject({
    requests: 1,
    totalTokens: 12,
  })
})

it("persists the v1 quota as a USD reference amount and keeps later native charges independently", async () => {
  const storage = new Storage({ area: "local" })
  const accountStore = createEmptyUsageHistoryAccountStore()
  await storage.set(USAGE_HISTORY_STORAGE_KEYS.STORE, {
    schemaVersion: 1,
    accounts: {
      a: {
        ...accountStore,
        daily: {
          "2026-01-01": {
            requests: 1,
            promptTokens: 2,
            completionTokens: 3,
            totalTokens: 5,
            quotaConsumed: 500_000,
          },
        },
      },
    },
  })
  const legacy = await usageHistoryStorage.getStore()
  expect(legacy.accounts.a?.daily["2026-01-01"]).toMatchObject({
    requests: 1,
    referenceCostUsd: 1,
  })
  expect(await storage.get(USAGE_HISTORY_STORAGE_KEYS.STORE)).toEqual(legacy)
  expect(legacy.accounts.a?.daily["2026-01-01"]?.consumption).toBeUndefined()
  await usageHistoryStorage.updateAccountStore("a", (account) => {
    account.daily["2026-01-02"] = {
      requests: 1,
      promptTokens: 2,
      completionTokens: 3,
      totalTokens: 5,
      consumption: [consumption("-0.000000000000001")],
    }
  })
  const updated = await usageHistoryStorage.getStore()
  expect(updated.schemaVersion).toBe(4)
  expect(updated.accounts.a?.daily["2026-01-01"]).not.toHaveProperty(
    "quotaConsumed",
  )
  expect(updated.accounts.a?.daily["2026-01-02"]?.consumption).toEqual([
    consumption("-0.000000000000001"),
  ])
})

it("preserves sparse mixed history and distinguishes missing charges from missing sources", async () => {
  const day = "2026-01-01"
  const refable = consumption("0.1")
  refable.amount = observeAmount(
    undefined,
    { ...refable.amount.source, adapter: SITE_TYPES.REFABLE },
    at,
  )
  const known = {
    requests: 1,
    consumption: [refable],
    consumptionIncomplete: true,
  }
  const mixed = { ...known, requests: 2 }
  const first = { count: 1, sum: 1, max: 1 }
  const both = { count: 2, sum: 9, max: 8, slowCount: 1 }
  const storage = new Storage({ area: "local" })
  const other = { requests: 1, consumption: [consumption("0.2")] }
  await storage.set(USAGE_HISTORY_STORAGE_KEYS.STORE, {
    schemaVersion: 3,
    accounts: {
      a: {
        daily: { [day]: mixed },
        latencyDaily: { [day]: both },
        dailyByModel: { first: { [day]: known } },
        latencyDailyByModel: { first: { [day]: first } },
      },
      byToken: {
        daily: { [day]: mixed },
        latencyDaily: { [day]: both },
        dailyByToken: { x: { [day]: known }, y: { [day]: other } },
        latencyDailyByToken: {
          x: { [day]: first },
          y: { [day]: { ...both, count: 1, sum: 8 } },
        },
        dailyByTokenByModel: { x: { m: { [day]: known } } },
        latencyDailyByTokenByModel: { x: { m: { [day]: first } } },
      },
    },
  })
  const a = await usageHistoryStorage.getAccountStore("a")
  expect(a.latencyDaily[day]).toMatchObject({
    ...both,
    legacyUnverifiedCount: 2,
  })
  expect(a.latencyDailyByModel.first?.[day]).toMatchObject({
    count: 0,
    legacyRefableCount: 1,
  })
  const byToken = await usageHistoryStorage.getAccountStore("byToken")
  expect(byToken.latencyDaily[day]).toMatchObject({
    count: 1,
    slowCount: 1,
    sum: 8,
    legacyRefableCount: 1,
  })
})

it("keeps slow durations on mixed v3 days and isolates only identifiable first-token samples", async () => {
  const day = "2026-01-01"
  const account = createEmptyUsageHistoryAccountStore()
  const refable = consumption("0.1")
  refable.amount.source.adapter = SITE_TYPES.REFABLE
  const other = consumption("0.2")
  const row = (
    id: number,
    token_id: number,
    model_name: string,
    use_time: number,
    charge: FinancialConsumptionFact,
  ) =>
    ({
      id,
      type: LogType.Consume,
      created_at: at / 1000 + id,
      model_name,
      token_id,
      use_time,
      consumption: charge,
    }) as LogItem
  ingestConsumeLogItems({
    accountStore: account,
    items: [
      row(1, 0, "shared", 15, refable),
      row(2, 1, "shared", 7, other),
      row(3, 0, "other", 8, other),
      row(4, 0, "mixed", 1, refable),
      row(5, 0, "mixed", 2, other),
    ],
    startCursor: account.cursor,
    cursorCandidate: account.cursor,
    timeZone: "UTC",
  })
  const storage = new Storage({ area: "local" })
  await storage.set(USAGE_HISTORY_STORAGE_KEYS.STORE, {
    schemaVersion: 3,
    accounts: { a: account },
  })
  const store = await usageHistoryStorage.getStore()
  expect(await usageHistoryStorage.getStore()).toEqual(store)
  const { fused } = computeUsageHistoryExport({
    store,
    selection: { accountIds: ["a"], startDay: day, endDay: day },
  })
  expect(fused.latencyDaily[day]).toMatchObject({
    count: 4,
    sum: 18,
    max: 8,
    slowCount: 2,
    unknownCount: 1,
    legacyRefableCount: 1,
    legacyUnverifiedCount: 2,
  })
  expect(fused.latencyByModel.shared).toMatchObject({
    count: 1,
    sum: 7,
    slowCount: 1,
    legacyRefableCount: 1,
  })
  expect(fused.latencyDailyByToken["0"]?.[day]).toMatchObject({
    count: 3,
    sum: 11,
    slowCount: 1,
    legacyRefableCount: 1,
  })
  expect(fused.latencyDailyByToken["1"]?.[day]).toEqual(
    account.latencyDailyByToken["1"]?.[day],
  )
  expect(fused.latencyByModel.other).toEqual(
    account.latencyDailyByModel.other?.[day],
  )
  expect(fused.latencyByModel.mixed).toMatchObject({
    count: 2,
    sum: 3,
    legacyUnverifiedCount: 2,
  })
})

it.each(
  [1, 2, 3].flatMap((schemaVersion) => [
    {
      schemaVersion,
      missing: "tokens",
      prior: {
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        consumption: [consumption("0.01")],
      },
      totalTokens: 1000,
      paid: "0.02",
    },
    {
      schemaVersion,
      missing: "charge",
      prior: { promptTokens: 80, completionTokens: 20, totalTokens: 100 },
      totalTokens: 1100,
      paid: "0.01",
    },
  ]),
)(
  "retains missing $missing from v$schemaVersion after appending paid usage on the same day",
  async ({ schemaVersion, missing, prior, totalTokens, paid }) => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(at)
    onTestFinished(() => clock.mockRestore())
    const day = "2026-01-01"
    const bucket = { requests: 1, ...prior }
    const daily = { [day]: bucket }
    const hourly = { [day]: { "12": bucket } }
    const storage = new Storage({ area: "local" })
    await storage.set(USAGE_HISTORY_STORAGE_KEYS.STORE, {
      schemaVersion,
      accounts: {
        a: {
          daily,
          hourly,
          dailyByModel: { model: daily },
          dailyByToken: { "1": daily },
          hourlyByToken: { "1": hourly },
          dailyByTokenByModel: { "1": { model: daily } },
        },
        empty: { daily: { [day]: { requests: 0, totalTokens: 0 } } },
      },
    })
    const migrated = await usageHistoryStorage.getStore()
    expect(migrated.schemaVersion).toBe(4)
    expect(
      migrated.accounts.empty!.daily[day]!.tokensIncomplete,
    ).toBeUndefined()
    expect(
      migrated.accounts.empty!.daily[day]!.consumptionIncomplete,
    ).toBeUndefined()
    const account = buildSiteAccount({ id: "a" })
    await accountDataTransfer.importData({ accounts: [account] })
    await usageHistoryStorage.commitSync(account, {
      items: [
        {
          type: LogType.Consume,
          created_at: at / 1000,
          model_name: "model",
          token_id: 1,
          prompt_tokens: 900,
          completion_tokens: 100,
          consumption: consumption("0.01"),
        } as LogItem,
      ],
      nowMs: at,
      timeZone: "UTC",
      partial: false,
      retentionDays: 30,
    })
    const store = await usageHistoryStorage.getStore()
    const a = store.accounts.a!
    const exported = computeUsageHistoryExport({
      store,
      selection: { accountIds: ["a"], startDay: day, endDay: day },
    })
    for (const aggregate of [
      a.daily[day],
      a.hourly[day]?.["12"],
      a.dailyByModel.model?.[day],
      a.dailyByToken["1"]?.[day],
      a.hourlyByToken["1"]?.[day]?.["12"],
      a.dailyByTokenByModel["1"]?.model?.[day],
      exported.fused.daily[day],
    ]) {
      expect(aggregate).toMatchObject({
        requests: 2,
        totalTokens,
        consumption: [{ amount: { value: paid } }],
      })
      expect(aggregate?.tokensIncomplete ?? false).toBe(missing === "tokens")
      expect(aggregate?.consumptionIncomplete ?? false).toBe(
        missing === "charge",
      )
    }
  },
)

it.each([1, 2, 3])(
  "upgrades v%i without revaluing v3 or treating legacy Refable seconds as duration",
  async (schemaVersion) => {
    const storage = new Storage({ area: "local" })
    const day = "2026-01-01"
    const charge = consumption("0.0201")
    charge.amount.source.adapter = SITE_TYPES.REFABLE
    const cursor = {
      lastSeenCreatedAt: at / 1000,
      fingerprintsAtLastSeenCreatedAt: ["old"],
    }
    const daily = {
      [day]: {
        requests: 1,
        quotaConsumed: 500000,
        referenceCostUsd: 2.75,
        consumption: [charge],
      },
    }
    const latencyDaily = {
      [day]: {
        count: 1,
        slowCount: 1,
        sum: 6,
        max: 6,
        buckets: [0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0],
      },
    }
    await storage.set(USAGE_HISTORY_STORAGE_KEYS.STORE, {
      schemaVersion,
      accounts: {
        a: {
          cursor,
          daily,
          latencyDaily,
          latencyDailyByModel: { m: latencyDaily },
          latencyDailyByToken: { "0": latencyDaily },
          latencyDailyByTokenByModel: { "0": { m: latencyDaily } },
        },
        b: { latencyDaily },
        verified: {
          daily: { [day]: { requests: 1, consumption: [consumption("0.01")] } },
          latencyDaily: {
            ...latencyDaily,
            "2026-01-02": { count: 0, unknownCount: 1 },
          },
        },
      },
    })
    const store = await usageHistoryStorage.getStore()
    expect(store.schemaVersion).toBe(4)
    expect(await usageHistoryStorage.getStore()).toEqual(store)
    const a = store.accounts.a!
    expect(a.cursor).toEqual(cursor)
    expect(a.daily[day]).toMatchObject({
      requests: 1,
      referenceCostUsd: schemaVersion === 3 ? 2.75 : 1,
      consumption: [charge],
    })
    for (const group of [
      a.latencyDaily,
      a.latencyDailyByModel.m,
      a.latencyDailyByToken["0"],
      a.latencyDailyByTokenByModel["0"]?.m,
    ]) {
      expect(group?.[day]).toMatchObject({
        count: 0,
        slowCount: 0,
        unknownCount: 1,
        legacyRefableCount: 1,
      })
      expect(group?.[day]?.firstTokenMs).toBeUndefined()
    }
    expect(store.accounts.b?.latencyDaily[day]).toMatchObject({
      count: 1,
      legacyUnverifiedCount: 1,
    })
    const verified = store.accounts.verified!.latencyDaily
    expect(verified[day]).toMatchObject({ count: 1, slowCount: 1, sum: 6 })
    expect(verified[day]?.legacyUnverifiedCount).toBeUndefined()
    expect(verified["2026-01-02"]?.legacyUnverifiedCount).toBeUndefined()
    const exported = computeUsageHistoryExport({
      store,
      selection: { accountIds: ["a", "b"], startDay: day, endDay: day },
    })
    expect(exported.schemaVersion).toBe(4)
    expect(exported.fused.latencyDaily[day]).toMatchObject({
      count: 1,
      legacyUnverifiedCount: 1,
      legacyRefableCount: 1,
    })
  },
)

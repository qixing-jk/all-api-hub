import { Storage } from "@plasmohq/storage"

import { QUOTA_PER_USD } from "~/constants/money"
import { accountConfigStore } from "~/services/accounts/accountStorage/accountConfigStore"
import { hasSameAccountRequestIdentity } from "~/services/accounts/identity/accountIdentity"
import { financialConsumptionFactSchema } from "~/services/amounts/usage"
import { legacyDurationSource } from "~/services/apiAdapters/usageHistoryTiming"
import { STORAGE_LOCKS } from "~/services/core/storageKeys"
import { withExtensionStorageWriteLock } from "~/services/core/storageWriteLock"
import {
  LogType,
  type LogItem,
} from "~/services/history/usageHistory/usageLogModel"
import { userPreferences } from "~/services/preferences/userPreferences"
import type { SiteAccount } from "~/types"
import {
  USAGE_HISTORY_STORE_VERSIONS as HISTORY_VERSION,
  LEGACY_LATENCY_COUNTS,
  USAGE_HISTORY_STORE_SCHEMA_VERSION,
  USAGE_HISTORY_SYNC_STATES,
  type UsageHistoryAccountStore,
  type UsageHistoryAggregate,
  type UsageHistoryCursor,
  type UsageHistoryLatencyAggregate,
  type UsageHistoryStore,
} from "~/types/usageHistory"
import { getDayKeyFromUnixSeconds, parseDayKey } from "~/utils/core/dayKey"
import { getErrorMessage } from "~/utils/core/error"
import { createLogger } from "~/utils/core/logger"
import { isPlainObject } from "~/utils/core/object"

import {
  USAGE_HISTORY_LIMITS,
  USAGE_HISTORY_STORAGE_KEYS,
  USAGE_HISTORY_UNSUPPORTED_COOLDOWN_MS,
} from "./constants"
import {
  addToLatencyAggregate,
  computeRetentionCutoffDayKey,
  createEmptyUsageHistoryAccountStore,
  createEmptyUsageHistoryLatencyAggregate,
  getOrCreateLatencyAggregate,
  ingestConsumeLogItems,
  pruneUsageHistoryAccountStore,
  TIMING_BOUNDS_MS,
} from "./core"

type HistoryVersion = (typeof HISTORY_VERSION)[keyof typeof HISTORY_VERSION]

const logger = createLogger("UsageHistoryStorage")
const consumptionFactsSchema = financialConsumptionFactSchema.array()

/**
 * Create a new empty top-level store (current schema).
 */
function createEmptyStore(): UsageHistoryStore {
  return {
    schemaVersion: USAGE_HISTORY_STORE_SCHEMA_VERSION,
    accounts: {},
  }
}

/**
 * Sanitize stored numeric aggregates into a safe shape for analysis/rendering.
 */
function sanitizeAggregate(
  value: unknown,
  legacy: boolean,
): UsageHistoryAggregate {
  const payload = isPlainObject(value) ? value : {}
  const requests = Number(payload.requests)
  const promptTokens = Number(payload.promptTokens)
  const completionTokens = Number(payload.completionTokens)
  const totalTokens = Number(payload.totalTokens)
  const storedCost = legacy ? payload.quotaConsumed : payload.referenceCostUsd
  const referenceCostUsd =
    typeof storedCost === "number" ||
    (typeof storedCost === "string" && storedCost.trim() !== "")
      ? Number(storedCost) / (legacy ? QUOTA_PER_USD : 1)
      : NaN
  const consumption =
    payload.consumption === undefined
      ? undefined
      : consumptionFactsSchema.parse(payload.consumption)
  if (
    payload.consumptionIncomplete !== undefined &&
    typeof payload.consumptionIncomplete !== "boolean"
  )
    throw new Error("Invalid usage history consumption coverage")

  return {
    requests: Number.isFinite(requests) && requests > 0 ? requests : 0,
    promptTokens:
      Number.isFinite(promptTokens) && promptTokens > 0 ? promptTokens : 0,
    completionTokens:
      Number.isFinite(completionTokens) && completionTokens > 0
        ? completionTokens
        : 0,
    totalTokens:
      Number.isFinite(totalTokens) && totalTokens > 0 ? totalTokens : 0,
    ...(Number.isFinite(referenceCostUsd) && referenceCostUsd >= 0
      ? { referenceCostUsd }
      : {}),
    ...(consumption ? { consumption } : {}),
    ...(payload.tokensIncomplete === true ? { tokensIncomplete: true } : {}),
    ...(payload.consumptionIncomplete ? { consumptionIncomplete: true } : {}),
  }
}

/** Drop malformed optional histograms independently of usage and money. */
function readTiming(value: unknown, withEligibility: boolean) {
  if (!isPlainObject(value)) return
  const { count, sum, max, buckets, eligible } = value
  if (
    typeof count !== "number" ||
    !Number.isSafeInteger(count) ||
    count < 0 ||
    typeof sum !== "number" ||
    !Number.isFinite(sum) ||
    sum < 0 ||
    typeof max !== "number" ||
    !Number.isFinite(max) ||
    max < 0 ||
    max > sum ||
    !Array.isArray(buckets) ||
    buckets.length !== TIMING_BOUNDS_MS.length + 1 ||
    !buckets.every((n) => Number.isSafeInteger(n) && n >= 0) ||
    buckets.reduce((a, b) => a + b, 0) !== count
  )
    return
  const stats = { count, sum, max, buckets }
  if (!withEligibility) return count ? stats : undefined
  if (
    typeof eligible === "number" &&
    Number.isSafeInteger(eligible) &&
    eligible > 0 &&
    eligible >= count
  )
    return { ...stats, eligible }
}

/**
 * Sanitizes a latency aggregate.
 */
function sanitizeLatencyAggregate(
  value: unknown,
): UsageHistoryLatencyAggregate {
  const payload = isPlainObject(value) ? value : {}
  const base = createEmptyUsageHistoryLatencyAggregate()

  const count = Number(payload.count)
  const sum = Number(payload.sum)
  const max = Number(payload.max)
  const slowCount = Number(payload.slowCount)
  const unknownCount = Number(payload.unknownCount)
  const buckets = Array.isArray(payload.buckets) ? payload.buckets : []

  base.count = Number.isFinite(count) && count > 0 ? count : 0
  base.sum = Number.isFinite(sum) && sum > 0 ? sum : 0
  base.max = Number.isFinite(max) && max > 0 ? max : 0
  base.slowCount = Number.isFinite(slowCount) && slowCount > 0 ? slowCount : 0
  base.unknownCount =
    Number.isFinite(unknownCount) && unknownCount > 0 ? unknownCount : 0

  for (let index = 0; index < base.buckets.length; index += 1) {
    const bucketValue = Number(buckets[index])
    base.buckets[index] =
      Number.isFinite(bucketValue) && bucketValue > 0 ? bucketValue : 0
  }

  for (const key of LEGACY_LATENCY_COUNTS) {
    const count = payload[key]
    if (typeof count === "number" && Number.isSafeInteger(count) && count > 0)
      base[key] = count
  }
  const token = readTiming(payload.firstTokenMs, false)
  const response = readTiming(payload.firstResponseMs, true)
  if (token) base.firstTokenMs = token
  if (response) base.firstResponseMs = response
  return base
}

/**
 * Sanitizes a usage history cursor.
 */
function sanitizeCursor(value: unknown): UsageHistoryCursor {
  const payload = isPlainObject(value) ? value : {}
  const lastSeenCreatedAt = Number(payload.lastSeenCreatedAt)
  const fingerprintsAtLastSeenCreatedAt = Array.isArray(
    payload.fingerprintsAtLastSeenCreatedAt,
  )
    ? payload.fingerprintsAtLastSeenCreatedAt.filter(
        (item): item is string =>
          typeof item === "string" && item.trim() !== "",
      )
    : []

  return {
    lastSeenCreatedAt:
      Number.isFinite(lastSeenCreatedAt) && lastSeenCreatedAt > 0
        ? lastSeenCreatedAt
        : 0,
    fingerprintsAtLastSeenCreatedAt,
  }
}

type ReadAggregate = (value: unknown) => UsageHistoryAggregate

/**
 * Sanitizes aggregate usage grouped by day.
 */
function sanitizeAggregateByDay(
  value: unknown,
  readAggregate: ReadAggregate,
): Record<string, UsageHistoryAggregate> {
  if (!isPlainObject(value)) {
    return {}
  }

  const out: Record<string, UsageHistoryAggregate> = {}
  for (const [dayKey, aggregate] of Object.entries(value)) {
    if (!parseDayKey(dayKey)) {
      continue
    }
    out[dayKey] = readAggregate(aggregate)
  }
  return out
}

/**
 * Sanitizes aggregate usage grouped by hour.
 */
function sanitizeAggregateByHour(
  value: unknown,
  readAggregate: ReadAggregate,
): Record<string, UsageHistoryAggregate> {
  if (!isPlainObject(value)) {
    return {}
  }

  const out: Record<string, UsageHistoryAggregate> = {}
  for (const [hourKey, aggregate] of Object.entries(value)) {
    if (!/^(0\d|1\d|2[0-3])$/.test(hourKey)) {
      continue
    }
    out[hourKey] = readAggregate(aggregate)
  }
  return out
}

/**
 * Sanitizes hourly usage grouped by day.
 */
function sanitizeHourlyByDay(
  value: unknown,
  readAggregate: ReadAggregate,
): Record<string, Record<string, UsageHistoryAggregate>> {
  if (!isPlainObject(value)) {
    return {}
  }

  const out: Record<string, Record<string, UsageHistoryAggregate>> = {}
  for (const [dayKey, hourly] of Object.entries(value)) {
    if (!parseDayKey(dayKey)) {
      continue
    }
    const sanitized = sanitizeAggregateByHour(hourly, readAggregate)
    if (Object.keys(sanitized).length > 0) {
      out[dayKey] = sanitized
    }
  }
  return out
}

/**
 * Sanitizes hourly usage by token grouped by day.
 */
function sanitizeHourlyByTokenByDay(
  value: unknown,
  readAggregate: ReadAggregate,
): Record<string, Record<string, Record<string, UsageHistoryAggregate>>> {
  if (!isPlainObject(value)) {
    return {}
  }

  const out: Record<
    string,
    Record<string, Record<string, UsageHistoryAggregate>>
  > = {}
  for (const [tokenId, perToken] of Object.entries(value)) {
    if (!tokenId || !isPlainObject(perToken)) {
      continue
    }

    const tokenOut: Record<string, Record<string, UsageHistoryAggregate>> = {}
    for (const [dayKey, hourly] of Object.entries(perToken)) {
      if (!parseDayKey(dayKey)) {
        continue
      }
      const sanitized = sanitizeAggregateByHour(hourly, readAggregate)
      if (Object.keys(sanitized).length > 0) {
        tokenOut[dayKey] = sanitized
      }
    }

    if (Object.keys(tokenOut).length > 0) {
      out[tokenId] = tokenOut
    }
  }

  return out
}

/**
 * Sanitizes daily usage grouped by model or token.
 */
function sanitizeNamedDailyAggregates(
  value: unknown,
  readAggregate: ReadAggregate,
): Record<string, Record<string, UsageHistoryAggregate>> {
  if (!isPlainObject(value)) {
    return {}
  }

  const out: Record<string, Record<string, UsageHistoryAggregate>> = {}
  for (const [name, daily] of Object.entries(value)) {
    if (!name) {
      continue
    }
    const sanitized = sanitizeAggregateByDay(daily, readAggregate)
    if (Object.keys(sanitized).length > 0) {
      out[name] = sanitized
    }
  }
  return out
}

/**
 * Sanitizes aggregate usage by token and model grouped by day.
 */
function sanitizeAggregateByTokenByModelByDay(
  value: unknown,
  readAggregate: ReadAggregate,
): Record<string, Record<string, Record<string, UsageHistoryAggregate>>> {
  if (!isPlainObject(value)) {
    return {}
  }

  const out: Record<
    string,
    Record<string, Record<string, UsageHistoryAggregate>>
  > = {}
  for (const [tokenId, perToken] of Object.entries(value)) {
    if (!tokenId || !isPlainObject(perToken)) {
      continue
    }

    const tokenOut: Record<string, Record<string, UsageHistoryAggregate>> = {}
    for (const [modelName, modelDaily] of Object.entries(perToken)) {
      if (!modelName) {
        continue
      }
      const sanitized = sanitizeAggregateByDay(modelDaily, readAggregate)
      if (Object.keys(sanitized).length > 0) {
        tokenOut[modelName] = sanitized
      }
    }

    if (Object.keys(tokenOut).length > 0) {
      out[tokenId] = tokenOut
    }
  }

  return out
}

/**
 * Sanitizes latency grouped by day.
 */
function sanitizeLatencyByDay(
  value: unknown,
): Record<string, UsageHistoryLatencyAggregate> {
  if (!isPlainObject(value)) {
    return {}
  }

  const out: Record<string, UsageHistoryLatencyAggregate> = {}
  for (const [dayKey, aggregate] of Object.entries(value)) {
    if (!parseDayKey(dayKey)) {
      continue
    }
    out[dayKey] = sanitizeLatencyAggregate(aggregate)
  }
  return out
}

/**
 * Sanitizes latency by model grouped by day.
 */
function sanitizeLatencyByModelByDay(
  value: unknown,
): Record<string, Record<string, UsageHistoryLatencyAggregate>> {
  if (!isPlainObject(value)) {
    return {}
  }

  const out: Record<string, Record<string, UsageHistoryLatencyAggregate>> = {}
  for (const [modelName, daily] of Object.entries(value)) {
    if (!modelName) {
      continue
    }
    const sanitized = sanitizeLatencyByDay(daily)
    if (Object.keys(sanitized).length > 0) {
      out[modelName] = sanitized
    }
  }
  return out
}

/**
 * Sanitizes latency by token grouped by day.
 */
function sanitizeLatencyByTokenByDay(
  value: unknown,
): Record<string, Record<string, UsageHistoryLatencyAggregate>> {
  if (!isPlainObject(value)) {
    return {}
  }

  const out: Record<string, Record<string, UsageHistoryLatencyAggregate>> = {}
  for (const [tokenId, daily] of Object.entries(value)) {
    if (!tokenId) {
      continue
    }
    const sanitized = sanitizeLatencyByDay(daily)
    if (Object.keys(sanitized).length > 0) {
      out[tokenId] = sanitized
    }
  }
  return out
}

/**
 * Sanitizes latency by token and model grouped by day.
 */
function sanitizeLatencyByTokenByModelByDay(
  value: unknown,
): Record<
  string,
  Record<string, Record<string, UsageHistoryLatencyAggregate>>
> {
  if (!isPlainObject(value)) {
    return {}
  }

  const out: Record<
    string,
    Record<string, Record<string, UsageHistoryLatencyAggregate>>
  > = {}
  for (const [tokenId, perToken] of Object.entries(value)) {
    if (!tokenId || !isPlainObject(perToken)) {
      continue
    }

    const tokenOut: Record<
      string,
      Record<string, UsageHistoryLatencyAggregate>
    > = {}
    for (const [modelName, modelDaily] of Object.entries(perToken)) {
      if (!modelName) {
        continue
      }
      const sanitized = sanitizeLatencyByDay(modelDaily)
      if (Object.keys(sanitized).length > 0) {
        tokenOut[modelName] = sanitized
      }
    }

    if (Object.keys(tokenOut).length > 0) {
      out[tokenId] = tokenOut
    }
  }

  return out
}

/**
 * Sanitize a stored per-account payload into the expected current shape.
 */
function sanitizeAccountStore(
  value: unknown,
  version: HistoryVersion,
): UsageHistoryAccountStore {
  if (!value || typeof value !== "object") {
    return createEmptyUsageHistoryAccountStore()
  }

  const payload = value as Partial<UsageHistoryAccountStore>
  const status = payload.status as unknown
  const beforeTimings = version < HISTORY_VERSION.SeparateTimings
  const readAggregate: ReadAggregate = (raw) => {
    const aggregate = sanitizeAggregate(
      raw,
      version < HISTORY_VERSION.RecordedCharges,
    )
    if (!beforeTimings || !aggregate.requests) return aggregate

    // A later paid import into this bucket must not hide unpriced requests.
    if (
      !aggregate.consumption?.length &&
      aggregate.referenceCostUsd === undefined
    )
      aggregate.consumptionIncomplete = true

    // Before v4 a missing side became zero. Even two positive sums can hide
    // a missing count when a bucket contains more than one request.
    if (
      aggregate.requests !== 1 ||
      !aggregate.promptTokens ||
      !aggregate.completionTokens ||
      aggregate.totalTokens !==
        aggregate.promptTokens + aggregate.completionTokens
    )
      aggregate.tokensIncomplete = true
    return aggregate
  }

  const account: UsageHistoryAccountStore = {
    cursor: sanitizeCursor(payload.cursor),
    status: {
      state:
        isPlainObject(status) &&
        (status.state === USAGE_HISTORY_SYNC_STATES.Success ||
          status.state === USAGE_HISTORY_SYNC_STATES.Error ||
          status.state === USAGE_HISTORY_SYNC_STATES.Unsupported)
          ? status.state
          : USAGE_HISTORY_SYNC_STATES.Never,
      lastSyncAt:
        isPlainObject(status) && typeof status.lastSyncAt === "number"
          ? status.lastSyncAt
          : undefined,
      lastSuccessAt:
        isPlainObject(status) && typeof status.lastSuccessAt === "number"
          ? status.lastSuccessAt
          : undefined,
      lastWarning:
        isPlainObject(status) && typeof status.lastWarning === "string"
          ? status.lastWarning
          : undefined,
      lastError:
        isPlainObject(status) && typeof status.lastError === "string"
          ? status.lastError
          : undefined,
      unsupportedUntil:
        isPlainObject(status) && typeof status.unsupportedUntil === "number"
          ? status.unsupportedUntil
          : undefined,
    },
    daily: sanitizeAggregateByDay(payload.daily, readAggregate),
    hourly: sanitizeHourlyByDay(payload.hourly, readAggregate),
    dailyByModel: sanitizeNamedDailyAggregates(
      payload.dailyByModel,
      readAggregate,
    ),
    tokenNamesById:
      payload.tokenNamesById && typeof payload.tokenNamesById === "object"
        ? Object.fromEntries(
            Object.entries(payload.tokenNamesById as Record<string, unknown>)
              .filter(
                ([key, value]) => Boolean(key) && typeof value === "string",
              )
              .map(([key, value]) => [key, (value as string).trim()])
              .filter(([, value]) => Boolean(value)),
          )
        : {},
    dailyByToken: sanitizeNamedDailyAggregates(
      payload.dailyByToken,
      readAggregate,
    ),
    hourlyByToken: sanitizeHourlyByTokenByDay(
      payload.hourlyByToken,
      readAggregate,
    ),
    dailyByTokenByModel: sanitizeAggregateByTokenByModelByDay(
      payload.dailyByTokenByModel,
      readAggregate,
    ),
    latencyDaily: sanitizeLatencyByDay(payload.latencyDaily),
    latencyDailyByModel: sanitizeLatencyByModelByDay(
      payload.latencyDailyByModel,
    ),
    latencyDailyByToken: sanitizeLatencyByTokenByDay(
      payload.latencyDailyByToken,
    ),
    latencyDailyByTokenByModel: sanitizeLatencyByTokenByModelByDay(
      payload.latencyDailyByTokenByModel,
    ),
  }
  if (beforeTimings) isolateLegacyLatency(account)
  return account
}

/**
 * Migrate the finest available groups first. Only rebuild a mixed histogram
 * from a complete partition, since a partial one would lose valid durations.
 */
function isolateLegacyLatency(account: UsageHistoryAccountStore) {
  type Days = UsageHistoryAccountStore["latencyDaily"]
  const byModel = new Map<string, Days>()
  const byToken = new Map<string, Days>()

  /** Sum migrated children separately for each possible parent grouping. */
  function accumulate(groups: Map<string, Days>, key: string, days: Days) {
    const total = groups.get(key) ?? {}
    for (const [day, stats] of Object.entries(days)) {
      addToLatencyAggregate(getOrCreateLatencyAggregate(total, day), stats)
    }
    groups.set(key, total)
  }

  /** Replace only identifiable first-token samples and flag inseparable mixtures. */
  function migrate(
    days: Days,
    usage: UsageHistoryAccountStore["daily"] | undefined,
    ...partitions: (Days | undefined)[]
  ) {
    for (const [day, stats] of Object.entries(days)) {
      if (!stats.count) continue
      const source = legacyDurationSource(usage?.[day] ?? account.daily[day])
      if (source === "firstToken") {
        days[day] = {
          ...createEmptyUsageHistoryLatencyAggregate(),
          unknownCount: stats.unknownCount + stats.count,
          legacyRefableCount: stats.count,
        }
      } else if (source === "unverified") {
        const complete = partitions
          .map((group) => group?.[day])
          .find(
            (parts) =>
              parts?.legacyRefableCount &&
              parts.count + parts.legacyRefableCount === stats.count &&
              parts.unknownCount ===
                stats.unknownCount + parts.legacyRefableCount,
          )
        if (complete) days[day] = complete
        else stats.legacyUnverifiedCount = stats.count
      }
    }
  }

  for (const [token, models] of Object.entries(
    account.latencyDailyByTokenByModel,
  )) {
    for (const [model, days] of Object.entries(models)) {
      migrate(days, account.dailyByTokenByModel[token]?.[model])
      accumulate(byToken, token, days)
      accumulate(byModel, model, days)
    }
  }
  const totals = new Map<string, Days>()
  for (const [model, days] of Object.entries(account.latencyDailyByModel)) {
    migrate(days, account.dailyByModel[model], byModel.get(model))
    accumulate(totals, "model", days)
  }
  for (const [token, days] of Object.entries(account.latencyDailyByToken)) {
    migrate(days, account.dailyByToken[token], byToken.get(token))
    accumulate(totals, "token", days)
  }
  migrate(account.latencyDaily, account.daily, ...totals.values())
}

/**
 * Sanitize the persisted store payload into the current store schema.
 */
function sanitizeStore(value: unknown): UsageHistoryStore {
  if (value === undefined) {
    return createEmptyStore()
  }
  if (!isPlainObject(value)) throw new Error("Invalid usage history store")

  if (
    value.schemaVersion !== HISTORY_VERSION.Initial &&
    value.schemaVersion !== HISTORY_VERSION.QuotaV2 &&
    value.schemaVersion !== HISTORY_VERSION.RecordedCharges &&
    value.schemaVersion !== USAGE_HISTORY_STORE_SCHEMA_VERSION
  )
    throw new Error(
      `Unsupported usage history schema: ${String(value.schemaVersion)}`,
    )

  const accountsRaw = value.accounts
  if (!isPlainObject(accountsRaw))
    throw new Error("Invalid usage history accounts")

  const accounts: UsageHistoryStore["accounts"] = {}
  for (const [accountId, accountValue] of Object.entries(accountsRaw)) {
    if (!accountId) {
      continue
    }
    accounts[accountId] = sanitizeAccountStore(
      accountValue,
      value.schemaVersion,
    )
  }

  return {
    schemaVersion: USAGE_HISTORY_STORE_SCHEMA_VERSION,
    accounts,
  }
}

/**
 * Storage service for usage-history aggregates and sync cursor/status state.
 */
class UsageHistoryStorage {
  private storage: Storage

  constructor() {
    this.storage = new Storage({
      area: "local",
    })
  }

  private async readStore(): Promise<{
    ok: boolean
    error?: unknown
    needsMigration?: boolean
    store: UsageHistoryStore
  }> {
    try {
      const stored = (await this.storage.get(
        USAGE_HISTORY_STORAGE_KEYS.STORE,
      )) as unknown

      return {
        ok: true,
        store: sanitizeStore(stored),
        needsMigration:
          isPlainObject(stored) &&
          stored.schemaVersion !== USAGE_HISTORY_STORE_SCHEMA_VERSION,
      }
    } catch (error) {
      logger.error("Failed to load store", error)
      return { ok: false, error, store: createEmptyStore() }
    }
  }

  async getStore(): Promise<UsageHistoryStore> {
    const read = await this.readStore()
    if (!read.ok) throw read.error ?? new Error("Failed to load usage history")
    if (read.needsMigration) {
      return withExtensionStorageWriteLock(
        STORAGE_LOCKS.USAGE_HISTORY,
        async () => {
          const current = await this.readStore()
          if (!current.ok)
            throw current.error ?? new Error("Failed to load usage history")
          if (current.needsMigration) {
            try {
              await this.setStore(sanitizeStore(current.store))
            } catch (error) {
              // The converted report is readable. Retry persistence on the next read.
              logger.warn("Failed to persist usage history migration", error)
            }
          }
          return current.store
        },
      )
    }
    return read.store
  }

  private async setStore(store: UsageHistoryStore): Promise<void> {
    await this.storage.set(USAGE_HISTORY_STORAGE_KEYS.STORE, store)
  }

  private async withLockedStore<TResult>(
    work: (store: UsageHistoryStore) => Promise<TResult>,
  ): Promise<TResult> {
    return withExtensionStorageWriteLock(
      STORAGE_LOCKS.USAGE_HISTORY,
      async () => {
        const read = await this.readStore()
        if (!read.ok)
          throw read.error ?? new Error("Failed to load usage history")
        return work(read.store)
      },
    )
  }

  /** Updates the latest store under its exclusive write lock. */
  async updateStore(
    updater: (
      store: UsageHistoryStore,
    ) => UsageHistoryStore | void | Promise<UsageHistoryStore | void>,
  ): Promise<UsageHistoryStore> {
    return this.withLockedStore(async (current) => {
      const store = (await updater(current)) ?? current
      await this.setStore(sanitizeStore(store))
      return store
    })
  }

  async getAccountStore(accountId: string): Promise<UsageHistoryAccountStore> {
    const store = await this.getStore()
    return store.accounts[accountId] ?? createEmptyUsageHistoryAccountStore()
  }

  async updateAccountStore(
    accountId: string,
    updater: (
      store: UsageHistoryAccountStore,
    ) => UsageHistoryAccountStore | void,
  ): Promise<UsageHistoryAccountStore> {
    const updated = await this.updateStore((store) => {
      const current =
        store.accounts[accountId] ?? createEmptyUsageHistoryAccountStore()
      const next = updater(current) ?? current
      store.accounts[accountId] = next
    })

    return updated.accounts[accountId] ?? createEmptyUsageHistoryAccountStore()
  }

  /** Strict admission read: collection cannot proceed from an unreadable cursor. */
  async getSyncState(
    accountId: string,
  ): Promise<Pick<UsageHistoryAccountStore, "cursor" | "status">> {
    const read = await this.readStore()
    if (!read.ok) throw read.error ?? new Error("Failed to load usage history")
    const account =
      read.store.accounts[accountId] ?? createEmptyUsageHistoryAccountStore()
    return { cursor: account.cursor, status: account.status }
  }

  /**
   * Prepare history under its own lock, then take the account lock only for
   * the final identity check and write. No account edit waits on collection,
   * the history queue, retention reads or aggregation. A null receipt means
   * the request lost its target or was cancelled before the write started.
   */
  private async mutateSync<TResult>(
    snapshot: SiteAccount,
    signal: AbortSignal | undefined,
    update: (account: UsageHistoryAccountStore) => TResult | Promise<TResult>,
  ): Promise<TResult | null> {
    return this.withLockedStore(async (store) => {
      if (signal?.aborted) return null
      const account =
        store.accounts[snapshot.id] ?? createEmptyUsageHistoryAccountStore()
      const result = await update(account)
      store.accounts[snapshot.id] = account
      const next = sanitizeStore(store)
      return accountConfigStore.runExclusive(async (transaction) => {
        const current = (await transaction.read()).accounts.find(
          (entry) => entry.id === snapshot.id,
        )
        if (
          signal?.aborted ||
          !current ||
          current.disabled ||
          current.authType !== snapshot.authType ||
          !hasSameAccountRequestIdentity(current, snapshot)
        )
          return null
        await this.setStore(next)
        return result
      })
    })
  }

  /** Applies the latest cursor and retention policy before the final account check. */
  async commitSync(
    snapshot: SiteAccount,
    params: {
      items: LogItem[]
      nowMs: number
      partial: boolean
      retentionDays: number
      signal?: AbortSignal
      timeZone?: string
    },
  ): Promise<{ ingestedCount: number } | null> {
    return this.mutateSync(snapshot, params.signal, async (account) => {
      // Batch settings are a collection snapshot. A settings change that completed
      // while requests were pending owns the retention applied by this commit.
      const preferences = await userPreferences.getPreferencesStrict()
      // Lock acquisition and both reads can outlive a cancellation request.
      params.signal?.throwIfAborted()
      const retentionDays =
        preferences.usageHistory?.retentionDays ?? params.retentionDays
      const cutoffDayKey = computeRetentionCutoffDayKey(
        retentionDays,
        Math.floor(Date.now() / 1000),
        params.timeZone,
      )
      const items = params.items.filter(
        (item) =>
          item.type === LogType.Consume &&
          !(item.created_at < account.cursor.lastSeenCreatedAt) &&
          getDayKeyFromUnixSeconds(item.created_at, params.timeZone) >=
            cutoffDayKey,
      )
      const startCursor = {
        ...account.cursor,
        fingerprintsAtLastSeenCreatedAt: [
          ...account.cursor.fingerprintsAtLastSeenCreatedAt,
        ],
      }
      const result = ingestConsumeLogItems({
        accountStore: account,
        items,
        startCursor,
        cursorCandidate: {
          ...startCursor,
          fingerprintsAtLastSeenCreatedAt: [
            ...startCursor.fingerprintsAtLastSeenCreatedAt,
          ],
        },
        timeZone: params.timeZone,
      })
      account.cursor = result.cursorCandidate
      pruneUsageHistoryAccountStore(account, cutoffDayKey)
      account.status = {
        ...account.status,
        state: USAGE_HISTORY_SYNC_STATES.Success,
        lastSyncAt: params.nowMs,
        lastSuccessAt: params.nowMs,
        lastWarning: params.partial
          ? `Reached safety limits (maxPages=${USAGE_HISTORY_LIMITS.maxPages}, maxItems=${USAGE_HISTORY_LIMITS.maxItems}); history may be incomplete for this run.`
          : undefined,
        lastError: undefined,
        unsupportedUntil: undefined,
      }
      return { ingestedCount: result.ingestedCount }
    })
  }

  /** Records one failed attempt; callers may report it even if this write also fails. */
  async recordSyncFailure(
    snapshot: SiteAccount,
    params: {
      nowMs: number
      unsupported: boolean
      message: string
      signal?: AbortSignal
    },
  ): Promise<boolean> {
    const recorded = await this.mutateSync(
      snapshot,
      params.signal,
      (account) => {
        account.status = {
          ...account.status,
          state: params.unsupported
            ? USAGE_HISTORY_SYNC_STATES.Unsupported
            : USAGE_HISTORY_SYNC_STATES.Error,
          lastSyncAt: params.nowMs,
          lastWarning: undefined,
          lastError: params.message,
          unsupportedUntil: params.unsupported
            ? params.nowMs + USAGE_HISTORY_UNSUPPORTED_COOLDOWN_MS
            : account.status.unsupportedUntil,
        }
        return true
      },
    )
    return recorded !== null
  }

  /**
   * Prune stored aggregates to the current retention window.
   *
   * This is safe to run repeatedly and is used both after sync and when the
   * user changes retention settings.
   */
  async pruneAllAccounts(
    retentionDays: number,
    timeZone?: string,
  ): Promise<boolean> {
    try {
      const nowUnixSeconds = Math.floor(Date.now() / 1000)
      const cutoffDayKey = computeRetentionCutoffDayKey(
        retentionDays,
        nowUnixSeconds,
        timeZone,
      )

      await this.updateStore((store) => {
        for (const accountStore of Object.values(store.accounts)) {
          pruneUsageHistoryAccountStore(accountStore, cutoffDayKey)
        }
      })

      return true
    } catch (error) {
      logger.error("Failed to prune store", { error: getErrorMessage(error) })
      return false
    }
  }
}

export const usageHistoryStorage = new UsageHistoryStorage()

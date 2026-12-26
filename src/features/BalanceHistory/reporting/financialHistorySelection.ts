import {
  CURRENCIES,
  CURRENCY_TYPES,
  isSupportedCurrency,
} from "~/constants/money"
import { HISTORY_METRIC_PREFIXES } from "~/features/BalanceHistory/contracts"
import { assetIdentity } from "~/services/amounts/assets"
import {
  financialCollectionKey,
  usageScopeKey,
  type UsageScope,
} from "~/services/amounts/balance"
import { divideDecimal, sumDecimals } from "~/services/amounts/decimal"
import {
  ASSET_KINDS,
  BALANCE_INSTRUMENTS,
  BALANCE_RELATIONS,
  BALANCE_ROLES,
  FINANCIAL_OBSERVATION_REASONS,
  OBSERVATION_STATUSES,
} from "~/services/amounts/financialConstants"
import {
  FINANCIAL_HISTORY_LIFECYCLE_STATUSES,
  type FinancialHistorySeries,
} from "~/services/history/dailyBalanceHistory/selectors"

const SCOPE_FIELDS = ["walletId", "organizationId", "workspaceId"] as const

export const historyLifecycleStatuses: ReadonlySet<string> = new Set(
  Object.values(FINANCIAL_HISTORY_LIFECYCLE_STATUSES),
)

/** Compare native metrics without combining different roles or asset identities. */
export function financialHistoryComparisonKey(
  item: FinancialHistorySeries,
): string {
  const { asset } = item.position
  return JSON.stringify([
    assetIdentity(asset),
    asset.kind === ASSET_KINDS.Quota
      ? [asset.displayScale, asset.displayLabel]
      : null,
    item.position.role,
    item.position.nature,
    item.position.instrument,
    item.position.cashClassification,
    Boolean(item.allowance),
  ])
}

/** Keep compatible account series together and expose ambiguous sources separately. */
export function groupFinancialHistoryMetrics(
  series: readonly FinancialHistorySeries[],
  includeSeries = (item: FinancialHistorySeries) =>
    item.values.some((value) => value !== null),
) {
  const groups = new Map<string, FinancialHistorySeries[]>()
  for (const item of series) {
    if (
      item.position.asset.kind === ASSET_KINDS.Unknown ||
      !includeSeries(item)
    )
      continue
    const key =
      item.allowance || item.position.parentId
        ? JSON.stringify([item.key])
        : JSON.stringify([
            financialHistoryComparisonKey(item),
            item.position.label,
          ])
    const group = groups.get(key) ?? []
    group.push(item)
    groups.set(key, group)
  }

  return Array.from(groups).flatMap(([key, items]) =>
    new Set(items.map((item) => item.accountId)).size < items.length
      ? items.map((item) => ({
          key: `${HISTORY_METRIC_PREFIXES.Native}${item.key}`,
          items: [item],
          sourceSpecific: true,
        }))
      : [
          {
            key: `${HISTORY_METRIC_PREFIXES.Native}${key}`,
            items,
            sourceSpecific: false,
          },
        ],
  )
}

/** Distinct upstream wallet, organization or workspace identities prove independent funds. */
export function haveIndependentHistoryScopes(
  accounts: UsageScope[][],
): boolean {
  return accounts.every((scopes, index) =>
    accounts
      .slice(0, index)
      .every((others) =>
        scopes.every((scope) =>
          others.every(
            (other) =>
              scope.authority !== other.authority ||
              SCOPE_FIELDS.some((key) =>
                Boolean(scope[key] && other[key] && scope[key] !== other[key]),
              ),
          ),
        ),
      ),
  )
}

/** Identify wallet series that can be totaled without double-counting. */
export function canSumFinancialHistory(
  items: FinancialHistorySeries[],
): boolean {
  const position = items[0]?.position
  return Boolean(
    position &&
    !position.parentId &&
    (position.role === BALANCE_ROLES.Ledger ||
      position.role === BALANCE_ROLES.Available) &&
    haveIndependentHistoryScopes(items.map(({ position }) => [position.scope])),
  )
}

/** Sum compatible, independent wallets on the same day and list other observations separately. */
export function getFinancialHistoryDayEntries(
  items: FinancialHistorySeries[],
  day: number,
  canSum = canSumFinancialHistory(items),
) {
  return summarizeHistoryPositions(
    items.map(({ accountId, values }) => ({
      accountId,
      value: values.at(day) ?? null,
    })),
    canSum,
  )
}

/** Reconcile either a shared day or each account's latest observation. */
export function summarizeHistoryPositions(
  positions: Array<{ accountId: string; value: string | null }>,
  canSum: boolean,
): Array<{
  accountId?: string
  value: string | null
  covered: number
  total: number
}> {
  if (positions.length === 1 || canSum) {
    const known = positions.flatMap(({ value }) =>
      value === null ? [] : [value],
    )
    const value =
      known.length > 1 ? sumHistoryAmounts(known) : (known[0] ?? null)
    // A subtotal outside the decimal bounds must not hide individual values.
    if (value !== null || !known.length)
      return [{ value, covered: known.length, total: positions.length }]
  }
  return positions.map(({ accountId, value }) => ({
    accountId,
    value,
    covered: value === null ? 0 : 1,
    total: 1,
  }))
}

/** Only standalone money balances can represent an account in wallet totals and trends. */
export function isWallet({ position, allowance }: FinancialHistorySeries) {
  return (
    !allowance &&
    !position.parentId &&
    position.asset.kind === ASSET_KINDS.Currency &&
    position.instrument !== BALANCE_INSTRUMENTS.Voucher &&
    position.relation !== BALANCE_RELATIONS.Component &&
    (position.role === BALANCE_ROLES.Available ||
      position.role === BALANCE_ROLES.Ledger)
  )
}

/** Only standalone assets belong in the supplementary list. */
export function isSupplementaryBalance(item: FinancialHistorySeries) {
  const { position } = item
  if (
    position.parentId ||
    position.relation === BALANCE_RELATIONS.Summary ||
    position.relation === BALANCE_RELATIONS.Component ||
    position.relation === BALANCE_RELATIONS.Allocation ||
    position.role === BALANCE_ROLES.Debt ||
    position.role === BALANCE_ROLES.PendingCharge
  )
    return false
  return (
    !isWallet(item) ||
    (position.asset.kind === ASSET_KINDS.Currency &&
      !isSupportedCurrency(position.asset.code))
  )
}

/** Find the last day with a real observation, including a zero balance. */
export function lastObservedIndex(values: readonly (string | number | null)[]) {
  for (let i = values.length - 1; i >= 0; i--) if (values[i] != null) return i
  return -1
}

/** Missing days preserve a reading, but a known nonnumeric state supersedes it. */
export function latestHistoryIndex(item: FinancialHistorySeries) {
  for (let i = item.observations.length - 1; i >= 0; i--) {
    const { status, value } = item.observations[i]!
    if (status === OBSERVATION_STATUSES.Known) {
      if (value === null) return -1
      break
    }
    if (historyLifecycleStatuses.has(status)) return -1
  }
  return lastObservedIndex(item.values)
}

/** Mark both sides of each ambiguous pair. An unrelated authority stays eligible. */
export function findHistoryConflicts(
  series: FinancialHistorySeries[],
  activity: Array<{
    accountId: string
    scopes: UsageScope[]
    siteDay?: boolean
  }>,
) {
  const byAuthority = new Map<string, Map<string, UsageScope[]>>()
  const add = (id: string, scope: UsageScope) => {
    const accounts =
      byAuthority.get(scope.authority) ?? new Map<string, UsageScope[]>()
    const list = accounts.get(id) ?? []
    if (
      !list.some((other) =>
        SCOPE_FIELDS.every((field) => other[field] === scope[field]),
      )
    )
      list.push(scope)
    accounts.set(id, list)
    byAuthority.set(scope.authority, accounts)
  }
  for (const item of series)
    if (isWallet(item) && latestHistoryIndex(item) >= 0)
      add(item.accountId, item.position.scope)
  for (const item of activity)
    if (!item.siteDay)
      for (const scope of item.scopes) add(item.accountId, scope)
  const conflicts = new Set<string>()
  for (const accounts of byAuthority.values()) {
    const pairs = [...accounts]
    pairs.forEach(([id, values], index) => {
      for (const [other, peers] of pairs.slice(0, index)) {
        if (!haveIndependentHistoryScopes([peers, values])) {
          conflicts.add(id)
          conflicts.add(other)
        }
      }
    })
  }
  return conflicts
}

/** Keep an unsupported sum out of the headline without losing its detail rows. */
export function sumHistoryAmounts(values: string[]): string | null {
  try {
    return sumDecimals(values)
  } catch {
    return null
  }
}

/** Distinct fields reported together can be independent funds (e.g. basic and bound balances). */
function independentAvailableFields(
  a: FinancialHistorySeries["position"],
  b: FinancialHistorySeries["position"],
) {
  return (
    a.role === BALANCE_ROLES.Available &&
    b.role === BALANCE_ROLES.Available &&
    a.id !== b.id &&
    usageScopeKey(a.scope) === usageScopeKey(b.scope) &&
    financialCollectionKey(a.collectionKey, a.amount.source) ===
      financialCollectionKey(b.collectionKey, b.amount.source)
  )
}

/** Convert each account separately. Never substitute the legacy display rate. */
export function buildWalletTotals(
  series: FinancialHistorySeries[],
  dayKeys: string[],
  conflicts: Set<string>,
  rates: Map<string, number>,
) {
  const wallets = series.flatMap((item) => {
    const { asset } = item.position
    if (
      !isWallet(item) ||
      asset.kind !== ASSET_KINDS.Currency ||
      conflicts.has(item.accountId)
    )
      return []
    const index = latestHistoryIndex(item)
    if (index < 0) return []
    const value = item.values[index]!
    const rate = rates.get(item.accountId)
    let usd: string | undefined
    if (
      asset.code === CURRENCIES.CNY &&
      rate &&
      rate > 0 &&
      Number.isFinite(rate)
    ) {
      try {
        usd = divideDecimal(value, String(rate), 10)
      } catch {
        /* Unsupported reference precision. */
      }
    }
    return [{ item, code: asset.code, day: dayKeys[index]!, value, rate, usd }]
  })
  return CURRENCY_TYPES.flatMap((code) => {
    const currencyWallets = wallets.filter((row) => row.code === code)
    // A collection switch can retain the former source alongside its replacement.
    // Keep the old reading in history and as a fallback if there is no replacement.
    const candidates = currencyWallets.filter(({ item }) => {
      const { amount, id, role, scope } = item.position
      if (
        amount.status !== OBSERVATION_STATUSES.Stale ||
        amount.reason !== FINANCIAL_OBSERVATION_REASONS.NotRequested
      )
        return true
      return !currencyWallets.some(
        ({ item: other }) =>
          item.accountId === other.accountId &&
          other.position.id === id &&
          other.position.role === role &&
          (other.position.amount.status === OBSERVATION_STATUSES.Known ||
            (other.position.amount.status === OBSERVATION_STATUSES.Stale &&
              other.position.amount.observedAt > amount.observedAt)) &&
          !haveIndependentHistoryScopes([[scope], [other.position.scope]]),
      )
    })
    // A ledger may describe the same money as an available balance. Prefer available;
    // competing sources stay separate, but distinct available fields can add up.
    const rows = candidates.filter(
      (row) =>
        !candidates.some(
          (other) =>
            row !== other &&
            row.item.accountId === other.item.accountId &&
            !haveIndependentHistoryScopes([
              [row.item.position.scope],
              [other.item.position.scope],
            ]) &&
            !independentAvailableFields(
              row.item.position,
              other.item.position,
            ) &&
            (row.item.position.role === BALANCE_ROLES.Ledger ||
              other.item.position.role === BALANCE_ROLES.Available),
        ),
    )
    if (!rows.length) return []
    const value = sumHistoryAmounts(rows.map((row) => row.value))
    if (value === null) return []
    const usd = rows.every((row) => row.usd !== undefined)
      ? (sumHistoryAmounts(rows.map((row) => row.usd!)) ?? undefined)
      : undefined
    return [{ code, value, usd, rows }]
  })
}

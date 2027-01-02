export interface WorkbenchPrice {
  amount: number
  currency: string
  unit: string
  comparisonPriceDomain?: string
}

export interface WorkbenchScenario {
  key: string
  at?: string
  timeDependent?: boolean
}

export const WORKBENCH_STALE_REASONS = {
  FAILED: "failed",
  SKIPPED: "skipped",
} as const

type WorkbenchStaleReason =
  (typeof WORKBENCH_STALE_REASONS)[keyof typeof WORKBENCH_STALE_REASONS]

export interface WorkbenchSourceSnapshot {
  id: string
  name: string
  accountId?: string
  group?: string
  planRestricted?: boolean
  price?: WorkbenchPrice
  scenario?: WorkbenchScenario
  /** Last observation of the source or its refresh status. Zero means unknown cache age. */
  catalogUpdatedAt?: number
  stale: boolean
  /** Older snapshots only record staleness, without the refresh outcome. */
  staleReason?: WorkbenchStaleReason
  error?: string
}

export interface FavoriteModelSnapshot {
  modelId: string
  /** Time of the last price capture, absent when only a test result is saved. */
  capturedAt?: number
  lowestPrice?: WorkbenchPrice
  scenario?: WorkbenchScenario
  sources: WorkbenchSourceSnapshot[]
  testSummary?: string
  testCapturedAt?: number
  refreshFailedAt?: number
  /** Failed sources with no quote row to carry the failure timestamp. */
  missingSourceIds?: string[]
  /** Time of the last complete refresh that confirmed the model is absent. */
  notFoundAt?: number
  /** Per-source absence times, preventing older catalog observations from restoring quotes. */
  notFoundSourceTimestamps?: Record<string, number>
}

export interface WorkbenchRefreshResult {
  capturedAt: number
  successfulSources: Array<
    Omit<WorkbenchSourceSnapshot, "stale" | "staleReason">
  >
  failedSourceIds: string[]
  notFoundSourceIds?: string[]
}

/** Strip only the group suffix. Runtime key and provider identities may contain colons. */
export function workbenchSourceKey(
  source: Pick<WorkbenchSourceSnapshot, "id" | "group">,
) {
  const suffix = `:${source.group ?? ""}`
  return source.id.endsWith(suffix)
    ? source.id.slice(0, -suffix.length)
    : source.id
}

/** Starting tiers can differ even when the currency and billing unit match. */
export function samePriceDomain(price: WorkbenchPrice, other?: WorkbenchPrice) {
  return (
    price.currency === other?.currency &&
    price.unit === other.unit &&
    price.comparisonPriceDomain === other.comparisonPriceDomain
  )
}

/** Legacy rows can be reviewed together but have no evidence for a live scenario. */
export function matchesScenario(
  row: WorkbenchSourceSnapshot,
  scenario?: WorkbenchScenario,
) {
  return (
    row.scenario?.key === scenario?.key &&
    (!row.scenario?.timeDependent || row.scenario.at === scenario?.at)
  )
}

interface SharedCatalogHistory {
  catalogs: ReadonlySet<string>
  minimum?: WorkbenchSourceSnapshot
}

/** A global minimum can identify a retained offer only if no other source owns it. */
function findRetainedMinimum(
  sources: WorkbenchSourceSnapshot[],
  { lowestPrice, scenario }: FavoriteModelSnapshot,
) {
  if (!lowestPrice) return
  let match: WorkbenchSourceSnapshot | undefined
  for (const row of sources) {
    if (
      row.price?.amount !== lowestPrice.amount ||
      !samePriceDomain(row.price, lowestPrice) ||
      !matchesScenario(row, scenario)
    )
      continue
    if (match && match.id !== row.id) return
    match ??= row
  }
  return match
}

/** New observations replace old groups. Compare prices only within the same observation. */
function preferAlias(
  row: WorkbenchSourceSnapshot,
  previous: WorkbenchSourceSnapshot | undefined,
  preferred: WorkbenchPrice | undefined,
  history?: SharedCatalogHistory,
) {
  if (!previous) return true
  const time = row.catalogUpdatedAt ?? 0
  const previousTime = previous.catalogUpdatedAt ?? 0
  if (time !== previousTime) return time > previousTime
  // A failed request timestamps its retained price at the same time as a
  // successful request for the shared catalog. Only the latter observed a price.
  if (row.stale !== previous.stale) return !row.stale
  // A failed refresh overwrites the time on all retained prices but keeps
  // the previous refresh's successful rows ahead of older history.
  if (row.stale && history?.catalogs.has(workbenchSourceKey(row)))
    return row === history.minimum
  if (!matchesScenario(row, previous.scenario) || !row.price) return false
  if (!previous.price) return true
  return samePriceDomain(row.price, previous.price)
    ? row.price.amount < previous.price.amount
    : samePriceDomain(row.price, preferred)
}

/** Prefer the current comparison domain, even if an alias in another unit came first. */
function selectGroupQuotes(
  rows: WorkbenchSourceSnapshot[],
  current = rows,
  history?: SharedCatalogHistory,
) {
  const preferred = current.find((row) => !row.stale && row.price)?.price
  const aliases = new Map<string, WorkbenchSourceSnapshot>()
  for (const row of rows) {
    const previous = aliases.get(row.id)
    if (preferAlias(row, previous, preferred, history)) aliases.set(row.id, row)
  }
  return { sources: Array.from(aliases.values()), preferred }
}

export type SharedCatalogs = ReadonlyMap<string, { id: string; name: string }>

/** Older stale rows have no recorded reason. Only an explicit skip rules out failure. */
function isFailedQuote(row: WorkbenchSourceSnapshot) {
  return row.stale && row.staleReason !== WORKBENCH_STALE_REASONS.SKIPPED
}

/** Reconcile older account quotes only when the account identifies a shared catalog. */
export function resolveSharedCatalogs(
  snapshot: FavoriteModelSnapshot,
  sharedCatalogs?: SharedCatalogs,
): FavoriteModelSnapshot {
  if (!sharedCatalogs?.size) return snapshot
  let changed = false
  const sources = snapshot.sources.map((row) => {
    const catalog = row.accountId && sharedCatalogs.get(row.accountId)
    if (!catalog) return row
    changed = true
    const { accountId: _, ...rest } = row
    return {
      ...rest,
      id: `${catalog.id}:${row.group ?? ""}`,
      name: catalog.name,
    }
  })
  const missing = snapshot.missingSourceIds?.map((id) => {
    const catalog = sharedCatalogs.get(id)
    if (!catalog) return id
    changed = true
    return catalog.id
  })
  if (!changed) return snapshot
  // Account requests can share a quote without sharing an outcome. Track
  // failures before deduplication, including requests without a retained row.
  const failed = new Set(missing)
  for (const row of sources) {
    if (isFailedQuote(row)) failed.add(workbenchSourceKey(row))
  }
  const hadFailures = failed.size > 0
  const catalogs = new Set(Array.from(sharedCatalogs.values(), ({ id }) => id))
  const selected = selectGroupQuotes(sources, sources, {
    catalogs,
    minimum: findRetainedMinimum(sources, snapshot),
  }).sources
  for (const row of selected) {
    if (
      row.stale ||
      snapshot.refreshFailedAt === undefined ||
      (row.catalogUpdatedAt ?? 0) < snapshot.refreshFailedAt
    )
      continue
    const key = workbenchSourceKey(row)
    if (catalogs.has(key)) failed.delete(key)
  }
  const unresolved = Array.from(new Set(missing)).filter((key) =>
    failed.has(key),
  )
  // A total failure can have no source IDs at all.
  const recovered = hadFailures && !failed.size
  return {
    ...snapshot,
    sources: selected.map((row) =>
      row.staleReason === WORKBENCH_STALE_REASONS.SKIPPED &&
      catalogs.has(workbenchSourceKey(row)) &&
      failed.has(workbenchSourceKey(row))
        ? { ...row, staleReason: WORKBENCH_STALE_REASONS.FAILED }
        : row,
    ),
    missingSourceIds: unresolved.length ? unresolved : undefined,
    refreshFailedAt: recovered ? undefined : snapshot.refreshFailedAt,
  }
}

/** Group all offers that must be replaced by one catalog observation. */
function groupQuoteSources(rows: WorkbenchSourceSnapshot[]) {
  const groups = new Map<string, WorkbenchSourceSnapshot[]>()
  for (const row of rows) {
    const key = workbenchSourceKey(row)
    const group = groups.get(key) ?? []
    group.push(row)
    groups.set(key, group)
  }
  return groups
}

/** A catalog observation replaces every group for that source, never other sources. */
export function mergeCatalogQuotes(
  saved: FavoriteModelSnapshot | undefined,
  incoming: FavoriteModelSnapshot,
): FavoriteModelSnapshot {
  // Pin older manual rows before another source advances the snapshot time.
  const bySource = groupQuoteSources(
    (saved?.sources ?? []).map((row) =>
      row.catalogUpdatedAt === undefined && saved?.capturedAt !== undefined
        ? { ...row, catalogUpdatedAt: saved.capturedAt }
        : row,
    ),
  )
  const accepted = new Set<string>()
  let capturedAt = saved?.capturedAt
  for (const [key, groups] of groupQuoteSources(incoming.sources)) {
    // Multiple account queries can observe one public catalog at different times.
    const time = groups.reduce(
      (latest, row) =>
        Math.max(latest, row.catalogUpdatedAt ?? incoming.capturedAt ?? 0),
      0,
    )
    const previous = bySource.get(key)
    if (saved?.notFoundAt !== undefined && time <= saved.notFoundAt) continue
    if (
      saved?.notFoundSourceTimestamps?.[key] !== undefined &&
      time <= saved.notFoundSourceTimestamps[key]
    )
      continue
    // A partial failure also timestamps the successful sources. Only these
    // sources may reprice that same observation without a newer catalog.
    if (saved?.refreshFailedAt !== undefined) {
      if (time < saved.refreshFailedAt) continue
      if (
        time === saved.refreshFailedAt &&
        !previous?.some((row) => !row.stale && row.catalogUpdatedAt === time)
      )
        continue
    }
    if (
      previous?.some((source) =>
        source.stale
          ? time <= (source.catalogUpdatedAt ?? 0)
          : time < (source.catalogUpdatedAt ?? 0),
      )
    )
      continue
    bySource.set(key, groups)
    accepted.add(key)
    if (time && (capturedAt === undefined || time > capturedAt))
      capturedAt = time
  }
  if (saved && !accepted.size) return saved
  // An older retained row may be first in display order. Only a current
  // observation can choose the comparison domain for this capture.
  const current = incoming.sources.filter((row) =>
    accepted.has(workbenchSourceKey(row)),
  )
  const missingSourceIds = saved?.missingSourceIds?.filter(
    (id) => !accepted.has(id),
  )
  const notFoundSourceTimestamps = { ...saved?.notFoundSourceTimestamps }
  for (const key of accepted) delete notFoundSourceTimestamps[key]
  const scenario = current[0]?.scenario
  const { sources, preferred } = selectGroupQuotes(
    Array.from(bySource.values()).flat(),
    current,
  )
  return {
    ...(saved ?? incoming),
    capturedAt: incoming.sources.length ? capturedAt : incoming.capturedAt,
    sources,
    scenario,
    lowestPrice: getLowestComparablePrice(sources, scenario, preferred),
    missingSourceIds: missingSourceIds?.length ? missingSourceIds : undefined,
    notFoundAt: undefined,
    notFoundSourceTimestamps: Object.keys(notFoundSourceTimestamps).length
      ? notFoundSourceTimestamps
      : undefined,
    refreshFailedAt:
      missingSourceIds?.length || sources.some(isFailedQuote)
        ? saved?.refreshFailedAt
        : undefined,
  }
}

/** Find the cheapest eligible quote without comparing different starting tiers. */
export function getLowestComparablePrice(
  sources: WorkbenchSourceSnapshot[],
  scenario = sources[0]?.scenario,
  preferred?: WorkbenchPrice,
): WorkbenchPrice | undefined {
  let lowest: WorkbenchPrice | undefined
  for (const source of sources) {
    const price = source.price
    if (!price || source.stale || !matchesScenario(source, scenario)) continue
    const domain = preferred ?? lowest
    if (domain && !samePriceDomain(price, domain)) continue
    if (!lowest || price.amount < lowest.amount) lowest = price
  }
  return lowest
}

/** A confirmed refresh marks all unobserved offers stale, even on total failure. */
export function mergeRefreshedQuotes(
  previous: FavoriteModelSnapshot,
  refresh: WorkbenchRefreshResult,
): FavoriteModelSnapshot {
  const { sources: refreshedSources, preferred } = selectGroupQuotes(
    refresh.successfulSources.map((source) => ({
      ...source,
      catalogUpdatedAt: refresh.capturedAt,
      stale: false,
    })),
  )
  const failed = new Set(refresh.failedSourceIds)
  const notFound = new Set(refresh.notFoundSourceIds ?? [])
  const missing = refresh.failedSourceIds.filter(
    (id) => !previous.sources.some((row) => row.id === id),
  )
  const missingSourceIds = missing.length ? missing : undefined
  const confirmedNotFound =
    refresh.successfulSources.length === 0 &&
    refresh.failedSourceIds.length === 0 &&
    notFound.size > 0
  const remainingPreviousSources = previous.sources.filter((source) => {
    const key = workbenchSourceKey(source)
    return !notFound.has(source.id) && !notFound.has(key)
  })
  const previousMinimum = findRetainedMinimum(previous.sources, previous)
  const lowestStillRepresented = previous.lowestPrice
    ? remainingPreviousSources.some(
        (row) =>
          row.price &&
          row.price.amount === previous.lowestPrice?.amount &&
          samePriceDomain(row.price, previous.lowestPrice) &&
          matchesScenario(row, previous.scenario),
      )
    : false
  const retainedLowestPrice = !lowestStillRepresented
    ? undefined
    : previousMinimum && !remainingPreviousSources.includes(previousMinimum)
      ? findRetainedMinimum(remainingPreviousSources, previous)?.price
      : previous.lowestPrice
  const notFoundSourceTimestamps = { ...previous.notFoundSourceTimestamps }
  for (const id of notFound) {
    const source = previous.sources.find(
      (row) => row.id === id || workbenchSourceKey(row) === id,
    )
    const key = source ? workbenchSourceKey(source) : workbenchSourceKey({ id })
    notFoundSourceTimestamps[key] = refresh.capturedAt
  }
  const retainQuote = (
    source: WorkbenchSourceSnapshot,
  ): WorkbenchSourceSnapshot => ({
    ...source,
    catalogUpdatedAt: refresh.capturedAt,
    stale: true,
    staleReason:
      failed.has(source.id) || failed.has(workbenchSourceKey(source))
        ? WORKBENCH_STALE_REASONS.FAILED
        : WORKBENCH_STALE_REASONS.SKIPPED,
  })
  if (refresh.successfulSources.length === 0) {
    return {
      ...previous,
      ...(confirmedNotFound ? { capturedAt: refresh.capturedAt } : {}),
      ...(notFound.size ? { lowestPrice: retainedLowestPrice } : {}),
      sources: remainingPreviousSources.map(retainQuote),
      missingSourceIds,
      notFoundSourceTimestamps: Object.keys(notFoundSourceTimestamps).length
        ? notFoundSourceTimestamps
        : undefined,
      ...(confirmedNotFound ? { notFoundAt: refresh.capturedAt } : {}),
      refreshFailedAt: confirmedNotFound ? undefined : refresh.capturedAt,
    }
  }

  const updated = new Set(refreshedSources.map(workbenchSourceKey))
  for (const key of updated) delete notFoundSourceTimestamps[key]
  // Only this refresh's successful sources have current quotes. Disabled
  // or removed sources retain their history without implying a request failed.
  const sources = [
    ...refreshedSources,
    ...previous.sources
      .filter(
        (source) =>
          !updated.has(workbenchSourceKey(source)) &&
          !notFound.has(source.id) &&
          !notFound.has(workbenchSourceKey(source)),
      )
      .map(retainQuote),
  ]
  const scenario = refreshedSources[0]?.scenario
  const lowestPrice = getLowestComparablePrice(
    refreshedSources,
    scenario,
    preferred,
  )

  return {
    ...previous,
    capturedAt: refresh.capturedAt,
    missingSourceIds,
    notFoundAt: undefined,
    notFoundSourceTimestamps: Object.keys(notFoundSourceTimestamps).length
      ? notFoundSourceTimestamps
      : undefined,
    scenario,
    sources,
    lowestPrice,
    refreshFailedAt:
      refresh.failedSourceIds.length > 0 ? refresh.capturedAt : undefined,
  }
}

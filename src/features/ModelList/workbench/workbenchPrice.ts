import { MODEL_MANAGEMENT_SOURCE_KINDS } from "~/features/ModelList/catalog/modelManagementSources"
import type { CalculatedModelItem } from "~/features/ModelList/presentation/modelListItems"
import { completeQuoteAmount } from "~/features/ModelList/pricing/priceMinima"
import { isPricingTimeCondition } from "~/features/ModelList/pricing/pricingScenarioFields"
import {
  getAccountSiteProductProfileOverride,
  getAccountSiteTypeValues,
} from "~/services/accountSiteDefinitions/registry"
import { VERCEL_MODEL_BLOCK_REASONS } from "~/services/apiService/vercelAiGateway/constants"
import {
  createProviderCatalogModelListSourceIdentity,
  MODEL_LIST_SOURCE_IDENTITY_KINDS,
} from "~/services/modelCatalog/sourceIdentity"
import {
  getLowestComparablePrice,
  matchesScenario,
  mergeCatalogQuotes,
  samePriceDomain,
  workbenchSourceKey,
  type FavoriteModelSnapshot,
  type SharedCatalogs,
  type WorkbenchPrice,
  type WorkbenchSourceSnapshot,
} from "~/services/modelList/workbench"
import { QUOTE_UNITS } from "~/services/modelPricing/pricingConstants"
import type { DisplaySiteData } from "~/types"

// A direct account query can still publish a site-wide tariff. Resolve the
// stable catalog identity once, including for offline rows without an account.
const referenceCatalogs = new Map(
  getAccountSiteTypeValues().flatMap((provider) => {
    const name =
      getAccountSiteProductProfileOverride(provider)?.modelList
        ?.sharedReferenceCatalog
    if (!name) return []
    const { id } = createProviderCatalogModelListSourceIdentity({
      sourceId: provider,
      provider,
      providerName: name,
    })
    return [[provider, { id, name }] as const]
  }),
)
const referenceCatalogIds = new Set(
  Array.from(referenceCatalogs.values(), (catalog) => catalog.id),
)

/** Resolve failed requests and previously saved rows using the same account mapping. */
export function sharedFavoriteCatalogs(
  accounts: DisplaySiteData[] = [],
): SharedCatalogs {
  return new Map(
    accounts.flatMap(({ id, siteType }) => {
      const catalog = referenceCatalogs.get(siteType)
      return catalog ? [[id, catalog] as const] : []
    }),
  )
}

/** Index catalog rows once for every favorite, preserving source order and aliases. */
export function groupWorkbenchModels(
  models: CalculatedModelItem[],
  modelIdentity: (modelId: string) => string,
) {
  const groups = new Map<string, CalculatedModelItem[]>()
  for (const item of models) {
    const key = modelIdentity(item.model.model_name)
    const rows = groups.get(key) ?? []
    rows.push(item)
    groups.set(key, rows)
  }
  return groups
}

/** Browse rows defer their ranking quote until a favorite needs it. */
function getWorkbenchPrice(
  item: CalculatedModelItem,
): WorkbenchPrice | undefined {
  if (item.model.availability?.available === false) return undefined
  const price = item.calculatedPrice
  const quote = price.quote ?? price.readRankingQuote?.().quote
  if (!quote) return undefined
  const amount = completeQuoteAmount(quote)
  if (amount === null) return undefined
  return comparablePrice({
    amount,
    currency: quote.currency,
    unit: quote.unit,
    comparisonPriceDomain: item.comparisonPriceDomain,
  })
}

/** Settings and meter maps can be assembled in different orders after reopening. */
function workbenchScenario(item: CalculatedModelItem) {
  if (!item.quoteScenario) return undefined
  const { at, ...conditions } = item.quoteScenario
  const key = JSON.stringify(conditions, (_, value) =>
    value && typeof value === "object"
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, value[key]]),
        )
      : value,
  )
  const timeDependent = item.model.pricingPlan?.rules.some((rule) =>
    rule.conditions.some(isPricingTimeCondition),
  )
  return { key, at, ...(timeDependent ? { timeDependent } : {}) }
}

/** Converts one displayed model quote into its persisted workbench source shape. */
export function toWorkbenchSourceSnapshot(
  item: CalculatedModelItem,
): WorkbenchSourceSnapshot {
  const price = getWorkbenchPrice(item)
  const identity = item.sourceIdentity
  const provider =
    identity?.kind === MODEL_LIST_SOURCE_IDENTITY_KINDS.PROVIDER_CATALOG
      ? { id: identity.id, name: identity.providerName }
      : item.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT
        ? referenceCatalogs.get(item.source.account.siteType)
        : undefined
  return {
    id: `${provider?.id ?? identity?.id ?? item.source.value}:${item.effectiveGroup ?? ""}`,
    name:
      provider?.name ??
      (item.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT
        ? item.source.account.name
        : item.source.profile.name),
    ...(!provider && item.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT
      ? { accountId: item.source.account.id }
      : {}),
    ...(item.effectiveGroup ? { group: item.effectiveGroup } : {}),
    ...(price ? { price } : {}),
    ...(item.model.availability?.available === false &&
    item.model.availability.reason === VERCEL_MODEL_BLOCK_REASONS.PlanRestricted
      ? { planRestricted: true }
      : {}),
    scenario: workbenchScenario(item),
    stale: false,
  }
}

/** Keep query history separate from the time a favorite was opened. */
export function catalogQuote(
  item: CalculatedModelItem,
  catalogTimes?: ReadonlyMap<string, number>,
) {
  const row = toWorkbenchSourceSnapshot(item)
  const catalogUpdatedAt =
    item.refreshedAt ??
    catalogTimes?.get(item.sourceIdentity?.id ?? item.source.value) ??
    0
  return { ...row, catalogUpdatedAt }
}

const LEGACY_TOKEN_UNIT = "per-million"

/** Match older token quotes to the current catalog and exclude unknown units from comparison. */
export function comparablePrice(price?: WorkbenchPrice) {
  if (!price) return undefined
  const unit =
    price.unit === LEGACY_TOKEN_UNIT
      ? QUOTE_UNITS.MILLION_SELECTED_TOKENS
      : Object.values(QUOTE_UNITS).find((unit) => unit === price.unit)
  return unit && unit !== QUOTE_UNITS.UNRESOLVED
    ? { ...price, unit }
    : undefined
}

/** Project the same source groups and recovery state used by the locked writer. */
export function getOffers(
  models: CalculatedModelItem[],
  snapshot?: FavoriteModelSnapshot,
  catalogTimes?: ReadonlyMap<string, number>,
  offline = false,
) {
  const liveRows = models.map((item) => catalogQuote(item, catalogTimes))
  const current = liveRows.length
    ? mergeCatalogQuotes(snapshot, {
        modelId: snapshot?.modelId ?? models[0]!.model.model_name,
        sources: liveRows,
      })
    : snapshot
  const failed = didLastRefreshFailWithoutSuccess(current)
  const scenario = liveRows.length ? liveRows[0]?.scenario : current?.scenario
  const rows = (current?.sources ?? liveRows).map((row) => ({
    ...row,
    referenceCatalog: referenceCatalogIds.has(workbenchSourceKey(row)),
    stale: failed || row.stale || !matchesScenario(row, scenario),
    price: comparablePrice(row.price),
  }))
  const lowest = comparablePrice(
    getLowestComparablePrice(
      rows,
      scenario,
      current?.scenario && current.scenario.key === scenario?.key
        ? current.lowestPrice
        : undefined,
    ),
  )
  const comparable = new Set(
    rows
      .filter(
        (row) => !row.stale && row.price && samePriceDomain(row.price, lowest),
      )
      .map(workbenchSourceKey),
  )
  const savedLowest =
    !lowest && (failed || !models.length)
      ? comparablePrice(current?.lowestPrice)
      : undefined
  const minimum = lowest ?? savedLowest
  return {
    snapshot: current,
    rows,
    lowest: minimum,
    referenceMinimum: rows.some(
      (row) =>
        row.referenceCatalog &&
        (!row.stale || !!savedLowest) &&
        row.price &&
        samePriceDomain(row.price, minimum) &&
        row.price.amount === minimum?.amount,
    ),
    stale: offline
      ? Boolean(lowest ?? savedLowest)
      : !!savedLowest && (failed || rows.some((row) => row.stale)),
    count: offline ? 0 : comparable.size,
  }
}

/** Identifies a total failure while retaining compatibility with older mixed snapshots. */
export function didLastRefreshFailWithoutSuccess(
  snapshot: FavoriteModelSnapshot | undefined,
) {
  if (snapshot?.refreshFailedAt === undefined) return false
  const failedAfterSnapshot =
    snapshot.refreshFailedAt > (snapshot.capturedAt ?? Number.NEGATIVE_INFINITY)
  const allSourcesAreStale =
    snapshot.sources.length > 0 &&
    snapshot.sources.every((source) => source.stale)
  return failedAfterSnapshot || allSourcesAreStale
}

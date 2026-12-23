import type { TFunction } from "i18next"

import { findPriceMinima } from "~/features/ModelList/pricing/priceMinima"
import type { pricingRateItemLabels } from "~/features/ModelList/pricing/pricingScenarioOptions"
import type { PublishedModelOffer } from "~/services/modelList/pricingModel"
import {
  MODEL_OFFER_SCOPE_KINDS as OFFER_SCOPE,
  PRICE_RATE_UNITS,
  PRICING_CONDITION_KINDS,
  PRICING_RANGE_AXES,
} from "~/services/modelPricing/pricingConstants"
import type { PriceMeter } from "~/services/modelPricing/pricingPlan"

import {
  hasTieredTokenPricing,
  type ProjectedQuoteRow,
} from "../modelCardProjection"
import { flatOfferRates, scaledRateAmount } from "../offerRates"
import { priceZone, projectPriceSchedule } from "../priceSchedule"

export const NO_PRICE_DELTA = "—"
export const ROUTE_QUOTE_KEY = "quote"
export const ROUTE_PRICE_TONES = { UP: "up", DOWN: "down" } as const

export type RouteDelta = { value: number; text: string }

export type RouteSwitchRow = {
  scope: Omit<PublishedModelOffer["scope"], "kind">
  row: ProjectedQuoteRow
  incomplete?: boolean
  unpricedAtPreview: boolean
}

/** Only published schedules without a scenario quote follow the preview clock. */
function hasTimedRates(row: ProjectedQuoteRow) {
  return (
    row.offer.scope.kind === OFFER_SCOPE.ROUTE &&
    !row.routeQuote &&
    row.schedule.some((rule) => rule.conditions.some(priceZone))
  )
}

/** The same scopes support local switching and price deltas. */
export function switchableScope({ scope }: ProjectedQuoteRow["offer"]) {
  if (scope.kind === OFFER_SCOPE.ROUTE && typeof scope.label !== "string")
    return { ...scope, label: scope.id }
  return scope.kind === OFFER_SCOPE.GROUP || scope.kind === OFFER_SCOPE.ROUTE
    ? scope
    : undefined
}

/** Retain the original rows so detailed quotes can look up their deltas by identity. */
export function switchRows(
  rows: ProjectedQuoteRow[],
  previewing = false,
): RouteSwitchRow[] {
  // Use the same primary meter, asset and unit as the minimum calculation.
  const required = new Map<string, { meters: Set<string>; timed: boolean }>()
  if (previewing) {
    for (const row of rows) {
      const primary = row.flatRates[0]
      if (row.routeQuote || primary?.price.unit !== PRICE_RATE_UNITS.TOKEN)
        continue
      const group = required.get(primary.domain) ?? {
        meters: new Set<string>(),
        timed: false,
      }
      group.timed ||= hasTimedRates(row)
      for (const [meter, rate] of row.rates)
        if (rate.unit === PRICE_RATE_UNITS.TOKEN) group.meters.add(meter)
      required.set(primary.domain, group)
    }
  }
  return rows.flatMap((row) => {
    const scope = switchableScope(row.offer)
    const primary = row.flatRates[0]
    const group = !row.routeQuote && primary && required.get(primary.domain)
    const incomplete =
      !!group &&
      group.timed &&
      Array.from(group.meters).some(
        (meter) => !row.rates.some(([m]) => meter === m),
      )
    const unpricedAtPreview =
      previewing && !row.rates.length && hasTimedRates(row)
    return scope ? [{ scope, row, incomplete, unpricedAtPreview }] : []
  })
}

/** Never substitute a published base rate for an unknown selected-time price. */
function unavailableProjection(
  row: ProjectedQuoteRow,
  preview: boolean,
): ProjectedQuoteRow {
  if (preview) return { ...row, rates: [], flatRates: [] }
  return row.rates.length ? { ...row, usesBaseRates: true } : row
}

/** Keep the selected offer and its verification target intact while browsing another time. */
export function previewRouteRows(
  rows: ProjectedQuoteRow[],
  clock: { at: Date; preview: boolean } | null,
): ProjectedQuoteRow[] {
  if (!clock) return rows
  return rows.map((row) => {
    if (!hasTimedRates(row)) return row
    const view = projectPriceSchedule(
      row.schedule,
      clock.at,
      row.price?.publishedPricing?.requiresRuleMatch,
    )
    if (!view?.time) return unavailableProjection(row, clock.preview)
    // Use only a published ordinary tier for the ledger, never a long-tier minimum.
    const ordinary = view.time.active.rules.filter((rule) =>
      rule.conditions.every(
        (c) =>
          priceZone(c) ||
          (c.kind === PRICING_CONDITION_KINDS.RANGE &&
            c.axis === PRICING_RANGE_AXES.INPUT_TOKENS &&
            !c.min),
      ),
    )
    // Some providers publish ordinary input and short-context output separately.
    const rates = ordinary.flatMap((rule) =>
      Object.entries(rule.rates),
    ) as ProjectedQuoteRow["rates"]
    if (new Set(rates.map(([meter]) => meter)).size !== rates.length)
      return unavailableProjection(row, clock.preview)
    return { ...row, rates, flatRates: flatOfferRates(rates, row.unitRates) }
  })
}

/** An incomplete estimate cannot be compared as though it were a flat rate. */
function comparisonPoints(row: ProjectedQuoteRow) {
  if (row.routeQuote) {
    const { domain, amount } = row.routeQuote
    return domain && amount !== null
      ? [{ domain, amount, meter: undefined }]
      : []
  }
  if (row.offer.scope.kind === OFFER_SCOPE.GROUP && hasTieredTokenPricing(row))
    return []
  return row.flatRates.flatMap(({ domain, price }) => {
    const amount = Number(scaledRateAmount(price))
    return Number.isFinite(amount) && (amount !== 0 || price.amount === 0)
      ? [{ domain, meter: price.meter, amount }]
      : []
  })
}

const PERCENT_DECIMALS = 10
const HALF_PERCENT = 0.5

/** Prefix only increases with a plus sign. */
function percent(value: number) {
  // A shared multiplier can land on opposite sides of a half percent across meters.
  const magnitude = Number(Math.abs(value).toFixed(PERCENT_DECIMALS))
  if (value !== 0 && magnitude < HALF_PERCENT)
    return value > 0 ? "+<1%" : "-<1%"
  return (value > 0 ? "+" : value < 0 ? "-" : "") + Math.round(magnitude) + "%"
}

/** Summarize only comparable changes. Opposing directions have no single tone. */
function summarizeChanges(changes: RouteDelta[]) {
  const first = changes[0]
  if (!first) return undefined
  let min = first
  let max = first
  for (const change of changes) {
    if (change.value < min.value) min = change
    if (change.value > max.value) max = change
  }
  const mixed = min.value < 0 && max.value > 0
  const tone =
    mixed || (min.value === 0 && max.value === 0)
      ? undefined
      : min.value >= 0
        ? ROUTE_PRICE_TONES.UP
        : ROUTE_PRICE_TONES.DOWN
  const text =
    min.text !== max.text
      ? min.text + "~" + max.text
      : min.value === 0
        ? undefined
        : min.text
  return { text, tone, mixed }
}

type RoutePoints = RouteSwitchRow & {
  points: ReturnType<typeof comparisonPoints>
}

/** Both ranking modes compare unrounded prices in the same billing domain. */
function rateMinima(
  points: (RoutePoints["points"][number] & { id: string })[],
) {
  return findPriceMinima(
    points,
    (point) => point.domain,
    (a, b) => a.amount - b.amount,
  )
}

/** Only peers sharing a comparison domain can populate the ranked matrix. */
function sharesRate(
  points: RoutePoints["points"],
  baseline: Map<string, number>,
) {
  return points.some(({ domain }) => baseline.has(domain))
}

type RateLabels = ReturnType<typeof pricingRateItemLabels>
type RateRanking = {
  missing: Map<string, string[]>
  columns: { meter: PriceMeter; label: string; winner?: string }[]
  lowest?: string
  lowestAll?: boolean
}

/** Only the single-account browsing ledger compares unweighted rate sets. */
function rankPublishedRates(
  routes: RoutePoints[],
  baseline: Map<string, number>,
  labels: RateLabels,
): RateRanking {
  const result: RateRanking = { missing: new Map(), columns: [] }
  // A common rate links the alternatives even when the selected one is partial.
  const peers = routes.filter(({ points }) => sharesRate(points, baseline))
  if (peers.length < 2) return result

  const points = peers.flatMap(({ points, scope }) =>
    points.map((point) => ({ ...point, id: scope.id })),
  )
  const minima = rateMinima(points)
  const meters = Array.from(minima.values()).map(
    ({ winners }) => winners[0].meter,
  )
  // A meter quoted in different assets cannot share a minimum or a column.
  if (new Set(meters).size !== minima.size) return result
  for (const { points, scope } of peers) {
    const present = new Set(points.map((point) => point.meter))
    const missing = meters.flatMap((meter) =>
      meter && !present.has(meter) ? [labels[meter]] : [],
    )
    if (missing.length) result.missing.set(scope.id, missing)
  }
  if (result.missing.size || routes.some((route) => route.unpricedAtPreview))
    return result

  // Exactly one route at every minimum beats each peer on at least one
  // meter. Individual minima can all be tied, including at zero.
  const best = peers.filter(({ points }) =>
    points.every(
      (point) => point.amount === minima.get(point.domain)?.winners[0].amount,
    ),
  )
  if (best.length === 1) {
    result.lowest = best[0]?.scope.id
    result.lowestAll = minima.size > 1
  } else if (!best.length) {
    for (const { winners } of minima.values()) {
      const { meter, id } = winners[0]
      if (meter)
        result.columns.push({
          meter,
          label: labels[meter],
          winner: winners.length === 1 ? id : undefined,
        })
    }
    if (!result.columns.some((column) => column.winner !== undefined))
      result.columns = []
  }
  return result
}

/** Compare the unrounded amounts behind the displayed prices, meter by meter. */
export function compareRoutes(
  rows: RouteSwitchRow[],
  activeId: string | undefined,
  t: TFunction<"modelList">,
  labels: RateLabels,
  browseRates = false,
) {
  const routes = rows.map((route) => ({
    ...route,
    points: comparisonPoints(route.row),
  }))
  const active = routes.find((route) => route.scope.id === activeId)
  const activeQuote = active?.row.price?.quote
  const baseline = new Map(
    active?.points.map((point) => [point.domain, point.amount]),
  )
  const primary = active?.points[0]
  const ranking =
    browseRates && primary?.meter
      ? rankPublishedRates(routes, baseline, labels)
      : undefined
  const minimum =
    !ranking &&
    primary &&
    // A missing timed rate leaves the minimum unknown, but never affects scenario quotes.
    (!primary.meter || !routes.some((route) => route.unpricedAtPreview)) &&
    rateMinima(
      routes.flatMap(({ points, scope, incomplete }) =>
        points[0] && !incomplete ? [{ ...points[0], id: scope.id }] : [],
      ),
    ).get(primary.domain)
  const lowest = ranking
    ? ranking.lowest
    : minimum && minimum.count > 1 && minimum.winners.length === 1
      ? minimum.winners[0].id
      : undefined

  const completeRatesOnly =
    !!primary?.meter &&
    routes.some(
      ({ incomplete, points }) =>
        incomplete && points[0]?.domain === primary.domain,
    )
  return routes.map(({ scope, row, points }) => {
    const selected = scope.id === activeId
    const comparable = sharesRate(points, baseline)
    const differences = points.flatMap(({ amount, domain, meter }) => {
      const base = baseline.get(domain)
      if (base === undefined || base <= 0) return []
      const value = ((amount - base) / base) * 100
      return Number.isFinite(value)
        ? [{ value, meter, text: percent(value) }]
        : []
    })
    const deltas = new Map(
      differences.map(
        (difference) =>
          [difference.meter ?? ROUTE_QUOTE_KEY, difference] as const,
      ),
    )
    const changes = summarizeChanges(differences)
    const title =
      row.offer.scope.kind === OFFER_SCOPE.GROUP
        ? differences
            .flatMap(({ text, meter }) =>
              meter ? [`${labels[meter]}: ${text}`] : [],
            )
            .join(" · ")
        : undefined
    const conditional =
      (row.hasConditions || row.unitRates.hasConditions) && !row.price?.quote
    const status = points.length
      ? undefined
      : conditional
        ? t("scenario.conditional")
        : t("groupQuotes.noQuote")
    const quote = row.price?.quote
    const sameQuoteUnit = quote && quote.unit === activeQuote?.unit
    let unmatchedReason
    if (points.some(({ domain }) => !baseline.has(domain))) {
      // Only the starting tier can separate priced quotes with the same currency and unit.
      unmatchedReason =
        baseline.size &&
        sameQuoteUnit &&
        quote.currency === activeQuote.currency
          ? t("modelList:groupQuotes.differentStartingTier")
          : t("modelList:groupQuotes.unmatchedRate")
    }
    // Zero baselines are omitted from percentages but still count when testing for a tie.
    const sameRates = () =>
      points.every(
        ({ domain, amount }) =>
          !baseline.has(domain) || baseline.get(domain) === amount,
      )
    let text
    if (selected) text = t("groupQuotes.currentRouteBadge")
    else if (status) text = status
    else if (changes?.text) text = changes.text
    else if (changes && (!ranking || sameRates()))
      text = t("groupQuotes.samePrice")
    else {
      text =
        baseline.size && !comparable && !sameQuoteUnit
          ? t("groupQuotes.differentUnit")
          : NO_PRICE_DELTA
    }
    const meters = new Set(points.map(({ meter }) => meter))
    return {
      scope,
      row,
      selected,
      comparable,
      conditional,
      status,
      missingRates: ranking?.missing.get(scope.id) ?? [],
      columns: ranking?.columns ?? [],
      lowestAll: lowest === scope.id && ranking?.lowestAll,
      lowest: lowest === scope.id,
      lowestMeter: primary?.meter ? labels[primary.meter] : undefined,
      completeRatesOnly,
      text,
      tone: changes?.tone,
      deltas,
      mixed: changes?.mixed ?? false,
      zeroBaseline: points.some(({ domain }) => baseline.get(domain) === 0),
      unmatchedReason,
      omittedRates:
        points[0]?.meter && active
          ? active.points.flatMap(({ meter }) =>
              meter && !meters.has(meter) ? [labels[meter]] : [],
            )
          : [],
      title: selected ? undefined : title,
    }
  })
}

export type RouteComparison = ReturnType<typeof compareRoutes>[number]

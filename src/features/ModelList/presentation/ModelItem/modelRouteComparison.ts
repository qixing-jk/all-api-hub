import type { TFunction } from "i18next"

import {
  findPriceMinima,
  priceComparisonDomain,
  quotePriceAsset,
} from "~/features/ModelList/pricing/priceMinima"
import type { pricingRateItemLabels } from "~/features/ModelList/pricing/pricingScenarioOptions"
import type { PublishedModelOffer } from "~/services/modelList/pricingModel"
import { MODEL_OFFER_SCOPE_KINDS as OFFER_SCOPE } from "~/services/modelPricing/pricingConstants"

import {
  hasTieredTokenPricing,
  type ProjectedQuoteRow,
} from "../modelCardProjection"

export const NO_PRICE_DELTA = "—"
export const ROUTE_PRICE_TONES = { UP: "up", DOWN: "down" } as const

export type RouteSwitchRow = {
  scope: Omit<PublishedModelOffer["scope"], "kind">
  row: ProjectedQuoteRow
}

/** An incomplete estimate cannot be compared as though it were a flat rate. */
function comparisonPoints(row: ProjectedQuoteRow) {
  const { price, amount, rates } = row
  const quote = price?.quote
  if (quote)
    return amount === null
      ? []
      : [
          {
            domain: priceComparisonDomain(
              quotePriceAsset(quote, price?.isStartingTier),
              quote.unit,
            ),
            amount,
            meter: undefined,
          },
        ]
  if (row.offer.scope.kind === OFFER_SCOPE.GROUP && hasTieredTokenPricing(row))
    return []
  return rates.map(([meter, rate]) => ({
    domain: JSON.stringify([meter, rate.currency, rate.unit, rate.per]),
    meter,
    amount: rate.amount,
  }))
}

const PERCENT_DECIMALS = 10

/** Prefix only increases with a plus sign. */
function percent(value: number) {
  // A shared multiplier can land on opposite sides of a half percent across meters.
  const magnitude = Number(Math.abs(value).toFixed(PERCENT_DECIMALS))
  if (value !== 0 && magnitude < 0.5) return value > 0 ? "+<1%" : "-<1%"
  return (value > 0 ? "+" : value < 0 ? "-" : "") + Math.round(magnitude) + "%"
}

/** Compare the unrounded amounts behind the displayed prices, meter by meter. */
export function compareRoutes(
  rows: RouteSwitchRow[],
  activeId: string | undefined,
  t: TFunction<"modelList">,
  labels: ReturnType<typeof pricingRateItemLabels>,
) {
  const routes = rows.map((route) => ({
    ...route,
    points: comparisonPoints(route.row),
  }))
  const active = routes.find((route) => route.scope.id === activeId)
  const baseline = new Map(
    active?.points.map((point) => [point.domain, point.amount]),
  )
  // Browse mode ranks the primary displayed meter. Do not infer an aggregate cost.
  const primary = active?.points[0]
  const minimum =
    primary &&
    findPriceMinima(
      routes.flatMap(({ points, scope }) =>
        points[0] ? [{ ...points[0], id: scope.id }] : [],
      ),
      (point) => point.domain,
      (a, b) => a.amount - b.amount,
    ).get(primary.domain)
  const lowest =
    minimum && minimum.count > 1 && minimum.winners.length === 1
      ? minimum.winners[0].id
      : undefined

  return routes.map(({ scope, row, points }) => {
    const selected = scope.id === activeId
    const differences = points.flatMap(({ amount, domain, meter }) => {
      const base = baseline.get(domain)
      if (base === undefined || base <= 0) return []
      const value = ((amount - base) / base) * 100
      return Number.isFinite(value) ? [{ value, meter }] : []
    })
    const values = differences.map(({ value }) => value)
    const min = Math.min(...values)
    const max = Math.max(...values)
    const title = differences
      .flatMap(({ value, meter }) =>
        meter ? [`${labels[meter]}: ${percent(value)}`] : [],
      )
      .join(" · ")
    const status = points.length
      ? undefined
      : row.hasConditions && !row.price?.quote
        ? t("scenario.conditional")
        : t("groupQuotes.noQuote")
    let text
    if (selected) text = t("groupQuotes.currentRouteBadge")
    else if (status) text = status
    else if (!values.length) {
      text =
        baseline.size &&
        !points.some(({ domain }) => baseline.has(domain)) &&
        !(
          row.price?.quote &&
          row.price.quote.unit === active?.row.price?.quote?.unit
        )
          ? t("groupQuotes.differentUnit")
          : NO_PRICE_DELTA
    } else {
      const from = percent(min)
      const to = percent(max)
      text =
        from !== to
          ? from + "~" + to
          : min === 0
            ? t("groupQuotes.samePrice")
            : from
    }
    const tone =
      !values.length || (min === 0 && max === 0)
        ? undefined
        : min >= 0
          ? ROUTE_PRICE_TONES.UP
          : max <= 0
            ? ROUTE_PRICE_TONES.DOWN
            : undefined
    return {
      scope,
      row,
      selected,
      status,
      lowest: lowest === scope.id,
      text,
      tone,
      title: selected ? undefined : title,
    }
  })
}

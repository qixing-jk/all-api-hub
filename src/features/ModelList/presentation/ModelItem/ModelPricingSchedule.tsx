import { isEqual } from "lodash-es"
import { useTranslation } from "react-i18next"

import { Badge } from "~/components/ui"
import { ModelPricingTierComparison } from "~/features/ModelList/presentation/ModelItem/ModelPricingTierComparison"
import {
  formatProjectedPrice,
  projectPrice,
  type PriceDisplay,
} from "~/features/ModelList/presentation/priceDisplay"
import {
  compactPricingRateUnitLabels,
  formatRateLabel,
  formatWeekdayList,
  getPriceRateTextClass,
  pricingRangeLabel,
  pricingRateItemLabels,
  pricingRateUnitLabels,
  pricingScenarioOptions,
} from "~/features/ModelList/pricing/pricingScenarioOptions"
import { PricingSourceNotes } from "~/features/ModelList/pricing/PricingSourceNotes"
import { cn } from "~/lib/utils"
import {
  PRICE_RATE_UNITS,
  PRICING_CONDITION_KINDS,
  PRICING_METERS,
  PRICING_SOURCE_KINDS,
} from "~/services/modelPricing/pricingConstants"
import type {
  PriceMeter,
  PriceRate,
  PricingPlan,
} from "~/services/modelPricing/pricingPlan"
import type { PublishedPricing } from "~/services/modelPricing/publishedPricing"
import { formatPrice } from "~/services/models/utils/modelPricing"

import { clockText } from "../priceClock"
import {
  MAX_COMPARISON_METERS,
  priceZone,
  type PriceSlot,
} from "../priceSchedule"
import { ModelPricingSource } from "./ModelDetailBand"
import { rateSuffix } from "./modelQuoteFormatting"
import { modelQuoteRow, ModelRate, ModelRateGrid } from "./ModelQuoteLayout"

/** A single meter priced on two selection axes (image mode × pixels or quality × reference). */
function pivotSelectionRates(
  schedule: PricingPlan["rules"],
  meter: PriceMeter,
  formatCondition: (
    condition: PricingPlan["rules"][number]["conditions"][number],
  ) => string,
) {
  const variants = new Set<string>()
  const rows = new Map<string, Map<string, PriceRate>>()
  for (const { conditions, rates } of schedule) {
    const [row, column] = conditions
    const rate = rates[meter]
    if (
      conditions.length !== 2 ||
      row?.kind !== PRICING_CONDITION_KINDS.SELECTION ||
      column?.kind !== PRICING_CONDITION_KINDS.SELECTION ||
      !rate
    )
      return
    const label = formatCondition(row)
    const variant = formatCondition(column)
    const cells = rows.get(label) ?? new Map<string, PriceRate>()
    if (cells.has(variant)) return
    variants.add(variant)
    cells.set(variant, rate)
    rows.set(label, cells)
  }
  return {
    variants: [...variants],
    rows: Array.from(rows, ([label, cells]) => ({
      id: label,
      label,
      conditions: label,
      rates: {},
      cells,
    })),
  }
}

type Rule = PricingPlan["rules"][number]
type TimeWindow = Extract<Rule["conditions"][number], { kind: "time-window" }>

/** Group equal time-of-day alternatives for display only, never for evaluation. */
function groupRouteWindows(schedule: PricingPlan["rules"]) {
  const groups: { rule: Rule; windows: TimeWindow[] }[] = []
  for (const rule of schedule) {
    const [condition] = rule.conditions
    if (
      rule.conditions.length !== 1 ||
      condition?.kind !== PRICING_CONDITION_KINDS.TIME_WINDOW
    ) {
      groups.push({ rule, windows: [] })
      continue
    }
    const previous = groups.find(
      ({ rule: other, windows: [first] }) =>
        first?.timeZone === condition.timeZone &&
        isEqual(first.days, condition.days) &&
        isEqual(other.rates, rule.rates),
    )
    if (previous) previous.windows.push(condition)
    else groups.push({ rule, windows: [condition] })
  }
  return groups
}

/** Shared display of rate predicates, units and source facts; no scenario evaluation. */
export function ModelPricingSchedule({
  schedule,
  source,
  groupRateBasis,
  matchedRuleIds = [],
  sourceLabel,
  effectiveGroup,
  explainQuote = false,
  compact = false,
  comparisonUnit,
  timeSlots,
  routeMatrix = false,
  isAvailableForUser = true,
  priceDisplay = {},
  exchangeRate,
}: {
  schedule: PricingPlan["rules"]
  source: PricingPlan["source"]
  groupRateBasis?: PublishedPricing["groupRateBasis"]
  matchedRuleIds?: string[]
  sourceLabel?: string
  effectiveGroup?: string
  explainQuote?: boolean
  compact?: boolean
  comparisonUnit?: PriceRate["unit"]
  timeSlots?: PriceSlot[]
  routeMatrix?: boolean
  isAvailableForUser?: boolean
  priceDisplay?: PriceDisplay
  exchangeRate?: number
}) {
  const { t, i18n } = useTranslation("modelList")
  const options = pricingScenarioOptions(t)
  const itemLabels = pricingRateItemLabels(t)
  const unitLabels = pricingRateUnitLabels(t)
  const compactUnitLabels = compactPricingRateUnitLabels(t)
  const pricingDescription = i18n.language.startsWith("zh")
    ? (source.pricingDescription?.zh ?? source.pricingDescription?.en)
    : (source.pricingDescription?.en ?? source.pricingDescription?.zh)
  /** Formats each published predicate separately from the schedule's markup. */
  const formatCondition = (
    condition: Rule["conditions"][number],
    windows: TimeWindow[] = [],
  ): string => {
    if (condition.kind === PRICING_CONDITION_KINDS.CALENDAR)
      return `${condition.timeZone} ${options.calendarLabels[condition.part]} ${condition.operator} ${condition.value}`
    if (condition.kind === PRICING_CONDITION_KINDS.SELECTION) {
      const value =
        options[condition.axis].find(
          (option) => option.value === condition.value,
        )?.label ?? condition.value
      return `${options.labels[condition.axis]}: ${value}`
    }
    if (condition.kind === PRICING_CONDITION_KINDS.MEASUREMENT)
      return `${options.labels[condition.axis]}: ${condition.eq === undefined ? `${condition.gt === undefined ? "≥ 0" : `> ${condition.gt}`}${condition.lte === undefined ? "" : `, ≤ ${condition.lte}`}` : `= ${condition.eq}`}`
    if (condition.kind === PRICING_CONDITION_KINDS.RANGE)
      return t("contextTokenRange", {
        min: condition.min ?? 0,
        max:
          condition.maxExclusive === undefined
            ? "∞"
            : condition.maxExclusive - 1,
      })
    if (condition.kind === PRICING_CONDITION_KINDS.DATE_WINDOW)
      return `${condition.start}–${condition.end ?? "∞"}`
    const timeZone =
      condition.kind === PRICING_CONDITION_KINDS.TIME_WINDOW
        ? condition.timeZone
        : "UTC"
    const days = condition.days
      ? formatWeekdayList(condition.days, i18n.language)
      : ""
    const intervals = windows.length ? windows : [condition]
    const times = intervals
      .map(
        ({ startMinute, endMinute }) =>
          `${clockText(startMinute, 1)}–${clockText(endMinute, 1)}`,
      )
      .join(", ")
    return `${timeZone} ${times} ${days}`
  }

  const meters = Array.from(
    new Set(schedule.flatMap(({ rates }) => Object.keys(rates))),
  ) as PriceMeter[]

  if (comparisonUnit) {
    const order: PriceMeter[] = [
      PRICING_METERS.INPUT,
      PRICING_METERS.OUTPUT,
      PRICING_METERS.CACHE_READ,
      PRICING_METERS.CACHE_WRITE,
    ]
    const rank = (meter: PriceMeter) =>
      order.includes(meter) ? order.indexOf(meter) : order.length
    meters.sort((a, b) => rank(a) - rank(b))
  }
  const showTierComparison =
    compact &&
    schedule.length > 1 &&
    meters.length > 1 &&
    meters.length <= MAX_COMPARISON_METERS &&
    schedule.every(({ rates }) =>
      Object.values(rates).every(({ unit }) => unit === PRICE_RATE_UNITS.TOKEN),
    )
  const pivot =
    routeMatrix && meters.length === 1
      ? pivotSelectionRates(schedule, meters[0]!, formatCondition)
      : undefined
  const numberFormat = new Intl.NumberFormat(i18n.language)
  const groups = routeMatrix
    ? groupRouteWindows(schedule)
    : schedule.map((rule) => ({ rule, windows: [] }))
  const rows = groups.map(({ rule, windows }) => {
    const matched = matchedRuleIds.includes(rule.id)
    const intervals = timeSlots
      ?.filter((slot) => slot.rules.includes(rule))
      .map((slot) => clockText(slot.start) + "–" + clockText(slot.end))
    const conditions = rule.conditions
      .filter((c) => !timeSlots || !priceZone(c))
      .map((condition) => {
        const value = formatCondition(condition, windows)
        if (condition.kind !== PRICING_CONDITION_KINDS.RANGE)
          return { value, display: value }

        const min = numberFormat.format(condition.min ?? 0)
        const display =
          condition.maxExclusive === undefined
            ? `≥ ${min}`
            : `${min}–${numberFormat.format(condition.maxExclusive - 1)}`
        return {
          value,
          display: compact ? display : value,
          basis: pricingRangeLabel(t, condition),
        }
      })
    if (intervals?.length && !conditions.length) {
      const value = intervals.join(", ")
      conditions.push({ value, display: value })
    }
    const label = conditions.length
      ? conditions
          .map(({ basis, value }) => (basis ? `${basis} · ${value}` : value))
          .join(" · ")
      : t("scenario.baseRates")
    return {
      id: rule.id,
      label,
      matched,
      rates: rule.rates,
      conditions: (
        <div className="min-w-0 space-y-density-1 wrap-anywhere">
          {conditions.length === 0 && <p className="font-medium">{label}</p>}
          {conditions.map(({ value, display, basis }) => (
            <p key={basis ? `${basis}: ${value}` : value}>
              <span className="font-medium tabular-nums">{display}</span>
              {basis && (
                <span className="block text-muted-foreground">{basis}</span>
              )}
            </p>
          ))}
          {matched && <Badge size="sm">{t("scenario.matched")}</Badge>}
        </div>
      ),
    }
  })

  return (
    <>
      {groupRateBasis &&
        (schedule.length === 0 ||
          schedule.some((rule) => rule.conditions.length > 0)) && (
          <p className="text-xs text-muted-foreground">
            {t(
              groupRateBasis.included
                ? "groupQuotes.groupRates"
                : "groupQuotes.sourceRates",
              {
                multiplier: groupRateBasis.multiplier,
              },
            )}
          </p>
        )}
      {comparisonUnit || showTierComparison || routeMatrix ? (
        <ModelPricingTierComparison
          meters={meters}
          variants={pivot?.variants}
          rows={pivot?.rows ?? rows}
          routeUnit={
            comparisonUnit ??
            (routeMatrix
              ? Object.values(schedule[0]?.rates ?? {})[0]?.unit
              : undefined)
          }
          isAvailableForUser={isAvailableForUser}
          priceDisplay={priceDisplay}
          exchangeRate={exchangeRate}
          baseRates={
            comparisonUnit
              ? undefined
              : schedule.find(({ conditions }) => conditions.length === 0)
                  ?.rates
          }
        />
      ) : (
        rows.length > 0 && (
          <div className="@container">
            {rows.map(({ id, label, matched, rates, conditions }) => (
              <div
                key={id}
                role="group"
                aria-label={label}
                className={cn(modelQuoteRow, matched && "bg-surface-subtle")}
              >
                {conditions}
                <ModelRateGrid>
                  {Object.entries(rates).map(([meter, rate], _, entries) => {
                    const projection = projectPrice(
                      rate,
                      priceDisplay,
                      exchangeRate,
                    )
                    const { value, secondary } = formatProjectedPrice(
                      t,
                      projection,
                      formatPrice,
                    )
                    const suffix =
                      compact || entries.length > 1
                        ? rateSuffix(
                            rate,
                            compact ? compactUnitLabels : unitLabels,
                          )
                        : " / " + unitLabels[rate.unit]
                    const mainRate = (
                      <>
                        {!compact && `${projection.main.currency}: `}
                        {value}
                        <span className="text-muted-foreground">{suffix}</span>
                      </>
                    )
                    return (
                      <ModelRate
                        key={meter}
                        label={formatRateLabel(
                          itemLabels[meter as PriceMeter],
                          rate,
                          i18n.language,
                        )}
                        tone={
                          isAvailableForUser
                            ? getPriceRateTextClass(meter as PriceMeter)
                            : "text-muted-foreground"
                        }
                        note={
                          !!rate.freeQuantity &&
                          t("scenario.freeQuantity", {
                            value: rate.freeQuantity,
                          })
                        }
                      >
                        {secondary ? (
                          <span className="block">{mainRate}</span>
                        ) : (
                          mainRate
                        )}
                        {secondary && (
                          <span className="block text-xs font-normal text-muted-foreground">
                            {secondary}
                            <span>{suffix}</span>
                          </span>
                        )}
                      </ModelRate>
                    )
                  })}
                </ModelRateGrid>
              </div>
            ))}
          </div>
        )
      )}
      <PricingSourceNotes notes={source.notes} />
      {pricingDescription && (
        <p className="whitespace-pre-line text-muted-foreground">
          {t("scenario.sitePricingDescription")}: {pricingDescription}
        </p>
      )}
      {source.hasUnpricedCharges && (
        <p className="text-muted-foreground">
          {t("scenario.additionalChargesExcluded")}
        </p>
      )}
      {explainQuote && source.kind === PRICING_SOURCE_KINDS.CATALOG && (
        <p className="text-muted-foreground">
          {t("scenario.catalogExplanation")}
        </p>
      )}
      {source.conversion && (
        <p className="text-muted-foreground">
          {t("scenario.siteConversion", {
            rate: source.conversion.cnyPerUsd,
          })}
        </p>
      )}
      <ModelPricingSource
        url={source.url}
        collected={source.capturedAt}
        label={
          sourceLabel &&
          (effectiveGroup ? `${sourceLabel} · ${effectiveGroup}` : sourceLabel)
        }
      />
    </>
  )
}

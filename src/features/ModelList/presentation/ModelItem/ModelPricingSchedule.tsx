import { useTranslation } from "react-i18next"

import { Badge } from "~/components/ui"
import { ModelPricingTierComparison } from "~/features/ModelList/presentation/ModelItem/ModelPricingTierComparison"
import {
  compactPricingRateUnitLabels,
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
  PRICING_SOURCE_KINDS,
} from "~/services/modelPricing/pricingConstants"
import type {
  PriceMeter,
  PricingPlan,
} from "~/services/modelPricing/pricingPlan"
import { formatPrice } from "~/services/models/utils/modelPricing"

/** Shared display of rate predicates, units and source facts; no scenario evaluation. */
export function ModelPricingSchedule({
  schedule,
  source,
  matchedRuleIds = [],
  sourceLabel,
  effectiveGroup,
  explainQuote = false,
  compact = false,
  isAvailableForUser = true,
}: {
  schedule: PricingPlan["rules"]
  source: PricingPlan["source"]
  matchedRuleIds?: string[]
  sourceLabel?: string
  effectiveGroup?: string
  explainQuote?: boolean
  compact?: boolean
  isAvailableForUser?: boolean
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
    condition: PricingPlan["rules"][number]["conditions"][number],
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
    const clock = (minute: number) =>
      `${Math.floor(minute / 60)}:${String(minute % 60).padStart(2, "0")}`
    const days =
      condition.days
        ?.map((day) =>
          new Intl.DateTimeFormat(i18n.language, {
            weekday: "short",
            timeZone: "UTC",
          }).format(new Date(Date.UTC(2026, 8, 6 + day))),
        )
        .join(", ") ?? ""
    return `${timeZone} ${clock(condition.startMinute)}–${clock(condition.endMinute)} ${days}`
  }

  const meters = Array.from(
    new Set(schedule.flatMap(({ rates }) => Object.keys(rates))),
  ) as PriceMeter[]
  const showTierComparison =
    compact &&
    schedule.length > 1 &&
    meters.length > 1 &&
    meters.length <= 6 &&
    schedule.every(({ rates }) =>
      Object.values(rates).every(({ unit }) => unit === PRICE_RATE_UNITS.TOKEN),
    )
  const numberFormat = new Intl.NumberFormat(i18n.language)
  const rows = schedule.map((rule) => {
    const matched = matchedRuleIds.includes(rule.id)
    const conditions = rule.conditions.map((condition) => {
      const value = formatCondition(condition)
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
      {showTierComparison ? (
        <ModelPricingTierComparison
          meters={meters}
          rows={rows}
          isAvailableForUser={isAvailableForUser}
          baseRates={
            schedule.find(({ conditions }) => conditions.length === 0)?.rates
          }
        />
      ) : (
        rows.length > 0 && (
          <div className="@container divide-y divide-border border-y border-border">
            {rows.map(({ id, label, matched, rates, conditions }) => (
              <div
                key={id}
                role="group"
                aria-label={label}
                className={cn(
                  "grid min-w-0 gap-x-4 gap-y-density-2 py-density-2 [@container(min-width:34rem)]:grid-cols-[11rem_minmax(0,1fr)]",
                  matched && "bg-surface-subtle",
                )}
              >
                {conditions}
                <dl className="grid min-w-0 grid-cols-[repeat(auto-fill,minmax(min(100%,6.5rem),1fr))] gap-x-3 gap-y-density-2">
                  {Object.entries(rates).map(([meter, rate]) => (
                    <div key={meter}>
                      <dt className="text-muted-foreground">
                        {itemLabels[meter as PriceMeter]}
                      </dt>
                      <dd
                        className={cn(
                          "tabular-nums",
                          compact &&
                            (isAvailableForUser
                              ? getPriceRateTextClass(meter as PriceMeter)
                              : "text-muted-foreground"),
                        )}
                      >
                        {!compact && `${rate.currency}: `}
                        {formatPrice(rate.amount, rate.currency)}
                        <span className="text-muted-foreground">
                          {compact && rate.unit === PRICE_RATE_UNITS.TOKEN
                            ? "/M"
                            : ` / ${compact ? compactUnitLabels[rate.unit] : unitLabels[rate.unit]}`}
                        </span>
                      </dd>
                      {!!rate.freeQuantity && (
                        <dd className="text-muted-foreground">
                          {t("scenario.freeQuantity", {
                            value: rate.freeQuantity,
                          })}
                        </dd>
                      )}
                    </div>
                  ))}
                </dl>
              </div>
            ))}
          </div>
        )
      )}
      {sourceLabel && (
        <p className="text-muted-foreground">
          {sourceLabel}
          {effectiveGroup ? ` · ${effectiveGroup}` : ""}
        </p>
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
      {source.capturedAt && (
        <p className="text-muted-foreground">
          {t("scenario.collected", { time: source.capturedAt })}
        </p>
      )}
      {source.url && (
        <a
          href={source.url}
          target="_blank"
          rel="noopener noreferrer"
          className="underline"
        >
          {t("scenario.source")}
        </a>
      )}
    </>
  )
}

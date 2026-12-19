import { Layers } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Badge, Button } from "~/components/ui"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "~/components/ui/collapsible"
import { CURRENCIES } from "~/constants/money"
import { PriceRateView } from "~/features/ModelList/presentation/ModelItem/ModelItemPicingView"
import { ModelPriceEvidenceBadge } from "~/features/ModelList/presentation/ModelItem/ModelPriceEvidenceBadge"
import { ModelPricingSchedule } from "~/features/ModelList/presentation/ModelItem/ModelPricingSchedule"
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
  pricingRateItemLabels,
  pricingScenarioOptions,
} from "~/features/ModelList/pricing/pricingScenarioOptions"
import { singleAxisTiers } from "~/features/ModelList/pricing/singleAxisTiers"
import type { ModelPricePrecisionKind } from "~/services/modelList/pricingModel"
import { matchesPricingCondition } from "~/services/modelPricing/pricingConditions"
import {
  PRICE_RATE_UNITS,
  PRICING_CONDITION_KINDS,
  PRICING_ISSUE_REASONS,
  PRICING_METERS,
  PRICING_PURPOSES,
  PRICING_SOURCE_NOTE_KINDS,
} from "~/services/modelPricing/pricingConstants"
import type {
  PriceMeter,
  PriceRate,
  PricingPlan,
  PricingScenario,
} from "~/services/modelPricing/pricingPlan"
import {
  normalizePublishedSchedule,
  type PublishedPricing,
} from "~/services/modelPricing/publishedPricing"
import { formatPriceCompact } from "~/services/models/utils/modelPricing"

import { ModelDetailBand } from "./ModelDetailBand"
import { rateSuffix } from "./modelQuoteFormatting"

type PublishedRateEntry = { key: string; meter: PriceMeter; rate: PriceRate }

/** Resolves the published rate set that applies at the current time. */
function getPeakSchedulePreview(
  schedule: PricingPlan["rules"],
  now: Date,
  language: string,
) {
  const base = schedule.find(
    (rule) => rule.conditions.length === 0 && rule.id === "base",
  )
  const peakRules = schedule.filter(
    (rule) =>
      rule.id.startsWith("peak-") &&
      rule.conditions.length > 0 &&
      rule.conditions.every(
        (condition) => condition.kind === PRICING_CONDITION_KINDS.TIME_WINDOW,
      ),
  )
  if (!base || peakRules.length === 0) return undefined

  const scenario: PricingScenario = {
    purpose: PRICING_PURPOSES.TOKEN_INDEX,
    usage: {},
    at: now.toISOString(),
  }
  const activePeakRules = peakRules.filter((rule) =>
    rule.conditions.every(
      (condition) => matchesPricingCondition(condition, scenario) === true,
    ),
  )
  const isPeak = activePeakRules.length > 0
  const activeRule = isPeak ? activePeakRules[0]! : base
  const alternateRule = isPeak ? base : peakRules[0]!
  const timeWindows = peakRules.flatMap((rule) => rule.conditions)
  const scheduleText = Array.from(
    new Set(
      timeWindows.flatMap((condition) => {
        if (condition.kind !== PRICING_CONDITION_KINDS.TIME_WINDOW) return []
        const days = condition.days
          ? formatWeekdayList(condition.days, language)
          : undefined
        const clock = (minute: number) =>
          `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`
        return [
          `${days ? `${days} ` : ""}${clock(condition.startMinute)}–${clock(condition.endMinute)}`,
        ]
      }),
    ),
  ).join(", ")
  const timeZone =
    timeWindows[0]?.kind === PRICING_CONDITION_KINDS.TIME_WINDOW
      ? timeWindows[0].timeZone
      : undefined
  let zoneLabel = timeZone
  if (timeZone) {
    try {
      zoneLabel =
        new Intl.DateTimeFormat("en", {
          timeZone,
          timeZoneName: "shortOffset",
        })
          .formatToParts(now)
          .find((part) => part.type === "timeZoneName")?.value ?? timeZone
    } catch {
      zoneLabel = timeZone
    }
  }

  return {
    isPeak,
    activeRates: activeRule.rates,
    alternateRates: alternateRule.rates,
    activeRuleIds: isPeak ? activePeakRules.map(({ id }) => id) : [base.id],
    scheduleText: [scheduleText, zoneLabel].filter(Boolean).join(" · "),
  }
}

/** Compare only rates for the same charge in the same currency and unit. */
function selectConditionalPreview(
  rates: PublishedRateEntry[],
  canCompare: boolean,
) {
  const first = rates[0]
  if (!first) return undefined

  const isStartingRate =
    canCompare &&
    rates.length > 1 &&
    rates.every(
      ({ meter, rate }) =>
        meter === first.meter &&
        rate.currency === first.rate.currency &&
        rate.unit === first.rate.unit,
    )
  const entry = isStartingRate
    ? rates.reduce(
        (lowest, next) =>
          next.rate.amount < lowest.rate.amount ? next : lowest,
        first,
      )
    : first
  return { entry, isStartingRate }
}

/** Browses published rates without requiring a usage scenario. */
export function ModelPublishedPricing({
  pricing,
  schedule = normalizePublishedSchedule(pricing.schedule),
  details = false,
  isAvailableForUser = true,
  pricePrecision,
  sourceLabel,
  effectiveGroup,
  metadata,
  exchangeRate,
  priceDisplay = {},
  isRouteOffer = false,
  tiersDisplayedInDrawer = false,
  routingInSummary = false,
  compactRequestPrice = false,
}: {
  pricing: PublishedPricing
  schedule?: PublishedPricing["schedule"]
  details?: boolean
  isAvailableForUser?: boolean
  pricePrecision?: ModelPricePrecisionKind
  sourceLabel?: string
  effectiveGroup?: string
  metadata?: React.ReactNode
  exchangeRate?: number
  priceDisplay?: PriceDisplay
  isRouteOffer?: boolean
  tiersDisplayedInDrawer?: boolean
  routingInSummary?: boolean
  compactRequestPrice?: boolean
}) {
  const { t, i18n } = useTranslation("modelList")
  const options = pricingScenarioOptions(t)
  const [tiersOpen, setTiersOpen] = useState(false)
  const labels = pricingRateItemLabels(t)
  const unitLabels = compactPricingRateUnitLabels(t)
  const formatRate = (rate: PriceRate) =>
    formatProjectedPrice(
      t,
      projectPrice(rate, priceDisplay, exchangeRate),
      (amount, currency) => {
        const price = formatPriceCompact(amount, currency)
        return compactRequestPrice &&
          rate.unit === PRICE_RATE_UNITS.REQUEST &&
          currency === CURRENCIES.CNY
          ? price.replace(/(\.\d*?[1-9])0+$|\.0+$/, "$1")
          : price
      },
    )
  const conditional = schedule.some((rule) => rule.conditions.length > 0)
  const peakSchedulePreview = !details
    ? getPeakSchedulePreview(schedule, new Date(), i18n.language)
    : undefined
  const expandedPeakSchedulePreview = details
    ? getPeakSchedulePreview(schedule, new Date(), i18n.language)
    : undefined
  const summarySchedule = conditional
    ? schedule.filter((rule) => rule.conditions.length === 0)
    : schedule
  const listRates = (rules: typeof schedule): PublishedRateEntry[] =>
    rules.flatMap(({ id, rates }) => {
      const hasTokenRate = Object.values(rates).some(
        (rate) => rate.unit === PRICE_RATE_UNITS.TOKEN,
      )
      return Object.entries(rates)
        .filter(
          ([meter, rate]) =>
            !(
              hasTokenRate &&
              meter === PRICING_METERS.REQUEST &&
              rate.amount === 0
            ),
        )
        .map(([meter, rate]) => ({
          key: `${id}:${meter}`,
          meter: meter as PriceMeter,
          rate,
        }))
    })
  const formatRateWithUnit = (rate: PriceRate) =>
    `${formatRate(rate).value}${rateSuffix(rate, unitLabels)}`
  const previewConditions =
    !details && conditional && summarySchedule.length === 0
  const conditionalPreview = previewConditions
    ? selectConditionalPreview(
        listRates(schedule),
        !pricing.source.rulesUnavailable && !pricing.issues?.length,
      )
    : undefined
  const tiers = previewConditions
    ? singleAxisTiers(schedule).map(({ id, condition, rate }) => {
        const option = options[condition.axis].find(
          ({ value }) => value === condition.value,
        )
        return {
          id,
          label: option?.label ?? condition.value,
          value: formatRateWithUnit(rate),
        }
      })
    : []
  // The starting rate already names its lowest tier; drop that tier's badge so
  // the same amount is not repeated in the summary and the badge list.
  const startingTier =
    isRouteOffer && conditionalPreview?.isStartingRate
      ? tiers.find(({ id }) =>
          conditionalPreview.entry.key.startsWith(`${id}:`),
        )
      : undefined
  const tierBadges = startingTier
    ? tiers.filter(({ id }) => id !== startingTier.id)
    : tiers
  const summaryRates = peakSchedulePreview
    ? listRates([
        {
          id: peakSchedulePreview.isPeak ? "peak-current" : "base-current",
          conditions: [],
          rates: peakSchedulePreview.activeRates,
        },
      ])
    : conditionalPreview
      ? [conditionalPreview.entry]
      : listRates(summarySchedule)
  // Keep published tiers in the selected display currency, including conditional schedules.
  const otherCurrency =
    priceDisplay.target &&
    summaryRates.find(({ rate }) => rate.currency !== priceDisplay.target)?.rate
      .currency
  const hasExplanation =
    !!pricing.source.pricingDescription || !!pricing.source.notes?.length
  // Channel-minimum scope is carried by the compact badge's tooltip. Keep its
  // full explanation in details, rather than repeating it on every model row.
  const compactSource = {
    ...pricing.source,
    notes: pricing.source.notes?.filter(
      (note) => note.kind !== PRICING_SOURCE_NOTE_KINDS.CHANNEL_MINIMUM,
    ),
  }
  const hasCompactExplanation =
    !!compactSource.pricingDescription || !!compactSource.notes?.length
  const isReferenceRate =
    !!pricing.source.rulesUnavailable &&
    !conditional &&
    schedule.length === 1 &&
    Object.keys(schedule[0]!.rates).length === 1
  const priceEvidence = (
    <ModelPriceEvidenceBadge kind={pricePrecision} source={pricing.source} />
  )
  // Flat routing explanations and their source link are already visible
  // above the disclosure. Keep any other notes with the detailed rates.
  const omitRouting =
    routingInSummary &&
    !conditional &&
    pricing.source.notes?.some(
      (note) => note.kind === PRICING_SOURCE_NOTE_KINDS.ROUTING_CONTEXT,
    )
  const priceSchedule = (
    <ModelPricingSchedule
      compact={!details}
      isAvailableForUser={isAvailableForUser}
      schedule={schedule}
      groupRateBasis={details ? pricing.groupRateBasis : undefined}
      matchedRuleIds={expandedPeakSchedulePreview?.activeRuleIds}
      source={
        omitRouting
          ? {
              ...pricing.source,
              notes: pricing.source.notes?.filter(
                (note) =>
                  note.kind !== PRICING_SOURCE_NOTE_KINDS.ROUTING_CONTEXT,
              ),
              url: undefined,
              capturedAt: undefined,
            }
          : pricing.source
      }
      sourceLabel={sourceLabel}
      effectiveGroup={effectiveGroup}
      priceDisplay={priceDisplay}
      exchangeRate={exchangeRate}
    />
  )
  const tierActionLabel = tiersOpen
    ? t("scenario.hidePriceTiers")
    : t("scenario.viewPriceTiers", { count: schedule.length })
  return (
    <div className="space-y-density-2 text-xs">
      {details ? (
        <ModelDetailBand
          title={t("scenario.publishedPrices")}
          actions={
            <>
              {metadata}
              {priceEvidence}
            </>
          }
        >
          {priceSchedule}
        </ModelDetailBand>
      ) : (
        <Collapsible open={tiersOpen} onOpenChange={setTiersOpen}>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-density-1">
            {summaryRates.length > 0 && (
              <PriceRateView
                isAvailableForUser={isAvailableForUser}
                items={summaryRates.map(({ key, meter, rate }) => {
                  return {
                    key,
                    label: isReferenceRate
                      ? t("scenario.referenceRate")
                      : conditionalPreview
                        ? `${startingTier?.label ?? labels[meter]} · ${conditionalPreview.isStartingRate ? t("scenario.startingRate") : t("scenario.referenceRate")}`
                        : formatRateLabel(labels[meter], rate, i18n.language),
                    ...formatRate(rate),
                    suffix: rateSuffix(rate, unitLabels),
                    className: isReferenceRate
                      ? "text-foreground font-medium"
                      : getPriceRateTextClass(meter),
                  }
                })}
              />
            )}
            {peakSchedulePreview && (
              <Badge variant="outline" size="sm">
                {t(
                  peakSchedulePreview.isPeak
                    ? "scenario.currentPeak"
                    : "scenario.currentOffPeak",
                )}
              </Badge>
            )}
            {tierBadges.length > 0 && (
              <div className="flex w-full flex-wrap gap-x-1.5 gap-y-density-1">
                {tierBadges.map(({ id, label, value }) => (
                  <Badge key={id} variant="outline" size="sm">
                    {label} {value}
                  </Badge>
                ))}
              </div>
            )}
            {priceEvidence}
            {pricing.source.conversion &&
              !tiersOpen &&
              (conditional || !hasCompactExplanation) &&
              summaryRates.some(
                ({ rate }) =>
                  rate.currency !== pricing.source.conversion?.originalCurrency,
              ) && (
                <span className="text-muted-foreground">
                  {t("scenario.siteConversion", {
                    rate: pricing.source.conversion.cnyPerUsd,
                  })}
                </span>
              )}
            {metadata}
            {conditional && !tiersDisplayedInDrawer && (
              <CollapsibleTrigger asChild>
                <Button
                  type="button"
                  size="xs"
                  variant="link"
                  className="px-0"
                  title={
                    !tiersOpen && summarySchedule.length > 0
                      ? t("scenario.baseRates")
                      : undefined
                  }
                >
                  <Layers className="size-3.5" aria-hidden="true" />
                  {tierActionLabel}
                </Button>
              </CollapsibleTrigger>
            )}
            {otherCurrency && (
              <Badge variant="secondary" size="sm">
                {exchangeRate &&
                exchangeRate > 0 &&
                Number.isFinite(exchangeRate)
                  ? t("scenario.displayConversion", { rate: exchangeRate })
                  : t("scenario.publishedCurrency", {
                      currency: otherCurrency,
                    })}
              </Badge>
            )}
          </div>
          {peakSchedulePreview && (
            <p className="text-xs text-muted-foreground">
              {t(
                peakSchedulePreview.isPeak
                  ? "scenario.offPeakRates"
                  : "scenario.peakRates",
                {
                  rates: listRates([
                    {
                      id: "alternate",
                      conditions: [],
                      rates: peakSchedulePreview.alternateRates,
                    },
                  ])
                    .map(
                      ({ meter, rate }) =>
                        `${labels[meter]} ${formatRateWithUnit(rate)}`,
                    )
                    .join(" · "),
                  schedule: peakSchedulePreview.scheduleText,
                },
              )}
            </p>
          )}
          {conditional && !tiersDisplayedInDrawer && (
            <CollapsibleContent className="mt-density-2 space-y-density-2">
              {priceSchedule}
            </CollapsibleContent>
          )}
        </Collapsible>
      )}
      {!details && pricing.source.hasUnpricedCharges && (
        <p className="text-muted-foreground">
          {t("scenario.additionalChargesExcluded")}
        </p>
      )}
      {!details && !hasExplanation && pricing.source.rulesUnavailable && (
        <p className="text-muted-foreground">
          {t("scenario.websiteRulesUnavailable")}
        </p>
      )}
      {!details && !conditional && hasCompactExplanation && (
        <ModelPricingSchedule schedule={[]} source={compactSource} />
      )}
      {pricing.issues?.some(
        (issue) => issue.reason === PRICING_ISSUE_REASONS.SOURCE_CONFLICT,
      ) && (
        <p className="text-muted-foreground">{t("scenario.sourceConflict")}</p>
      )}
    </div>
  )
}

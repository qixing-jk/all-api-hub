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
  compactPricingRateUnitLabels,
  getPriceRateTextClass,
  pricingRateItemLabels,
} from "~/features/ModelList/pricing/pricingScenarioOptions"
import type { ModelPricePrecisionKind } from "~/services/modelList/pricingModel"
import {
  PRICE_RATE_UNITS,
  PRICING_ISSUE_REASONS,
  PRICING_METERS,
  PRICING_SOURCE_NOTE_KINDS,
} from "~/services/modelPricing/pricingConstants"
import type { PriceMeter, PriceRate } from "~/services/modelPricing/pricingPlan"
import {
  normalizePublishedSchedule,
  type PublishedPricing,
} from "~/services/modelPricing/publishedPricing"
import { formatPriceCompact } from "~/services/models/utils/modelPricing"

type PublishedRateEntry = { key: string; meter: PriceMeter; rate: PriceRate }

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
  details = false,
  isAvailableForUser = true,
  pricePrecision,
  sourceLabel,
  effectiveGroup,
  metadata,
  exchangeRate = 1,
  showRealPrice = false,
}: {
  pricing: PublishedPricing
  details?: boolean
  isAvailableForUser?: boolean
  pricePrecision?: ModelPricePrecisionKind
  sourceLabel?: string
  effectiveGroup?: string
  metadata?: React.ReactNode
  exchangeRate?: number
  showRealPrice?: boolean
}) {
  const { t } = useTranslation("modelList")
  const [tiersOpen, setTiersOpen] = useState(false)
  const schedule = normalizePublishedSchedule(pricing.schedule)
  const labels = pricingRateItemLabels(t)
  const unitLabels = compactPricingRateUnitLabels(t)
  const currency = showRealPrice ? CURRENCIES.CNY : CURRENCIES.USD
  const conditional = schedule.some((rule) => rule.conditions.length > 0)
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
  const conditionalPreview =
    !details && conditional && summarySchedule.length === 0
      ? selectConditionalPreview(
          listRates(schedule),
          !pricing.source.rulesUnavailable && !pricing.issues?.length,
        )
      : undefined
  const summaryRates = conditionalPreview
    ? [conditionalPreview.entry]
    : listRates(summarySchedule)
  // A tiered summary and its schedule use the same published currency.
  const canConvert =
    !conditional && Number.isFinite(exchangeRate) && exchangeRate > 0
  const otherCurrency = summaryRates.find(
    ({ rate }) => rate.currency !== currency,
  )?.rate.currency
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
  const priceSchedule = (
    <ModelPricingSchedule
      compact={!details}
      isAvailableForUser={isAvailableForUser}
      schedule={schedule}
      source={pricing.source}
      sourceLabel={sourceLabel}
      effectiveGroup={effectiveGroup}
    />
  )
  const tierActionLabel = tiersOpen
    ? t("scenario.hidePriceTiers")
    : t("scenario.viewPriceTiers", { count: schedule.length })
  return (
    <div className="mt-density-2 space-y-density-2 text-xs">
      {details ? (
        <>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-density-1-5">
            <h4 className="text-sm font-medium">
              {t("scenario.publishedPrices")}
            </h4>
            {metadata}
            {priceEvidence}
          </div>
          {priceSchedule}
        </>
      ) : (
        <Collapsible open={tiersOpen} onOpenChange={setTiersOpen}>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-density-1">
            {summaryRates.length > 0 && (
              <PriceRateView
                isAvailableForUser={isAvailableForUser}
                className={conditional ? "contents" : undefined}
                items={summaryRates.map(({ key, meter, rate }) => {
                  const displayCurrency = canConvert ? currency : rate.currency
                  const amount =
                    rate.currency === displayCurrency
                      ? rate.amount
                      : rate.currency === CURRENCIES.USD
                        ? rate.amount * exchangeRate
                        : rate.amount / exchangeRate
                  return {
                    key,
                    label: isReferenceRate
                      ? t("scenario.referenceRate")
                      : conditionalPreview
                        ? `${labels[meter]} · ${conditionalPreview.isStartingRate ? t("scenario.startingRate") : t("scenario.referenceRate")}`
                        : labels[meter],
                    value: formatPriceCompact(amount, displayCurrency),
                    suffix:
                      rate.unit === PRICE_RATE_UNITS.TOKEN
                        ? "/M"
                        : ` / ${unitLabels[rate.unit]}`,
                    className: isReferenceRate
                      ? "text-foreground font-medium"
                      : getPriceRateTextClass(meter),
                  }
                })}
              />
            )}
            {priceEvidence}
            {metadata}
            {conditional && (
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
                {canConvert
                  ? t("scenario.displayConversion", { rate: exchangeRate })
                  : t("scenario.publishedCurrency", {
                      currency: otherCurrency,
                    })}
              </Badge>
            )}
          </div>
          {conditional && (
            <CollapsibleContent className="mt-density-2 space-y-density-2">
              {priceSchedule}
            </CollapsibleContent>
          )}
        </Collapsible>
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

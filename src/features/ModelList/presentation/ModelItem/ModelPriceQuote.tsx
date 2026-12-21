import { useId, useMemo, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { Badge } from "~/components/ui"
import { ModelPriceCalculationDetails } from "~/features/ModelList/presentation/ModelItem/ModelPriceCalculationDetails"
import { ModelPriceEvidenceBadge } from "~/features/ModelList/presentation/ModelItem/ModelPriceEvidenceBadge"
import {
  formatProjectedPrice,
  projectPrice,
  type PriceDisplay,
} from "~/features/ModelList/presentation/priceDisplay"
import { MODEL_PRICE_COMPARISON_WEIGHT_KEYS } from "~/features/ModelList/pricing/priceComparison"
import { PricingConditionDetails } from "~/features/ModelList/pricing/PricingConditionDetails"
import { PRICING_SCENARIO_EXTRA_FIELDS } from "~/features/ModelList/pricing/pricingScenarioFields"
import {
  getPricingConditionTarget,
  getPricingConditionTargets,
  usePricingScenarioNavigation,
} from "~/features/ModelList/pricing/pricingScenarioNavigation"
import {
  compactPricingRateUnitLabels,
  formatRateLabel,
  pricingMeterLabels,
  pricingQuoteUnitLabel,
  pricingRangeLabel,
  pricingRateItemLabels,
  pricingScenarioOptions,
} from "~/features/ModelList/pricing/pricingScenarioOptions"
import {
  MODEL_PRICE_PRECISION_KINDS,
  type ModelPricePrecisionKind,
} from "~/services/modelList/pricingModel"
import {
  PRICE_RATE_UNITS,
  PRICING_CONDITION_KINDS,
  PRICING_ISSUE_CODES,
  PRICING_METERS,
  PRICING_RANGE_AXES,
  PRICING_SOURCE_KINDS,
  QUOTE_STATUSES,
  QUOTE_UNITS,
  TOKENS_PER_MILLION,
} from "~/services/modelPricing/pricingConstants"
import type {
  PriceMeter,
  PriceRate,
  QuoteResult,
} from "~/services/modelPricing/pricingPlan"
import {
  normalizePublishedSchedule,
  type PublishedPricing,
} from "~/services/modelPricing/publishedPricing"
import { formatPrice } from "~/services/models/utils/modelPricing"

import { formatScenarioQuote, missingPriceMeters } from "../scenarioQuote"

/** Displays a scenario quote and its calculation details. */
export function ModelPriceQuote({
  quote,
  priceDisplay,
  exchangeRate,
  calculationSchedule,
  groupRateBasis,
  summarySchedule,
  details = false,
  isLowestPrice = false,
  metadata,
  showSummary = true,
  showCalculationTrigger = true,
  sourceLabel,
  effectiveGroup,
  groupMultiplier,
  pricePrecision,
  isReferencePrice = false,
}: {
  quote: QuoteResult
  priceDisplay?: PriceDisplay
  exchangeRate?: number
  calculationSchedule?: QuoteResult["schedule"]
  groupRateBasis?: PublishedPricing["groupRateBasis"]
  summarySchedule?: QuoteResult["schedule"]
  details?: boolean
  isLowestPrice?: boolean
  metadata?: ReactNode
  showSummary?: boolean
  showCalculationTrigger?: boolean
  sourceLabel?: string
  effectiveGroup?: string
  groupMultiplier?: number
  pricePrecision?: ModelPricePrecisionKind
  isReferencePrice?: boolean
}) {
  const [showCalculation, setShowCalculation] = useState(false)
  const calculationId = useId()
  const { t, i18n } = useTranslation("modelList")
  const quoteExchangeRate = quote.calculation?.cnyPerUsd ?? exchangeRate
  const display = priceDisplay ?? { target: quote.currency }
  const formattedQuoteAmount = formatScenarioQuote(
    t,
    quote,
    display,
    exchangeRate,
  )
  const publishedRate = (rate: PriceRate) => {
    const { value, secondary } = formatProjectedPrice(
      t,
      projectPrice(rate, display, quoteExchangeRate),
      (amount, currency) => formatPrice(amount, currency, 6),
    )
    return (
      <>
        {value} / {compactUnitLabels[rate.unit]}
        {secondary && (
          <span className="block">
            {secondary} / {compactUnitLabels[rate.unit]}
          </span>
        )}
      </>
    )
  }
  const showsReferencePrice =
    isReferencePrice ||
    quote.issues.some(
      (issue) => issue.code === PRICING_ISSUE_CODES.UNSUPPORTED_RULE,
    )
  const navigation = usePricingScenarioNavigation()
  const conditionTarget = getPricingConditionTarget(quote)
  const conditionTargets = getPricingConditionTargets(quote)
  const conditionLabel =
    conditionTarget === PRICING_RANGE_AXES.INPUT_TOKENS
      ? t("scenario.input")
      : conditionTarget === PRICING_RANGE_AXES.OUTPUT_TOKENS
        ? t("scenario.output")
        : conditionTarget === PRICING_SCENARIO_EXTRA_FIELDS.TIME
          ? t("scenario.pricingTime")
          : conditionTarget === PRICING_METERS.CACHE_READ
            ? t("priceComparison.weights.cacheRead")
            : conditionTarget === PRICING_METERS.CACHE_WRITE
              ? t("priceComparison.weights.cacheWrite")
              : conditionTarget
                ? pricingScenarioOptions(t).labels[conditionTarget]
                : undefined
  const canConfigure = quote.issues.some((issue) =>
    [
      PRICING_ISSUE_CODES.USAGE_MISSING,
      PRICING_ISSUE_CODES.USAGE_INVALID,
      PRICING_ISSUE_CODES.CONDITION_MISSING,
      PRICING_ISSUE_CODES.CACHE_BASIS_UNKNOWN,
      PRICING_ISSUE_CODES.SERVICE_TIER_UNAVAILABLE,
      PRICING_ISSUE_CODES.MODEL_LIMIT_EXCEEDED,
      PRICING_ISSUE_CODES.PRICE_RANGE_UNAVAILABLE,
    ].some((code) => code === issue.code),
  )
  const meterLabels = useMemo(() => pricingMeterLabels(t), [t])
  const itemLabels = useMemo(() => pricingRateItemLabels(t), [t])
  const compactUnitLabels = useMemo(() => compactPricingRateUnitLabels(t), [t])
  const omittedMeters = missingPriceMeters(quote)
  const missingWeights =
    quote.unit === QUOTE_UNITS.MILLION_SELECTED_TOKENS
      ? MODEL_PRICE_COMPARISON_WEIGHT_KEYS.filter((key) =>
          omittedMeters.includes(key),
        )
      : []
  const publishedSchedule = normalizePublishedSchedule(
    quote.publishedSchedule ?? [],
  )
  const publishedBase = (summarySchedule ?? publishedSchedule).find(
    (rule) => rule.conditions.length === 0,
  )
  const hasPublishedPrices = publishedSchedule.length > 0
  const showsPublishedSchedule =
    hasPublishedPrices &&
    (quote.status !== QUOTE_STATUSES.COMPLETE || !quote.schedule.length)
  const displayedSchedule = showsPublishedSchedule
    ? publishedSchedule
    : quote.schedule
  const hasKnownSubtotal =
    quote.status === QUOTE_STATUSES.PARTIAL && quote.amount !== null
  const isPriceIndex =
    quote.unit === QUOTE_UNITS.VIDEO_SECOND ||
    quote.unit === QUOTE_UNITS.AUDIO_SECOND ||
    quote.unit === QUOTE_UNITS.PAGE ||
    quote.unit === QUOTE_UNITS.MEGAPIXEL ||
    quote.unit === QUOTE_UNITS.THOUSAND_CHARACTERS ||
    quote.unit === QUOTE_UNITS.SEARCH_UNIT ||
    quote.unit === QUOTE_UNITS.IMAGE ||
    quote.unit === QUOTE_UNITS.MILLION_SELECTED_TOKENS ||
    quote.unit === QUOTE_UNITS.MILLION_VIDEO_OUTPUT_TOKENS
  const quoteUnitLabel =
    pricingQuoteUnitLabel(t, quote.unit) || t("scenario.perMillionTokens")
  const hasContextTiers = displayedSchedule.some((rule) =>
    rule.conditions.some(
      (condition) => condition.kind === PRICING_CONDITION_KINDS.RANGE,
    ),
  )
  const summaryUnitLabel =
    quote.unit === QUOTE_UNITS.MILLION_SELECTED_TOKENS
      ? "M"
      : quote.unit === QUOTE_UNITS.IMAGE
        ? compactUnitLabels.image
        : quote.unit === QUOTE_UNITS.VIDEO_SECOND ||
            quote.unit === QUOTE_UNITS.AUDIO_SECOND
          ? compactUnitLabels.second
          : quoteUnitLabel
  const displayTokenRate = (rate: PriceRate) => {
    const { main } = projectPrice(
      { ...rate, amount: (rate.amount / rate.per) * TOKENS_PER_MILLION },
      display,
      quoteExchangeRate,
    )
    return formatPrice(main.amount, main.currency)
  }
  const activeRanges = quote.matchedRules.flatMap((rule) =>
    rule.conditions.filter(
      (condition) => condition.kind === PRICING_CONDITION_KINDS.RANGE,
    ),
  )
  const baseRates = quote.schedule.find(
    (rule) => rule.conditions.length === 0,
  )?.rates
  const effectiveRates = Object.assign(
    {},
    ...quote.schedule
      .filter(
        (rule) =>
          rule.conditions.length === 0 ||
          quote.matchedRules.some((matched) => matched.id === rule.id),
      )
      .map((rule) => rule.rates),
  ) as NonNullable<typeof baseRates>
  const reasons = [
    ...new Set(
      quote.issues
        .filter(
          (issue) =>
            ![
              PRICING_ISSUE_CODES.PRICE_UNAVAILABLE,
              PRICING_ISSUE_CODES.OUTPUT_TOKEN_MIX,
              PRICING_ISSUE_CODES.SOURCE_UNAVAILABLE,
            ].some((code) => code === issue.code) &&
            !(
              issue.code === PRICING_ISSUE_CODES.PRICE_MISSING &&
              quote.issues.some(
                (problem) =>
                  problem.code === PRICING_ISSUE_CODES.PRICE_UNAVAILABLE,
              )
            ) &&
            !(
              quote.requirementDetails?.length &&
              [
                PRICING_ISSUE_CODES.USAGE_MISSING,
                PRICING_ISSUE_CODES.USAGE_INVALID,
                PRICING_ISSUE_CODES.CONDITION_MISSING,
                PRICING_ISSUE_CODES.PRICE_RANGE_UNAVAILABLE,
                PRICING_ISSUE_CODES.MODEL_LIMIT_EXCEEDED,
              ].some((code) => code === issue.code)
            ) &&
            !(
              quote.conditionDetails?.length &&
              [
                PRICING_ISSUE_CODES.CONDITION_MISSING,
                PRICING_ISSUE_CODES.PRICE_RANGE_UNAVAILABLE,
              ].some((code) => code === issue.code)
            ) &&
            !(
              issue.code === PRICING_ISSUE_CODES.CONDITION_MISSING &&
              conditionTarget &&
              navigation
            ) &&
            !(
              quote.source.rulesUnavailable &&
              issue.code === PRICING_ISSUE_CODES.PRICE_MISSING
            ) &&
            !(
              hasKnownSubtotal &&
              omittedMeters.length > 0 &&
              (issue.code === PRICING_ISSUE_CODES.UNSUPPORTED_RULE ||
                issue.code === PRICING_ISSUE_CODES.PRICE_MISSING)
            ),
        )
        .map((issue) => {
          switch (issue.code) {
            case PRICING_ISSUE_CODES.SOURCE_CONFLICT:
              return t("scenario.sourceConflict")
            case PRICING_ISSUE_CODES.SERVICE_TIER_UNAVAILABLE:
              return t("scenario.serviceTierUnavailable")
            case PRICING_ISSUE_CODES.MODEL_LIMIT_EXCEEDED:
              return t("scenario.modelLimit")
            case PRICING_ISSUE_CODES.USAGE_MISSING:
            case PRICING_ISSUE_CODES.USAGE_INVALID:
              return t("scenario.needsUsage")
            case PRICING_ISSUE_CODES.CONDITION_MISSING:
              return t("scenario.needsConditions")
            case PRICING_ISSUE_CODES.CACHE_BASIS_UNKNOWN:
              return t("scenario.unverifiedCacheBasis")
            case PRICING_ISSUE_CODES.UNVERIFIED_AXIS:
            case PRICING_ISSUE_CODES.UNSUPPORTED_RULE:
              return quote.source.rulesUnavailable
                ? t("scenario.websiteRulesUnavailable")
                : t("scenario.unsupportedRule")
            case PRICING_ISSUE_CODES.PRICE_RANGE_UNAVAILABLE:
              return t("scenario.noRange")
            case PRICING_ISSUE_CODES.UNKNOWN_FEES:
              return t("scenario.unknownFees")
            case PRICING_ISSUE_CODES.GROUP_RATE_MISSING:
              return t("scenario.missingGroupRate")
            case PRICING_ISSUE_CODES.EXCHANGE_RATE_MISSING:
              return t("scenario.missingConversion")
            case PRICING_ISSUE_CODES.PRICE_MISSING:
            case PRICING_ISSUE_CODES.PRICE_INVALID:
              return issue.meter
                ? t("scenario.missingMeterRate", {
                    meter: meterLabels[issue.meter],
                  })
                : t("scenario.missingPrice")
            default:
              return t("scenario.missingPrice")
          }
        }),
    ),
  ]
  const configurationAction =
    (canConfigure || missingWeights.length > 0) && navigation ? (
      <button
        type="button"
        onClick={() =>
          navigation.configure(
            conditionTargets.length
              ? conditionTargets
              : (conditionTarget ?? missingWeights),
          )
        }
        className="max-w-full cursor-pointer text-xs font-medium text-link underline underline-offset-2"
      >
        {t(
          missingWeights.length && !canConfigure
            ? "priceComparison.customize"
            : "scenario.configure",
        )}
        {conditionLabel && ` · ${conditionLabel}`}
      </button>
    ) : null

  return (
    <div className="mt-density-2 space-y-density-2 text-xs">
      {showSummary && (
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-density-1">
          {(hasKnownSubtotal ||
            isPriceIndex ||
            (quote.unit === QUOTE_UNITS.REQUEST && formattedQuoteAmount)) && (
            <span>
              {quote.unit === QUOTE_UNITS.IMAGE
                ? quote.amount === null
                  ? t("scenario.imagePrice")
                  : t(
                      hasKnownSubtotal
                        ? "scenario.knownPrice"
                        : "scenario.rateItems.image",
                    )
                : quote.unit === QUOTE_UNITS.REQUEST
                  ? hasKnownSubtotal
                    ? t("scenario.knownCost")
                    : itemLabels.request
                  : quote.unit === QUOTE_UNITS.MILLION_VIDEO_OUTPUT_TOKENS
                    ? t("scenario.videoPrice")
                    : t(
                        hasKnownSubtotal
                          ? "scenario.knownPrice"
                          : "scenario.blendedPrice",
                      )}
            </span>
          )}
          {hasKnownSubtotal && (
            <span className="font-medium text-warning-text">
              {t("scenario.notComparable")}
              {omittedMeters.length > 0 &&
                " · " +
                  t("scenario.missingRateLabel") +
                  " " +
                  omittedMeters.map((meter) => meterLabels[meter]).join(", ")}
            </span>
          )}
          <span
            className={
              hasKnownSubtotal
                ? "text-muted-foreground"
                : "text-sm font-semibold tracking-tight text-foreground"
            }
          >
            {formattedQuoteAmount === undefined
              ? hasPublishedPrices
                ? isPriceIndex
                  ? t("scenario.noComparisonPrice")
                  : t("scenario.noComparisonTotal")
                : t("scenario.unavailable")
              : formattedQuoteAmount?.value}
          </span>
          {quote.amount !== null &&
            quote.unit !== QUOTE_UNITS.MILLION_SELECTED_TOKENS && (
              <span className="whitespace-nowrap text-muted-foreground">
                / {summaryUnitLabel}
              </span>
            )}
          {quote.amount !== null &&
            quote.unit === QUOTE_UNITS.MILLION_SELECTED_TOKENS && (
              <span className="whitespace-nowrap text-muted-foreground">
                /M
              </span>
            )}
          {formattedQuoteAmount?.secondary && (
            <span className="text-muted-foreground">
              {formattedQuoteAmount.secondary} /{summaryUnitLabel}
            </span>
          )}
          {configurationAction}
          {quote.status !== QUOTE_STATUSES.COMPLETE &&
            !hasKnownSubtotal &&
            !hasPublishedPrices && (
              <Badge variant="warning">{t("scenario.partial")}</Badge>
            )}
          <ModelPriceEvidenceBadge
            source={quote.source}
            kind={
              quote.source.kind === PRICING_SOURCE_KINDS.ESTIMATE
                ? MODEL_PRICE_PRECISION_KINDS.ESTIMATED
                : pricePrecision
            }
          />
          {showsReferencePrice && (
            <Badge
              variant="warning"
              title={t("unavailablePriceReasons.pricingRulesUnavailable")}
            >
              {t("referencePrice")}
            </Badge>
          )}
          {quote.status === QUOTE_STATUSES.COMPLETE &&
            (metadata ??
              (isLowestPrice && (
                <Badge variant="success">{t("scenario.lowest")}</Badge>
              )))}
        </div>
      )}
      {showSummary && !details && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-density-1 text-muted-foreground empty:hidden">
          {quote.unit === QUOTE_UNITS.MILLION_VIDEO_OUTPUT_TOKENS && (
            <span>{t("scenario.videoComparisonHint")}</span>
          )}
          {quote.calculation?.comparisonQuantity !== undefined && (
            <span>{t("scenario.taskBasis")}</span>
          )}
          {showCalculationTrigger && (
            <button
              type="button"
              className="cursor-pointer text-link underline underline-offset-2"
              aria-expanded={showCalculation}
              aria-controls={calculationId}
              onClick={() => setShowCalculation(!showCalculation)}
            >
              {t("scenario.calculationDetails")}
            </button>
          )}
        </div>
      )}
      {showSummary &&
        !details &&
        !showCalculation &&
        quote.source.hasUnpricedCharges && (
          <p className="text-muted-foreground">
            {t("scenario.additionalChargesExcluded")}
          </p>
        )}
      {showSummary &&
        publishedBase &&
        quote.status !== QUOTE_STATUSES.COMPLETE && (
          <div className="flex flex-wrap gap-x-4 gap-y-density-1 text-muted-foreground">
            <span>{t("scenario.publishedPrices")}</span>
            <div className="flex flex-wrap gap-x-4 gap-y-density-1">
              {Object.entries(publishedBase.rates).map(([meter, rate]) => (
                <span key={meter}>
                  {formatRateLabel(
                    itemLabels[meter as PriceMeter],
                    rate,
                    i18n.language,
                  )}
                  : {publishedRate(rate)}
                </span>
              ))}
            </div>
          </div>
        )}
      {showSummary && hasKnownSubtotal && omittedMeters.length > 0 && (
        <p className="text-muted-foreground">
          {t("scenario.excludedCosts", {
            meters: new Intl.ListFormat(i18n.language).format(
              omittedMeters.map((meter) => meterLabels[meter]),
            ),
          })}
        </p>
      )}
      {showSummary && showsReferencePrice && (
        <p className="text-muted-foreground">
          {t("unavailablePriceReasons.pricingRulesUnavailable")}
        </p>
      )}
      {showSummary &&
        hasContextTiers &&
        activeRanges.length === 0 &&
        quote.status === QUOTE_STATUSES.COMPLETE && (
          <p className="text-muted-foreground">
            {t("scenario.currentBaseTier")}
          </p>
        )}
      {showSummary && activeRanges.length > 0 && (
        <div className="space-y-density-1 rounded-r-md border-l-2 border-primary-soft-border bg-primary-soft py-density-1-5 pr-2 pl-2.5">
          <Badge variant="secondary">{t("scenario.tiered")}</Badge>
          {activeRanges.map((condition, index) => (
            <p key={index}>
              {t("scenario.currentTier")} · {pricingRangeLabel(t, condition)} ·{" "}
              {t("contextTokenRange", {
                min: condition.min ?? 0,
                max:
                  condition.maxExclusive === undefined
                    ? "∞"
                    : condition.maxExclusive - 1,
              })}
            </p>
          ))}
          {quote.lines.map((line) => {
            const base = baseRates?.[line.meter]
            const current = effectiveRates[line.meter]
            if (
              !base ||
              !current ||
              base.unit !== PRICE_RATE_UNITS.TOKEN ||
              current.unit !== PRICE_RATE_UNITS.TOKEN ||
              base.currency !== current.currency ||
              base.amount / base.per === current.amount / current.per
            )
              return null
            return (
              <p key={line.meter}>
                {t("scenario.rateChange", {
                  meter: meterLabels[line.meter],
                  from: displayTokenRate(base),
                  to: displayTokenRate(current),
                })}
              </p>
            )
          })}
        </div>
      )}
      {showSummary && (
        <PricingConditionDetails
          details={quote.conditionDetails}
          requirements={quote.requirementDetails}
          issues={quote.issues}
        />
      )}
      {showSummary && reasons.length > 0 && (
        <p className="text-muted-foreground">{reasons.join(" · ")}</p>
      )}
      {(details || showCalculation) && (
        <ModelPriceCalculationDetails
          calculationId={calculationId}
          priceDisplay={priceDisplay}
          exchangeRate={exchangeRate}
          quote={quote}
          displayedSchedule={calculationSchedule ?? displayedSchedule}
          groupRateBasis={
            calculationSchedule || !groupRateBasis
              ? groupRateBasis
              : { ...groupRateBasis, included: !showsPublishedSchedule }
          }
          showsPublishedSchedule={showsPublishedSchedule}
          indexUnitLabel={quoteUnitLabel}
          meterLabels={meterLabels}
          sourceLabel={sourceLabel}
          effectiveGroup={effectiveGroup}
          groupMultiplier={groupMultiplier}
        />
      )}
    </div>
  )
}

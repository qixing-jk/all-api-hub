import type { TFunction } from "i18next"
import React from "react"
import { useTranslation } from "react-i18next"

import { Badge } from "~/components/ui"
import {
  formatGroupLabelFromRatios,
  optimalGroupTitle,
  resolveKnownGroupRatio,
} from "~/features/ModelList/groups/groupLabels"
import {
  MODEL_LIST_GROUP_SELECTION_SCOPES,
  type ModelListGroupSelectionScope,
} from "~/features/ModelList/groups/groupSelectionScopes"
import { ModelItemPerCallPricingView } from "~/features/ModelList/presentation/ModelItem/ModelItemPerCallPricingView"
import {
  PriceRateView,
  PriceView,
} from "~/features/ModelList/presentation/ModelItem/ModelItemPicingView"
import {
  MODEL_PRICE_EVIDENCE_KINDS,
  ModelPriceEvidenceBadge,
} from "~/features/ModelList/presentation/ModelItem/ModelPriceEvidenceBadge"
import { ModelPriceQuote } from "~/features/ModelList/presentation/ModelItem/ModelPriceQuote"
import { ModelPublishedPricing } from "~/features/ModelList/presentation/ModelItem/ModelPublishedPricing"
import { ModelPublishedUnitPrices } from "~/features/ModelList/presentation/ModelItem/ModelPublishedUnitPrices"
import { ModelQuotaPricing } from "~/features/ModelList/presentation/ModelItem/ModelQuotaPricing"
import type { PriceDisplay } from "~/features/ModelList/presentation/priceDisplay"
import { pricingRateUnitLabels } from "~/features/ModelList/pricing/pricingScenarioOptions"
import {
  isModelPriceUnavailable,
  MODEL_PRICE_PRECISION_KINDS,
  MODEL_PRICE_SOURCE_KINDS,
  MODEL_UNAVAILABLE_PRICE_REASONS,
  PUBLISHED_MODEL_OFFER_SCOPE_KINDS,
  type ModelPricing,
  type ModelUnavailablePriceReason,
} from "~/services/modelList/pricingModel"
import {
  CALCULATED_PRICE_KINDS,
  PRICING_CONDITION_KINDS,
  PRICING_ISSUE_CODES,
  PRICING_SOURCE_KINDS,
  TOKENS_PER_MILLION,
} from "~/services/modelPricing/pricingConstants"
import {
  normalizePublishedSchedule,
  type PublishedPricing,
} from "~/services/modelPricing/publishedPricing"
import { hasNativeRequestPrice } from "~/services/models/modelDisplayFacts"
import {
  formatPriceCompact,
  isTokenBillingType,
  projectTokenPrices,
  type CalculatedPrice,
} from "~/services/models/utils/modelPricing"
import { formatQuotaAmount } from "~/services/quotaAssets/quotaAsset"

import { ModelExternalLink } from "../ModelCardActions"
import { projectUnitRates, type UnitRates } from "../offerRates"

interface ModelItemPricingProps {
  unitRates?: UnitRates
  sourceLabel?: string
  groupPriceNotice?: boolean
  usesCardDisclosure?: boolean
  preview?: React.ComponentProps<typeof ModelPublishedPricing>["preview"]
  model: ModelPricing
  calculatedPrice: CalculatedPrice
  publishedSchedule?: PublishedPricing["schedule"]
  exchangeRate?: number
  priceDisplay?: PriceDisplay
  showPricing: boolean
  isAvailableForUser: boolean
  isLowestPrice?: boolean
  effectiveGroup?: string
  isRouteOffer?: boolean
  groupRatios: Record<string, number>
  showsOptimalGroup?: boolean
  groupSelectionScope?: ModelListGroupSelectionScope
}

const PRICE_META_BADGE_KINDS = {
  OptimalGroup: "optimal-group",
  LowestPrice: "lowest-price",
} as const

interface PriceMetaBadgeViewModel {
  kind: (typeof PRICE_META_BADGE_KINDS)[keyof typeof PRICE_META_BADGE_KINDS]
  variant: "success" | "secondary"
}

interface PriceAvailabilityContext {
  effectiveGroup?: string
  groupRatios: Record<string, number>
}

/** Returns whether direct token prices still depend on an estimated group rate. */
function usesEstimatedDirectTokenPrice(model: ModelPricing): boolean {
  return (
    model.price_metadata?.source ===
      MODEL_PRICE_SOURCE_KINDS.OFFICIAL_RATE_ESTIMATE &&
    model.price_metadata?.precision === MODEL_PRICE_PRECISION_KINDS.ESTIMATED
  )
}

/**
 * Maps unavailable-price metadata to local model-list copy.
 */
export function getUnavailablePriceReasonText(
  t: TFunction<"modelList">,
  reason?: ModelUnavailablePriceReason,
) {
  switch (reason) {
    case MODEL_UNAVAILABLE_PRICE_REASONS.MODEL_LIST_ONLY:
      return t("unavailablePriceReasons.modelListOnly")
    case MODEL_UNAVAILABLE_PRICE_REASONS.KEY_GROUP_UNKNOWN:
      return t("unavailablePriceReasons.keyGroupUnknown")
    case MODEL_UNAVAILABLE_PRICE_REASONS.NO_USABLE_GROUP:
      return t("noUsableGroupsForModel")
    case MODEL_UNAVAILABLE_PRICE_REASONS.GROUP_RATIO_UNAVAILABLE:
      return t("unavailablePriceReasons.groupRatioUnavailable")
    case MODEL_UNAVAILABLE_PRICE_REASONS.OFFICIAL_PRICE_MISSING:
      return t("unavailablePriceReasons.officialPriceMissing")
    case MODEL_UNAVAILABLE_PRICE_REASONS.NATIVE_QUOTA_ONLY:
      return t("unavailablePriceReasons.nativeQuotaOnly")
    case MODEL_UNAVAILABLE_PRICE_REASONS.OFFICIAL_PRICE_INVALID:
      return t("unavailablePriceReasons.officialPriceInvalid")
    case MODEL_UNAVAILABLE_PRICE_REASONS.NO_FIXED_UNIT_PRICE:
      return t("unavailablePriceReasons.noFixedUnitPrice")
    case MODEL_UNAVAILABLE_PRICE_REASONS.UNSUPPORTED_RULE:
      return t("scenario.unsupportedRule")
    case MODEL_UNAVAILABLE_PRICE_REASONS.PRICING_RULES_UNAVAILABLE:
      // This fallback renders no rate. Published reference rows own their qualifier.
      return t("groupQuotes.unpublished")
    case MODEL_UNAVAILABLE_PRICE_REASONS.PRICING_SOURCE_UNAVAILABLE:
    default:
      return t("unavailablePriceReasons.pricingSourceUnavailable")
  }
}

/**
 * Resolves the shared unavailable-price state used by collapsed and expanded rows.
 */
export function resolveUnavailablePriceReason(
  model: ModelPricing,
  calculatedPrice: CalculatedPrice,
  context?: PriceAvailabilityContext,
): ModelUnavailablePriceReason | undefined {
  // Active structured quotes own both availability and recovery guidance.
  if (
    model.pricingPlan &&
    calculatedPrice.quote &&
    calculatedPrice.isComparisonActive !== false
  )
    return undefined

  const sourceUnavailableReason =
    model.price_metadata?.unavailable_reason ??
    (calculatedPrice.kind === CALCULATED_PRICE_KINDS.UNAVAILABLE
      ? calculatedPrice.reason
      : undefined)

  if (
    sourceUnavailableReason ===
      MODEL_UNAVAILABLE_PRICE_REASONS.OFFICIAL_PRICE_MISSING &&
    hasNativeRequestPrice(model.presentation)
  )
    return undefined

  if (
    isModelPriceUnavailable(model) ||
    (calculatedPrice.kind === CALCULATED_PRICE_KINDS.UNAVAILABLE &&
      (calculatedPrice.reason !== undefined ||
        !calculatedPrice.quote ||
        calculatedPrice.isComparisonActive === false))
  ) {
    if (calculatedPrice.perMillionTokens) return undefined
    // Published unit rates have their own presentation, including unknown units.
    if (
      (model.publishedUnitPrices?.length ||
        model.publishedOffers?.some(
          (offer) => offer.publishedUnitPrices?.length,
        )) &&
      (sourceUnavailableReason === undefined ||
        sourceUnavailableReason ===
          MODEL_UNAVAILABLE_PRICE_REASONS.PRICING_SOURCE_UNAVAILABLE)
    )
      return undefined
    return (
      sourceUnavailableReason ??
      MODEL_UNAVAILABLE_PRICE_REASONS.PRICING_SOURCE_UNAVAILABLE
    )
  }

  if (
    context?.effectiveGroup &&
    usesEstimatedDirectTokenPrice(model) &&
    resolveKnownGroupRatio(context.effectiveGroup, context.groupRatios) ===
      undefined
  ) {
    return MODEL_UNAVAILABLE_PRICE_REASONS.GROUP_RATIO_UNAVAILABLE
  }

  return undefined
}

/**
 * Narrows calculated pricing to rows that can render numeric price values.
 */
function isAvailableCalculatedPrice(
  calculatedPrice: CalculatedPrice,
): calculatedPrice is Exclude<
  CalculatedPrice,
  { kind: typeof CALCULATED_PRICE_KINDS.UNAVAILABLE }
> {
  return calculatedPrice.kind !== CALCULATED_PRICE_KINDS.UNAVAILABLE
}

/**
 * Resolves which pricing metadata badge should be rendered for the model row.
 */
function resolvePriceMetaBadge(params: {
  effectiveGroup?: string
  isLowestPrice: boolean
  showsOptimalGroup: boolean
}): PriceMetaBadgeViewModel | null {
  const { effectiveGroup, isLowestPrice, showsOptimalGroup } = params

  if (effectiveGroup && showsOptimalGroup) {
    return {
      kind: PRICE_META_BADGE_KINDS.OptimalGroup,
      variant: isLowestPrice ? "success" : "secondary",
    }
  }

  if (!isLowestPrice) {
    return null
  }

  return {
    kind: PRICE_META_BADGE_KINDS.LowestPrice,
    variant: "success",
  }
}

const ModelItemPricingContent: React.FC<ModelItemPricingProps> = ({
  model,
  unitRates,
  calculatedPrice,
  publishedSchedule,
  exchangeRate,
  priceDisplay,
  showPricing,
  isAvailableForUser,
  isLowestPrice = false,
  effectiveGroup,
  isRouteOffer = false,
  groupRatios,
  showsOptimalGroup = false,
  groupSelectionScope = MODEL_LIST_GROUP_SELECTION_SCOPES.SINGLE_SOURCE,
  groupPriceNotice,
  usesCardDisclosure = false,
  preview,
  sourceLabel,
}) => {
  const { t, i18n } = useTranslation("modelList")
  const publishedRate = model.presentation?.publishedRate
  // Native quota multipliers remain useful when monetary pricing is disabled.
  // Keep them outside currency conversion, estimated prices and price badges.
  if (model.quotaPricing)
    return (
      <ModelQuotaPricing
        key={model.model_name}
        plan={model.quotaPricing}
        rates={unitRates?.quotaTokens}
        quote={calculatedPrice.quotaQuote}
        isComparisonActive={calculatedPrice.isComparisonActive === true}
        isAvailableForUser={isAvailableForUser}
      />
    )
  if (!showPricing && !publishedRate) {
    return null
  }

  const unavailableReason = resolveUnavailablePriceReason(
    model,
    calculatedPrice,
    { effectiveGroup, groupRatios },
  )
  const tokenBillingType = isTokenBillingType(model.quota_type)
  const hasContextTiers =
    calculatedPrice.kind === CALCULATED_PRICE_KINDS.TOKEN &&
    Boolean(model.pricingPlan?.rules.length)
  const effectiveGroupLabel = effectiveGroup
    ? formatGroupLabelFromRatios(
        effectiveGroup,
        groupRatios,
        model.groupDisplayNames,
      )
    : undefined
  const priceMetaBadge = resolvePriceMetaBadge({
    effectiveGroup,
    isLowestPrice,
    showsOptimalGroup,
  })
  const isAllAccountsGroupScope =
    groupSelectionScope === MODEL_LIST_GROUP_SELECTION_SCOPES.ALL_ACCOUNTS
  const priceMetaLabel =
    priceMetaBadge?.kind === PRICE_META_BADGE_KINDS.OptimalGroup
      ? t(isRouteOffer ? "groupQuotes.bestRoute" : "optimalGroup", {
          group: effectiveGroupLabel,
        })
      : priceMetaBadge?.kind === PRICE_META_BADGE_KINDS.LowestPrice
        ? t("lowestPrice")
        : undefined
  const priceMetaTitle =
    isRouteOffer && priceMetaBadge?.kind === PRICE_META_BADGE_KINDS.OptimalGroup
      ? t("scenario.lowest")
      : priceMetaBadge?.kind === PRICE_META_BADGE_KINDS.OptimalGroup
        ? optimalGroupTitle(
            t,
            effectiveGroupLabel,
            isAllAccountsGroupScope,
            isLowestPrice,
          )
        : priceMetaBadge?.kind === PRICE_META_BADGE_KINDS.LowestPrice
          ? isAllAccountsGroupScope
            ? t("lowestPriceWithinAccountFilters")
            : t("lowestPriceWithinBillingMode")
          : undefined
  const priceMeta = (
    <>
      {calculatedPrice.isStartingTier && (
        <Badge
          variant="secondary"
          size="sm"
          className="shrink-0 text-3xs sm:text-xs"
        >
          {t("scenario.startingRate")}
        </Badge>
      )}
      {priceMetaBadge && (
        <Badge
          variant={priceMetaBadge.variant}
          size="sm"
          className="shrink-0 text-3xs sm:text-xs"
          title={priceMetaTitle}
        >
          {priceMetaLabel}
        </Badge>
      )}
    </>
  )
  if (publishedRate) {
    const rate = publishedRate
    const monetary =
      "rates" in rate
        ? projectTokenPrices(
            Object.fromEntries(
              Object.entries(rate.rates).flatMap(([key, price]) =>
                price?.unit === "token"
                  ? [
                      [
                        key,
                        {
                          amount:
                            (price.amount / price.per) * TOKENS_PER_MILLION,
                          currency: price.currency,
                        },
                      ],
                    ]
                  : [],
              ),
            ),
          )
        : undefined
    const native =
      "tokenRates" in rate
        ? Object.fromEntries(
            Object.entries(rate.tokenRates).flatMap(([key, price]) =>
              price
                ? [[key, price.amount * (TOKENS_PER_MILLION / price.per)]]
                : [],
            ),
          )
        : undefined
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-density-2">
        {"amount" in rate ? (
          <PriceRateView
            isAvailableForUser={isAvailableForUser}
            items={[
              {
                key: rate.unit,
                label:
                  rate.unit === "request"
                    ? t("scenario.rateItems.request")
                    : undefined,
                value: formatQuotaAmount(
                  rate.amount,
                  rate.asset,
                  i18n.language,
                ),
                suffix:
                  rate.unit === "token"
                    ? "/M"
                    : ` / ${pricingRateUnitLabels(t)[rate.unit]}`,
                className:
                  rate.unit === "token"
                    ? "text-pricing-input"
                    : "text-pricing-per-call",
              },
            ]}
          />
        ) : (
          <PriceView
            prices={native ?? monetary?.prices ?? {}}
            sourceCurrency={monetary?.currency}
            priceDisplay={priceDisplay}
            exchangeRate={exchangeRate}
            tokenBillingType
            isAvailableForUser={isAvailableForUser}
            formatPriceCompact={formatPriceCompact}
            formatNativeAmount={
              "asset" in rate
                ? (amount) =>
                    formatQuotaAmount(amount, rate.asset, i18n.language)
                : undefined
            }
          />
        )}
        {"conditional" in rate && rate.conditional && (
          <Badge variant="secondary" size="sm">
            {t("scenario.tiered")}
          </Badge>
        )}
        {priceMeta}
      </div>
    )
  }
  const priceEvidence = (
    <ModelPriceEvidenceBadge
      kind={model.price_metadata?.precision}
      source={model.pricingPlan?.source}
    />
  )
  const hasPriceEvidence =
    model.price_metadata?.precision === MODEL_PRICE_PRECISION_KINDS.ESTIMATED
  const showsReferencePricing =
    model.pricingPlan?.source?.rulesUnavailable === true ||
    Boolean(
      model.pricingPlan?.issues.some(
        (issue) => issue.code === PRICING_ISSUE_CODES.UNSUPPORTED_RULE,
      ),
    )

  if (
    calculatedPrice.isComparisonActive === false &&
    calculatedPrice.publishedPricing &&
    ((
      publishedSchedule ??
      normalizePublishedSchedule(calculatedPrice.publishedPricing.schedule)
    ).length > 0 ||
      calculatedPrice.publishedPricing.source.pricingDescription ||
      calculatedPrice.publishedPricing.source.notes?.length)
  )
    return (
      <ModelPublishedPricing
        pricing={calculatedPrice.publishedPricing}
        schedule={publishedSchedule}
        preview={preview}
        metadata={priceMeta}
        exchangeRate={exchangeRate}
        priceDisplay={priceDisplay}
        isAvailableForUser={isAvailableForUser}
        pricePrecision={model.price_metadata?.precision}
        isReferencePrice={showsReferencePricing}
        sourceLabel={sourceLabel}
        effectiveGroup={effectiveGroup}
        isRouteOffer={isRouteOffer}
        tiersDisplayedInDrawer={usesCardDisclosure}
        compactRequestPrice={hasNativeRequestPrice(model.presentation)}
      />
    )

  if (
    calculatedPrice.quote &&
    !unavailableReason &&
    calculatedPrice.isComparisonActive !== false
  )
    return (
      <ModelPriceQuote
        quote={calculatedPrice.quote}
        priceDisplay={priceDisplay}
        exchangeRate={exchangeRate}
        summarySchedule={publishedSchedule}
        groupMultiplier={
          effectiveGroup
            ? resolveKnownGroupRatio(effectiveGroup, groupRatios)
            : undefined
        }
        isLowestPrice={isLowestPrice}
        metadata={
          calculatedPrice.isStartingTier ||
          priceMetaBadge?.kind === PRICE_META_BADGE_KINDS.OptimalGroup
            ? priceMeta
            : undefined
        }
        showCalculationTrigger={!usesCardDisclosure}
        sourceLabel={sourceLabel}
        effectiveGroup={effectiveGroup}
        pricePrecision={model.price_metadata?.precision}
        isReferencePrice={showsReferencePricing}
      />
    )

  // Native flat rates in the plan's own currency stay visible when no
  // price-sort mode is active; the published currency flows through the calc.
  const nativeRates = calculatedPrice.perMillionTokens
  const nativePrices = nativeRates ? projectTokenPrices(nativeRates) : undefined
  if (nativePrices && calculatedPrice.isComparisonActive !== true) {
    return (
      <div className="space-y-density-2">
        <div className="flex flex-wrap items-center gap-3">
          <PriceView
            prices={nativePrices.prices}
            sourceCurrency={nativePrices.currency}
            exchangeRate={exchangeRate}
            priceDisplay={priceDisplay}
            tokenBillingType={true}
            isAvailableForUser={isAvailableForUser}
            formatPriceCompact={formatPriceCompact}
          />
          {showsReferencePricing && (
            <Badge
              variant="warning"
              title={t("unavailablePriceReasons.pricingRulesUnavailable")}
            >
              {t("referencePrice")}
            </Badge>
          )}
          {priceEvidence}
          {priceDisplay?.target &&
            nativePrices.currency !== priceDisplay.target &&
            !!exchangeRate &&
            exchangeRate > 0 &&
            Number.isFinite(exchangeRate) && (
              <ModelPriceEvidenceBadge
                kind={MODEL_PRICE_EVIDENCE_KINDS.CONVERTED}
              />
            )}
        </div>
        {showsReferencePricing && (
          <p className="text-xs text-muted-foreground">
            {t("unavailablePriceReasons.pricingRulesUnavailable")}
          </p>
        )}
      </div>
    )
  }

  // Missing catalog prices and synthetic legacy plans can also carry a bare
  // unsupported issue. Only an explicit account plan can omit the rule reason.
  const unsupportedRule = calculatedPrice.publishedPricing?.issues?.some(
    (issue) =>
      issue.code === PRICING_ISSUE_CODES.UNSUPPORTED_RULE &&
      (issue.reason !== undefined ||
        model.pricingPlan?.source.kind === PRICING_SOURCE_KINDS.ACCOUNT),
  )
  if (unavailableReason || unsupportedRule) {
    const hasSeparateReference =
      isRouteOffer &&
      unavailableReason ===
        MODEL_UNAVAILABLE_PRICE_REASONS.OFFICIAL_PRICE_MISSING &&
      model.publishedOffers?.some(
        (offer) =>
          offer.scope.kind === PUBLISHED_MODEL_OFFER_SCOPE_KINDS.REFERENCE &&
          offer.publishedUnitPrices?.length,
      )
    const showRuleHint =
      unsupportedRule &&
      (!unavailableReason ||
        unavailableReason ===
          MODEL_UNAVAILABLE_PRICE_REASONS.PRICING_SOURCE_UNAVAILABLE)
    const sourceUrl =
      model.price_metadata?.source_url ??
      (unsupportedRule && calculatedPrice.isComparisonActive === false
        ? calculatedPrice.publishedPricing?.source.url
        : undefined)
    return (
      <div>
        {!groupPriceNotice && (
          <span
            className={`block max-w-full text-xs leading-snug font-medium sm:text-sm ${
              isAvailableForUser
                ? "text-muted-foreground dark:text-secondary-foreground"
                : "text-muted-foreground"
            }`}
          >
            {hasSeparateReference
              ? t("groupQuotes.routeNoQuote")
              : showRuleHint
                ? t("scenario.unsupportedRule")
                : unavailableReason ===
                      MODEL_UNAVAILABLE_PRICE_REASONS.OFFICIAL_PRICE_MISSING &&
                    model.publishedUnitPrices?.length
                  ? t("scenario.missingPrice")
                  : getUnavailablePriceReasonText(t, unavailableReason)}
          </span>
        )}
        {sourceUrl && (
          <ModelExternalLink
            className="mt-1 inline-block text-xs text-primary underline underline-offset-2"
            href={sourceUrl}
            target="_blank"
            rel="noreferrer"
          >
            {t("scenario.source")}
          </ModelExternalLink>
        )}
      </div>
    )
  }

  if (!isAvailableCalculatedPrice(calculatedPrice)) {
    return null
  }

  return (
    <div>
      {calculatedPrice.kind === CALCULATED_PRICE_KINDS.TOKEN ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-density-3 sm:gap-x-4 sm:gap-y-density-4 md:gap-x-6 md:gap-y-density-6">
          <PriceView
            prices={calculatedPrice.usdPerMillionTokens}
            exchangeRate={exchangeRate}
            priceDisplay={priceDisplay}
            tokenBillingType={tokenBillingType}
            isAvailableForUser={isAvailableForUser}
            formatPriceCompact={formatPriceCompact}
          />

          {(priceMeta || hasPriceEvidence || hasContextTiers) && (
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-density-1-5 sm:gap-x-2 sm:gap-y-density-2">
              {hasContextTiers && (
                <Badge
                  variant="secondary"
                  size="sm"
                  className="shrink-0 text-3xs sm:text-xs"
                >
                  {model.pricingPlan?.rules.some((rule) =>
                    rule.conditions.some(
                      (condition) =>
                        condition.kind === PRICING_CONDITION_KINDS.RANGE,
                    ),
                  )
                    ? t("scenario.tiered")
                    : t("scenario.conditional")}
                </Badge>
              )}
              {priceMeta}
              {priceEvidence}
            </div>
          )}
        </div>
      ) : (
        calculatedPrice.kind === CALCULATED_PRICE_KINDS.PER_CALL && (
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-density-1-5 sm:gap-x-2 sm:gap-y-density-2">
            <ModelItemPerCallPricingView
              perCallPrice={calculatedPrice.usdPerCall}
              isAvailableForUser={isAvailableForUser}
              exchangeRate={exchangeRate}
              priceDisplay={priceDisplay}
              tokenBillingType={tokenBillingType}
            />
            {priceMeta}
            {priceEvidence}
          </div>
        )
      )}
    </div>
  )
}

/** Keeps native-asset prices visible beside the existing currency pricing path. */
export const ModelItemPricing: React.FC<ModelItemPricingProps> = (props) => {
  const unitRates =
    props.unitRates ??
    projectUnitRates(
      props.model,
      props.calculatedPrice.publishedPricing?.schedule ??
        props.calculatedPrice.quote?.publishedSchedule,
    )
  return (
    <>
      {props.showPricing && unitRates.additional.length ? (
        <ModelPublishedUnitPrices
          prices={unitRates.additional}
          isAvailableForUser={props.isAvailableForUser}
          priceDisplay={props.priceDisplay}
          exchangeRate={props.exchangeRate}
        />
      ) : null}
      <ModelItemPricingContent {...props} unitRates={unitRates} />
    </>
  )
}

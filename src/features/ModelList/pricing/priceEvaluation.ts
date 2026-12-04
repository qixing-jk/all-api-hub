import { isEqual, once } from "lodash-es"

import { CURRENCIES } from "~/constants/money"
import {
  MODEL_LIST_GROUP_SEMANTICS,
  MODEL_MANAGEMENT_SOURCE_KINDS,
} from "~/features/ModelList/catalog/modelManagementSources"
import {
  isModelListPriceSortMode,
  MODEL_LIST_SORT_MODES,
  type ModelListSortMode,
} from "~/features/ModelList/filtering/sortModes"
import {
  MODEL_GROUP_ACCESS_STATES,
  resolveActiveModelGroupContext,
  type ActiveModelGroupContext,
} from "~/features/ModelList/groups/groupContext"
import {
  getPublishedRateGroups,
  selectPublishedGroupRates,
} from "~/features/ModelList/groups/publishedGroupRates"
import {
  getModelItemKey,
  supportsPricingDerivedBehavior,
  type CalculatedModelItem,
  type ModelListItem,
} from "~/features/ModelList/presentation/modelListItems"
import { projectPrice } from "~/features/ModelList/presentation/priceDisplay"
import { resolveKnownAccountExchangeRate } from "~/features/ModelList/pricing/accountExchangeRate"
import {
  getModelBillingMode,
  MODEL_LIST_BILLING_MODES,
} from "~/features/ModelList/pricing/billingModes"
import {
  calculateWeightedTokenPrice,
  type ModelPriceComparisonWeights,
} from "~/features/ModelList/pricing/priceComparison"
import {
  completeQuoteAmount,
  currencyPriceAsset,
  findPriceMinima,
  priceComparisonDomain,
  quotaQuotePrice,
  quotePriceAsset,
  type ComparablePrice,
} from "~/features/ModelList/pricing/priceMinima"
import { singleAxisTiers } from "~/features/ModelList/pricing/singleAxisTiers"
import { resolveAccountSitePricingUrl } from "~/services/accounts/accountSiteProfile/urls"
import {
  isModelPriceUnavailable,
  MODEL_PRICE_PRECISION_KINDS,
  MODEL_PRICE_SOURCE_KINDS,
  MODEL_UNAVAILABLE_PRICE_REASONS,
} from "~/services/modelList/pricingModel"
import { resolveCanonicalPricingPlan } from "~/services/modelPricing/canonicalPricingPlan"
import {
  hasPublishedNativeOffers,
  resolveModelOffer,
  resolveReferenceModelOffers,
  selectModelOfferGroups,
  type ModelOffer,
} from "~/services/modelPricing/modelOffers"
import {
  CALCULATED_PRICE_KINDS,
  MODEL_OFFER_SCOPE_KINDS as OFFER_SCOPE,
  PRICE_RATE_UNITS,
  PRICING_GROUP_MULTIPLIERS,
  PRICING_PURPOSES,
  PRICING_SOURCE_KINDS,
  QUOTE_UNITS,
} from "~/services/modelPricing/pricingConstants"
import type {
  PriceRate,
  PricingPlan,
  PricingScenario,
} from "~/services/modelPricing/pricingPlan"
import { hasPricingPlanRates } from "~/services/modelPricing/pricingRates"
import {
  normalizePublishedSchedule,
  readPublishedPricing,
} from "~/services/modelPricing/publishedPricing"
import {
  QUOTA_COMPARISON_SCOPES,
  QUOTA_ROUNDING_MODES,
  quoteQuotaUsage,
} from "~/services/modelPricing/quotaPricing"
import { quoteCanonicalModelPrice } from "~/services/modelPricing/quoteCanonicalModelPrice"
import { quoteModelPrice } from "~/services/modelPricing/quoteModelPrice"
import { compareCodePoints } from "~/services/models/modelVendor"
import {
  calculateModelPrice,
  isTokenBillingType,
} from "~/services/models/utils/modelPricing"
import type { CurrencyType } from "~/types"

type PricingBillingMode =
  | typeof MODEL_LIST_BILLING_MODES.TOKEN_BASED
  | typeof MODEL_LIST_BILLING_MODES.PER_CALL

interface ComparablePriceKey extends ComparablePrice {
  billingMode: PricingBillingMode
}

const BILLING_MODE_ORDER: Record<PricingBillingMode, number> = {
  [MODEL_LIST_BILLING_MODES.TOKEN_BASED]: 0,
  [MODEL_LIST_BILLING_MODES.PER_CALL]: 1,
}

/** Returns true when the value is a finite number. */
function isFiniteNumber(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value)
}

type PricedOffer = Pick<
  CalculatedModelItem,
  "model" | "calculatedPrice" | "source"
>

/** Cross-source monetary comparisons only admit complete quotes. */
function getQuotedPriceKey(
  item: PricedOffer,
  currency: CurrencyType,
  {
    quote,
    isStartingTier,
  }: Pick<
    PricedOffer["calculatedPrice"],
    "quote" | "isStartingTier"
  > = item.calculatedPrice,
): ComparablePriceKey {
  const asset = currencyPriceAsset(currency)
  const rate = item.model.presentation?.publishedRate
  if (rate && "asset" in rate) {
    return {
      asset: JSON.stringify(["quota", rate.asset.id]),
      billingMode:
        rate.unit === "token"
          ? MODEL_LIST_BILLING_MODES.TOKEN_BASED
          : MODEL_LIST_BILLING_MODES.PER_CALL,
      unit:
        rate.unit === "token" ? QUOTE_UNITS.MILLION_SELECTED_TOKENS : rate.unit,
      primary:
        "tokenRates" in rate
          ? (item.calculatedPrice.quotaQuote?.amount ?? null)
          : rate.amount,
      secondary: null,
    }
  }
  if (item.model.quotaPricing) {
    return {
      ...quotaQuotePrice(
        item.model.quotaPricing,
        item.calculatedPrice.quotaQuote,
        item.source,
      ),
      billingMode: MODEL_LIST_BILLING_MODES.TOKEN_BASED,
    }
  }
  if (quote) {
    return {
      asset: quotePriceAsset(quote, isStartingTier),
      unit: quote.unit,
      billingMode:
        quote.unit === QUOTE_UNITS.REQUEST
          ? MODEL_LIST_BILLING_MODES.PER_CALL
          : MODEL_LIST_BILLING_MODES.TOKEN_BASED,
      primary: completeQuoteAmount(quote),
      secondary: null,
    }
  }
  const billingMode = getModelBillingMode(item.model.quota_type)
  const token = billingMode === MODEL_LIST_BILLING_MODES.TOKEN_BASED
  const key: ComparablePriceKey = {
    asset,
    unit: token ? QUOTE_UNITS.MILLION_SELECTED_TOKENS : QUOTE_UNITS.REQUEST,
    billingMode,
    primary: null,
    secondary: null,
  }
  if (item.model.price_metadata?.billing_mode_known === false)
    key.unit = QUOTE_UNITS.UNRESOLVED
  return key
}

/** Published prices select the local route and verification target while browsing. */
function getLocalPriceKey(
  item: PricedOffer,
  currency: CurrencyType,
  priceComparisonWeights: ModelPriceComparisonWeights,
): ComparablePriceKey {
  const key = getQuotedPriceKey(item, currency)
  const price = item.calculatedPrice
  if (
    item.model.presentation?.publishedRate ||
    item.model.quotaPricing ||
    price.quote ||
    isModelPriceUnavailable(item.model) ||
    (price.kind === CALCULATED_PRICE_KINDS.UNAVAILABLE &&
      !item.model.pricingPlan)
  )
    return key

  const token = key.billingMode === MODEL_LIST_BILLING_MODES.TOKEN_BASED
  const exchangeRate = resolveKnownAccountExchangeRate(
    item.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT
      ? item.source.account
      : undefined,
    item.model.price_metadata,
  )
  // Structured rates retain their own currencies even when the legacy USD
  // fields are empty. Use the same denominator and group adjustment as the card.
  const published = price.publishedPricing
  const plan = item.model.pricingPlan
  const base = published?.schedule[0]
  if (
    plan &&
    (plan.requiresRuleMatch ||
      published?.source.rulesUnavailable ||
      published?.groupRateBasis?.included === false ||
      published?.issues?.length)
  )
    return key
  const rates =
    plan && base ? normalizePublishedSchedule([base])[0]?.rates : undefined
  const amount = (rate?: PriceRate, usd?: number) => {
    if (
      plan &&
      rate?.unit !== (token ? PRICE_RATE_UNITS.TOKEN : PRICE_RATE_UNITS.REQUEST)
    )
      return undefined
    const source =
      rate ??
      (usd === undefined
        ? undefined
        : { amount: usd, currency: CURRENCIES.USD })
    if (!source) return undefined
    const { main } = projectPrice(source, { target: currency }, exchangeRate)
    return main.currency === currency && isFiniteNumber(main.amount)
      ? main.amount
      : undefined
  }
  if (token) {
    const legacy =
      price.kind === CALCULATED_PRICE_KINDS.TOKEN
        ? price.usdPerMillionTokens
        : undefined
    const input = amount(rates?.input, legacy?.input)
    const output = amount(rates?.output, legacy?.output)
    if (input !== undefined && output !== undefined) {
      key.primary = calculateWeightedTokenPrice(
        {
          input,
          output,
          cacheRead: amount(rates?.cacheRead, legacy?.cacheRead),
          cacheWrite: amount(rates?.cacheWrite, legacy?.cacheWrite),
        },
        priceComparisonWeights,
      )
    }
  } else {
    const legacy =
      price.kind === CALCULATED_PRICE_KINDS.PER_CALL
        ? price.usdPerCall
        : undefined
    if (legacy && typeof legacy === "object") {
      key.primary = amount(undefined, legacy.input) ?? null
      key.secondary = amount(undefined, legacy.output) ?? null
    } else {
      key.primary = amount(rates?.request, legacy) ?? null
      key.secondary = key.primary
    }
  }
  return key
}

/** Orders nullable numbers with finite values before missing ones. */
function compareNullableNumber(
  a: number | null,
  b: number | null,
  direction: 1 | -1,
) {
  const aValid = isFiniteNumber(a)
  const bValid = isFiniteNumber(b)

  if (aValid && bValid) {
    return (a - b) * direction
  }

  if (aValid) {
    return -1
  }

  if (bValid) {
    return 1
  }

  return 0
}

/** Compares prices within their billing units in the requested direction. */
function comparePriceKeys(
  a: ComparablePrice,
  b: ComparablePrice,
  direction: 1 | -1,
) {
  const domainComparison = compareCodePoints(a.asset, b.asset)
  if (domainComparison) return domainComparison
  const unitComparison = compareCodePoints(a.unit, b.unit)
  if (unitComparison) return unitComparison
  const primaryComparison = compareNullableNumber(
    a.primary,
    b.primary,
    direction,
  )
  if (primaryComparison !== 0) {
    return primaryComparison
  }

  const secondaryComparison = compareNullableNumber(
    a.secondary,
    b.secondary,
    direction,
  )
  if (secondaryComparison !== 0) {
    return secondaryComparison
  }

  return 0
}

/** Returns true when a price key has at least one finite comparable value. */
function hasComparablePriceValue(priceKey: ComparablePriceKey) {
  return isFiniteNumber(priceKey.primary) || isFiniteNumber(priceKey.secondary)
}

/** Applies the comparison domain to planned and legacy prices. */
function getPriceDomain(key: ComparablePrice) {
  return priceComparisonDomain(key.asset, key.unit)
}

/** Picks a comparable starting tier only for small single-axis schedules. */
function startingTierScenario(
  plan: PricingPlan,
  scenario: PricingScenario,
): PricingScenario | undefined {
  if (Object.keys(plan.rates).length) return undefined
  const tiers = singleAxisTiers(plan.rules)
  const [first] = tiers
  if (
    !first ||
    scenario[first.condition.axis] !== undefined ||
    tiers.length !== plan.rules.length ||
    !tiers.every((tier) => tier.singleCharge)
  )
    return undefined

  const lowest = tiers.reduce((best, tier) =>
    tier.rate.amount / tier.rate.per < best.rate.amount / best.rate.per
      ? tier
      : best,
  )
  return { ...scenario, [lowest.condition.axis]: lowest.condition.value }
}

/** Returns the source label used for deterministic sorting. */
function getSourceSortLabel(item: CalculatedModelItem) {
  return item.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT
    ? item.source.account.name
    : item.source.profile.name
}

/** Keep the billing basis visible even when the group cannot be quoted. */
function unavailableBillingMode(quotaType: number) {
  return isTokenBillingType(quotaType)
    ? CALCULATED_PRICE_KINDS.TOKEN
    : CALCULATED_PRICE_KINDS.PER_CALL
}

/** Shares projections and on-demand prices across a model's rows. */
function createModelOfferEvaluator(
  rawItem: ModelListItem,
  comparisonCurrency: CurrencyType,
  priceComparisonWeights: ModelPriceComparisonWeights,
  pricingScenario?: PricingScenario,
  isPriceComparisonActive = pricingScenario !== undefined,
) {
  const calculatePrice = (
    model: typeof rawItem.model,
    groupMultiplier: number,
  ): PricedOffer["calculatedPrice"] => {
    const price = calculateModelPrice(model, groupMultiplier)
    const publishedRate = model.presentation?.publishedRate
    if (
      publishedRate &&
      "tokenRates" in publishedRate &&
      !publishedRate.conditional &&
      model.price_metadata?.source_url
    ) {
      return {
        ...price,
        quotaQuote: quoteQuotaUsage(
          {
            unit: publishedRate.asset,
            rates: publishedRate.tokenRates,
            adjustments: [],
            comparisonScope: QUOTA_COMPARISON_SCOPES.Unit,
            rounding: QUOTA_ROUNDING_MODES.None,
            sourceUrl: model.price_metadata.source_url,
          },
          pricingScenario?.usage ?? priceComparisonWeights,
          { comparison: true },
        ),
      }
    }
    if (
      publishedRate &&
      "rates" in publishedRate &&
      !publishedRate.conditional
    ) {
      const quote = quoteModelPrice(
        {
          rates: publishedRate.rates,
          rules: [],
          issues: [],
          groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
          source: {
            kind: PRICING_SOURCE_KINDS.CATALOG,
            url: model.price_metadata?.source_url,
          },
        },
        pricingScenario ?? {
          purpose: PRICING_PURPOSES.TOKEN_INDEX,
          usage: priceComparisonWeights,
        },
        {
          currency: comparisonCurrency,
          cnyPerUsd: resolveKnownAccountExchangeRate(
            rawItem.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT
              ? rawItem.source.account
              : undefined,
            model.price_metadata,
          ),
        },
      )
      return { ...price, quote }
    }
    if (model.quotaPricing)
      return {
        ...price,
        quotaQuote: quoteQuotaUsage(
          model.quotaPricing,
          pricingScenario?.usage ?? priceComparisonWeights,
          { comparison: true },
        ),
        isComparisonActive: isPriceComparisonActive,
      }
    const plan = resolveCanonicalPricingPlan(model, groupMultiplier)
    const publishedPricing = readPublishedPricing(plan, groupMultiplier)
    if (
      !publishedPricing.source.url &&
      publishedPricing.source.kind === PRICING_SOURCE_KINDS.ACCOUNT &&
      rawItem.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT
    ) {
      publishedPricing.source = {
        ...publishedPricing.source,
        url: resolveAccountSitePricingUrl({
          siteType: rawItem.source.account.siteType,
          baseUrl: rawItem.source.account.baseUrl,
          modelName: model.model_name,
        }),
      }
    }
    const result = {
      ...price,
      publishedPricing,
      isComparisonActive: isPriceComparisonActive,
    }
    if (
      price.kind === CALCULATED_PRICE_KINDS.UNAVAILABLE &&
      (!model.pricingPlan ||
        (model.publishedUnitPrices?.length && !hasPricingPlanRates(plan)))
    )
      return result

    const quoteOffer = () => {
      const scenario = pricingScenario ?? {
        purpose: PRICING_PURPOSES.TOKEN_INDEX,
        usage: priceComparisonWeights,
      }
      const tierScenario = startingTierScenario(plan, scenario)
      const quote = quoteCanonicalModelPrice(model, tierScenario ?? scenario, {
        groupMultiplier,
        currency: comparisonCurrency,
        ...(rawItem.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT
          ? {
              cnyPerUsd: resolveKnownAccountExchangeRate(
                rawItem.source.account,
                model.price_metadata,
              ),
            }
          : {}),
      })
      quote.source = publishedPricing.source
      return { quote, ...(tierScenario ? { isStartingTier: true } : {}) }
    }
    if (isPriceComparisonActive) return { ...result, ...quoteOffer() }

    // A displayed source rate without the known group adjustment does not
    // represent the price the quote would compare.
    if (publishedPricing.groupRateBasis?.included === false) return result
    return { ...result, readRankingQuote: once(quoteOffer) }
  }
  const sourceOffer = resolveModelOffer(rawItem)
  const groupOffers = new Map(
    rawItem.groupContext.usableGroups.map((group) => [
      group,
      resolveModelOffer(rawItem, group),
    ]),
  )
  const referenceOffers = resolveReferenceModelOffers(rawItem.model)
  const referenceOffersById = new Map(
    referenceOffers.flatMap((offer) =>
      offer.scope.kind === OFFER_SCOPE.REFERENCE
        ? [[offer.scope.id, offer] as const]
        : [],
    ),
  )
  const referenceOfferIds = [...referenceOffersById.keys()]
  const prices = new Map<ModelOffer, ReturnType<typeof calculatePrice>>()
  const getOfferPrice = (offer: ModelOffer, factor: number) => {
    const cached = prices.get(offer)
    if (cached) return cached
    const price = calculatePrice(offer.model, factor)
    prices.set(offer, price)
    return price
  }
  const readOfferPrices: CalculatedModelItem["readOfferPrices"] =
    groupOffers.size || referenceOffersById.size
      ? (groups, kind) =>
          groups.flatMap((group) => {
            const offer = (
              kind === OFFER_SCOPE.REFERENCE ? referenceOffersById : groupOffers
            ).get(group)
            if (!offer) return []
            const {
              scope,
              multiplier,
              model,
              pricingFactor,
              publishedPriceText,
            } = offer
            return [
              {
                offer: { scope, multiplier },
                price:
                  scope.kind === OFFER_SCOPE.REFERENCE
                    ? model.pricingPlan && {
                        publishedPricing: readPublishedPricing(
                          model.pricingPlan,
                          1,
                        ),
                      }
                    : pricingFactor !== undefined
                      ? getOfferPrice(offer, pricingFactor)
                      : undefined,
                publishedPriceText,
                ...(model.quotaPricing && scope.kind !== OFFER_SCOPE.REFERENCE
                  ? { quotaPricing: model.quotaPricing }
                  : {}),
                ...(model.publishedUnitPrices?.length
                  ? { publishedUnitPrices: model.publishedUnitPrices }
                  : {}),
              },
            ]
          })
      : undefined
  const hasNativeOffers = hasPublishedNativeOffers(rawItem.model)

  return (
    activeGroupContext: ActiveModelGroupContext,
    offerGroupCandidates: string[] | undefined,
    publishedGroupSelection?: string[],
  ): CalculatedModelItem => {
    const usesSourceOffer =
      rawItem.groupContext.accessState ===
        MODEL_GROUP_ACCESS_STATES.NOT_APPLICABLE ||
      (isModelPriceUnavailable(rawItem.model) && !hasNativeOffers)
    const offerPricingPlans = (
      usesSourceOffer
        ? [sourceOffer]
        : activeGroupContext.activePriceableGroups.map((group) =>
            groupOffers.get(group),
          )
    ).flatMap((offer) =>
      offer?.pricingFactor !== undefined && offer.model.pricingPlan
        ? [offer.model.pricingPlan]
        : [],
    )
    const createCalculatedItem = (params: {
      offer?: ModelOffer
      model?: ModelListItem["model"]
      calculatedPrice: PricedOffer["calculatedPrice"]
      activeGroupContext: ActiveModelGroupContext
      hasUniquelyOptimalGroup?: boolean
      alternateComparisonOffers?: CalculatedModelItem["alternateComparisonOffers"]
    }): CalculatedModelItem => ({
      model: params.offer?.model ?? params.model ?? rawItem.model,
      calculatedPrice: params.calculatedPrice,
      source: rawItem.source,
      sourceIdentity: rawItem.sourceIdentity,
      ...(rawItem.isProviderCatalogFallback
        ? { isProviderCatalogFallback: true }
        : {}),
      groupRatios: rawItem.groupRatios,
      groupContext: rawItem.groupContext,
      activeGroupContext: params.activeGroupContext,
      effectiveGroup:
        params.offer && params.offer.scope.kind !== OFFER_SCOPE.SOURCE
          ? params.offer.scope.id
          : undefined,
      effectiveOffer: params.offer && {
        scope: params.offer.scope,
        multiplier: params.offer.multiplier,
      },
      readOfferPrices,
      offerPricingPlans:
        rawItem.model.availability?.available === false
          ? []
          : offerPricingPlans,
      offerGroupCandidates,
      publishedGroupSelection,
      referenceOfferIds,
      modelMetadata: rawItem.modelMetadata,
      comparableModelIdentity: rawItem.comparableModelIdentity,
      resolvedVendor: rawItem.resolvedVendor,
      hasUniquelyOptimalGroup: params.hasUniquelyOptimalGroup,
      alternateComparisonOffers: params.alternateComparisonOffers,
    })

    if (publishedGroupSelection && rawItem.model.presentation) {
      const model = {
        ...rawItem.model,
        presentation: selectPublishedGroupRates(
          rawItem.model.presentation,
          publishedGroupSelection,
        ),
      }
      return createCalculatedItem({
        model,
        calculatedPrice: calculatePrice(model, 1),
        activeGroupContext,
      })
    }
    if (usesSourceOffer) {
      return createCalculatedItem({
        offer: sourceOffer,
        calculatedPrice: getOfferPrice(sourceOffer, 1),
        activeGroupContext,
      })
    }

    const priceableGroups = activeGroupContext.activePriceableGroups.filter(
      (group) => groupOffers.get(group)?.pricingFactor !== undefined,
    )
    if (priceableGroups.length === 0) {
      const activeGroups = activeGroupContext.activeUsableGroups
      const [firstGroup] = activeGroups
      const firstOffer =
        firstGroup === undefined ? undefined : groupOffers.get(firstGroup)
      const unavailableOffer =
        activeGroups.length === 1 && hasNativeOffers ? firstOffer : undefined
      const hasMixedBilling =
        hasNativeOffers &&
        firstOffer !== undefined &&
        activeGroups.some(
          (group) =>
            groupOffers.get(group)?.model.quota_type !==
            firstOffer.model.quota_type,
        )
      const billingType =
        hasNativeOffers && !hasMixedBilling
          ? (firstOffer?.model.quota_type ?? rawItem.model.quota_type)
          : rawItem.model.quota_type
      const unavailableReason =
        rawItem.groupContext.accessState === MODEL_GROUP_ACCESS_STATES.KNOWN &&
        rawItem.groupContext.usableGroups.length === 0
          ? MODEL_UNAVAILABLE_PRICE_REASONS.NO_USABLE_GROUP
          : (unavailableOffer?.model.price_metadata?.unavailable_reason ??
            rawItem.model.price_metadata?.unavailable_reason ??
            (hasNativeOffers
              ? MODEL_UNAVAILABLE_PRICE_REASONS.OFFICIAL_PRICE_MISSING
              : MODEL_UNAVAILABLE_PRICE_REASONS.GROUP_RATIO_UNAVAILABLE))

      return createCalculatedItem({
        offer: unavailableOffer,
        model:
          hasNativeOffers && !unavailableOffer
            ? {
                ...rawItem.model,
                quota_type: billingType,
                pricingPlan: undefined,
                price_metadata: {
                  ...rawItem.model.price_metadata,
                  source:
                    rawItem.model.price_metadata?.source ??
                    MODEL_PRICE_SOURCE_KINDS.NONE,
                  precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
                  unavailable_reason: unavailableReason,
                  ...(hasMixedBilling && { billing_mode_known: false }),
                },
              }
            : undefined,
        calculatedPrice: {
          kind: CALCULATED_PRICE_KINDS.UNAVAILABLE,
          billingMode: unavailableBillingMode(billingType),
          reason: unavailableReason,
        },
        activeGroupContext,
      })
    }

    const candidates = selectModelOfferGroups(
      rawItem,
      priceableGroups,
      isPriceComparisonActive,
    ).flatMap((group) => {
      const offer = groupOffers.get(group)
      if (offer?.pricingFactor === undefined) return []
      const calculatedPrice = getOfferPrice(offer, offer.pricingFactor)
      const key = getLocalPriceKey(
        { model: offer.model, calculatedPrice, source: rawItem.source },
        comparisonCurrency,
        priceComparisonWeights,
      )
      return [{ group, offer, calculatedPrice, key }]
    })
    // No conversion is needed to choose among groups priced in one currency.
    // Ranking recomputes its keys in the requested cross-account currency.
    if (
      !isPriceComparisonActive &&
      candidates.length > 1 &&
      candidates.every(({ key }) => !hasComparablePriceValue(key))
    ) {
      const currencies = new Set(
        candidates.flatMap(({ calculatedPrice }) =>
          Object.values(
            calculatedPrice.publishedPricing?.schedule[0]?.rates ?? {},
          ).map((rate) => rate.currency),
        ),
      )
      const [native] = currencies
      if (currencies.size === 1 && native && native !== comparisonCurrency) {
        for (const candidate of candidates) {
          candidate.key = getLocalPriceKey(
            {
              model: candidate.offer.model,
              calculatedPrice: candidate.calculatedPrice,
              source: rawItem.source,
            },
            native,
            priceComparisonWeights,
          )
        }
      }
    }
    const minima = findPriceMinima(
      candidates,
      ({ key }) =>
        hasComparablePriceValue(key) ? getPriceDomain(key) : undefined,
      (a, b) => comparePriceKeys(a.key, b.key, 1),
    )
    // Keep the native unit preference when several units can quote this scenario.
    const preferred = candidates.find(({ key }) =>
      minima.has(getPriceDomain(key)),
    )
    const minimum = preferred && minima.get(getPriceDomain(preferred.key))
    const winner = minimum
      ? minimum.winners.reduce((first, candidate) =>
          compareCodePoints(candidate.group, first.group) < 0
            ? candidate
            : first,
        )
      : candidates[0]

    if (!winner) {
      return createCalculatedItem({
        calculatedPrice: {
          kind: CALCULATED_PRICE_KINDS.UNAVAILABLE,
          billingMode: unavailableBillingMode(rawItem.model.quota_type),
          reason: MODEL_UNAVAILABLE_PRICE_REASONS.GROUP_RATIO_UNAVAILABLE,
        },
        activeGroupContext,
      })
    }
    return createCalculatedItem({
      offer: winner.offer,
      calculatedPrice: winner.calculatedPrice,
      activeGroupContext: {
        ...activeGroupContext,
        actionGroups: [winner.group],
      },
      hasUniquelyOptimalGroup:
        activeGroupContext.activePriceableGroups.length > 1
          ? !!minimum && minimum.count > 1 && minimum.winners.length === 1
          : undefined,
      // Native routes can bill different units. Their published order can
      // differ from the order of complete quotes for the selected usage.
      alternateComparisonOffers:
        hasNativeOffers && candidates.length > 1
          ? candidates
              .filter((candidate) => candidate !== winner)
              .map(({ offer, calculatedPrice }) => ({
                model: offer.model,
                calculatedPrice,
              }))
          : undefined,
    })
  }
}

/** Prices already-filtered rows without changing their visibility. */
export function calculateModelListPrices(params: {
  expandGroups?: boolean
  rawItems: ModelListItem[]
  getGroupCandidates: (item: ModelListItem) => string[] | undefined
  getOfferGroupCandidates?: (item: ModelListItem) => string[] | undefined
  comparisonCurrency: CurrencyType
  priceComparisonWeights: ModelPriceComparisonWeights
  pricingScenario?: PricingScenario
  isPriceComparisonActive?: boolean
}) {
  const {
    rawItems,
    getGroupCandidates,
    getOfferGroupCandidates,
    comparisonCurrency,
    priceComparisonWeights,
    pricingScenario,
    isPriceComparisonActive,
  } = params

  return rawItems.flatMap((item) => {
    const candidates = getGroupCandidates(item)
    const context = resolveActiveModelGroupContext({
      context: item.groupContext,
      candidateGroups: candidates,
    })
    const hasPublishedGroups =
      item.source.groupSemantics ===
      MODEL_LIST_GROUP_SEMANTICS.PUBLISHED_CATALOG
    const offerGroupCandidates = getOfferGroupCandidates?.(item)
    const calculate = createModelOfferEvaluator(
      item,
      comparisonCurrency,
      priceComparisonWeights,
      pricingScenario,
      isPriceComparisonActive,
    )
    if (params.expandGroups && hasPublishedGroups) {
      const pricedGroups = getPublishedRateGroups(
        item.model.presentation,
        MODEL_LIST_BILLING_MODES.ALL,
        false,
      )
      const groups = item.groupContext.supportedGroups.filter(
        (group) =>
          pricedGroups.has(group) &&
          (!candidates || candidates.includes(group)),
      )
      if (groups.length > 0)
        return groups.map((group) => ({
          ...calculate(context, offerGroupCandidates, [group]),
          comparisonGroup: group,
        }))
    }
    if (
      params.expandGroups &&
      item.source.capabilities.supportsGroupFiltering &&
      item.groupContext.accessState !== MODEL_GROUP_ACCESS_STATES.NOT_APPLICABLE
    ) {
      if (context.activeUsableGroups.length > 0) {
        const priceable = new Set(context.activePriceableGroups)
        return context.activeUsableGroups.map((group) => ({
          ...calculate(
            {
              activeUsableGroups: [group],
              activePriceableGroups: priceable.has(group) ? [group] : [],
              actionGroups: [group],
            },
            [group],
          ),
          comparisonGroup: group,
          hasUniquelyOptimalGroup: false,
        }))
      }
    }
    return [
      calculate(
        context,
        offerGroupCandidates,
        hasPublishedGroups ? candidates : undefined,
      ),
    ]
  })
}

/** Reuses unchanged offers while retaining only the current filtered inventory. */
export function createModelListPriceCalculator() {
  type Input = Parameters<typeof calculateModelListPrices>[0]
  type Entry = {
    input: Omit<
      Input,
      "rawItems" | "getGroupCandidates" | "getOfferGroupCandidates"
    > & {
      item: ModelListItem
      groups: string[] | undefined
      offerGroups: string[] | undefined
    }
    result: CalculatedModelItem[]
  }
  let previous = new Map<string, Entry>()

  return ({
    rawItems,
    getGroupCandidates,
    getOfferGroupCandidates,
    ...options
  }: Input) => {
    const next = new Map<string, Entry>()
    const results = rawItems.flatMap((item) => {
      const key = getModelItemKey(item)
      const input = {
        ...options,
        item,
        groups: getGroupCandidates(item),
        offerGroups: getOfferGroupCandidates?.(item),
      }
      const cached = previous.get(key)
      const entry =
        cached && isEqual(cached.input, input)
          ? cached
          : {
              input,
              result: calculateModelListPrices({
                ...options,
                rawItems: [item],
                getGroupCandidates: () => input.groups,
                getOfferGroupCandidates: () => input.offerGroups,
              }),
            }
      next.set(key, entry)
      return entry.result
    })
    // A superseded React render may reduce cache hits, but cannot change the
    // result: every reuse compares the complete row and pricing inputs.
    previous = next
    return results
  }
}

/** Use the lazy browse quote or the active scenario quote for cross-account ranking. */
function rankingKey(
  offer: PricedOffer,
  comparisonCurrency: CurrencyType,
): ComparablePriceKey {
  return getQuotedPriceKey(
    offer,
    comparisonCurrency,
    offer.calculatedPrice.readRankingQuote?.(),
  )
}

/** Other billing units can affect a minimum, but only visible offers receive badges. */
function findVisibleMinima(
  items: CalculatedModelItem[],
  priceKeys: ReadonlyMap<string, ComparablePriceKey>,
  comparisonCurrency: CurrencyType,
) {
  const lowestPriceKeys = new Set<string>()
  const pricedItems = items.flatMap((item) => {
    const itemKey = getModelItemKey(item)
    const priceKey = priceKeys.get(itemKey)
    if (!priceKey) return []
    // A partial visible quote does not disqualify other billing units.
    const entries = hasComparablePriceValue(priceKey)
      ? [{ item, itemKey, priceKey, visible: true }]
      : []
    for (const offer of item.alternateComparisonOffers ?? []) {
      const alternate = rankingKey(
        { ...offer, source: item.source },
        comparisonCurrency,
      )
      if (
        hasComparablePriceValue(alternate) &&
        getPriceDomain(alternate) !== getPriceDomain(priceKey)
      ) {
        entries.push({ item, itemKey, priceKey: alternate, visible: false })
      }
    }
    return entries
  })
  const minima = findPriceMinima(
    pricedItems,
    ({ item, priceKey }) =>
      JSON.stringify([
        item.comparableModelIdentity.key,
        getPriceDomain(priceKey),
      ]),
    (a, b) => comparePriceKeys(a.priceKey, b.priceKey, 1),
  )
  minima.forEach(({ count, winners }) => {
    if (count > 1)
      winners.forEach(({ itemKey, visible }) => {
        if (visible) lowestPriceKeys.add(itemKey)
      })
  })
  return lowestPriceKeys
}

/** Orders evaluated rows and marks comparable minima within matching model and billing units. */
export function rankModelListPrices(params: {
  items: CalculatedModelItem[]
  comparisonCurrency: CurrencyType
  priceComparisonWeights: ModelPriceComparisonWeights
  sortMode: ModelListSortMode
  compareAcrossSources: boolean
}): CalculatedModelItem[] {
  const {
    items,
    comparisonCurrency,
    priceComparisonWeights,
    sortMode,
    compareAcrossSources,
  } = params
  const priceKeys = new Map<string, ComparablePriceKey>()
  items.forEach((item) => {
    if (item.model.availability?.available === false) return
    // A structured quote can exist even when the legacy flat price is unavailable.
    const missingFlatPrice =
      !item.model.quotaPricing && isModelPriceUnavailable(item.model)
    if (!supportsPricingDerivedBehavior(item) && !missingFlatPrice) return
    priceKeys.set(
      getModelItemKey(item),
      compareAcrossSources
        ? rankingKey(item, comparisonCurrency)
        : getLocalPriceKey(item, comparisonCurrency, priceComparisonWeights),
    )
  })

  const lowestPriceKeys = compareAcrossSources
    ? findVisibleMinima(items, priceKeys, comparisonCurrency)
    : new Set<string>()

  const direction = sortMode === MODEL_LIST_SORT_MODES.PRICE_DESC ? -1 : 1

  const indexedItems = items.map((item, index) => {
    const itemKey = getModelItemKey(item)
    return { item, index, itemKey, priceKey: priceKeys.get(itemKey) }
  })

  const comparePricedRows = (
    a: (typeof indexedItems)[number] & { priceKey: ComparablePriceKey },
    b: (typeof indexedItems)[number] & { priceKey: ComparablePriceKey },
  ) => {
    if (sortMode === MODEL_LIST_SORT_MODES.MODEL_CHEAPEST_FIRST) {
      const modelIdentityComparison = compareCodePoints(
        a.item.comparableModelIdentity.key,
        b.item.comparableModelIdentity.key,
      )
      if (modelIdentityComparison !== 0) {
        return modelIdentityComparison
      }
    }

    const billingModeComparison =
      BILLING_MODE_ORDER[a.priceKey.billingMode] -
      BILLING_MODE_ORDER[b.priceKey.billingMode]
    if (billingModeComparison !== 0) {
      return billingModeComparison
    }

    const priceComparison = comparePriceKeys(a.priceKey, b.priceKey, direction)
    if (priceComparison !== 0) {
      return priceComparison
    }

    const effectiveGroupComparison = (
      a.item.effectiveGroup ?? ""
    ).localeCompare(b.item.effectiveGroup ?? "")
    if (effectiveGroupComparison !== 0) {
      return effectiveGroupComparison
    }

    const modelNameComparison = a.item.model.model_name.localeCompare(
      b.item.model.model_name,
    )
    if (modelNameComparison !== 0) {
      return modelNameComparison
    }

    const sourceLabelComparison = getSourceSortLabel(a.item).localeCompare(
      getSourceSortLabel(b.item),
    )
    if (sourceLabelComparison !== 0) {
      return sourceLabelComparison
    }

    if (a.itemKey !== b.itemKey) {
      return a.itemKey.localeCompare(b.itemKey)
    }

    return a.index - b.index
  }

  const sortedWithIndices = !isModelListPriceSortMode(sortMode)
    ? indexedItems
    : (() => {
        const pricedItems = indexedItems
          .filter(
            (
              item,
            ): item is (typeof indexedItems)[number] & {
              priceKey: ComparablePriceKey
            } => !!item.priceKey && hasComparablePriceValue(item.priceKey),
          )
          .sort(comparePricedRows)

        const missingPriceItems = indexedItems.filter(
          (item) => !item.priceKey || !hasComparablePriceValue(item.priceKey),
        )
        return [...pricedItems, ...missingPriceItems]
      })()

  return sortedWithIndices.map(({ item, itemKey, priceKey }) => ({
    ...item,
    comparisonPriceDomain: getPriceDomain(
      priceKey ?? getQuotedPriceKey(item, comparisonCurrency),
    ),
    isLowestPrice: lowestPriceKeys.has(itemKey),
    isPriceComparable:
      priceKey !== undefined && hasComparablePriceValue(priceKey),
  }))
}

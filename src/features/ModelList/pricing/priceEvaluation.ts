import { isEqual } from "lodash-es"

import { MODEL_MANAGEMENT_SOURCE_KINDS } from "~/features/ModelList/catalog/modelManagementSources"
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
  getModelItemKey,
  supportsPricingDerivedBehavior,
  type CalculatedModelItem,
  type ModelListItem,
} from "~/features/ModelList/presentation/modelListItems"
import {
  resolveAccountExchangeRate,
  resolveKnownAccountExchangeRate,
} from "~/features/ModelList/pricing/accountExchangeRate"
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
  type ComparablePrice,
} from "~/features/ModelList/pricing/priceMinima"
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
  PRICING_PURPOSES,
  PRICING_SOURCE_KINDS,
  QUOTE_UNITS,
} from "~/services/modelPricing/pricingConstants"
import type { PricingScenario } from "~/services/modelPricing/pricingPlan"
import { hasPricingPlanRates } from "~/services/modelPricing/pricingRates"
import { readPublishedPricing } from "~/services/modelPricing/publishedPricing"
import {
  QUOTA_COMPARISON_SCOPES,
  QUOTA_QUOTE_STATUSES,
  quoteQuotaUsage,
} from "~/services/modelPricing/quotaPricing"
import { quoteCanonicalModelPrice } from "~/services/modelPricing/quoteCanonicalModelPrice"
import { compareCodePoints } from "~/services/models/modelVendor"
import {
  calculateModelPrice,
  isTokenBillingType,
  resolvePriceAmount,
} from "~/services/models/utils/modelPricing"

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

/** Resolves the exchange rate for account-backed prices. */
function getSourceExchangeRate(
  item: Pick<CalculatedModelItem, "source" | "model">,
) {
  if (item.source.kind !== MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT) {
    return 1
  }

  return resolveAccountExchangeRate(
    item.source.account,
    item.model.price_metadata,
  )
}

/** Builds a normalized price key used for comparisons and sorting. */
function getComparablePriceKey(
  item: Pick<CalculatedModelItem, "model" | "calculatedPrice" | "source">,
  showRealPrice: boolean,
  priceComparisonWeights: ModelPriceComparisonWeights,
): ComparablePriceKey {
  const currency = showRealPrice ? "CNY" : "USD"
  const asset = currencyPriceAsset(currency)
  if (item.model.quotaPricing) {
    const plan = item.model.quotaPricing
    const quote = item.calculatedPrice.quotaQuote
    const sourceId =
      item.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT
        ? item.source.account.id
        : item.source.profile.id
    const scope =
      plan.comparisonScope === QUOTA_COMPARISON_SCOPES.Unit &&
      quote?.status === QUOTA_QUOTE_STATUSES.Complete
        ? QUOTA_COMPARISON_SCOPES.Unit
        : `${item.source.kind}:${sourceId}`
    return {
      asset: JSON.stringify(["quota", plan.unit.id, scope, quote?.status]),
      unit: QUOTE_UNITS.MILLION_SELECTED_TOKENS,
      billingMode: MODEL_LIST_BILLING_MODES.TOKEN_BASED,
      primary:
        quote?.status === QUOTA_QUOTE_STATUSES.Complete
          ? quote.amount
          : quote?.status === QUOTA_QUOTE_STATUSES.Reference
            ? quote.baseAmount
            : null,
      secondary: null,
    }
  }
  const quote = item.calculatedPrice.quote
  if (quote)
    return {
      asset: currencyPriceAsset(quote.currency),
      unit: quote.unit,
      billingMode:
        quote.unit === QUOTE_UNITS.REQUEST
          ? MODEL_LIST_BILLING_MODES.PER_CALL
          : MODEL_LIST_BILLING_MODES.TOKEN_BASED,
      primary: completeQuoteAmount(quote),
      secondary: null,
    }
  if (
    isModelPriceUnavailable(item.model) ||
    item.calculatedPrice.kind === CALCULATED_PRICE_KINDS.UNAVAILABLE
  ) {
    const billingMode = getModelBillingMode(item.model.quota_type)
    return {
      asset,
      unit:
        item.model.price_metadata?.billing_mode_known === false
          ? QUOTE_UNITS.UNRESOLVED
          : billingMode === MODEL_LIST_BILLING_MODES.PER_CALL
            ? QUOTE_UNITS.REQUEST
            : QUOTE_UNITS.MILLION_SELECTED_TOKENS,
      billingMode,
      primary: null,
      secondary: null,
    }
  }

  if (item.calculatedPrice.kind === CALCULATED_PRICE_KINDS.TOKEN) {
    const exchangeRate = getSourceExchangeRate(item)
    const inputPrice = resolvePriceAmount(
      item.calculatedPrice.usdPerMillionTokens.input,
      currency,
      exchangeRate,
    )
    const outputPrice = resolvePriceAmount(
      item.calculatedPrice.usdPerMillionTokens.output,
      currency,
      exchangeRate,
    )
    const cacheReadPrice = item.calculatedPrice.usdPerMillionTokens.cacheRead
    const cacheWritePrice = item.calculatedPrice.usdPerMillionTokens.cacheWrite
    const weightedPrice = calculateWeightedTokenPrice(
      {
        input: inputPrice,
        output: outputPrice,
        ...(cacheReadPrice === undefined
          ? {}
          : {
              cacheRead: resolvePriceAmount(
                cacheReadPrice,
                currency,
                exchangeRate,
              ),
            }),
        ...(cacheWritePrice === undefined
          ? {}
          : {
              cacheWrite: resolvePriceAmount(
                cacheWritePrice,
                currency,
                exchangeRate,
              ),
            }),
      },
      priceComparisonWeights,
    )

    return {
      asset,
      unit: QUOTE_UNITS.MILLION_SELECTED_TOKENS,
      billingMode: MODEL_LIST_BILLING_MODES.TOKEN_BASED,
      primary: weightedPrice,
      secondary: null,
    }
  }

  const perCallPrice = item.calculatedPrice.usdPerCall
  const exchangeRate = showRealPrice ? getSourceExchangeRate(item) : 1

  if (typeof perCallPrice === "number") {
    const normalized = perCallPrice * exchangeRate
    return {
      asset,
      unit: QUOTE_UNITS.REQUEST,
      billingMode: MODEL_LIST_BILLING_MODES.PER_CALL,
      primary: isFiniteNumber(normalized) ? normalized : null,
      secondary: isFiniteNumber(normalized) ? normalized : null,
    }
  }

  if (perCallPrice && typeof perCallPrice === "object") {
    const input = perCallPrice.input * exchangeRate
    const output = perCallPrice.output * exchangeRate
    return {
      asset,
      unit: QUOTE_UNITS.REQUEST,
      billingMode: MODEL_LIST_BILLING_MODES.PER_CALL,
      primary: isFiniteNumber(input) ? input : null,
      secondary: isFiniteNumber(output) ? output : null,
    }
  }

  return {
    asset,
    unit: QUOTE_UNITS.REQUEST,
    billingMode: MODEL_LIST_BILLING_MODES.PER_CALL,
    primary: null,
    secondary: null,
  }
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

/** Returns the source label used for deterministic sorting. */
function getSourceSortLabel(item: CalculatedModelItem) {
  return item.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT
    ? item.source.account.name
    : item.source.profile.name
}

/** Shares projections and on-demand prices across a model's rows. */
function createModelOfferEvaluator(
  rawItem: ModelListItem,
  showRealPrice: boolean,
  priceComparisonWeights: ModelPriceComparisonWeights,
  pricingScenario?: PricingScenario,
  isPriceComparisonActive = pricingScenario !== undefined,
) {
  const calculatePrice = (
    model: typeof rawItem.model,
    groupMultiplier: number,
  ) => {
    const price = calculateModelPrice(model, groupMultiplier)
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
    if (!isPriceComparisonActive)
      return { ...price, publishedPricing, isComparisonActive: false }
    if (
      price.kind === CALCULATED_PRICE_KINDS.UNAVAILABLE &&
      model.publishedUnitPrices?.length &&
      !hasPricingPlanRates(plan)
    )
      return { ...price, publishedPricing, isComparisonActive: true }
    if (price.kind === CALCULATED_PRICE_KINDS.UNAVAILABLE && !model.pricingPlan)
      return { ...price, publishedPricing, isComparisonActive: true }
    const scenario = pricingScenario ?? {
      purpose: PRICING_PURPOSES.TOKEN_INDEX,
      usage: priceComparisonWeights,
    }
    const quote = quoteCanonicalModelPrice(model, scenario, {
      groupMultiplier,
      currency: showRealPrice ? "CNY" : "USD",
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
    return {
      ...price,
      quote,
      publishedPricing,
      isComparisonActive: isPriceComparisonActive,
    }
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
      offer.scope.kind === "reference"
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
              kind === "reference" ? referenceOffersById : groupOffers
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
                  scope.kind === "reference"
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
      calculatedPrice: ReturnType<typeof calculateModelPrice>
      activeGroupContext: ActiveModelGroupContext
      hasUniquelyOptimalGroup?: boolean
      alternateComparisonPrices?: ComparablePrice[]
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
        params.offer && params.offer.scope.kind !== "source"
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
      referenceOfferIds,
      modelMetadata: rawItem.modelMetadata,
      comparableModelIdentity: rawItem.comparableModelIdentity,
      resolvedVendor: rawItem.resolvedVendor,
      hasUniquelyOptimalGroup: params.hasUniquelyOptimalGroup,
      alternateComparisonPrices: params.alternateComparisonPrices,
    })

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
          billingMode: isTokenBillingType(billingType) ? "token" : "per-call",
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
      const key = getComparablePriceKey(
        { model: offer.model, calculatedPrice, source: rawItem.source },
        showRealPrice,
        priceComparisonWeights,
      )
      return [{ group, offer, calculatedPrice, key }]
    })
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
          billingMode: isTokenBillingType(rawItem.model.quota_type)
            ? "token"
            : "per-call",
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
      alternateComparisonPrices:
        minima.size > 1
          ? Array.from(minima.values()).flatMap((entry) =>
              entry === minimum ? [] : [entry.winners[0].key],
            )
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
  showRealPrice: boolean
  priceComparisonWeights: ModelPriceComparisonWeights
  pricingScenario?: PricingScenario
  isPriceComparisonActive?: boolean
}) {
  const {
    rawItems,
    getGroupCandidates,
    getOfferGroupCandidates,
    showRealPrice,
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
    const offerGroupCandidates = getOfferGroupCandidates?.(item)
    const calculate = createModelOfferEvaluator(
      item,
      showRealPrice,
      priceComparisonWeights,
      pricingScenario,
      isPriceComparisonActive,
    )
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
    return [calculate(context, offerGroupCandidates)]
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

/** Orders evaluated rows and marks comparable minima within matching model and billing units. */
export function rankModelListPrices(params: {
  items: CalculatedModelItem[]
  showRealPrice: boolean
  priceComparisonWeights: ModelPriceComparisonWeights
  sortMode: ModelListSortMode
  compareAcrossSources: boolean
}): CalculatedModelItem[] {
  const {
    items,
    showRealPrice,
    priceComparisonWeights,
    sortMode,
    compareAcrossSources,
  } = params
  const priceKeys = new Map<string, ComparablePriceKey>()
  items.forEach((item) => {
    if (item.model.availability?.available === false) return
    if (!supportsPricingDerivedBehavior(item)) {
      if (!item.model.quotaPricing && isModelPriceUnavailable(item.model)) {
        priceKeys.set(
          getModelItemKey(item),
          getComparablePriceKey(item, showRealPrice, priceComparisonWeights),
        )
      }
      return
    }

    priceKeys.set(
      getModelItemKey(item),
      getComparablePriceKey(item, showRealPrice, priceComparisonWeights),
    )
  })

  const lowestPriceKeys = new Set<string>()
  if (compareAcrossSources) {
    const pricedItems = items.flatMap((item) => {
      const itemKey = getModelItemKey(item)
      const priceKey = priceKeys.get(itemKey)
      return priceKey && hasComparablePriceValue(priceKey)
        ? [
            { item, itemKey, priceKey, visible: true },
            ...(item.alternateComparisonPrices ?? []).map((alternate) => ({
              item,
              itemKey,
              priceKey: alternate,
              visible: false,
            })),
          ]
        : []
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
  }

  const direction = sortMode === MODEL_LIST_SORT_MODES.PRICE_DESC ? -1 : 1

  const indexedItems = items.map((item, index) => ({
    item,
    index,
    itemKey: getModelItemKey(item),
    priceKey: priceKeys.get(getModelItemKey(item)),
  }))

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
      priceKey ??
        getComparablePriceKey(item, showRealPrice, priceComparisonWeights),
    ),
    isLowestPrice: lowestPriceKeys.has(itemKey),
    isPriceComparable:
      priceKey !== undefined && hasComparablePriceValue(priceKey),
  }))
}

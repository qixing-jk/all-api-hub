import {
  MODEL_PRICING_BILLING_TYPES as BILLING,
  isPublishedQuotaRate,
  MODEL_PRICE_PRECISION_KINDS,
  MODEL_PRICE_SOURCE_KINDS,
  MODEL_UNAVAILABLE_PRICE_REASONS,
  type ModelOfferScopeDetail,
  type ModelPricing,
  type PublishedModelOffer,
} from "~/services/modelList/pricingModel"

import {
  MODEL_OFFER_SCOPE_KINDS as OFFER_SCOPE,
  PRICING_GROUP_MULTIPLIERS,
  PRICING_SOURCE_KINDS,
  PRICING_USAGE_MODES,
} from "./pricingConstants"
import type { PricingPlan } from "./pricingPlan"
import { hasPricingPlanRates } from "./pricingRates"
import { quotaTokenRates } from "./quotaPricing"

type ScopeKind = (typeof OFFER_SCOPE)[keyof typeof OFFER_SCOPE]

export type ModelOfferScope =
  | { kind: typeof OFFER_SCOPE.SOURCE }
  | {
      kind: Exclude<ScopeKind, typeof OFFER_SCOPE.SOURCE>
      id: string
      label: string
      description?: string
      details?: readonly ModelOfferScopeDetail[]
    }

export interface ModelOffer {
  scope: ModelOfferScope
  model: ModelPricing
  /** A published group factor, when the upstream exposes one. */
  multiplier?: number
  /** Missing when the offer cannot be quoted. Included plans use a neutral factor. */
  pricingFactor?: number
  publishedPriceText?: string
}

const publishedOfferIndexes = new WeakMap<
  NonNullable<ModelPricing["publishedOffers"]>,
  ReadonlyMap<string, PublishedModelOffer>
>()

/** Index native offers in publication order for stable browse-priority ties. */
function getPublishedNativeOffers(
  model: Pick<ModelPricing, "publishedOffers">,
) {
  const offers = model.publishedOffers
  if (!offers) return undefined
  let native = publishedOfferIndexes.get(offers)
  if (!native) {
    const index = new Map<string, PublishedModelOffer>()
    for (const offer of offers) {
      if (
        offer.scope.kind !== OFFER_SCOPE.REFERENCE &&
        !index.has(offer.scope.id)
      )
        index.set(offer.scope.id, offer)
    }
    native = index
    publishedOfferIndexes.set(offers, native)
  }
  return native
}

/** Distinguishes native offers from informational tariffs. */
export function hasPublishedNativeOffers(model: ModelPricing) {
  return !!getPublishedNativeOffers(model)?.size
}

export interface ModelOfferInput {
  model: ModelPricing
  groupRatios: Readonly<Record<string, number>>
  offerScopeKind?: Exclude<
    ScopeKind,
    typeof OFFER_SCOPE.SOURCE | typeof OFFER_SCOPE.REFERENCE
  >
}

/** Projects catalog facts into a source-level or native scoped model offer. */
export function resolveModelOffer(
  input: ModelOfferInput,
  group?: string,
): ModelOffer {
  const { model, groupRatios, offerScopeKind = OFFER_SCOPE.GROUP } = input
  if (group === undefined)
    return { scope: { kind: OFFER_SCOPE.SOURCE }, model, pricingFactor: 1 }
  const published = getPublishedNativeOffers(model)?.get(group)
  const names = model.groupDisplayNames
  return {
    scope: published?.scope ?? {
      kind: offerScopeKind,
      id: group,
      label:
        names && Object.hasOwn(names, group) ? (names[group] ?? group) : group,
    },
    model: published ? applyPublishedOffer(model, published) : model,
    multiplier: Object.hasOwn(groupRatios, group)
      ? groupRatios[group]
      : undefined,
    pricingFactor: resolvePricingFactor(published, group, groupRatios),
  }
}

/** Orders eligible native IDs by browse priority before scenario evaluation. */
export function selectModelOfferGroups(
  input: ModelOfferInput,
  groups: string[],
  comparison: boolean,
) {
  const offers = getPublishedNativeOffers(input.model)
  if (!offers?.size || groups.length < 2) return groups
  const eligible = new Set(groups)
  const prioritized: { id: string; priority: number }[] = []
  for (const [id, { browsePriority }] of offers) {
    if (browsePriority !== undefined && eligible.delete(id))
      prioritized.push({ id, priority: browsePriority })
  }
  prioritized.sort((left, right) => left.priority - right.priority)
  const first = prioritized[0]
  if (!first) return groups
  return comparison
    ? [...prioritized.map(({ id }) => id), ...eligible]
    : [first.id]
}

/** Reads billing identity without projecting a new catalog model. */
export function getModelOfferBillingType(
  input: ModelOfferInput,
  group?: string,
) {
  const offer =
    group === undefined
      ? undefined
      : getPublishedNativeOffers(input.model)?.get(group)
  const plan = offer ? offer.pricingPlan : input.model.pricingPlan
  return resolveBillingType(
    plan,
    offer?.billingType ?? input.model.quota_type,
    offer?.billingModeKnown ??
      input.model.price_metadata?.billing_mode_known !== false,
  )
}

/** Explicit plan usage is billing evidence even when legacy USD prices are absent. */
function resolveBillingType(
  plan: PricingPlan | undefined,
  fallback: number,
  known: boolean,
) {
  if (plan?.usageMode === PRICING_USAGE_MODES.CUSTOM) return undefined
  if (plan?.usageMode === PRICING_USAGE_MODES.TOKENS) return BILLING.TOKEN
  if (plan?.usageMode === PRICING_USAGE_MODES.REQUEST) return BILLING.PER_CALL
  return known ? fallback : undefined
}

/** Projects published reference prices without granting group access or changing the default price. */
export function resolveReferenceModelOffers(model: ModelPricing): ModelOffer[] {
  return (model.publishedOffers ?? []).flatMap((published) => {
    if (published.scope.kind !== OFFER_SCOPE.REFERENCE) return []
    return [
      {
        scope: published.scope,
        model: applyPublishedOffer(model, published),
        pricingFactor: published.pricingPlan ? 1 : undefined,
        publishedPriceText: published.publishedPriceText,
      },
    ]
  })
}

/** Projects the plan, billing type, and protocol facts of the selected offer. */
function applyPublishedOffer(
  model: ModelPricing,
  offer: PublishedModelOffer,
): ModelPricing {
  // Older route snapshots only carried input/output in the workload plan.
  // Read any additional flat meters from this offer, never a sibling route.
  const quotaPricing =
    offer.quotaPricing && offer.publishedUnitPrices
      ? {
          ...offer.quotaPricing,
          rates: {
            ...quotaTokenRates(
              offer.publishedUnitPrices,
              offer.quotaPricing.unit.id,
            ),
            ...offer.quotaPricing.rates,
          },
        }
      : offer.quotaPricing
  const plan = offer.pricingPlan
  const hasRates = plan && hasPricingPlanRates(plan)
  const hasPrice =
    hasRates || !!offer.quotaPricing || !!offer.publishedUnitPrices?.length
  const billingType = resolveBillingType(
    plan,
    offer.billingType,
    offer.billingModeKnown ??
      model.price_metadata?.billing_mode_known !== false,
  )
  return {
    ...model,
    pricingPlan: plan,
    ...(offer.scope.kind === OFFER_SCOPE.ROUTE ? { quotaPricing } : {}),
    publishedUnitPrices:
      offer.scope.kind === OFFER_SCOPE.REFERENCE
        ? offer.publishedUnitPrices
        : (offer.publishedUnitPrices ?? model.publishedUnitPrices),
    presentation: offer.presentation ?? model.presentation,
    supported_endpoint_types:
      offer.supportedEndpointTypes ?? model.supported_endpoint_types,
    quota_type: billingType ?? offer.billingType,
    price_metadata: {
      ...model.price_metadata,
      source:
        model.price_metadata?.source ??
        MODEL_PRICE_SOURCE_KINDS.PROVIDER_CATALOG,
      precision: hasPrice
        ? hasRates && plan.source.kind === PRICING_SOURCE_KINDS.ESTIMATE
          ? MODEL_PRICE_PRECISION_KINDS.ESTIMATED
          : MODEL_PRICE_PRECISION_KINDS.EXACT
        : MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
      billing_mode_known: billingType !== undefined,
      unavailable_reason: hasPrice
        ? undefined
        : (model.price_metadata?.unavailable_reason ??
          MODEL_UNAVAILABLE_PRICE_REASONS.OFFICIAL_PRICE_MISSING),
    },
  }
}

/** An independently priced group already includes its charges. */
export function resolveModelGroupMultiplier(
  model: Pick<ModelPricing, "publishedOffers">,
  group: string,
  ratios: Readonly<Record<string, number>>,
) {
  return resolvePricingFactor(
    getPublishedNativeOffers(model)?.get(group),
    group,
    ratios,
  )
}

/** Uses the native ratio only where the plan excludes it. */
function resolvePricingFactor(
  published: PublishedModelOffer | undefined,
  group: string,
  ratios: Readonly<Record<string, number>>,
) {
  if (published) {
    if (
      published.quotaPricing ||
      published.publishedUnitPrices?.some(isPublishedQuotaRate)
    )
      return 1
    if (!published.pricingPlan) return undefined
    if (
      published.pricingPlan.groupMultiplier ===
      PRICING_GROUP_MULTIPLIERS.INCLUDED
    )
      return 1
  }
  return Object.hasOwn(ratios, group) ? ratios[group] : undefined
}

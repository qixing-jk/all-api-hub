import {
  MODEL_LIST_GROUP_SEMANTICS,
  MODEL_MANAGEMENT_SOURCE_KINDS,
  type ModelManagementItemSource,
} from "~/features/ModelList/catalog/modelManagementSources"
import type { PreparedModelListItem } from "~/features/ModelList/catalog/sourcePreparation"
import type {
  ActiveModelGroupContext,
  ModelGroupContext,
} from "~/features/ModelList/groups/groupContext"
import type { ModelCatalogSnapshot } from "~/services/modelCatalog/snapshot"
import {
  MODEL_LIST_SOURCE_IDENTITY_KINDS,
  type ModelListSourceIdentity,
} from "~/services/modelCatalog/sourceIdentity"
import { isModelPriceUnavailable } from "~/services/modelList/pricingModel"
import type { ModelOffer } from "~/services/modelPricing/modelOffers"
import type { MODEL_OFFER_SCOPE_KINDS } from "~/services/modelPricing/pricingConstants"
import type {
  PricingPlan,
  PricingScenario,
} from "~/services/modelPricing/pricingPlan"
import type { ComparableModelIdentity } from "~/services/models/modelMetadata/modelIdentityIndex"
import type {
  ModelMetadata,
  ResolvedModelVendor,
} from "~/services/models/modelMetadata/types"
import type { CalculatedPrice } from "~/services/models/utils/modelPricing"

import type { OfferRateSource } from "./offerRates"

/** The saved favorite and its catalog card share the same display name. */
export function modelDisplayName(model: CalculatedModelItem["model"]) {
  return model.display_name?.trim() || model.model_name
}

export interface AccountGroupOption {
  name: string
  displayName?: string
  ratio?: number
}

export interface ModelOfferPrice extends OfferRateSource {
  offer: Pick<ModelOffer, "scope" | "multiplier">
  price?: Pick<
    CalculatedPrice,
    | "publishedPricing"
    | "quote"
    | "quotaQuote"
    | "isComparisonActive"
    | "isStartingTier"
  >
  publishedPriceText?: string
}

export type ReadModelOfferPrices = (
  groups: string[],
  kind?: typeof MODEL_OFFER_SCOPE_KINDS.REFERENCE,
) => ModelOfferPrice[]

export type CalculatedModelItem = {
  model: ModelCatalogSnapshot["data"][number]
  refreshedAt?: number
  isProviderCatalogFallback?: boolean
  calculatedPrice: CalculatedPrice & {
    /** Lazily compare a published offer without switching the card to scenario display. */
    readRankingQuote?: () => Pick<CalculatedPrice, "quote" | "isStartingTier">
  }
  source: ModelManagementItemSource
  sourceIdentity?: ModelListSourceIdentity
  groupRatios: Record<string, number>
  groupContext: ModelGroupContext
  activeGroupContext: ActiveModelGroupContext
  effectiveGroup?: string
  effectiveOffer?: ModelOfferPrice["offer"]
  readOfferPrices?: ReadModelOfferPrices
  offerGroupCandidates?: string[]
  offerPricingPlans?: PricingPlan[]
  alternateComparisonOffers?: Pick<
    CalculatedModelItem,
    "model" | "calculatedPrice"
  >[]
  comparisonPriceDomain?: string
  quoteScenario?: PricingScenario & { currency: string }
  referenceOfferIds?: string[]
  comparisonGroup?: string
  modelMetadata?: ModelMetadata
  comparableModelIdentity: ComparableModelIdentity
  resolvedVendor: ResolvedModelVendor
  hasUniquelyOptimalGroup?: boolean
  isLowestPrice?: boolean
  isPriceComparable?: boolean
}

/** Published catalogs need an explicit account before enabling account actions. */
export function hasModelAccountActions(
  source: ModelManagementItemSource,
  identity?: ModelListSourceIdentity,
) {
  return (
    source.groupSemantics !== MODEL_LIST_GROUP_SEMANTICS.PUBLISHED_CATALOG ||
    (identity?.kind === MODEL_LIST_SOURCE_IDENTITY_KINDS.PROVIDER_CATALOG &&
      identity.hasSelectedAccount === true)
  )
}

/** Resolves the row identity used for source-scoped model-list comparisons. */
export function getModelListSourceIdentityKey(params: {
  source: ModelManagementItemSource
  sourceIdentity?: ModelListSourceIdentity
}) {
  return (
    params.sourceIdentity?.id ??
    (params.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT
      ? params.source.account.id
      : params.source.profile.id)
  )
}

/** Creates a stable identifier for a calculated model item. */
export function getModelItemKey(
  item: Pick<
    CalculatedModelItem,
    "model" | "source" | "sourceIdentity" | "comparisonGroup"
  >,
) {
  const sourceId = getModelListSourceIdentityKey({
    source: item.source,
    sourceIdentity: item.sourceIdentity,
  })

  if (item.comparisonGroup === undefined) {
    return `${item.source.kind}:${sourceId}:${item.model.model_name}`
  }
  return JSON.stringify([
    item.source.kind,
    sourceId,
    item.model.model_name,
    item.comparisonGroup,
  ])
}

/** Only a single action group identifies an equivalent expanded offer. */
export function getModelOfferKey(item: CalculatedModelItem) {
  const groups = item.activeGroupContext?.actionGroups
  if (item.comparisonGroup !== undefined || !groups?.length)
    return getModelItemKey(item)
  if (groups.length > 1) {
    // Filtering a range can leave a different range on the same folded card.
    return JSON.stringify([getModelItemKey(item), [...groups].sort()])
  }
  return getModelItemKey({
    source: item.source,
    sourceIdentity: item.sourceIdentity,
    model: item.model,
    comparisonGroup: groups[0],
  })
}

/** Label a folded offer only when its selected siblings need distinguishing. */
export function createModelOfferGroupLabel(items: CalculatedModelItem[]) {
  const seen = new Set<string>()
  const grouped = new Set<string>()
  for (const item of items) {
    const { source, sourceIdentity, model } = item
    const card = getModelItemKey({ source, sourceIdentity, model })
    if (seen.has(card)) grouped.add(card)
    seen.add(card)
  }
  return (item: CalculatedModelItem) => {
    if (
      item.comparisonGroup !== undefined ||
      !grouped.has(getModelItemKey(item))
    )
      return item.comparisonGroup
    const groups = item.activeGroupContext.actionGroups
    return groups.length > 1 ? `[${groups.join(", ")}]` : groups[0]
  }
}

export interface ModelListItem extends PreparedModelListItem {
  modelMetadata?: ModelMetadata
  comparableModelIdentity: ComparableModelIdentity
  resolvedVendor: ResolvedModelVendor
}

/** Returns true when row pricing metadata should affect filters and sorting. */
export function supportsPricingDerivedBehavior(
  item: Pick<CalculatedModelItem, "model" | "source">,
) {
  if (item.model.quotaPricing) return item.source.capabilities.supportsPricing
  if (isModelPriceUnavailable(item.model)) {
    return false
  }

  return (
    item.source.kind !== MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT ||
    item.source.capabilities.supportsPricing
  )
}

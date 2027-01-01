import {
  MODEL_LIST_GROUP_SEMANTICS,
  type ModelListGroupSemantics,
} from "~/features/ModelList/catalog/modelManagementSources"
import { normalizeGroupNames } from "~/services/modelCatalog/groupFacts"
import {
  MODEL_GROUP_ACCESS_EVIDENCE_KINDS,
  type ModelCatalogModel,
  type ModelGroupAccessEvidence,
} from "~/services/modelCatalog/snapshot"
import { resolveModelGroupMultiplier } from "~/services/modelPricing/modelOffers"
import { hasPricingPlanRates } from "~/services/modelPricing/pricingRates"

export const MODEL_GROUP_ACCESS_STATES = {
  KNOWN: "known",
  PUBLISHED: "published",
  COMPATIBLE_PRICED_FALLBACK: "compatible-priced-fallback",
  UNKNOWN: "unknown",
  NOT_APPLICABLE: "not-applicable",
} as const

export type ModelGroupAccessState =
  (typeof MODEL_GROUP_ACCESS_STATES)[keyof typeof MODEL_GROUP_ACCESS_STATES]

export interface ModelGroupContext {
  accessState: ModelGroupAccessState
  supportedGroups: string[]
  usableGroups: string[]
  priceableGroups: string[]
}

/**
 * Arrays are confirmed action groups (including an explicit empty scope).
 * Model support alone can filter existing keys but cannot authorize creation.
 */
export type ModelActionGroups = string[] | { supportedGroups: string[] }

export interface ActiveModelGroupContext {
  activeUsableGroups: string[]
  activePriceableGroups: string[]
  actionGroups: string[]
}

/** Only confirmed memberships can constrain creation. Other support is for matching. */
export function modelActionGroups(
  { accessState, supportedGroups }: ModelGroupContext,
  active: ActiveModelGroupContext,
): ModelActionGroups | undefined {
  if (
    accessState === MODEL_GROUP_ACCESS_STATES.KNOWN ||
    accessState === MODEL_GROUP_ACCESS_STATES.PUBLISHED
  )
    return active.actionGroups
  if (
    accessState !== MODEL_GROUP_ACCESS_STATES.NOT_APPLICABLE &&
    supportedGroups.length
  )
    return { supportedGroups }
  return undefined
}

/** Only explicit group-access denial can hide a catalog row. */
export function isModelKnownUnavailable(context: ModelGroupContext): boolean {
  // Group names (including `all`) are literal access identities. New API's
  // pricing controller lets `all` through its catalog filter, but channel
  // selection still matches the actual group; catalog visibility grants no access.
  // https://github.com/QuantumNous/new-api/blob/v0.12.4/model/channel_cache.go
  // Preserve missing-support metadata conservatively.
  return (
    context.accessState === MODEL_GROUP_ACCESS_STATES.KNOWN &&
    context.usableGroups.length === 0 &&
    context.supportedGroups.length > 0
  )
}

interface ResolveActiveModelGroupContextParams {
  context: ModelGroupContext
  candidateGroups?: readonly string[]
  effectiveGroup?: string
}

/** Index source facts once, then project each model without price/access inference. */
export function createModelGroupResolver(params: {
  groupSemantics: ModelListGroupSemantics
  groupAccess: ModelGroupAccessEvidence
  groupRatios: Readonly<Record<string, number>>
}) {
  const groupsForEvidence = (evidence: ModelGroupAccessEvidence) =>
    new Set(
      evidence.kind === MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE
        ? normalizeGroupNames(evidence.usableGroups)
        : evidence.kind ===
            MODEL_GROUP_ACCESS_EVIDENCE_KINDS.COMPATIBLE_PRICED_FALLBACK
          ? normalizeGroupNames(evidence.candidateGroups)
          : [],
    )
  const sourceUsable = groupsForEvidence(params.groupAccess)
  return (
    model: Pick<
      ModelCatalogModel,
      "enable_groups" | "price_metadata" | "groupAccess" | "publishedOffers"
    >,
  ): ModelGroupContext => {
    const evidence = model.groupAccess ?? params.groupAccess
    // Directory membership permits browsing a route. It says nothing about
    // the signed-in account, whose keys still need a separate match.
    const published =
      params.groupSemantics === MODEL_LIST_GROUP_SEMANTICS.PUBLISHED_CATALOG
    const usable =
      evidence === params.groupAccess
        ? sourceUsable
        : groupsForEvidence(evidence)
    const supportedGroups = normalizeGroupNames(model.enable_groups)
    if (
      params.groupSemantics === MODEL_LIST_GROUP_SEMANTICS.NOT_APPLICABLE ||
      (!published &&
        evidence.kind === MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE)
    ) {
      return {
        accessState: MODEL_GROUP_ACCESS_STATES.NOT_APPLICABLE,
        supportedGroups,
        usableGroups: [],
        priceableGroups: [],
      }
    }
    const usableGroups = published
      ? supportedGroups
      : supportedGroups.filter((group) => usable.has(group))
    return {
      accessState: published
        ? MODEL_GROUP_ACCESS_STATES.PUBLISHED
        : evidence.kind === MODEL_GROUP_ACCESS_EVIDENCE_KINDS.UNAVAILABLE
          ? MODEL_GROUP_ACCESS_STATES.UNKNOWN
          : evidence.kind === MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE
            ? MODEL_GROUP_ACCESS_STATES.KNOWN
            : usableGroups.length
              ? MODEL_GROUP_ACCESS_STATES.COMPATIBLE_PRICED_FALLBACK
              : MODEL_GROUP_ACCESS_STATES.UNKNOWN,
      supportedGroups,
      usableGroups,
      priceableGroups: usableGroups.filter((group) => {
        const publishedOffer = model.publishedOffers?.find(
          (offer) =>
            offer.scope.kind !== "reference" && offer.scope.id === group,
        )
        if (
          publishedOffer?.pricingPlan &&
          !hasPricingPlanRates(publishedOffer.pricingPlan)
        ) {
          return false
        }
        return (
          resolveModelGroupMultiplier(model, group, params.groupRatios) !==
          undefined
        )
      }),
    }
  }
}

/** Resolves the current selection's usable, priceable, and action groups. */
export function resolveActiveModelGroupContext(
  params: ResolveActiveModelGroupContextParams,
): ActiveModelGroupContext {
  const candidates =
    params.candidateGroups === undefined
      ? null
      : new Set(normalizeGroupNames(params.candidateGroups))
  const activeUsableGroups = candidates
    ? params.context.usableGroups.filter((group) => candidates.has(group))
    : [...params.context.usableGroups]
  const priceable = new Set(params.context.priceableGroups)
  const activePriceableGroups = activeUsableGroups.filter((group) =>
    priceable.has(group),
  )
  const effectiveGroup = params.effectiveGroup?.trim()
  const actionGroups =
    effectiveGroup && activePriceableGroups.includes(effectiveGroup)
      ? [effectiveGroup]
      : activeUsableGroups

  return { activeUsableGroups, activePriceableGroups, actionGroups }
}

import { z } from "zod"

import { SITE_TYPES } from "~/constants/siteType"
import {
  MODEL_PRICING_RUNTIME_KEY_FALLBACKS,
  type ModelPricingCapability,
} from "~/services/apiAdapters/contracts/modelPricing"
import { fetchSub2ApiModelPlaza } from "~/services/apiService/sub2api/models/pricingCatalog"
import { createInvalidFormatError } from "~/services/modelCatalog/errors"
import {
  MODEL_GROUP_ACCESS_EVIDENCE_KINDS,
  type ModelCatalogSnapshot,
} from "~/services/modelCatalog/snapshot"
import {
  MODEL_LIST_SOURCE_KINDS,
  MODEL_PRICE_PRECISION_KINDS,
  MODEL_PRICING_BILLING_TYPES,
  MODEL_UNAVAILABLE_PRICE_REASONS,
  PUBLISHED_MODEL_OFFER_SCOPE_KINDS,
  type ModelPricing,
} from "~/services/modelList/pricingModel"
import { createModelListCatalogModel } from "~/services/modelList/pricingResponse"

import { applySub2ApiStationPrice } from "./stationPricing"

const catalogActionPolicy = {
  supportsGroupFiltering: true,
  supportsAccountSummary: true,
  supportsTokenCompatibility: true,
  supportsCredentialVerification: true,
  supportsBatchCredentialVerification: false,
  supportsCliVerification: true,
} as const

const rate = z.number().nonnegative().nullish()
const plazaSchema = z.object({
  groups: z.array(
    z.looseObject({
      id: z.number().int().positive(),
      name: z.string(),
      rate_multiplier: rate,
      user_rate_multiplier: rate,
      models: z.array(z.looseObject({ name: z.string().trim().min(1) })),
    }),
  ),
})

/** Plaza membership describes visible groups, independently of key ownership. */
export const sub2ApiPlazaPricing: ModelPricingCapability = {
  actionPolicy: catalogActionPolicy,
  cacheVersion: "plaza-1",
  runtimeKeyFallback: MODEL_PRICING_RUNTIME_KEY_FALLBACKS.MODEL_CATALOG,
  async fetchPricing(request) {
    return createSub2ApiPlazaCatalog(await fetchSub2ApiModelPlaza(request))
  },
}

/** Normalize the unprojected account plaza before any runtime-key fallback. */
export function createSub2ApiPlazaCatalog(
  response: unknown,
): ModelCatalogSnapshot {
  const plaza = plazaSchema.safeParse(response)
  if (!plaza.success) throw createInvalidFormatError()
  const models = new Map<string, ModelPricing>()
  const groupRatios: Record<string, number> = {}
  const candidateGroups = new Set<string>()
  for (const group of plaza.data.groups) {
    const id = String(group.id)
    if (candidateGroups.has(id)) throw createInvalidFormatError()
    candidateGroups.add(id)
    const multiplier = group.user_rate_multiplier ?? group.rate_multiplier
    if (multiplier != null) groupRatios[id] = multiplier
    for (const name of new Set(group.models.map((model) => model.name))) {
      const base = createModelListCatalogModel(
        { id: name },
        MODEL_UNAVAILABLE_PRICE_REASONS.PRICING_SOURCE_UNAVAILABLE,
      )
      const priced =
        multiplier == null
          ? undefined
          : applySub2ApiStationPrice(base, id, multiplier, {
              plaza: { groups: [group] },
            })
      const existing = models.get(name)
      const modelPricing =
        existing?.price_metadata?.precision ===
        MODEL_PRICE_PRECISION_KINDS.EXACT
          ? existing
          : (priced ?? existing ?? base)
      const label = group.name || id
      models.set(name, {
        ...modelPricing,
        enable_groups: [...(existing?.enable_groups ?? []), id],
        groupDisplayNames: { ...existing?.groupDisplayNames, [id]: label },
        publishedOffers: [
          ...(existing?.publishedOffers ?? []),
          {
            scope: {
              kind: PUBLISHED_MODEL_OFFER_SCOPE_KINDS.GROUP,
              id,
              label,
            },
            billingType:
              priced?.quota_type === MODEL_PRICING_BILLING_TYPES.PER_CALL
                ? MODEL_PRICING_BILLING_TYPES.PER_CALL
                : MODEL_PRICING_BILLING_TYPES.TOKEN,
            pricingPlan:
              priced?.price_metadata?.precision ===
              MODEL_PRICE_PRECISION_KINDS.EXACT
                ? priced.pricingPlan
                : undefined,
          },
        ],
      })
    }
  }
  return {
    success: true,
    data: [...models.values()],
    groupRatios,
    groupAccess: {
      kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.COMPATIBLE_PRICED_FALLBACK,
      candidateGroups: [...candidateGroups],
    },
    model_list_source: {
      kind: MODEL_LIST_SOURCE_KINDS.USER_SCOPED,
      provider: SITE_TYPES.SUB2API,
      supportsPricing: true,
      actionPolicy: catalogActionPolicy,
    },
  }
}

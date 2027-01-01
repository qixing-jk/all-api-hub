import { SITE_TYPES } from "~/constants/siteType"
import {
  APIONE_MODELS_PATH,
  APIONE_ORIGIN,
} from "~/services/accountSiteDefinitions/identifiers"
import type { ModelPricingCapability } from "~/services/apiAdapters/contracts/modelPricing"
import { fetchSquare } from "~/services/apiService/apione/catalog"
import {
  MODEL_GROUP_ACCESS_EVIDENCE_KINDS as access,
  type ModelCatalogModel,
  type ModelCatalogSnapshot,
} from "~/services/modelCatalog/snapshot"
import {
  MODEL_PRICING_BILLING_TYPES as billing,
  MODEL_CATALOG_SCOPES,
  MODEL_LIST_SOURCE_KINDS,
  MODEL_PRICE_SOURCE_KINDS,
  MODEL_PRICE_PRECISION_KINDS as precision,
  PUBLISHED_MODEL_OFFER_SCOPE_KINDS,
  MODEL_UNAVAILABLE_PRICE_REASONS as unavailable,
  type PublishedModelOffer,
} from "~/services/modelList/pricingModel"
import {
  PRICING_USAGE_MODES as mode,
  PRICING_GROUP_MULTIPLIERS,
} from "~/services/modelPricing/pricingConstants"
import type { PricingPlan } from "~/services/modelPricing/pricingPlan"
import { scalePricingRates } from "~/services/modelPricing/pricingRates"
import { createModelDisplayLabel as label } from "~/services/models/modelDisplayFacts"

import { squarePlan } from "./pricing"

const MEDIA_FAMILIES = {
  Image: "image",
  Video: "video",
  Audio: "audio",
} as const

/** APIONE's /v1/videos and speech protocols have no matching generation probe. */
function modelChecks(
  family?: string,
): Pick<ModelCatalogModel, "supported_endpoint_types" | "verification"> {
  switch (family) {
    case MEDIA_FAMILIES.Image:
      return {
        supported_endpoint_types: ["/v1/images/generations"],
        verification: { supportsCliVerification: false },
      }
    case MEDIA_FAMILIES.Video:
    case MEDIA_FAMILIES.Audio:
      return {
        supported_endpoint_types:
          family === MEDIA_FAMILIES.Video ? ["/v1/videos"] : [],
        verification: { supportsCliVerification: false, modelsOnly: true },
      }
    default:
      return { supported_endpoint_types: [] }
  }
}

/** Public offers do not establish which group a personal key can use. */
export const apioneModelPricing: ModelPricingCapability = {
  cacheVersion: "model-actions-v1",
  runtimeKeyFallback: "account-pricing",
  async fetchPricing(request) {
    return buildApioneCatalog(await fetchSquare(request))
  },
}

type Square = Awaited<ReturnType<typeof fetchSquare>>

/** Explicit token cards show base rates. Their API dialog quotes are read-only references. */
function referenceOffers(
  plan: PricingPlan,
  groups: Square[number]["groups"],
): PublishedModelOffer[] {
  return groups.map(({ id, label, ratio }) => ({
    scope: { kind: PUBLISHED_MODEL_OFFER_SCOPE_KINDS.REFERENCE, id, label },
    billingType: billing.TOKEN,
    pricingPlan: {
      ...plan,
      groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
      rates: scalePricingRates(plan.rates, ratio),
      rules: plan.rules.map((rule) => ({
        ...rule,
        rates: scalePricingRates(rule.rates, ratio),
      })),
    },
  }))
}

/** The square lists group minima for ordinary tokens and unadjusted media rates. */
function projectModel({
  id,
  name,
  owner,
  family,
  available,
  price,
  groups,
}: Square[number]): ModelCatalogModel {
  const url = APIONE_ORIGIN + APIONE_MODELS_PATH + "/" + encodeURIComponent(id)
  const plan = squarePlan(price, url)
  const tokens = plan?.usageMode === mode.TOKENS
  const offers = tokens && !price?.billingMode ? groups : []
  const rates = plan?.rates
  return {
    model_name: id,
    display_name: name,
    owner_by: owner,
    ...(available === undefined ? {} : { availability: { available } }),
    quota_type:
      !plan || tokens || plan.usageMode === mode.VIDEO
        ? billing.TOKEN
        : billing.PER_CALL,
    model_ratio: 0,
    completion_ratio: 1,
    model_price: 0,
    enable_groups: offers.map((group) => group.id),
    ...(offers.length
      ? {
          groupDisplayNames: Object.fromEntries(
            offers.map((group) => [group.id, group.label]),
          ),
        }
      : { groupAccess: { kind: access.NOT_APPLICABLE } }),
    ...modelChecks(family),
    presentation: {
      summaryFacts: [
        {
          type: "text",
          label: label("displayFacts.catalogScope", "Catalog scope"),
          value: label(
            "displayFacts.providerReferenceCatalog",
            "Full site catalogue",
          ),
        },
      ],
    },
    pricingPlan: plan,
    ...(tokens && price?.billingMode && groups.length
      ? { publishedOffers: referenceOffers(plan, groups) }
      : {}),
    ...(tokens && rates
      ? {
          token_price_usd_per_million: {
            input: rates.input?.amount,
            output: rates.output?.amount,
            cache_read: rates.cacheRead?.amount,
            cache_write: rates.cacheWrite?.amount,
            cache_write_1h: rates.cacheWrite1h?.amount,
          },
        }
      : {}),
    price_metadata: {
      source: MODEL_PRICE_SOURCE_KINDS.PROVIDER_CATALOG,
      source_url: url,
      ...(plan
        ? { precision: precision.EXACT }
        : {
            precision: precision.UNAVAILABLE,
            unavailable_reason: price?.billingMode
              ? unavailable.UNSUPPORTED_RULE
              : unavailable.OFFICIAL_PRICE_MISSING,
            billing_mode_known: false,
          }),
    },
  }
}

/** Project the public square into the same snapshot for live and replayed data. */
export function buildApioneCatalog(models: Square): ModelCatalogSnapshot {
  const groupRatios = Object.fromEntries(
    models.flatMap(({ groups }) => groups.map(({ id, ratio }) => [id, ratio])),
  )
  return {
    success: true,
    groupAccess: {
      kind: access.COMPATIBLE_PRICED_FALLBACK,
      candidateGroups: Object.keys(groupRatios),
    },
    groupRatios,
    data: models.map(projectModel),
    model_list_source: {
      kind: MODEL_LIST_SOURCE_KINDS.PROVIDER_CATALOG,
      provider: SITE_TYPES.APIONE,
      catalogScope: MODEL_CATALOG_SCOPES.PROVIDER,
      supportsPricing: true,
      supportsRuntimeModelList: false,
      actionPolicy: {
        supportsGroupFiltering: true,
        supportsAccountSummary: false,
      },
    },
  }
}

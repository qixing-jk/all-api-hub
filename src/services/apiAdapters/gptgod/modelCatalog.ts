import { SITE_TYPES } from "~/constants/siteType"
import {
  GPTGOD_CREDIT_ASSET,
  GPTGOD_DISPLAY_NAME,
  GPTGOD_WEB_ORIGIN,
} from "~/services/accountSiteDefinitions/identifiers"
import type { ProviderModelCatalogCapability } from "~/services/apiAdapters/contracts/providerModelCatalog"
import { GPTGOD_ENDPOINTS } from "~/services/apiService/gptgod/constants"
import { fetchGptGodPublicCatalog } from "~/services/apiService/gptgod/publicCatalog"
import { invalidGptGodResponse } from "~/services/apiService/gptgod/transport"
import { createAccountBoundCatalogActionPolicy } from "~/services/modelList/catalogActionPolicy"
import {
  MODEL_LIST_PRICING_KINDS,
  type PublishedModelOffer,
  type PublishedUnitPrice,
} from "~/services/modelList/pricingModel"
import type {
  ProviderModelCatalogModel,
  ProviderModelCatalogPricingResponse,
} from "~/services/modelList/providerCatalogAdmission"
import { TOKENS_PER_MILLION } from "~/services/modelPricing/pricingConstants"
import {
  QUOTA_COMPARISON_SCOPES,
  QUOTA_ROUNDING_MODES,
  quotaTokenRates,
  type QuotaPricingPlan,
} from "~/services/modelPricing/quotaPricing"
import { MODEL_VENDOR_EVIDENCE_KINDS } from "~/services/models/modelDescriptor"
import { isRecord } from "~/utils/core/object"

const catalogActionPolicy = {
  ...createAccountBoundCatalogActionPolicy({
    hasAccountContext: false,
  }),
  supportsGroupFiltering: true,
} as const

const priceUrl = `${GPTGOD_WEB_ORIGIN}/token/price`
const asset = { kind: "quota", ...GPTGOD_CREDIT_ASSET } as const
type Catalog = Awaited<ReturnType<typeof fetchGptGodPublicCatalog>>
const amount = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : undefined
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "")

const positiveMultiplier = (value: unknown) => amount(value) || 1

/** The console presents official rates as the site's charged credits. */
function tokenRates(
  price: Record<string, unknown>,
  multiplier: number,
): QuotaPricingPlan["rates"] {
  const rate = (raw: unknown) => {
    const value = amount(raw)
    const scaled = value === undefined ? undefined : amount(value * multiplier)
    return scaled === undefined
      ? undefined
      : { amount: scaled, per: TOKENS_PER_MILLION }
  }
  const cached = amount(price.cached_credits)
  const input = rate(price.input_credits)
  const output = rate(price.output_credits)
  const cacheRead =
    cached !== undefined && cached > 0 ? rate(cached) : undefined
  return {
    ...(input && { input }),
    ...(output && { output }),
    ...(cacheRead && { cacheRead }),
  }
}

/** A group code chooses a schedule, not a multiplier on a common base price. */
function groupPrices(
  price: Record<string, unknown>,
  groupMultiplier: number,
): PublishedUnitPrice[] {
  const modelMultiplier = positiveMultiplier(price.multiplier)
  const multiplier = modelMultiplier * groupMultiplier
  if (price.billing_type === "official") {
    const tiers =
      Array.isArray(price.tiers) && price.tiers.length ? price.tiers : undefined
    const rows: unknown[] = tiers ?? [price]
    return rows.flatMap((row): PublishedUnitPrice[] => {
      if (!isRecord(row) || (tiers && amount(row.min) === undefined)) return []
      const rates = tokenRates(row, multiplier)
      const max = amount(row.max)
      const condition = max === undefined ? `≥${row.min}` : `${row.min}–${max}`
      return (["input", "output", "cacheRead"] as const).flatMap((meter) => {
        const rate = rates[meter]
        return rate
          ? [
              {
                asset,
                meter,
                unit: "token" as const,
                ...rate,
                ...(tiers && { condition }),
              },
            ]
          : []
      })
    })
  }
  const value = amount(price.input_price)
  if (value === undefined) return []
  if (price.billing_type === "token")
    return [
      {
        asset,
        meter: "input",
        unit: "token",
        amount: value * TOKENS_PER_MILLION * multiplier,
        per: TOKENS_PER_MILLION,
      },
    ]
  if (
    price.billing_type !== "times" ||
    (price.price_unit !== undefined && price.price_unit !== "second")
  )
    return []
  // The console rounds the model charge before applying the group multiplier.
  const charge = Math.ceil(
    Math.ceil(value * modelMultiplier - 1e-9) * groupMultiplier - 1e-9,
  )
  return [
    price.price_unit === "second"
      ? { asset, meter: "videoSeconds", unit: "second", amount: charge, per: 1 }
      : { asset, meter: "request", unit: "request", amount: charge, per: 1 },
  ]
}

/** Preserve directory membership even when individual details fail to load. */
function indexGroups(groups: Catalog["groups"]) {
  return groups.map(({ summary, detail }) => {
    const prices = new Map<string, Record<string, unknown>>()
    for (const price of detail?.pricing ?? []) {
      if (isRecord(price)) prices.set(text(price.model), price)
    }
    return {
      scope: {
        kind: "route" as const,
        id: summary.code,
        label: text(summary.name) || summary.code,
      },
      members: new Set(summary.models),
      preferred: summary.is_default === 1 || summary.is_default === true,
      multiplier: positiveMultiplier(detail?.multiplier),
      prices,
    }
  })
}

/** Only flat official rates have enough evidence for a workload quote. */
function modelOffers(groups: ReturnType<typeof indexGroups>, id: string) {
  return groups.flatMap(
    ({
      scope,
      members,
      preferred,
      prices,
      multiplier,
    }): PublishedModelOffer[] => {
      if (!members.has("*") && !members.has(id)) return []
      const price = prices.get(id)
      const publishedUnitPrices = price ? groupPrices(price, multiplier) : []
      const first = publishedUnitPrices[0]
      const offer: PublishedModelOffer = {
        scope,
        billingType: first?.unit === "request" ? 1 : 0,
        billingModeKnown: first?.unit === "request" || first?.unit === "token",
        publishedUnitPrices,
      }
      if (first) offer.browsePriority = preferred ? 0 : 1
      if (first && !first.condition && price?.billing_type === "official") {
        offer.quotaPricing = {
          unit: GPTGOD_CREDIT_ASSET,
          rates: quotaTokenRates(publishedUnitPrices, GPTGOD_CREDIT_ASSET.id),
          adjustments: [],
          comparisonScope: QUOTA_COMPARISON_SCOPES.Unit,
          rounding: QUOTA_ROUNDING_MODES.None,
          sourceUrl: priceUrl,
        }
      }
      return [offer]
    },
  )
}

/** Public group prices are reference schedules and do not establish account or key access. */
export const gptGodProviderModelCatalog: ProviderModelCatalogCapability = {
  actionPolicy: catalogActionPolicy,
  source: {
    id: "gptgod-public-models-v8",
    provider: SITE_TYPES.GPTGOD,
    displayName: GPTGOD_DISPLAY_NAME,
    cacheTtlMs: 5 * 60 * 1000,
    catalogUrl: priceUrl,
  },
  selectedAccountActionPolicy: {
    supportsTokenCompatibility: true,
    supportsCredentialVerification: true,
    supportsBatchCredentialVerification: true,
    supportsCliVerification: true,
  },
  async fetchPricing({ abortSignal }) {
    return createGptGodCatalog(await fetchGptGodPublicCatalog(abortSignal))
  },
}

/** Project the anonymous group schedules for both the live and replayed catalog. */
export function createGptGodCatalog({
  models,
  groups,
}: Catalog): ProviderModelCatalogPricingResponse {
  const indexed = indexGroups(groups)
  const data = new Map<string, ProviderModelCatalogModel>()
  for (const model of models) {
    if (!isRecord(model) || !text(model.model))
      throw invalidGptGodResponse(GPTGOD_ENDPOINTS.Models)
    const id = text(model.model)
    const vendor = text(model.vendor)
    const description = text(model.desc)
    const publishedOffers = modelOffers(indexed, id)
    const groupDisplayNames = Object.fromEntries(
      publishedOffers.map(({ scope }) => [scope.id, scope.label]),
    )
    const preferred =
      publishedOffers.find((o) => o.browsePriority === 0) ??
      publishedOffers.find((o) => o.browsePriority !== undefined)
    data.set(id, {
      model_name: id,
      ...(description && { model_description: description }),
      ...(vendor && {
        vendorEvidence: {
          kind: MODEL_VENDOR_EVIDENCE_KINDS.Publisher,
          name: vendor,
        },
      }),
      ...(description && { presentation: { descriptionInDetails: true } }),
      publishedOffers,
      quota_type: preferred?.billingType ?? 0,
      model_ratio: 0,
      model_price: 0,
      completion_ratio: 1,
      enable_groups: Object.keys(groupDisplayNames),
      groupDisplayNames,
      supported_endpoint_types: [],
      // No single comparable rate represents all the published group schedules.
      price_metadata: {
        source: "provider-catalog",
        precision: "unavailable",
        billing_mode_known: preferred?.billingModeKnown ?? false,
        unavailable_reason: preferred
          ? "pricing-rules-unavailable"
          : "official-price-missing",
        source_url: priceUrl,
      },
    })
  }
  return {
    data: [...data.values()],
    groupRatios: {},
    groupAccess: { kind: "not-applicable" },
    success: true,
    model_list_source: {
      kind: "provider-catalog",
      provider: SITE_TYPES.GPTGOD,
      catalogScope: "provider",
      offerScopeKind: "route",
      pricingKind: MODEL_LIST_PRICING_KINDS.Quota,
      supportsPricing: true,
      supportsRuntimeModelList: false,
      actionPolicy: catalogActionPolicy,
    },
  }
}

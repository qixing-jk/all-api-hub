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
import { MODEL_LIST_PRICING_KINDS } from "~/services/modelList/pricingModel"
import type {
  ProviderModelCatalogModel,
  ProviderModelCatalogPricingResponse,
} from "~/services/modelList/providerCatalogAdmission"
import { TOKENS_PER_MILLION } from "~/services/modelPricing/pricingConstants"
import type { QuotaPricingPlan } from "~/services/modelPricing/quotaPricing"
import { MODEL_VENDOR_EVIDENCE_KINDS } from "~/services/models/modelDescriptor"
import {
  createModelDisplayLabel,
  MODEL_DISPLAY_FACT_TYPES,
  type ModelDisplayFact,
  type ModelPriceTableEntry,
  type ModelPublishedGroupRate,
} from "~/services/models/modelDisplayFacts"
import { isRecord } from "~/utils/core/object"

const priceUrl = `${GPTGOD_WEB_ORIGIN}/token/price`
const groupPriceLabel = createModelDisplayLabel(
  "displayFacts.publishedGroupRates",
  "Published group rates",
)
const groupLabel = createModelDisplayLabel("displayFacts.pricingGroup", "Group")
const amount = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : undefined
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "")

type GroupPrices = {
  entries: ModelPriceTableEntry[]
  publishedRate?: ModelPublishedGroupRate
  preferredRate?: boolean
}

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

/** Index published group membership and rates independently. */
function indexGroupPrices(
  groups: Awaited<ReturnType<typeof fetchGptGodPublicCatalog>>["groups"],
) {
  const byModel = new Map<string, GroupPrices>()
  const membership = new Map<string, { name: string; members: Set<unknown> }>()
  for (const { summary: group, detail } of groups) {
    const groupId = group.code
    const name = text(group.name) || groupId
    const members = new Set(group.models)
    membership.set(groupId, { name, members })
    if (!detail) continue
    const groupMultiplier = positiveMultiplier(detail.multiplier)
    const isDefault = group.is_default === 1 || group.is_default === true
    for (const price of detail.pricing) {
      if (!isRecord(price)) continue
      const id = text(price.model)
      if (!id || (!members.has("*") && !members.has(id))) continue
      const prices: GroupPrices = byModel.get(id) ?? {
        entries: [],
      }
      const start = prices.entries.length
      const modelMultiplier = positiveMultiplier(price.multiplier)
      const multiplier = modelMultiplier * groupMultiplier
      if (price.billing_type === "official") {
        const tiered = Array.isArray(price.tiers) && price.tiers.length > 0
        const rows: unknown[] = tiered ? (price.tiers as unknown[]) : [price]
        for (const row of rows) {
          if (!isRecord(row) || (tiered && amount(row.min) === undefined))
            continue
          const rates = tokenRates(row, multiplier)
          if (!Object.values(rates).some(Boolean)) continue
          const max = amount(row.max)
          const range = max === undefined ? `≥${row.min}` : `${row.min}–${max}`
          prices.entries.push({
            groupId,
            label: { fallback: tiered ? `${name} · ${range}` : name },
            quota: {
              asset: GPTGOD_CREDIT_ASSET,
              unit: "token",
              tokenRates: rates,
              ...(tiered && { conditional: true }),
            },
          })
        }
      } else {
        const value = amount(price.input_price)
        if (value !== undefined && price.billing_type === "token")
          prices.entries.push({
            groupId,
            label: { fallback: name },
            quota: {
              asset: GPTGOD_CREDIT_ASSET,
              amount: value * TOKENS_PER_MILLION * multiplier,
              unit: "token",
            },
          })
        if (
          value !== undefined &&
          price.billing_type === "times" &&
          (price.price_unit === undefined || price.price_unit === "second")
        )
          prices.entries.push({
            groupId,
            label: { fallback: name },
            quota: {
              asset: GPTGOD_CREDIT_ASSET,
              // The console rounds the per-model charge before applying the group rate.
              amount: Math.ceil(
                Math.ceil(value * modelMultiplier - 1e-9) * groupMultiplier -
                  1e-9,
              ),
              unit: price.price_unit === "second" ? "second" : "request",
            },
          })
      }
      const rate = prices.entries[start]
      if (
        rate &&
        "quota" in rate &&
        (!prices.publishedRate || (isDefault && !prices.preferredRate))
      ) {
        prices.publishedRate = {
          groupId,
          group: rate.label,
          ...rate.quota,
        }
        prices.preferredRate = isDefault
      }
      byModel.set(id, prices)
    }
  }
  return { byModel, membership }
}

/** Public group prices are reference schedules and do not establish account or key access. */
export const gptGodProviderModelCatalog: ProviderModelCatalogCapability = {
  source: {
    id: "gptgod-public-models-v6",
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
}: Awaited<
  ReturnType<typeof fetchGptGodPublicCatalog>
>): ProviderModelCatalogPricingResponse {
  const { byModel, membership } = indexGroupPrices(groups)
  const data = new Map<string, ProviderModelCatalogModel>()
  for (const model of models) {
    if (!isRecord(model) || !text(model.model))
      throw invalidGptGodResponse(GPTGOD_ENDPOINTS.Models)
    const id = text(model.model)
    const vendor = text(model.vendor)
    const description = text(model.desc)
    const price = byModel.get(id)
    const groupDisplayNames = Object.fromEntries(
      [...membership].flatMap(([groupId, { name, members }]) =>
        members.has("*") || members.has(id) ? [[groupId, name]] : [],
      ),
    )
    const facts: ModelDisplayFact[] = []
    if (price?.entries.length)
      facts.push({
        type: MODEL_DISPLAY_FACT_TYPES.PriceTable,
        label: groupLabel,
        entries: price.entries,
      })
    data.set(id, {
      model_name: id,
      ...(description && { model_description: description }),
      ...(vendor && {
        vendorEvidence: {
          kind: MODEL_VENDOR_EVIDENCE_KINDS.Publisher,
          name: vendor,
        },
      }),
      ...((facts.length || description) && {
        presentation: {
          ...(description && { descriptionInDetails: true }),
          ...(price?.publishedRate && { publishedRate: price.publishedRate }),
          ...(facts.length && {
            sections: [{ id: "group-prices", label: groupPriceLabel, facts }],
          }),
        },
      }),
      quota_type: 0,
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
        unavailable_reason: facts.length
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
      pricingKind: MODEL_LIST_PRICING_KINDS.Quota,
      supportsPricing: true,
      supportsRuntimeModelList: false,
      actionPolicy: {
        ...createAccountBoundCatalogActionPolicy({
          hasAccountContext: false,
        }),
        supportsGroupFiltering: true,
      },
    },
  }
}

import { CURRENCIES, DEFAULT_USD_TO_CNY_RATE } from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import type { ModelPricingCapability } from "~/services/apiAdapters/contracts/modelPricing"
import { WEIWAN_ENDPOINTS } from "~/services/apiService/weiwan/constants"
import {
  fetchWeiwanEnvelope,
  resolveWeiwanOrigin,
} from "~/services/apiService/weiwan/transport"
import {
  MODEL_GROUP_ACCESS_EVIDENCE_KINDS,
  type ModelCatalogSnapshot,
} from "~/services/modelCatalog/snapshot"
import {
  MODEL_LIST_PRICING_KINDS,
  MODEL_LIST_SOURCE_KINDS,
  MODEL_PRICE_PRECISION_KINDS,
  MODEL_PRICE_SOURCE_KINDS,
  MODEL_UNAVAILABLE_PRICE_REASONS,
  type ModelPricing,
} from "~/services/modelList/pricingModel"
import {
  PRICE_RATE_UNITS,
  PRICING_GROUP_MULTIPLIERS,
  PRICING_SOURCE_KINDS,
  PRICING_USAGE_MODES,
} from "~/services/modelPricing/pricingConstants"
import {
  createModelDisplayLabel,
  MODEL_DISPLAY_FACT_LABELS,
  MODEL_DISPLAY_FACT_TYPES,
  MODEL_DISPLAY_PRICE_UNITS,
} from "~/services/models/modelDisplayFacts"
import { isRecord } from "~/utils/core/object"

type WeiwanModelRate = {
  price: number | null
  pricePerCall: number | null
  tier: string | null
  ambiguous: boolean
  ambiguousPerCall: boolean
}

/** Preserve only model identifiers supported by the native storefront payload. */
function readWeiwanModelRates(value: unknown) {
  if (!isRecord(value) || !Array.isArray(value.models)) return null
  const modelNames = [
    ...new Set(
      value.models.filter(
        (name): name is string =>
          typeof name === "string" && name.trim() !== "",
      ),
    ),
  ]
  const rates = new Map<string, WeiwanModelRate>()
  if (Array.isArray(value.model_pricing)) {
    for (const entry of value.model_pricing) {
      if (!isRecord(entry) || typeof entry.id !== "string") continue
      const price = entry.price_milli_cny
      const current = rates.get(entry.id) ?? {
        price: null,
        pricePerCall: null,
        tier: null,
        ambiguous: false,
        ambiguousPerCall: false,
      }
      if (entry.tier === "standard" || entry.tier === "premium") {
        current.tier = entry.tier
      }
      if (!Number.isSafeInteger(price) || (price as number) < 0) {
        current.ambiguous = true
      } else if (current.price !== null && current.price !== price) {
        current.ambiguous = true
      } else {
        current.price = price as number
      }
      if (
        typeof entry.price_per_call === "number" &&
        Number.isFinite(entry.price_per_call) &&
        entry.price_per_call >= 0
      ) {
        if (
          current.pricePerCall !== null &&
          current.pricePerCall !== entry.price_per_call
        )
          current.ambiguousPerCall = true
        else current.pricePerCall = entry.price_per_call
      }
      rates.set(entry.id, current)
    }
  }
  return { modelNames, rates, unit: value.unit }
}

/** Keep the published CNY amount alongside the legacy USD price. */
function buildWeiwanPricing(service: unknown, sourceUrl: string) {
  const parsed = readWeiwanModelRates(service)
  if (!parsed) return null
  const host = new URL(sourceUrl).hostname
  const showsNativeTiers = host === "mujian.online" || host === "manliao.cyou"
  const data: ModelPricing[] = parsed.modelNames.map((model_name) => {
    const rate = parsed.rates.get(model_name)
    const priced =
      rate?.price !== null &&
      rate?.price !== undefined &&
      rate.price > 0 &&
      !rate.ambiguous
    const { unit } = parsed
    const perCallPrice = rate?.ambiguousPerCall ? null : rate?.pricePerCall
    const summaryFacts = []
    if (
      typeof perCallPrice === "number" &&
      Number.isFinite(perCallPrice) &&
      perCallPrice > 0 &&
      typeof unit === "string" &&
      unit.trim()
    ) {
      summaryFacts.push({
        type: MODEL_DISPLAY_FACT_TYPES.Text,
        label: MODEL_DISPLAY_FACT_LABELS.NativeRequestPrice,
        value: `${perCallPrice} ${unit}`,
        unit: MODEL_DISPLAY_PRICE_UNITS.Request,
      } as const)
      if (rate?.price === 0 && host === "weiwan.me") {
        summaryFacts.push({
          type: MODEL_DISPLAY_FACT_TYPES.Text,
          label: createModelDisplayLabel("displayFacts.timeCard", "Time card"),
          value: createModelDisplayLabel(
            "displayFacts.timeCardUnlimitedCalls",
            "Unlimited calls while active",
          ),
        } as const)
      }
    }
    if (showsNativeTiers && rate?.tier) {
      summaryFacts.push({
        type: MODEL_DISPLAY_FACT_TYPES.Text,
        label: createModelDisplayLabel("displayFacts.tier", "Tier"),
        value: rate.tier === "standard" ? "普通档" : "较强档",
      } as const)
    }
    return {
      model_name,
      quota_type: 1,
      model_ratio: 0,
      model_price: priced ? rate.price! / 1000 / DEFAULT_USD_TO_CNY_RATE : 0,
      ...(priced
        ? {
            pricingPlan: {
              usageMode: PRICING_USAGE_MODES.REQUEST,
              rates: {
                request: {
                  amount: rate.price! / 1000,
                  currency: CURRENCIES.CNY,
                  unit: PRICE_RATE_UNITS.REQUEST,
                  per: 1,
                },
              },
              groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
              source: { kind: PRICING_SOURCE_KINDS.CATALOG, url: sourceUrl },
              rules: [],
              issues: [],
            },
          }
        : {}),
      ...(summaryFacts.length > 0
        ? { presentation: { summaryLayout: "inline" as const, summaryFacts } }
        : {}),
      completion_ratio: 1,
      enable_groups: [],
      supported_endpoint_types: ["openai"],
      price_metadata: priced
        ? {
            source: MODEL_PRICE_SOURCE_KINDS.PROVIDER_CATALOG,
            precision: MODEL_PRICE_PRECISION_KINDS.EXACT,
            usd_to_cny_rate: DEFAULT_USD_TO_CNY_RATE,
            source_url: sourceUrl,
          }
        : {
            source: MODEL_PRICE_SOURCE_KINDS.NONE,
            precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
            unavailable_reason: rate?.ambiguous
              ? MODEL_UNAVAILABLE_PRICE_REASONS.PRICING_RULES_UNAVAILABLE
              : MODEL_UNAVAILABLE_PRICE_REASONS.OFFICIAL_PRICE_MISSING,
            source_url: sourceUrl,
          },
    }
  })
  return data
}

/** Project the same storefront response for account reads and offline pricing audits. */
export function createWeiwanCatalog(
  payload: unknown,
  sourceUrl: string,
): ModelCatalogSnapshot {
  const data = isRecord(payload)
    ? buildWeiwanPricing(payload.service, sourceUrl)
    : null
  if (!data) throw new Error("Invalid Weiwan storefront model pricing")
  return {
    success: true,
    data,
    groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE },
    groupRatios: {},
    model_list_source: {
      kind: MODEL_LIST_SOURCE_KINDS.PROVIDER_CATALOG,
      provider: SITE_TYPES.WEIWAN,
      supportsPricing: true,
      pricingKind: MODEL_LIST_PRICING_KINDS.Currency,
      pricingCurrency: CURRENCIES.CNY,
      actionPolicy: {
        supportsGroupFiltering: false,
        supportsAccountSummary: true,
        supportsTokenCompatibility: false,
        supportsCredentialVerification: false,
        supportsBatchCredentialVerification: false,
        supportsCliVerification: false,
      },
    },
  }
}

export const weiwanModelPricing: ModelPricingCapability = {
  cacheVersion: "native-request-cny-v2",
  async fetchPricing(request) {
    const body = await fetchWeiwanEnvelope(request, WEIWAN_ENDPOINTS.Storefront)
    return createWeiwanCatalog(body.data, resolveWeiwanOrigin(request) + "/")
  },
}

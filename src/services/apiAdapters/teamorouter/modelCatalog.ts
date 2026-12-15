import { CURRENCIES } from "~/constants/money"
import {
  SITE_TYPES,
  TEAMO_ROUTER_DISPLAY_NAME,
} from "~/services/accountSiteDefinitions/identifiers"
import { fetchOpenAICompatibleModelIds } from "~/services/aiApi/openaiCompatible"
import type { ModelCatalogCapability } from "~/services/apiAdapters/contracts/modelCatalog"
import {
  MODEL_PRICING_RUNTIME_KEY_FALLBACKS,
  type ModelPricingCapability,
} from "~/services/apiAdapters/contracts/modelPricing"
import type { ProviderModelCatalogCapability } from "~/services/apiAdapters/contracts/providerModelCatalog"
import {
  TEAMO_ROUTER_BILLING_MODES,
  TEAMO_ROUTER_ENDPOINTS,
} from "~/services/apiService/teamorouter/constants"
import {
  buildTeamorouterPricingPlan,
  parseTeamorouterPriceTable,
  type TeamorouterPriceTableEntry,
} from "~/services/apiService/teamorouter/models"
import { fetchTeamorouterPayload } from "~/services/apiService/teamorouter/transport"
import {
  API_DIRECT_REQUEST_REASONS,
  type ApiServiceRequest,
} from "~/services/apiTransport/type"
import {
  MODEL_GROUP_ACCESS_EVIDENCE_KINDS,
  type ModelCatalogSnapshot,
} from "~/services/modelCatalog/snapshot"
import {
  MODEL_CATALOG_SCOPES,
  MODEL_LIST_SOURCE_KINDS,
  MODEL_PRICE_PRECISION_KINDS,
  MODEL_PRICE_SOURCE_KINDS,
  MODEL_UNAVAILABLE_PRICE_REASONS,
  type ModelPriceMetadata,
  type ProductCanonicalModel,
} from "~/services/modelList/pricingModel"
import { PRICING_METERS } from "~/services/modelPricing/pricingConstants"
import type { PriceMeter } from "~/services/modelPricing/pricingPlan"
import {
  MODEL_VENDOR_EVIDENCE_KINDS,
  normalizeModelDescriptors,
  type ModelDescriptor,
} from "~/services/models/modelDescriptor"
import {
  createModelDisplayLabel,
  MODEL_DISPLAY_FACT_LABELS,
  MODEL_DISPLAY_FACT_TYPES,
  MODEL_DISPLAY_PRICE_UNITS,
  type ModelDisplayFact,
  type ModelDisplayPriceUnit,
} from "~/services/models/modelDisplayFacts"
import { AuthTypeEnum } from "~/types"

const PRICING_CACHE_VERSION = "structured-pricing-v2"
const PROVIDER_CATALOG_SOURCE_ID = `teamorouter-public-${PRICING_CACHE_VERSION}`
const PROVIDER_CATALOG_CACHE_TTL_MS = 10 * 60 * 1000
/** The price table is provider-wide and public; this is its canonical fetch. */
const PUBLIC_ORIGIN = "https://teamorouter.com"

/** Official reference labels and units stay together for every published meter. */
const OFFICIAL_TOKEN_PRICE_FIELDS = {
  [PRICING_METERS.INPUT]: {
    label: createModelDisplayLabel(
      "displayFacts.officialPrices.input",
      "Official input price",
    ),
    unit: MODEL_DISPLAY_PRICE_UNITS.MillionInputTokens,
  },
  [PRICING_METERS.OUTPUT]: {
    label: createModelDisplayLabel(
      "displayFacts.officialPrices.output",
      "Official output price",
    ),
    unit: MODEL_DISPLAY_PRICE_UNITS.MillionOutputTokens,
  },
  [PRICING_METERS.CACHE_READ]: {
    label: createModelDisplayLabel(
      "displayFacts.officialPrices.cacheRead",
      "Official cache read price",
    ),
    unit: MODEL_DISPLAY_PRICE_UNITS.MillionCachedInputTokens,
  },
  [PRICING_METERS.CACHE_WRITE]: {
    label: createModelDisplayLabel(
      "displayFacts.officialPrices.cacheWrite",
      "Official cache write price",
    ),
    unit: MODEL_DISPLAY_PRICE_UNITS.MillionCacheWriteTokens,
  },
  [PRICING_METERS.CACHE_WRITE1H]: {
    label: createModelDisplayLabel(
      "displayFacts.officialPrices.cacheWrite1h",
      "Official one-hour cache write price",
    ),
    unit: MODEL_DISPLAY_PRICE_UNITS.MillionCacheWriteOneHourTokens,
  },
  [PRICING_METERS.IMAGE_INPUT]: {
    label: createModelDisplayLabel(
      "displayFacts.officialPrices.imageInput",
      "Official image input price",
    ),
    unit: MODEL_DISPLAY_PRICE_UNITS.MillionImageTokens,
  },
} satisfies Partial<
  Record<
    PriceMeter,
    {
      label: ReturnType<typeof createModelDisplayLabel>
      unit: ModelDisplayPriceUnit
    }
  >
>

type PriceMeterWithLabel = keyof typeof OFFICIAL_TOKEN_PRICE_FIELDS

/** Builds the cited public price-table URL for one deployment origin. */
function pricingSourceUrl(origin: string): string {
  return `${origin}${TEAMO_ROUTER_ENDPOINTS.ModelPricing}`
}

/** Official rates are reference facts, so they never become a charged rate. */
function officialPriceFacts(
  entry: TeamorouterPriceTableEntry,
): ModelDisplayFact[] {
  const listCost = entry.listCost
  if (!listCost) return []
  return Object.entries(OFFICIAL_TOKEN_PRICE_FIELDS).flatMap(
    ([meter, definition]) => {
      const amount = listCost[meter as PriceMeterWithLabel]
      return amount === undefined
        ? []
        : [
            {
              type: MODEL_DISPLAY_FACT_TYPES.CurrencyPrice,
              label: definition.label,
              amount,
              currency: CURRENCIES.USD,
              unit: definition.unit,
            },
          ]
    },
  )
}

/** Provider-neutral specification facts shown beside the prices. */
function specificationFacts(
  entry: TeamorouterPriceTableEntry,
): ModelDisplayFact[] {
  const facts: ModelDisplayFact[] = [
    {
      type: MODEL_DISPLAY_FACT_TYPES.Text,
      label: createModelDisplayLabel(
        "displayFacts.catalogScope",
        "Catalog scope",
      ),
      value: createModelDisplayLabel(
        "displayFacts.providerReferenceCatalog",
        "Full site catalogue",
      ),
    },
  ]
  if (entry.contextWindow)
    facts.push({
      type: MODEL_DISPLAY_FACT_TYPES.TokenQuantity,
      label: MODEL_DISPLAY_FACT_LABELS.ContextLimit,
      value: entry.contextWindow,
    })
  if (entry.maxOutputTokens)
    facts.push({
      type: MODEL_DISPLAY_FACT_TYPES.TokenQuantity,
      label: MODEL_DISPLAY_FACT_LABELS.MaximumOutputTokens,
      value: entry.maxOutputTokens,
    })
  if (entry.suppliers.length)
    facts.push({
      type: MODEL_DISPLAY_FACT_TYPES.StringList,
      label: createModelDisplayLabel(
        "displayFacts.routingSuppliers",
        "Routed upstreams",
      ),
      values: entry.suppliers,
    })
  return facts
}

/** Price provenance; an unreadable rate stays explicitly unavailable. */
function priceMetadata(
  sourceUrl: string,
  hasPlan: boolean,
): ModelPriceMetadata {
  return hasPlan
    ? {
        source: MODEL_PRICE_SOURCE_KINDS.PROVIDER_CATALOG,
        precision: MODEL_PRICE_PRECISION_KINDS.EXACT,
        source_url: sourceUrl,
      }
    : {
        source: MODEL_PRICE_SOURCE_KINDS.PROVIDER_CATALOG,
        precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
        unavailable_reason:
          MODEL_UNAVAILABLE_PRICE_REASONS.OFFICIAL_PRICE_INVALID,
        source_url: sourceUrl,
      }
}

/** Maps one published price-table row into the product-owned catalogue shape. */
function adaptPriceTableEntry(
  entry: TeamorouterPriceTableEntry,
  sourceUrl: string,
): ProductCanonicalModel & { price_metadata: ModelPriceMetadata } {
  const plan = buildTeamorouterPricingPlan(entry, sourceUrl)
  const perImage = entry.billingMode === TEAMO_ROUTER_BILLING_MODES.PerImage
  const facts = [...specificationFacts(entry), ...officialPriceFacts(entry)]
  return {
    model_name: entry.id,
    ...(entry.displayName ? { display_name: entry.displayName } : {}),
    ...(entry.ownedBy
      ? {
          owner_by: entry.ownedBy,
          vendorEvidence: {
            kind: MODEL_VENDOR_EVIDENCE_KINDS.Publisher,
            name: entry.ownedBy,
          },
        }
      : {}),
    quota_type: perImage ? 1 : 0,
    model_ratio: 0,
    model_price: 0,
    completion_ratio: 1,
    enable_groups: [],
    // The gateway is an OpenAI-compatible mount that also serves
    // `/v1/messages`, so token rows declare both protocols.
    supported_endpoint_types: perImage ? ["openai"] : ["openai", "anthropic"],
    presentation: {
      summaryFacts: facts,
      ...(perImage
        ? {
            sections: entry.perCallTiers.map((tier) => ({
              id: `official-image-${tier.id}`,
              label: { fallback: tier.id },
              facts: [
                {
                  type: MODEL_DISPLAY_FACT_TYPES.CurrencyPrice,
                  label: createModelDisplayLabel(
                    "displayFacts.officialPrices.image",
                    "Official image price",
                  ),
                  amount: tier.listCost,
                  currency: CURRENCIES.USD,
                  unit: MODEL_DISPLAY_PRICE_UNITS.OutputImage,
                },
              ],
            })),
          }
        : {}),
    },
    ...(plan ? { pricingPlan: plan } : {}),
    price_metadata: priceMetadata(sourceUrl, Boolean(plan)),
  }
}

/** Reads the public price table. A failure never becomes an empty catalog. */
async function fetchPriceTable(
  request: ApiServiceRequest,
): Promise<{ origin: string; entries: TeamorouterPriceTableEntry[] }> {
  const entries = parseTeamorouterPriceTable(
    await fetchTeamorouterPayload(request, TEAMO_ROUTER_ENDPOINTS.ModelPricing),
  )
  return { origin: new URL(request.baseUrl).origin, entries }
}

/** Account and provider views share the same public rows and price provenance. */
async function fetchPricingSnapshot(request: ApiServiceRequest) {
  const { entries, origin } = await fetchPriceTable(request)
  return createTeamorouterCatalogSnapshot(entries, origin)
}

/** Map the parsed public table without requiring an account request. */
export function createTeamorouterCatalogSnapshot(
  entries: TeamorouterPriceTableEntry[],
  origin = PUBLIC_ORIGIN,
) {
  const sourceUrl = pricingSourceUrl(origin)
  return {
    success: true,
    groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE },
    groupRatios: {},
    data: entries.map((entry) => adaptPriceTableEntry(entry, sourceUrl)),
  } satisfies ModelCatalogSnapshot
}

/**
 * Account-scoped Model List pricing. The price table is provider-wide and
 * public, so the account's own key scope does not change it.
 */
export const teamRouterModelPricing: ModelPricingCapability = {
  cacheVersion: PRICING_CACHE_VERSION,
  runtimeKeyFallback: MODEL_PRICING_RUNTIME_KEY_FALLBACKS.ACCOUNT_PRICING,
  fetchPricing: fetchPricingSnapshot,
}

/**
 * Provider-wide catalogue. The price table is public, so an account whose
 * runtime key cannot be revealed still gets a usable catalog.
 */
export const teamRouterProviderModelCatalog: ProviderModelCatalogCapability = {
  source: {
    id: PROVIDER_CATALOG_SOURCE_ID,
    provider: SITE_TYPES.TEAMO_ROUTER,
    displayName: TEAMO_ROUTER_DISPLAY_NAME,
    cacheTtlMs: PROVIDER_CATALOG_CACHE_TTL_MS,
  },
  async fetchPricing({ abortSignal }) {
    const snapshot = await fetchPricingSnapshot({
      baseUrl: PUBLIC_ORIGIN,
      directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
      auth: { authType: AuthTypeEnum.None },
      ...(abortSignal ? { abortSignal } : {}),
    })
    return {
      ...snapshot,
      model_list_source: {
        kind: MODEL_LIST_SOURCE_KINDS.PROVIDER_CATALOG,
        provider: SITE_TYPES.TEAMO_ROUTER,
        catalogScope: MODEL_CATALOG_SCOPES.PROVIDER,
        supportsRuntimeModelList: false,
        supportsPricing: true,
        actionPolicy: {
          supportsGroupFiltering: false,
          supportsAccountSummary: false,
          supportsTokenCompatibility: false,
          supportsCredentialVerification: false,
          supportsBatchCredentialVerification: false,
          supportsCliVerification: false,
        },
      },
    }
  },
}

/** Priced rows enrich runtime IDs; an unpriced runtime model stays visible. */
function retainRuntimeModels(
  entries: TeamorouterPriceTableEntry[],
  models: readonly ModelDescriptor[],
  origin: string,
): ModelCatalogSnapshot {
  const sourceUrl = pricingSourceUrl(origin)
  const rows = new Map(
    entries.map((entry) => [entry.id, adaptPriceTableEntry(entry, sourceUrl)]),
  )
  return {
    success: true,
    groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE },
    groupRatios: {},
    data: models.map(
      (model) =>
        rows.get(model.id) ?? {
          model_name: model.id,
          ...(model.vendorEvidence
            ? { vendorEvidence: model.vendorEvidence }
            : {}),
          quota_type: 0,
          model_ratio: 0,
          model_price: 0,
          completion_ratio: 1,
          enable_groups: [],
          supported_endpoint_types: ["openai"],
          price_metadata: {
            source: MODEL_PRICE_SOURCE_KINDS.PROVIDER_CATALOG,
            precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
            unavailable_reason:
              MODEL_UNAVAILABLE_PRICE_REASONS.OFFICIAL_PRICE_MISSING,
            source_url: sourceUrl,
          },
        },
    ),
  }
}

/**
 * Key-scoped runtime catalogue plus the public price table.
 *
 * `/v1/models` answers `{object:"list",data:[…]}` on the saved account origin;
 * the price table stays provider-wide, so priced rows reuse it and unpriced
 * rows keep their runtime visibility with an explicit missing-price reason.
 */
export const teamRouterModelCatalog: ModelCatalogCapability = {
  async fetchModels(request) {
    const origin = new URL(request.baseUrl).origin
    const ids = await fetchOpenAICompatibleModelIds({
      baseUrl: origin,
      apiKey: request.auth.apiKey,
      ...(request.abortSignal ? { abortSignal: request.abortSignal } : {}),
    })
    return normalizeModelDescriptors(ids.map((id) => ({ id })))
  },
  async enrichPricing({ accountRequest, models }) {
    const { entries, origin } = await fetchPriceTable(accountRequest)
    return retainRuntimeModels(entries, models, origin)
  },
}

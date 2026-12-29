import { CURRENCIES } from "~/constants/money"
import {
  SITE_TYPES,
  TRUSTED_ROUTER_DISPLAY_NAME,
  TRUSTED_ROUTER_WEB_ORIGIN,
} from "~/services/accountSiteDefinitions/identifiers"
import type { ProviderModelCatalogCapability } from "~/services/apiAdapters/contracts/providerModelCatalog"
import {
  fetchTrustedRouterPublicModelCatalog,
  type TrustedRouterPublicModel,
} from "~/services/apiService/trustedrouter/publicModelCatalog"
import { MODEL_GROUP_ACCESS_EVIDENCE_KINDS } from "~/services/modelCatalog/snapshot"
import {
  MODEL_CATALOG_SCOPES,
  MODEL_LIST_SOURCE_KINDS,
  MODEL_PRICE_PRECISION_KINDS,
  MODEL_PRICE_SOURCE_KINDS,
  MODEL_UNAVAILABLE_PRICE_REASONS,
} from "~/services/modelList/pricingModel"
import type { ProviderModelCatalogModel } from "~/services/modelList/providerCatalogAdmission"
import {
  PRICE_RATE_UNITS,
  PRICING_CONDITION_KINDS,
  PRICING_GROUP_MULTIPLIERS,
  PRICING_ISSUE_CODES,
  PRICING_METERS,
  PRICING_RANGE_AXES,
  PRICING_SOURCE_KINDS,
  PRICING_SOURCE_NOTE_KINDS,
  PRICING_USAGE_MODES,
} from "~/services/modelPricing/pricingConstants"
import type {
  PriceMeter,
  PricingPlan,
} from "~/services/modelPricing/pricingPlan"

const CATALOG_SOURCE_ID = "trustedrouter-public"
const CATALOG_CACHE_TTL_MS = 5 * 60 * 1000
const MODELS_PAGE_URL = `${TRUSTED_ROUTER_WEB_ORIGIN}/models`

type Rates = PricingPlan["rates"]

/** Prices are decimal USD strings; a negative price means "not known". */
const readPrice = (value: unknown): number | undefined => {
  if (typeof value !== "string" && typeof value !== "number") return undefined
  if (typeof value === "string" && value.trim() === "") return undefined
  const price = Number(value)
  return Number.isFinite(price) && price >= 0 ? price : undefined
}

const TOKEN_PRICE_METERS = [
  ["prompt", PRICING_METERS.INPUT],
  ["completion", PRICING_METERS.OUTPUT],
  ["input_cache_read", PRICING_METERS.CACHE_READ],
] as const

/** Charges that are not counted in tokens, with the quantity one price buys. */
const UNIT_PRICE_METERS = [
  ["request", PRICING_METERS.REQUEST, PRICE_RATE_UNITS.REQUEST, 1],
  ["input_character", PRICING_METERS.CHARACTERS, PRICE_RATE_UNITS.CHARACTER, 1],
  ["input_audio_minute", PRICING_METERS.AUDIO, PRICE_RATE_UNITS.SECOND, 60],
  ["input_audio_hour", PRICING_METERS.AUDIO, PRICE_RATE_UNITS.SECOND, 3600],
] as const

/** Upper ends of a price range; the lower end is the price that is shown. */
const RANGE_MAXIMUM_FIELDS = [
  ["prompt_max", "prompt"],
  ["completion_max", "completion"],
  ["image_max", "image"],
] as const

/** Whether the final price depends on what the request is routed to. */
const hasPriceRange = (pricing: Record<string, unknown>): boolean =>
  RANGE_MAXIMUM_FIELDS.some(([maximum, minimum]) => {
    const amount = readPrice(pricing[maximum])
    return amount !== undefined && amount !== readPrice(pricing[minimum])
  })

const readTokenRates = (pricing: Record<string, unknown>): Rates => {
  const rates: Rates = {}
  for (const [field, meter] of TOKEN_PRICE_METERS) {
    const amount = readPrice(pricing[field])
    if (amount === undefined) continue
    rates[meter] = {
      amount,
      currency: CURRENCIES.USD,
      unit: PRICE_RATE_UNITS.TOKEN,
      per: 1,
    }
  }
  return rates
}

const readUnitRates = (
  pricing: Record<string, unknown>,
  generatesImages: boolean,
): Rates => {
  const rates: Rates = {}
  for (const [field, meter, unit, per] of UNIT_PRICE_METERS) {
    const amount = readPrice(pricing[field])
    if (amount === undefined) continue
    rates[meter] = { amount, currency: CURRENCIES.USD, unit, per }
  }
  const image = generatesImages ? readPrice(pricing.image) : undefined
  if (image !== undefined) {
    rates[PRICING_METERS.OUTPUT_IMAGE] = {
      amount: image,
      currency: CURRENCIES.USD,
      unit: PRICE_RATE_UNITS.IMAGE,
      per: 1,
    }
  }
  return rates
}

/** Whether the row has a charge this mapper cannot express. */
const hasUnmappedCharge = (
  pricing: Record<string, unknown>,
  generatesImages: boolean,
): boolean => {
  const known = new Set<string>([
    "tiers",
    ...RANGE_MAXIMUM_FIELDS.map(([field]) => field),
    ...TOKEN_PRICE_METERS.map(([field]) => field),
    ...UNIT_PRICE_METERS.map(([field]) => field),
    ...(generatesImages ? ["image"] : []),
  ])
  return Object.entries(pricing).some(
    // An unreadable value still announces a charge, so only zero is ignored.
    ([field, value]) =>
      !known.has(field) && value != null && readPrice(value) !== 0,
  )
}

type Tiers = NonNullable<TrustedRouterPublicModel["pricing"]["tiers"]>

/** Every tier but the last needs a larger upper bound than the one before. */
const areTiersOrdered = (tiers: Tiers): boolean =>
  tiers.every(({ max_prompt_tokens: max }, index) => {
    const previous = tiers[index - 1]?.max_prompt_tokens ?? 0
    return max == null ? index === tiers.length - 1 : max > previous
  })

/**
 * Each tier replaces the listed prices for the whole request when it contains
 * the prompt. The first tier normally repeats those prices, so it becomes a rule
 * only when it says something else.
 */
const readTierRules = (tiers: Tiers, listed: Rates): PricingPlan["rules"] =>
  tiers.flatMap((tier, index) => {
    const rates = readTokenRates(tier)
    const repeatsListed = TOKEN_PRICE_METERS.every(
      ([, meter]) => rates[meter]?.amount === listed[meter]?.amount,
    )
    if (index === 0 && repeatsListed) return []
    const min = index === 0 ? 0 : (tiers[index - 1]?.max_prompt_tokens ?? 0) + 1
    return [
      {
        id: `prompt-tokens-${min}`,
        conditions: [
          {
            kind: PRICING_CONDITION_KINDS.RANGE,
            axis: PRICING_RANGE_AXES.INPUT_TOKENS,
            min,
            ...(tier.max_prompt_tokens == null
              ? {}
              : { maxExclusive: tier.max_prompt_tokens + 1 }),
          },
        ],
        rates,
      },
    ]
  })

const resolveUsageMode = (rates: Rates): PricingPlan["usageMode"] => {
  const meters = Object.keys(rates) as PriceMeter[]
  if (meters.length === 0) return undefined
  if (meters.every((meter) => meter === PRICING_METERS.REQUEST))
    return PRICING_USAGE_MODES.REQUEST
  if (meters.every((meter) => meter === PRICING_METERS.OUTPUT_IMAGE))
    return PRICING_USAGE_MODES.IMAGE
  return rates[PRICING_METERS.INPUT] || rates[PRICING_METERS.OUTPUT]
    ? PRICING_USAGE_MODES.TOKENS
    : PRICING_USAGE_MODES.METERED
}

/** Builds the canonical pricing plan from one catalog row. */
function buildPricingPlan(model: TrustedRouterPublicModel): PricingPlan {
  const { pricing } = model
  const outputs = model.architecture?.output_modalities ?? []
  const generatesImages = outputs.includes("image")
  const tiers = pricing.tiers ?? []
  const unitRates = readUnitRates(pricing, generatesImages)
  let tokenRates = readTokenRates({ ...tiers[0], ...pricing })
  // Rows billed another way also list zero token prices. A fixed video price is
  // not in the catalog at all, so without this the model would look free.
  if (
    (Object.keys(unitRates).length > 0 ||
      (outputs.length > 0 && !outputs.includes("text"))) &&
    Object.values(tokenRates).every((rate) => rate?.amount === 0)
  ) {
    tokenRates = {}
  }
  const hasTokenRates = Boolean(
    tokenRates[PRICING_METERS.INPUT] && tokenRates[PRICING_METERS.OUTPUT],
  )
  const rates = { ...(hasTokenRates ? tokenRates : {}), ...unitRates }
  const usageMode = resolveUsageMode(rates)
  const tiersOrdered = areTiersOrdered(tiers)
  const rules =
    hasTokenRates && tiersOrdered ? readTierRules(tiers, tokenRates) : []
  return {
    rates,
    rules,
    ...(usageMode ? { usageMode } : {}),
    groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
    source: {
      kind: PRICING_SOURCE_KINDS.CATALOG,
      capturedAt: new Date().toISOString(),
      url: MODELS_PAGE_URL,
      notes: [
        // A model can have several upstream routes. The catalog lists the
        // lowest input and the lowest output price among them.
        ...(usageMode
          ? [
              {
                kind: PRICING_SOURCE_NOTE_KINDS.CHANNEL_MINIMUM,
                scope: PRICING_SOURCE_KINDS.CATALOG,
              },
            ]
          : []),
        // Router models span different models, so the range can be wide.
        ...(hasPriceRange(pricing)
          ? [{ kind: PRICING_SOURCE_NOTE_KINDS.RUNTIME_DEPENDENT }]
          : []),
        ...(rules.length > 0
          ? [{ kind: PRICING_SOURCE_NOTE_KINDS.WHOLE_REQUEST_TIER }]
          : []),
      ],
    },
    issues: [
      ...(hasUnmappedCharge(pricing, generatesImages)
        ? [{ code: PRICING_ISSUE_CODES.UNKNOWN_FEES }]
        : []),
      ...(tiersOrdered ? [] : [{ code: PRICING_ISSUE_CODES.UNSUPPORTED_RULE }]),
    ],
    ...(model.context_length
      ? { limits: { totalTokens: model.context_length } }
      : {}),
  }
}

/** Maps one catalog row into the canonical model shape. */
function adaptModel(
  model: TrustedRouterPublicModel,
): ProviderModelCatalogModel {
  const plan = buildPricingPlan(model)
  const hasPrice = Object.keys(plan.rates).length > 0
  if (!hasPrice) {
    plan.issues.push({ code: PRICING_ISSUE_CODES.PRICE_UNAVAILABLE })
  }
  const displayName = model.name?.trim()
  const description = model.description?.trim()
  return {
    model_name: model.id,
    ...(displayName ? { display_name: displayName } : {}),
    ...(description ? { model_description: description } : {}),
    pricingPlan: plan,
    price_metadata: {
      source: MODEL_PRICE_SOURCE_KINDS.PROVIDER_CATALOG,
      source_url: MODELS_PAGE_URL,
      ...(hasPrice
        ? { precision: MODEL_PRICE_PRECISION_KINDS.ESTIMATED }
        : {
            precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
            unavailable_reason:
              MODEL_UNAVAILABLE_PRICE_REASONS.OFFICIAL_PRICE_MISSING,
          }),
    },
    quota_type:
      !hasPrice || plan.usageMode === PRICING_USAGE_MODES.TOKENS ? 0 : 1,
    model_ratio: 0,
    model_price: 0,
    completion_ratio: 1,
    enable_groups: [],
    supported_endpoint_types: [],
  }
}

/** Apply provider-wide pricing and action policy to the validated rows. */
export function createTrustedRouterCatalog(models: TrustedRouterPublicModel[]) {
  return {
    data: models.map(adaptModel),
    groupRatios: {},
    success: true,
    groupAccess: { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE },
    model_list_source: {
      kind: MODEL_LIST_SOURCE_KINDS.PROVIDER_CATALOG,
      provider: SITE_TYPES.TRUSTED_ROUTER,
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
  } as const
}

export const trustedRouterProviderModelCatalog: ProviderModelCatalogCapability =
  {
    source: {
      id: CATALOG_SOURCE_ID,
      provider: SITE_TYPES.TRUSTED_ROUTER,
      displayName: TRUSTED_ROUTER_DISPLAY_NAME,
      cacheTtlMs: CATALOG_CACHE_TTL_MS,
    },
    fetchPricing: async () =>
      createTrustedRouterCatalog(await fetchTrustedRouterPublicModelCatalog()),
  }

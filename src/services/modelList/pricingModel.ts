import { CURRENCIES } from "~/constants/money"
import type { AccountSiteType } from "~/constants/siteType"
import type { QuotaAsset } from "~/services/amounts/assets"
import { ASSET_KINDS } from "~/services/amounts/financialConstants"
import type { PRICE_RATE_UNITS } from "~/services/modelPricing/pricingConstants"
import type {
  PriceMeter,
  PricingPlan,
} from "~/services/modelPricing/pricingPlan"
import type { QuotaPricingPlan } from "~/services/modelPricing/quotaPricing"
import type { ModelVendorEvidence } from "~/services/models/modelDescriptor"
import type {
  ModelDisplayLabel,
  ModelPresentation,
} from "~/services/models/modelDisplayFacts"

export type PerCallPrice = number | { input: number; output: number }

export const MODEL_OFFER_DETAIL_KINDS = {
  MEDIAN_TTFT: "median-ttft",
  CACHE_HIT_RATE: "cache-hit-rate",
  DISCOUNT: "discount",
  CUSTOM_BADGE: "custom-badge",
  FREE_INPUT_IMAGES: "free-input-images",
  PEAK_WINDOW: "peak-window",
  SEPARATE_IMAGE_METERS: "separate-image-meters",
  EXCESS_INPUT_IMAGE: "excess-input-image",
  REFERENCE_VIDEO: "reference-video",
} as const

/** Structured, localizable performance and promotion facts for one native scope. */
export type ModelOfferScopeDetail =
  | { kind: typeof MODEL_OFFER_DETAIL_KINDS.MEDIAN_TTFT; milliseconds: number }
  | {
      kind: typeof MODEL_OFFER_DETAIL_KINDS.CACHE_HIT_RATE
      percent: number
      windowSeconds?: number
      computedAtSeconds?: number
    }
  | { kind: typeof MODEL_OFFER_DETAIL_KINDS.DISCOUNT; percent: number }
  | { kind: typeof MODEL_OFFER_DETAIL_KINDS.CUSTOM_BADGE; text: string }
  | { kind: typeof MODEL_OFFER_DETAIL_KINDS.FREE_INPUT_IMAGES; count: number }
  | {
      kind: typeof MODEL_OFFER_DETAIL_KINDS.PEAK_WINDOW
      timeZone: string
      windows: readonly { startMinute: number; endMinute: number }[]
      days: readonly number[]
    }
  | { kind: typeof MODEL_OFFER_DETAIL_KINDS.SEPARATE_IMAGE_METERS }
  | {
      kind: typeof MODEL_OFFER_DETAIL_KINDS.EXCESS_INPUT_IMAGE
      amount: number
      currency: "CNY" | "USD"
    }
  | {
      kind: typeof MODEL_OFFER_DETAIL_KINDS.REFERENCE_VIDEO
      currency: "CNY" | "USD"
      rates: readonly { label: string; amount: number }[]
    }

/** Keep reported zeroes without coercing native JSON to a number. */
function nonnegative(value: number) {
  return Number.isFinite(value) && value >= 0
}

/** Only format prices in currencies the offer contract supports. */
function isOfferCurrency(value: string) {
  return value === CURRENCIES.CNY || value === CURRENCIES.USD
}

/** Native scopes can carry unchecked JSON. Validate each fact independently. */
function isDisplayableDetail(detail: ModelOfferScopeDetail) {
  switch (detail?.kind) {
    case MODEL_OFFER_DETAIL_KINDS.MEDIAN_TTFT:
      return nonnegative(detail.milliseconds)
    case MODEL_OFFER_DETAIL_KINDS.CACHE_HIT_RATE:
    case MODEL_OFFER_DETAIL_KINDS.DISCOUNT:
      return nonnegative(detail.percent) && detail.percent <= 100
    case MODEL_OFFER_DETAIL_KINDS.CUSTOM_BADGE:
      return typeof detail.text === "string"
    case MODEL_OFFER_DETAIL_KINDS.FREE_INPUT_IMAGES:
      return Number.isInteger(detail.count) && detail.count >= 0
    case MODEL_OFFER_DETAIL_KINDS.SEPARATE_IMAGE_METERS:
      return true
    case MODEL_OFFER_DETAIL_KINDS.EXCESS_INPUT_IMAGE:
      return isOfferCurrency(detail.currency) && nonnegative(detail.amount)
    case MODEL_OFFER_DETAIL_KINDS.REFERENCE_VIDEO:
      return (
        isOfferCurrency(detail.currency) &&
        Array.isArray(detail.rates) &&
        detail.rates.length > 0 &&
        detail.rates.every(
          (rate) => typeof rate?.label === "string" && nonnegative(rate.amount),
        )
      )
    case MODEL_OFFER_DETAIL_KINDS.PEAK_WINDOW:
      return (
        typeof detail.timeZone === "string" &&
        Array.isArray(detail.days) &&
        detail.days.every(
          (day) => Number.isInteger(day) && day >= 0 && day <= 6,
        ) &&
        Array.isArray(detail.windows) &&
        detail.windows.length > 0 &&
        detail.windows.every(
          (window) =>
            Number.isInteger(window?.startMinute) &&
            window.startMinute >= 0 &&
            window.startMinute < 1440 &&
            Number.isInteger(window.endMinute) &&
            window.endMinute >= 0 &&
            window.endMinute <= 1440,
        )
      )
    default:
      return false
  }
}

/** Omit malformed facts without discarding the offer or its prices. */
export function readOfferDetails(
  details: readonly ModelOfferScopeDetail[] | undefined,
): readonly ModelOfferScopeDetail[] {
  return Array.isArray(details) ? details.filter(isDisplayableDetail) : []
}

export const MODEL_PRICING_BILLING_TYPES = {
  TOKEN: 0,
  PER_CALL: 1,
} as const

export const PUBLISHED_MODEL_OFFER_SCOPE_KINDS = {
  ROUTE: "route",
  GROUP: "group",
  REFERENCE: "reference",
} as const

/** A provider-published offer for one native scope. */
export interface PublishedModelOffer {
  scope: {
    kind: (typeof PUBLISHED_MODEL_OFFER_SCOPE_KINDS)[keyof typeof PUBLISHED_MODEL_OFFER_SCOPE_KINDS]
    id: string
    label: string
    description?: string
    /** App-owned copy facts, localized by the presentation layer. */
    details?: readonly ModelOfferScopeDetail[]
  }
  pricingPlan?: PricingPlan
  /** Native quota rates belong to the selected route, independently of its siblings. */
  quotaPricing?: QuotaPricingPlan
  publishedUnitPrices?: readonly PublishedUnitPrice[]
  /** Offer-specific conditions; an empty object clears source-level details. */
  presentation?: ModelPresentation
  /** Protocols for this scope. An empty array clears the source-level protocols. */
  supportedEndpointTypes?: string[]
  /** Overrides model-level certainty when a route has missing or nonstandard rates. */
  billingModeKnown?: boolean
  billingType: (typeof MODEL_PRICING_BILLING_TYPES)[keyof typeof MODEL_PRICING_BILLING_TYPES]
  /** Lower ordinals come first in browse mode. Publication order breaks ties. */
  browsePriority?: number
  publishedPriceText?: string
}

/** A published native-asset rate with independent payment and meter dimensions. */
export interface PublishedUnitPrice {
  /** Provider condition shared by adjacent rates in a published tier. */
  condition?: string
  asset:
    { kind: "currency"; code: "USD" | "CNY" } | (QuotaAsset & { kind: "quota" })
  meter: PriceMeter
  unit: (typeof PRICE_RATE_UNITS)[keyof typeof PRICE_RATE_UNITS]
  amount: number
  per: number
}

/** Identify native quota rates independently of the offer scope and meter. */
export const isPublishedQuotaRate = (
  rate: PublishedUnitPrice,
): rate is PublishedUnitPrice & {
  asset: QuotaAsset & { kind: typeof ASSET_KINDS.Quota }
} => rate.asset.kind === ASSET_KINDS.Quota

// Product-owned Model List pricing shape. Upstream adapters map their native
// payloads into this shape before Model List consumes it.
export interface ProductCanonicalModel {
  model_name: string
  display_name?: string
  vendorEvidence?: ModelVendorEvidence
  model_description?: string
  /** Provider-published descriptions; selected at render time, not cache time. */
  model_descriptions?: Partial<Record<"zh" | "en", string>>
  presentation?: ModelPresentation
  availability?: {
    /** Null means the upstream explicitly could not establish eligibility. */
    available: boolean | null
    reason?: string
    reasonLabel?: ModelDisplayLabel
  }
  /** Server-side routing preference, independent of local group filters. */
  providerGroup?: {
    selected: string
    locked?: boolean
    options: { value: string; available: boolean; multiplier?: number }[]
  }
  quota_type: number // 0 = token billing, 1 = per-call billing
  model_ratio: number
  model_price: number | PerCallPrice
  /**
   * Direct token prices in USD per 1M tokens for providers that do not expose
   * One-API/New-API ratio semantics.
   */
  token_price_usd_per_million?: {
    input?: number
    output?: number
    cache_read?: number
    cache_write?: number
    cache_write_1h?: number
    cache_write_12h?: number
  }
  /** Cache meter multipliers relative to the effective input token price. */
  token_price_ratios_to_input?: {
    cache_read?: number
    cache_write?: number
  }
  pricingPlan?: PricingPlan
  /** Native-asset prices that do not require currency conversion. */
  publishedUnitPrices?: readonly PublishedUnitPrice[]
  publishedOffers?: readonly PublishedModelOffer[]
  /** Non-monetary pricing, evaluated in the provider's own quota asset. */
  quotaPricing?: QuotaPricingPlan
  price_metadata?: ModelPriceMetadata
  owner_by?: string
  completion_ratio: number
  enable_groups: string[]
  /** Human-readable names keyed by native group identity; never used for filtering or writes. */
  groupDisplayNames?: Readonly<Record<string, string>>
  supported_endpoint_types: string[]
}

/** Historical Model List name retained while callers migrate terminology. */
export type ModelPricing = ProductCanonicalModel

export const MODEL_LIST_SOURCE_KINDS = {
  USER_SCOPED: "user-scoped",
  CATALOG_FALLBACK: "catalog-fallback",
  SUB2API_RUNTIME_KEY: "sub2api-runtime-key",
  PROVIDER_CATALOG: "provider-catalog",
} as const

export type ModelListSourceKind =
  (typeof MODEL_LIST_SOURCE_KINDS)[keyof typeof MODEL_LIST_SOURCE_KINDS]

export const MODEL_CATALOG_SCOPES = {
  PERSONALIZED: "personalized",
  PROVIDER: "provider",
} as const

export type ModelCatalogScope =
  (typeof MODEL_CATALOG_SCOPES)[keyof typeof MODEL_CATALOG_SCOPES]

export const MODEL_CATALOG_FAILURE_CATEGORIES = {
  AUTH: "auth",
  PERMISSION: "permission",
  INVALID_RESPONSE: "invalid-response",
  CANCELLATION: "cancellation",
  RATE_LIMIT: "rate-limit",
  NETWORK: "network",
  UPSTREAM: "upstream",
} as const

export type ModelCatalogFailureCategory =
  (typeof MODEL_CATALOG_FAILURE_CATEGORIES)[keyof typeof MODEL_CATALOG_FAILURE_CATEGORIES]

export const MODEL_PRICE_SOURCE_KINDS = {
  NONE: "none",
  OFFICIAL_RATE_ESTIMATE: "official-rate-estimate",
  CHANNEL_PRICING: "channel-pricing",
  PROVIDER_CATALOG: "provider-catalog",
} as const

export type ModelPriceSourceKind =
  (typeof MODEL_PRICE_SOURCE_KINDS)[keyof typeof MODEL_PRICE_SOURCE_KINDS]

export const MODEL_PRICE_PRECISION_KINDS = {
  /** Explicitly supplied rates; applicability is expressed by pricing conditions. */
  EXACT: "exact",
  ESTIMATED: "estimated",
  UNAVAILABLE: "unavailable",
} as const

export type ModelPricePrecisionKind =
  (typeof MODEL_PRICE_PRECISION_KINDS)[keyof typeof MODEL_PRICE_PRECISION_KINDS]

export const MODEL_UNAVAILABLE_PRICE_REASONS = {
  MODEL_LIST_ONLY: "model-list-only",
  NO_USABLE_GROUP: "no-usable-group",
  GROUP_RATIO_UNAVAILABLE: "group-ratio-unavailable",
  KEY_GROUP_UNKNOWN: "key-group-unknown",
  OFFICIAL_PRICE_MISSING: "official-price-missing",
  NATIVE_QUOTA_ONLY: "native-quota-only",
  OFFICIAL_PRICE_INVALID: "official-price-invalid",
  PRICING_SOURCE_UNAVAILABLE: "pricing-source-unavailable",
  NO_FIXED_UNIT_PRICE: "no-fixed-unit-price",
  UNSUPPORTED_RULE: "unsupported-rule",
  PRICING_RULES_UNAVAILABLE: "pricing-rules-unavailable",
} as const

export type ModelUnavailablePriceReason =
  (typeof MODEL_UNAVAILABLE_PRICE_REASONS)[keyof typeof MODEL_UNAVAILABLE_PRICE_REASONS]

export interface ModelPriceMetadata {
  /** Provider-published catalog display conversion; independent of saved recharge rates. */
  usd_to_cny_rate?: number
  /** A model-specific multiplier already included in its key-bound rates. Display only. */
  included_multiplier?: number
  source: ModelPriceSourceKind
  precision: ModelPricePrecisionKind
  /** False when quota_type is only a legacy placeholder, not billing evidence. */
  billing_mode_known?: boolean
  unavailable_reason?: ModelUnavailablePriceReason
  source_date?: string
  /** Public reference for the price evidence, separate from the account site. */
  source_url?: string
  unmatched_model_count?: number
}

export const MODEL_LIST_PRICING_KINDS = {
  Currency: "currency",
  Quota: "quota",
} as const

export interface ModelListSourceInfo {
  /** Native terminology for locally selectable routing scopes. */
  offerScopeKind?: "route"
  /** Explicit pricing basis; omitted legacy sources retain currency semantics. */
  pricingKind?: (typeof MODEL_LIST_PRICING_KINDS)[keyof typeof MODEL_LIST_PRICING_KINDS]
  /**
   * Currency the provider publishes prices in. Omitted legacy sources keep the
   * existing USD-first presentation; `CNY` opts into source-currency-first
   * display with conversion as an optional footnote.
   */
  pricingCurrency?: "USD" | "CNY"
  /** Live models loaded using maintained routes after route discovery failed. */
  inferenceRouteFallback?: boolean
  kind: ModelListSourceKind
  provider?: AccountSiteType
  catalogScope?: ModelCatalogScope
  catalogFallback?: {
    from: ModelCatalogScope
    failureCategory: ModelCatalogFailureCategory
  }
  supportsRuntimeModelList?: boolean
  supportsPricing?: boolean
  actionPolicy?: ModelListSourceActionPolicy
}

/** Provider-neutral downgrades for actions and account-scoped presentation. */
export interface ModelListSourceActionPolicy {
  supportsGroupFiltering?: boolean
  supportsAccountSummary?: boolean
  supportsTokenCompatibility?: boolean
  supportsCredentialVerification?: boolean
  supportsBatchCredentialVerification?: boolean
  supportsCliVerification?: boolean
}

/**
 * Returns whether a model row intentionally lacks usable pricing data.
 */
export function isModelPriceUnavailable(
  model: Pick<ModelPricing, "price_metadata">,
) {
  return (
    model.price_metadata?.precision === MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE
  )
}

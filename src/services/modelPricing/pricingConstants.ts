import { PUBLISHED_MODEL_OFFER_SCOPE_KINDS } from "~/services/modelList/pricingModel"

/** Runtime values owned by the shared pricing contract; wire values stay unchanged. */
export const MODEL_OFFER_SCOPE_KINDS = {
  SOURCE: "source",
  ...PUBLISHED_MODEL_OFFER_SCOPE_KINDS,
  KEY_BOUND: "key-bound",
} as const

export const PRICING_SOURCE_NOTE_KINDS = {
  RULES_UNAVAILABLE: "rules-unavailable",
  AMBIGUOUS_VARIANT_CHARGES: "ambiguous-variant-charges",
  EXCLUDED_CHARGES: "excluded-charges",
  THRESHOLD_SOURCE_CONFLICT: "threshold-source-conflict",
  THRESHOLD_BASIS_UNVERIFIED: "threshold-basis-unverified",
  RUNTIME_DEPENDENT: "runtime-dependent",
  AMBIGUOUS_CHARGES: "ambiguous-charges",
  PROVIDER_REPORTED_ESTIMATE: "provider-reported-estimate",
  ENDPOINT_SOURCE_CONFLICT: "endpoint-source-conflict",
  WHOLE_REQUEST_TIER: "whole-request-tier",
  ROUTING_CONTEXT: "routing-context",
  CHANNEL_MINIMUM: "channel-minimum",
} as const

export const PRICING_METERS = {
  VIDEO_OUTPUT: "videoOutput",
  VIDEO_INPUT_TOKENS: "videoInputTokens",
  IMAGE_CACHE: "imageCache",
  CODE_EXECUTION: "codeExecution",
  INPUT: "input",
  OUTPUT: "output",
  CACHE_READ: "cacheRead",
  CACHE_WRITE: "cacheWrite",
  CACHE_WRITE12H: "cacheWrite12h",
  CACHE_WRITE1H: "cacheWrite1h",
  IMAGE_INPUT: "imageInput",
  IMAGE_OUTPUT: "imageOutput",
  SVG_INPUT: "svgInput",
  SVG_OUTPUT: "svgOutput",
  AUDIO_INPUT: "audioInput",
  AUDIO_OUTPUT: "audioOutput",
  AUDIO_CACHE: "audioCache",
  OUTPUT_IMAGE: "outputImage",
  REQUEST: "request",
  IMAGE: "image",
  AUDIO: "audio",
  SEARCH: "search",
  CHARACTERS: "characters",
  VIDEO_SECONDS: "videoSeconds",
  REFERENCE_IMAGE: "referenceImage",
  SEARCH_UNITS: "searchUnits",
  PAGES: "pages",
  OUTPUT_MEGAPIXELS: "outputMegapixels",
} as const

export const PRICE_RATE_UNITS = {
  TOKEN: "token",
  REQUEST: "request",
  IMAGE: "image",
  SECOND: "second",
  SEARCH: "search",
  CHARACTER: "character",
  SEARCH_UNIT: "search-unit",
  PAGE: "page",
  MEGAPIXEL: "megapixel",
} as const

export const PRICING_USAGE_MODES = {
  TOKENS: "tokens",
  REQUEST: "request",
  IMAGE: "image",
  VIDEO: "video",
  METERED: "metered",
  CUSTOM: "custom",
} as const

export const PRICING_PURPOSES = {
  REQUEST: "request",
  TOKEN_INDEX: "token-index",
} as const

export const PRICING_SOURCE_KINDS = {
  ACCOUNT: "account",
  CATALOG: "catalog",
  ESTIMATE: "estimate",
} as const

export const PRICING_GROUP_MULTIPLIERS = {
  PENDING: "pending",
  INCLUDED: "included",
} as const

export const PRICING_CONDITION_KINDS = {
  CALENDAR: "calendar",
  SELECTION: "selection",
  MEASUREMENT: "measurement",
  RANGE: "range",
  DATE_WINDOW: "date-window",
  TIME_WINDOW: "time-window",
  UTC_WINDOW: "utc-window",
} as const

export const PRICING_ISSUE_CODES = {
  UNSUPPORTED_RULE: "unsupported-rule",
  UNVERIFIED_AXIS: "unverified-axis",
  UNKNOWN_FEES: "unknown-fees",
  PRICE_UNAVAILABLE: "price-unavailable",
  SOURCE_UNAVAILABLE: "source-unavailable",
  CONDITION_MISSING: "condition-missing",
  CACHE_BASIS_UNKNOWN: "cache-basis-unknown",
  SOURCE_CONFLICT: "source-conflict",
  USAGE_INVALID: "usage-invalid",
  SERVICE_TIER_UNAVAILABLE: "service-tier-unavailable",
  GROUP_RATE_MISSING: "group-rate-missing",
  MODEL_LIMIT_EXCEEDED: "model-limit-exceeded",
  USAGE_MISSING: "usage-missing",
  PRICE_RANGE_UNAVAILABLE: "price-range-unavailable",
  PRICE_MISSING: "price-missing",
  PRICE_INVALID: "price-invalid",
  EXCHANGE_RATE_MISSING: "exchange-rate-missing",
  OUTPUT_TOKEN_MIX: "output-token-mix",
} as const

export const PRICING_ISSUE_REASONS = {
  CONDITION_SYNTAX: "condition-syntax",
  PRICE_EXPRESSION: "price-expression",
  REQUEST_CONDITION: "request-condition",
  THRESHOLD_BASIS_UNVERIFIED: "threshold-basis-unverified",
  EXPRESSION_VERSION: "expression-version",
  EXPRESSION_LIMIT: "expression-limit",
  TASK_USAGE: "task-usage",
  MISSING_EXPRESSION: "missing-expression",
  SOURCE_CONFLICT: "source-conflict",
} as const

export const QUOTE_STATUSES = {
  COMPLETE: "complete",
  PARTIAL: "partial",
  UNAVAILABLE: "unavailable",
} as const

export const QUOTE_UNITS = {
  REQUEST: "request",
  IMAGE: "image",
  MILLION_SELECTED_TOKENS: "million-selected-tokens",
  MILLION_VIDEO_OUTPUT_TOKENS: "million-video-output-tokens",
  UNRESOLVED: "unresolved",
  VIDEO_SECOND: "video-second",
  AUDIO_SECOND: "audio-second",
  PAGE: "page",
  MEGAPIXEL: "megapixel",
  THOUSAND_CHARACTERS: "thousand-characters",
  SEARCH_UNIT: "search-unit",
} as const

export const PRICING_SERVICE_TIERS = {
  STANDARD: "standard",
  FLEX: "flex",
  PRIORITY: "priority",
  FAST: "fast",
  ULTRAFAST: "ultrafast",
  BATCH: "batch",
} as const

export const PRICING_RESPONSE_FORMATS = {
  OPENAI: "openai",
  ANTHROPIC: "anthropic",
} as const

export const PRICING_SELECTION_AXES = {
  SERVICE_TIER: "serviceTier",
  RESPONSE_FORMAT: "responseFormat",
  IMAGE_SIZE: "imageSize",
  IMAGE_MODE: "imageMode",
  IMAGE_PIXEL_BUCKET: "imagePixelBucket",
  VIDEO_INPUT: "videoInput",
  VIDEO_QUALITY: "videoQuality",
  VIDEO_AUDIO: "videoAudio",
  VIDEO_MODE: "videoMode",
  IMAGE_QUALITY: "imageQuality",
  DOCUMENT_ANNOTATION: "documentAnnotation",
  GENERATION_MODE: "generationMode",
  VIDEO_DYNAMIC_RANGE: "videoDynamicRange",
  SEARCH_CONTEXT: "searchContext",
} as const

export const PRICING_RANGE_AXES = {
  INPUT_TOKENS: "inputTokens",
  OUTPUT_TOKENS: "outputTokens",
  TOTAL_TOKENS: "totalTokens",
  UNVERIFIED_CONTEXT_TOKENS: "unverifiedContextTokens",
  INPUT_TOKENS_CACHE_BASIS_UNKNOWN: "inputTokensCacheBasisUnknown",
} as const

/** Common denominator for prices displayed per million tokens. */
export const TOKENS_PER_MILLION = 1_000_000

/** Legacy and structured calculations share these result discriminants. */
export const CALCULATED_PRICE_KINDS = {
  TOKEN: "token",
  PER_CALL: "per-call",
  UNAVAILABLE: "unavailable",
} as const

export const PRICING_IMAGE_SIZES = {
  /** Sub-1K bucket some gateways publish separately from their 1K rate. */
  K0_5: "0.5k",
  K1: "1k",
  K1_5: "1.5k",
  K2: "2k",
  K3: "3k",
  K4: "4k",
} as const

export const PRICING_IMAGE_MODES = {
  SINGLE: "single",
  LAYER: "layer",
} as const

export const PRICING_IMAGE_PIXEL_BUCKETS = {
  UP_TO_2_61MP: "up-to-2.61mp",
  UP_TO_4_63MP: "up-to-4.63mp",
  ABOVE_4_63MP: "above-4.63mp",
} as const

export const PRICING_VIDEO_INPUTS = {
  WITH_VIDEO: "with-video",
  WITHOUT_VIDEO: "without-video",
} as const

export const PRICING_VIDEO_AUDIO_MODES = {
  WITH_AUDIO: "with-audio",
  WITHOUT_AUDIO: "without-audio",
} as const

export const PRICING_VIDEO_DYNAMIC_RANGES = { HDR: "hdr", SDR: "sdr" } as const
export const PRICING_DOCUMENT_ANNOTATIONS = {
  PLAIN: "plain",
  ANNOTATED: "annotated",
} as const
export const PRICING_SEARCH_CONTEXTS = {
  LOW: "low",
  MEDIUM: "medium",
  HIGH: "high",
} as const

export const PRICING_MEASUREMENT_AXES = {
  IMAGE_MEGAPIXELS: "imageMegapixels",
  VIDEO_SECONDS: "videoSeconds",
} as const

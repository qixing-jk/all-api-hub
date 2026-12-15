import type { TFunction } from "i18next"

import { UNSPECIFIED_PRICING_OPTION } from "~/features/ModelList/pricing/pricingScenarioFields"
import {
  PRICING_DOCUMENT_ANNOTATIONS,
  PRICING_IMAGE_MODES,
  PRICING_IMAGE_PIXEL_BUCKETS,
  PRICING_IMAGE_SIZES,
  PRICING_RANGE_AXES,
  PRICING_RESPONSE_FORMATS,
  PRICING_SEARCH_CONTEXTS,
  PRICING_SERVICE_TIERS,
  PRICING_VIDEO_AUDIO_MODES,
  PRICING_VIDEO_DYNAMIC_RANGES,
  PRICING_VIDEO_INPUTS,
  QUOTE_UNITS,
} from "~/services/modelPricing/pricingConstants"
import type {
  PriceMeter,
  PriceRate,
  PricingPlan,
  QuoteResult,
} from "~/services/modelPricing/pricingPlan"

/** Names the token basis consistently in compact and expanded pricing rules. */
export function pricingRangeLabel(
  t: TFunction<"modelList">,
  condition: Extract<
    PricingPlan["rules"][number]["conditions"][number],
    { kind: "range" }
  >,
): string {
  if (condition.outputTokenDeductions) return t("scenario.netOutput")
  if (condition.inputTokenDeductions) return t("scenario.netInput")
  if (condition.axis === PRICING_RANGE_AXES.INPUT_TOKENS_CACHE_BASIS_UNKNOWN)
    return t("scenario.inputCacheBasisUnknown")
  if (condition.axis === PRICING_RANGE_AXES.OUTPUT_TOKENS)
    return t("scenario.output")
  if (condition.axis === PRICING_RANGE_AXES.TOTAL_TOKENS)
    return t("scenario.totalTokens")
  return t("scenario.input")
}

/** Shared labels for scenario selectors and the matching price schedule. */
export function pricingScenarioOptions(t: TFunction<"modelList">) {
  return {
    labels: {
      serviceTier: t("scenario.serviceTier"),
      responseFormat: t("scenario.responseFormat"),
      imageSize: t("scenario.imageSize"),
      imageMode: t("scenario.imageMode"),
      imagePixelBucket: t("scenario.imagePixelBucket"),
      videoInput: t("scenario.videoInput"),
      imageQuality: t("scenario.imageQuality"),
      documentAnnotation: t("scenario.documentAnnotation"),
      generationMode: t("scenario.generationMode"),
      videoDynamicRange: t("scenario.videoDynamicRange"),
      searchContext: t("scenario.searchContext"),
      pages: t("scenario.pages"),
      outputMegapixels: t("scenario.outputMegapixels"),
      videoQuality: t("scenario.videoQuality"),
      videoAudio: t("scenario.videoAudio"),
      videoMode: t("scenario.videoMode"),
      image: t("scenario.outputImages"),
      videoSeconds: t("scenario.videoSeconds"),
      referenceImage: t("scenario.referenceImages"),
      outputImage: t("scenario.outputImage"),
      characters: t("scenario.characters"),
      searchUnits: t("scenario.searchUnits"),
      imageMegapixels: t("scenario.imageMegapixels"),
    },
    calendarLabels: {
      hour: t("scenario.hour"),
      minute: t("scenario.minute"),
      weekday: t("scenario.weekday"),
      month: t("scenario.month"),
      day: t("scenario.day"),
    },
    serviceTier: [
      { value: PRICING_SERVICE_TIERS.STANDARD, label: t("scenario.standard") },
      { value: PRICING_SERVICE_TIERS.FLEX, label: "Flex" },
      { value: PRICING_SERVICE_TIERS.PRIORITY, label: t("scenario.priority") },
      { value: PRICING_SERVICE_TIERS.FAST, label: "Fast" },
      { value: PRICING_SERVICE_TIERS.ULTRAFAST, label: "Ultrafast" },
      { value: PRICING_SERVICE_TIERS.BATCH, label: t("scenario.batch") },
    ],
    responseFormat: [
      { value: UNSPECIFIED_PRICING_OPTION, label: t("scenario.unspecified") },
      { value: PRICING_RESPONSE_FORMATS.OPENAI, label: "OpenAI" },
      { value: PRICING_RESPONSE_FORMATS.ANTHROPIC, label: "Anthropic" },
    ],
    imageSize: [
      { value: UNSPECIFIED_PRICING_OPTION, label: t("scenario.unspecified") },
      { value: PRICING_IMAGE_SIZES.K0_5, label: "0.5K" },
      { value: PRICING_IMAGE_SIZES.K1, label: "1K" },
      { value: PRICING_IMAGE_SIZES.K1_5, label: "1.5K" },
      { value: PRICING_IMAGE_SIZES.K2, label: "2K" },
      { value: PRICING_IMAGE_SIZES.K3, label: "3K" },
      { value: PRICING_IMAGE_SIZES.K4, label: "4K" },
    ],
    imageMode: [
      { value: UNSPECIFIED_PRICING_OPTION, label: t("scenario.unspecified") },
      { value: PRICING_IMAGE_MODES.SINGLE, label: t("scenario.singleImage") },
      {
        value: PRICING_IMAGE_MODES.LAYER,
        label: t("scenario.layerDecomposition"),
      },
    ],
    imagePixelBucket: [
      { value: UNSPECIFIED_PRICING_OPTION, label: t("scenario.unspecified") },
      {
        value: PRICING_IMAGE_PIXEL_BUCKETS.UP_TO_2_61MP,
        label: t("scenario.imagePixelBucketUpTo261mp"),
      },
      {
        value: PRICING_IMAGE_PIXEL_BUCKETS.UP_TO_4_63MP,
        label: t("scenario.imagePixelBucketUpTo463mp"),
      },
      {
        value: PRICING_IMAGE_PIXEL_BUCKETS.ABOVE_4_63MP,
        label: t("scenario.imagePixelBucketAbove463mp"),
      },
    ],
    videoInput: [
      { value: UNSPECIFIED_PRICING_OPTION, label: t("scenario.unspecified") },
      {
        value: PRICING_VIDEO_INPUTS.WITHOUT_VIDEO,
        label: t("scenario.withoutVideo"),
      },
      {
        value: PRICING_VIDEO_INPUTS.WITH_VIDEO,
        label: t("scenario.withVideo"),
      },
    ],
    imageQuality: [
      { value: UNSPECIFIED_PRICING_OPTION, label: t("scenario.unspecified") },
    ],
    documentAnnotation: [
      { value: UNSPECIFIED_PRICING_OPTION, label: t("scenario.unspecified") },
      {
        value: PRICING_DOCUMENT_ANNOTATIONS.PLAIN,
        label: t("scenario.plainDocument"),
      },
      {
        value: PRICING_DOCUMENT_ANNOTATIONS.ANNOTATED,
        label: t("scenario.annotatedDocument"),
      },
    ],
    generationMode: [
      { value: UNSPECIFIED_PRICING_OPTION, label: t("scenario.unspecified") },
    ],
    videoDynamicRange: [
      { value: UNSPECIFIED_PRICING_OPTION, label: t("scenario.unspecified") },
      { value: PRICING_VIDEO_DYNAMIC_RANGES.HDR, label: "HDR" },
      { value: PRICING_VIDEO_DYNAMIC_RANGES.SDR, label: "SDR" },
    ],
    searchContext: [
      { value: UNSPECIFIED_PRICING_OPTION, label: t("scenario.unspecified") },
      {
        value: PRICING_SEARCH_CONTEXTS.LOW,
        label: t("scenario.searchContextLow"),
      },
      {
        value: PRICING_SEARCH_CONTEXTS.MEDIUM,
        label: t("scenario.searchContextMedium"),
      },
      {
        value: PRICING_SEARCH_CONTEXTS.HIGH,
        label: t("scenario.searchContextHigh"),
      },
    ],
    videoQuality: [
      { value: UNSPECIFIED_PRICING_OPTION, label: t("scenario.unspecified") },
    ],
    videoMode: [
      { value: UNSPECIFIED_PRICING_OPTION, label: t("scenario.unspecified") },
    ],
    videoAudio: [
      { value: UNSPECIFIED_PRICING_OPTION, label: t("scenario.unspecified") },
      {
        value: PRICING_VIDEO_AUDIO_MODES.WITHOUT_AUDIO,
        label: t("scenario.withoutAudio"),
      },
      {
        value: PRICING_VIDEO_AUDIO_MODES.WITH_AUDIO,
        label: t("scenario.withAudio"),
      },
    ],
  }
}

/** Shared labels for priced meters in quote summaries and recovery details. */
export function pricingMeterLabels(
  t: TFunction<"modelList">,
): Record<PriceMeter, string> {
  return {
    pages: t("scenario.pages"),
    codeExecution: t("scenario.codeExecution"),
    videoInputTokens: t("scenario.videoInputTokens"),
    imageCache: t("scenario.imageCache"),
    outputMegapixels: t("scenario.outputMegapixels"),
    characters: t("scenario.characters"),
    videoSeconds: t("scenario.videoOutput"),
    referenceImage: t("scenario.referenceImages"),
    searchUnits: t("scenario.searchUnits"),
    videoOutput: t("scenario.videoOutput"),
    input: t("scenario.meters.input"),
    output: t("scenario.meters.output"),
    cacheRead: t("scenario.meters.cacheRead"),
    cacheWrite: t("scenario.meters.cacheWrite"),
    cacheWrite12h: t("scenario.cacheWrite12h"),
    cacheWrite1h: t("scenario.cacheWrite1h"),
    svgInput: t("scenario.svgInput"),
    svgOutput: t("scenario.svgOutput"),
    request: t("scenario.meters.request"),
    image: t("scenario.image"),
    audio: t("scenario.audio"),
    search: t("scenario.search"),
    imageInput: t("scenario.imageInput"),
    imageOutput: t("scenario.imageOutput"),
    audioInput: t("scenario.audioInput"),
    audioOutput: t("scenario.audioOutput"),
    audioCache: t("scenario.audioCache"),
    outputImage: t("scenario.outputImage"),
  }
}

/** Formats ISO weekdays (0 = Sunday) as a locale-owned, non-breaking list. */
export function formatWeekdayList(days: readonly number[], language: string) {
  const formatter = new Intl.DateTimeFormat(language, {
    weekday: "short",
    timeZone: "UTC",
  })
  const labels = days.map((day) =>
    // Keep each label atomic so narrow cards cannot split `周五` across lines.
    Array.from(formatter.format(new Date(Date.UTC(2024, 0, 7 + day)))).join(
      "\u2060",
    ),
  )
  return new Intl.ListFormat(language, {
    style: "narrow",
    type: "conjunction",
  }).format(labels)
}

/** Names what is billed without including the quantity or price denominator. */
export function pricingRateItemLabels(t: TFunction<"modelList">) {
  return {
    ...pricingMeterLabels(t),
    audio: t("scenario.rateItems.audio"),
    characters: t("scenario.rateItems.characters"),
    image: t("scenario.rateItems.image"),
    outputImage: t("scenario.rateItems.outputImage"),
    outputMegapixels: t("scenario.rateItems.outputMegapixels"),
    pages: t("scenario.rateItems.pages"),
    referenceImage: t("scenario.rateItems.referenceImage"),
    request: t("scenario.rateItems.request"),
    search: t("scenario.rateItems.search"),
    searchUnits: t("scenario.rateItems.searchUnits"),
  } satisfies Record<PriceMeter, string>
}

const priceRateTextClasses: Partial<Record<PriceMeter, string>> = {
  input: "text-pricing-input",
  output: "text-pricing-output",
  cacheRead: "text-pricing-cache-read",
  cacheWrite: "text-pricing-cache-write",
  cacheWrite12h: "text-pricing-cache-write",
  cacheWrite1h: "text-pricing-cache-write",
  svgInput: "text-pricing-input",
  svgOutput: "text-pricing-output",
  request: "text-pricing-per-call",
}

/** Shares price colors across the flat and tiered catalog views. */
export function getPriceRateTextClass(meter: PriceMeter) {
  return priceRateTextClasses[meter] ?? "text-secondary-foreground"
}

/** Label a cache lifetime only when the provider specifies it. */
export function formatRateLabel(
  label: string,
  rate: PriceRate,
  language: string,
) {
  if (!rate.cacheTtlMinutes) return label
  const ttl = new Intl.NumberFormat(language, {
    style: "unit",
    unit: "minute",
    unitDisplay: "short",
  }).format(rate.cacheTtlMinutes)
  return `${label} (${ttl})`
}

/** Labels rate units consistently in published schedules and quote calculations. */
export function pricingRateUnitLabels(t: TFunction<"modelList">) {
  return {
    page: t("scenario.page"),
    megapixel: t("scenario.megapixel"),
    token: t("scenario.perMillionTokens"),
    request: t("scenario.requestUnit"),
    image: t("scenario.imageUnit"),
    second: t("scenario.second"),
    character: t("scenario.character"),
    search: t("scenario.searchRateUnit"),
    "search-unit": t("scenario.searchUnit"),
  }
}

/** The item caption gives shorter denominators enough context on the card. */
export function compactPricingRateUnitLabels(t: TFunction<"modelList">) {
  return {
    ...pricingRateUnitLabels(t),
    image: t("scenario.compactRateUnits.image"),
    second: t("scenario.compactRateUnits.second"),
    "search-unit": t("scenario.compactRateUnits.searchUnit"),
  }
}
/** Labels the denominator of a scenario quote. */
export function pricingQuoteUnitLabel(
  t: TFunction<"modelList">,
  unit: QuoteResult["unit"],
) {
  const labels = pricingRateUnitLabels(t)
  switch (unit) {
    case QUOTE_UNITS.REQUEST:
      return labels.request
    case QUOTE_UNITS.PAGE:
      return labels.page
    case QUOTE_UNITS.MEGAPIXEL:
      return labels.megapixel
    case QUOTE_UNITS.VIDEO_SECOND:
    case QUOTE_UNITS.AUDIO_SECOND:
      return labels.second
    case QUOTE_UNITS.THOUSAND_CHARACTERS:
      return t("scenario.thousandCharacters")
    case QUOTE_UNITS.SEARCH_UNIT:
      return labels["search-unit"]
    case QUOTE_UNITS.IMAGE:
      return labels.image
    case QUOTE_UNITS.MILLION_VIDEO_OUTPUT_TOKENS:
      return t("scenario.perMillionVideoTokens")
    case QUOTE_UNITS.MILLION_SELECTED_TOKENS:
      return t("scenario.perMillionTokens")
    case QUOTE_UNITS.UNRESOLVED:
      return ""
  }
}

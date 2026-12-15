import { SITE_TYPES } from "~/constants/siteType"
import type {
  ModelPricingCapability,
  ModelPricingRequest,
} from "~/services/apiAdapters/contracts/modelPricing"
import {
  BANANAROUTER_MODEL_FIELDS,
  BANANAROUTER_PRICING_SHAPES as PRICING_SHAPES,
} from "~/services/apiService/bananarouter/constants"
import {
  fetchBananaRouterGroups,
  fetchBananaRouterModels,
  getBananaRouterFixedCallPrice,
  type BananaRouterGroup,
  type BananaRouterModel,
} from "~/services/apiService/bananarouter/models"
import {
  MODEL_GROUP_ACCESS_EVIDENCE_KINDS,
  type ModelCatalogSnapshot,
} from "~/services/modelCatalog/snapshot"
import {
  MODEL_CATALOG_SCOPES,
  MODEL_LIST_SOURCE_KINDS,
  MODEL_OFFER_DETAIL_KINDS,
  MODEL_PRICE_PRECISION_KINDS,
  MODEL_PRICE_SOURCE_KINDS,
  MODEL_UNAVAILABLE_PRICE_REASONS,
  type ModelOfferScopeDetail,
} from "~/services/modelList/pricingModel"
import {
  PRICE_RATE_UNITS,
  PRICING_CONDITION_KINDS,
  PRICING_GROUP_MULTIPLIERS,
  PRICING_IMAGE_MODES,
  PRICING_IMAGE_PIXEL_BUCKETS,
  PRICING_IMAGE_SIZES,
  PRICING_ISSUE_CODES,
  PRICING_METERS,
  PRICING_RANGE_AXES,
  PRICING_SELECTION_AXES,
  PRICING_SOURCE_KINDS,
  PRICING_USAGE_MODES,
  PRICING_VIDEO_INPUTS,
  TOKENS_PER_MILLION,
} from "~/services/modelPricing/pricingConstants"
import type {
  PriceRate,
  PricingPlan,
} from "~/services/modelPricing/pricingPlan"

/**
 * OpenAI-protocol models switch to their long-context tier at 272K, every other
 * adapter at 200K. The console renders the same threshold it bills with
 * ("Input (>272K)" / "Input (>200k)" on the model hub).
 */
const LONG_CONTEXT_THRESHOLDS = { openai: 272_000, default: 200_000 } as const

/** Weekday peak windows shared by the schedule rules and their route hint. */
const PEAK_TIME_ZONE = "Asia/Shanghai"
const PEAK_WINDOWS = [
  { startMinute: 9 * 60, endMinute: 12 * 60 },
  { startMinute: 14 * 60, endMinute: 18 * 60 },
] as const
const PEAK_DAYS: number[] = [1, 2, 3, 4, 5]

/** Video resolutions the console publishes per-second and per-token columns for. */
const VIDEO_QUALITY_FIELDS = [
  ["480p", "price480pPerSec"],
  ["720p", "price720pPerSec"],
  ["768p", "price768pPerSec"],
  ["1080p", "price1080pPerSec"],
  ["2k", "price2kPerSec"],
  ["4k", "price4kPerSec"],
] as const

const cnyTokens = (amount: number): PriceRate => ({
  amount,
  currency: "CNY",
  unit: PRICE_RATE_UNITS.TOKEN,
  per: TOKENS_PER_MILLION,
})

const cnyPerCall = (amount: number): PriceRate => ({
  amount,
  currency: "CNY",
  unit: PRICE_RATE_UNITS.REQUEST,
  per: 1,
})

const cnyPerImage = (amount: number): PriceRate => ({
  amount,
  currency: "CNY",
  unit: PRICE_RATE_UNITS.IMAGE,
  per: 1,
})

const cnyPerSecond = (amount: number): PriceRate => ({
  amount,
  currency: "CNY",
  unit: PRICE_RATE_UNITS.SECOND,
  per: 1,
})

const positive = (value: number | undefined): number | undefined =>
  typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : undefined

const price = (group: BananaRouterGroup, field: string): number | undefined =>
  positive(group.prices[field])

/** Reference images are charged only above the provider's per-task allowance. */
function referenceImageRates(group: BananaRouterGroup) {
  const amount = price(group, "priceInputImage")
  return amount === undefined
    ? {}
    : {
        [PRICING_METERS.REFERENCE_IMAGE]: {
          ...cnyPerImage(amount),
          freeQuantity: group.inputImageFreeCount ?? 0,
        },
      }
}

/** Token billing: per-million input/output rates plus the cache meters. */
function tokenRates(
  group: BananaRouterGroup,
): Record<string, PriceRate> | null {
  const input = price(group, "priceInputTokens")
  const output = price(group, "priceOutputTokens")
  const textInput = price(group, "priceInputTextTokens")
  const imageInput = price(group, "priceInputImageTokens")
  const imageOutput = price(group, "priceOutputImageTokens")
  const svgInput = price(group, "priceSvgInputTokens")
  const svgOutput = price(group, "priceSvgOutputTokens")
  if (
    (input === undefined &&
      textInput === undefined &&
      imageInput === undefined &&
      svgInput === undefined) ||
    (output === undefined &&
      imageOutput === undefined &&
      svgOutput === undefined)
  )
    return null
  const rates: Record<string, PriceRate> = {}
  const ordinaryInput = input ?? textInput
  const ordinaryOutput = output
  if (ordinaryInput !== undefined)
    rates[PRICING_METERS.INPUT] = cnyTokens(ordinaryInput)
  if (ordinaryOutput !== undefined)
    rates[PRICING_METERS.OUTPUT] = cnyTokens(ordinaryOutput)
  if (imageInput !== undefined)
    rates[PRICING_METERS.IMAGE_INPUT] = cnyTokens(imageInput)
  if (imageOutput !== undefined)
    rates[PRICING_METERS.IMAGE_OUTPUT] = cnyTokens(imageOutput)
  if (svgInput !== undefined)
    rates[PRICING_METERS.SVG_INPUT] = cnyTokens(svgInput)
  if (svgOutput !== undefined)
    rates[PRICING_METERS.SVG_OUTPUT] = cnyTokens(svgOutput)
  const cacheRead = price(group, "priceCacheReadTokens")
  if (cacheRead !== undefined)
    rates[PRICING_METERS.CACHE_READ] = cnyTokens(cacheRead)
  // Newer Anthropic models publish only the tiered cache-write columns, and the
  // plaza labels the two tiers "(5m)" and "(1h)". The base column is the
  // default tier a gateway bills, so it wins when it is present.
  const cacheWrite =
    price(group, "priceCacheWriteTokens") ??
    price(group, "priceCacheWrite5mTokens")
  if (cacheWrite !== undefined)
    rates[PRICING_METERS.CACHE_WRITE] = cnyTokens(cacheWrite)
  const cacheWrite12h = price(group, "priceCacheWrite12hTokens")
  if (cacheWrite12h !== undefined)
    rates[PRICING_METERS.CACHE_WRITE12H] = cnyTokens(cacheWrite12h)
  const cacheWrite1h = price(group, "priceCacheWrite1hTokens")
  if (cacheWrite1h !== undefined)
    rates[PRICING_METERS.CACHE_WRITE1H] = cnyTokens(cacheWrite1h)
  return rates
}

/** Combines peak token rates with the group's off-peak defaults. */
function peakTokenRates(
  group: BananaRouterGroup,
  offPeakRates: Record<string, PriceRate>,
): Record<string, PriceRate> | undefined {
  const peakInput = price(group, "pricePeakInputTokens")
  const peakOutput = price(group, "pricePeakOutputTokens")
  const peakCacheRead = price(group, "pricePeakCacheReadTokens")
  if (
    peakInput === undefined &&
    peakOutput === undefined &&
    peakCacheRead === undefined
  )
    return undefined

  return {
    ...offPeakRates,
    ...(peakInput === undefined
      ? {}
      : { [PRICING_METERS.INPUT]: cnyTokens(peakInput) }),
    ...(peakOutput === undefined
      ? {}
      : { [PRICING_METERS.OUTPUT]: cnyTokens(peakOutput) }),
    ...(peakCacheRead === undefined
      ? {}
      : { [PRICING_METERS.CACHE_READ]: cnyTokens(peakCacheRead) }),
  }
}

/** Long-context tier: the console prices these fields above its own threshold. */
function longContextRates(
  group: BananaRouterGroup,
): Record<string, PriceRate> | null {
  const input = price(group, "priceInput200kTokens")
  const output = price(group, "priceOutput200kTokens")
  if (input === undefined && output === undefined) return null
  const rates: Record<string, PriceRate> = {}
  if (input !== undefined) rates[PRICING_METERS.INPUT] = cnyTokens(input)
  if (output !== undefined) rates[PRICING_METERS.OUTPUT] = cnyTokens(output)
  const cacheRead = price(group, "priceCacheRead200kTokens")
  if (cacheRead !== undefined)
    rates[PRICING_METERS.CACHE_READ] = cnyTokens(cacheRead)
  const cacheWrite = price(group, "priceCacheWrite200kTokens")
  if (cacheWrite !== undefined)
    rates[PRICING_METERS.CACHE_WRITE] = cnyTokens(cacheWrite)
  const cacheWrite12h = price(group, "priceCacheWrite12h200kTokens")
  if (cacheWrite12h !== undefined)
    rates[PRICING_METERS.CACHE_WRITE12H] = cnyTokens(cacheWrite12h)
  return rates
}

/**
 * Builds one group's schedule. Only the shapes the console prices without extra
 * media parameters are mapped; every other shape stays unpriced rather than
 * being approximated into a per-call figure.
 */
function buildPlan(
  group: BananaRouterGroup,
  model: BananaRouterModel,
  sourceUrl: string,
): PricingPlan | null {
  const source = {
    kind: PRICING_SOURCE_KINDS.ACCOUNT,
    url: sourceUrl,
  }
  if (group.pricingShape === PRICING_SHAPES.Token) {
    const rates = tokenRates(group)
    if (!rates) return null
    const long = longContextRates(group)
    const peak = peakTokenRates(group, rates)
    const threshold =
      model.adapterType === "openai"
        ? LONG_CONTEXT_THRESHOLDS.openai
        : LONG_CONTEXT_THRESHOLDS.default
    const shortContext = {
      kind: PRICING_CONDITION_KINDS.RANGE,
      axis: PRICING_RANGE_AXES.INPUT_TOKENS,
      maxExclusive: threshold + 1,
    } as const
    const rules: PricingPlan["rules"] = long
      ? [
          {
            id: "long-context",
            conditions: [
              {
                kind: PRICING_CONDITION_KINDS.RANGE,
                axis: PRICING_RANGE_AXES.INPUT_TOKENS,
                min: threshold + 1,
              },
            ],
            rates: long,
          },
        ]
      : []
    // A partial long tier proves the ordinary rate only below the boundary.
    if (long) {
      const short: Record<string, PriceRate> = {}
      for (const meter of [PRICING_METERS.INPUT, PRICING_METERS.OUTPUT]) {
        if (!long[meter] && rates[meter]) {
          short[meter] = rates[meter]
          delete rates[meter]
        }
      }
      if (Object.keys(short).length)
        rules.unshift({
          id: "short-context",
          conditions: [shortContext],
          rates: short,
        })
    }
    if (peak) {
      rules.push(
        ...PEAK_WINDOWS.map((window, index) => ({
          id: index === 0 ? "peak-morning" : "peak-afternoon",
          conditions: [
            {
              kind: PRICING_CONDITION_KINDS.TIME_WINDOW,
              timeZone: PEAK_TIME_ZONE,
              ...window,
              days: PEAK_DAYS,
            },
            // Peak overrides are published for the ordinary tier only.
            ...(long ? [shortContext] : []),
          ],
          rates: peak,
        })),
      )
    }
    return {
      rates,
      rules,
      groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
      usageMode: PRICING_USAGE_MODES.TOKENS,
      noRequestFee: true,
      // Rates already belong to the group the caller selected; the console
      // applies no further per-group multiplier to its own published table.
      source,
      issues: [],
    }
  }
  const perCall = getBananaRouterFixedCallPrice(group)
  if (perCall !== undefined) {
    return {
      rates: { [PRICING_METERS.REQUEST]: cnyPerCall(perCall) },
      rules: [],
      groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
      usageMode: PRICING_USAGE_MODES.REQUEST,
      source,
      issues: [],
    }
  }
  if (group.pricingShape === PRICING_SHAPES.ImageCount) {
    const perImage = price(group, "pricePerCall")
    if (perImage === undefined) return null
    return {
      rates: { [PRICING_METERS.IMAGE]: cnyPerImage(perImage) },
      rules: [],
      groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
      comparison: { meter: PRICING_METERS.IMAGE },
      usageMode: PRICING_USAGE_MODES.IMAGE,
      source,
      issues: [],
    }
  }
  if (group.pricingShape === PRICING_SHAPES.ResolutionBucket) {
    const buckets = [
      [PRICING_IMAGE_SIZES.K0_5, price(group, "price05k")],
      [PRICING_IMAGE_SIZES.K1, price(group, "price1k")],
      [PRICING_IMAGE_SIZES.K2, price(group, "price2k")],
      [PRICING_IMAGE_SIZES.K4, price(group, "price4k")],
    ] as const
    const rules = buckets.flatMap(([size, amount]) =>
      amount === undefined
        ? []
        : [
            {
              id: size,
              conditions: [
                {
                  kind: PRICING_CONDITION_KINDS.SELECTION,
                  axis: PRICING_SELECTION_AXES.IMAGE_SIZE,
                  value: size,
                },
              ],
              rates: { [PRICING_METERS.IMAGE]: cnyPerImage(amount) },
            },
          ],
    )
    if (!rules.length) return null
    return {
      rates: {},
      rules,
      groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
      comparison: { meter: PRICING_METERS.IMAGE },
      usageMode: PRICING_USAGE_MODES.IMAGE,
      requiresRuleMatch: true,
      source,
      issues: [],
    }
  }
  if (group.pricingShape === PRICING_SHAPES.SeedreamPro) {
    // Seedream Pro bills by composition mode and output pixel bucket. Both
    // dimensions are independent, so every published cell becomes its own rule.
    const fields = [
      [
        PRICING_IMAGE_MODES.SINGLE,
        [
          [
            "priceSeedreamProSingleLow",
            PRICING_IMAGE_PIXEL_BUCKETS.UP_TO_2_61MP,
          ],
          [
            "priceSeedreamProSingleHigh",
            PRICING_IMAGE_PIXEL_BUCKETS.UP_TO_4_63MP,
          ],
          [
            "priceSeedreamProSingleUltra",
            PRICING_IMAGE_PIXEL_BUCKETS.ABOVE_4_63MP,
          ],
        ],
      ],
      [
        PRICING_IMAGE_MODES.LAYER,
        [
          [
            "priceSeedreamProLayerLow",
            PRICING_IMAGE_PIXEL_BUCKETS.UP_TO_2_61MP,
          ],
          [
            "priceSeedreamProLayerHigh",
            PRICING_IMAGE_PIXEL_BUCKETS.UP_TO_4_63MP,
          ],
          [
            "priceSeedreamProLayerUltra",
            PRICING_IMAGE_PIXEL_BUCKETS.ABOVE_4_63MP,
          ],
        ],
      ],
    ] as const
    const rules = fields.flatMap(([mode, buckets]) =>
      buckets.flatMap(([field, bucket]) => {
        const amount = price(group, field)
        return amount === undefined
          ? []
          : [
              {
                id: `${mode}-${bucket}`,
                conditions: [
                  {
                    kind: PRICING_CONDITION_KINDS.SELECTION,
                    axis: PRICING_SELECTION_AXES.IMAGE_MODE,
                    value: mode,
                  },
                  {
                    kind: PRICING_CONDITION_KINDS.SELECTION,
                    axis: PRICING_SELECTION_AXES.IMAGE_PIXEL_BUCKET,
                    value: bucket,
                  },
                ],
                rates: { [PRICING_METERS.IMAGE]: cnyPerImage(amount) },
              },
            ]
      }),
    )
    if (!rules.length) return null
    return {
      rates: referenceImageRates(group),
      rules,
      groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
      comparison: { meter: PRICING_METERS.IMAGE },
      usageMode: PRICING_USAGE_MODES.IMAGE,
      requiresRuleMatch: true,
      source,
      issues: [],
    }
  }
  if (group.pricingShape === PRICING_SHAPES.VideoDuration) {
    // The console bills these models per output second, with one column per
    // resolution; the plaza quotes the cheapest as "From ¥X/second".
    const rules = VIDEO_QUALITY_FIELDS.flatMap(([quality, field]) => {
      const amount = price(group, field)
      return amount === undefined
        ? []
        : [
            {
              id: quality,
              conditions: [
                {
                  kind: PRICING_CONDITION_KINDS.SELECTION,
                  axis: PRICING_SELECTION_AXES.VIDEO_QUALITY,
                  value: quality,
                },
              ],
              rates: { [PRICING_METERS.VIDEO_SECONDS]: cnyPerSecond(amount) },
            },
          ]
    })
    if (!rules.length) return null
    return {
      rates: {},
      rules,
      groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
      comparison: { meter: PRICING_METERS.VIDEO_SECONDS },
      usageMode: PRICING_USAGE_MODES.METERED,
      requiresRuleMatch: true,
      source,
      issues: [],
    }
  }
  if (group.pricingShape === PRICING_SHAPES.VideoUsage) {
    // Input-video seconds are an additional surcharge on top of the output rate,
    // so both meters stay visible rather than collapsing into one figure.
    const rules = VIDEO_QUALITY_FIELDS.flatMap(([quality, field]) => {
      const amount = price(group, field)
      return amount === undefined
        ? []
        : [
            {
              id: quality,
              conditions: [
                {
                  kind: PRICING_CONDITION_KINDS.SELECTION,
                  axis: PRICING_SELECTION_AXES.VIDEO_QUALITY,
                  value: quality,
                },
              ],
              rates: { [PRICING_METERS.VIDEO_SECONDS]: cnyPerSecond(amount) },
            },
          ]
    })
    if (!rules.length) return null
    const hasInputSurcharge = [
      "priceInputVideo768pPerSec",
      "priceInputVideo2kPerSec",
    ].some((field) => price(group, field) !== undefined)
    return {
      rates: referenceImageRates(group),
      rules,
      groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
      comparison: { meter: PRICING_METERS.VIDEO_SECONDS },
      usageMode: PRICING_USAGE_MODES.METERED,
      requiresRuleMatch: true,
      // A variable input-video surcharge has no single published amount
      // in this group's columns, so the quote must not imply it is included.
      source: hasInputSurcharge
        ? { ...source, hasUnpricedCharges: true }
        : source,
      issues: hasInputSurcharge
        ? [{ code: PRICING_ISSUE_CODES.UNKNOWN_FEES }]
        : [],
    }
  }
  if (group.pricingShape === PRICING_SHAPES.VideoToken) {
    // Video-token billing prices each million generated video tokens by output
    // quality and by whether a source video was supplied.
    const rules = [
      ["sd", false, "priceVideoTokenSdNoVideo1m"],
      ["sd", true, "priceVideoTokenSdVideo1m"],
      ["hd", false, "priceVideoTokenHdNoVideo1m"],
      ["hd", true, "priceVideoTokenHdVideo1m"],
    ].flatMap(([quality, withVideo, field]) => {
      const amount = price(group, String(field))
      return amount === undefined
        ? []
        : [
            {
              id: `${quality}-${withVideo ? "with-video" : "without-video"}`,
              conditions: [
                {
                  kind: PRICING_CONDITION_KINDS.SELECTION,
                  axis: PRICING_SELECTION_AXES.VIDEO_QUALITY,
                  value: String(quality),
                },
                {
                  kind: PRICING_CONDITION_KINDS.SELECTION,
                  axis: PRICING_SELECTION_AXES.VIDEO_INPUT,
                  value: withVideo
                    ? PRICING_VIDEO_INPUTS.WITH_VIDEO
                    : PRICING_VIDEO_INPUTS.WITHOUT_VIDEO,
                },
              ],
              rates: { [PRICING_METERS.VIDEO_OUTPUT]: cnyTokens(amount) },
            },
          ]
    })
    if (!rules.length) return null
    return {
      rates: {},
      rules,
      groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
      usageMode: PRICING_USAGE_MODES.VIDEO,
      requiresRuleMatch: true,
      source,
      issues: [],
    }
  }
  return null
}

/**
 * The cheapest amount a schedule quotes, used to pick which of a model's groups
 * represents it in a single-plan catalog row.
 */
function lowestAmount(plan: PricingPlan): number | null {
  const rates = [
    ...Object.entries(plan.rates),
    ...plan.rules.flatMap((rule) => Object.entries(rule.rates)),
  ]
  // Token plans are compared on their cheapest input-side rate. A group that
  // only publishes SVG-authoring rates still has a usable plan, so fall back to
  // every positive rate when none of the usual browsing meters is present.
  const browsingMeters = new Set<string>([
    PRICING_METERS.INPUT,
    PRICING_METERS.IMAGE_INPUT,
    PRICING_METERS.SVG_INPUT,
  ])
  const preferred =
    plan.usageMode === PRICING_USAGE_MODES.TOKENS
      ? rates.filter(([meter]) => browsingMeters.has(meter))
      : []
  const browsingRates = plan.comparison
    ? rates.filter(([meter]) => meter === plan.comparison?.meter)
    : preferred.length > 0
      ? preferred
      : rates
  const amounts = browsingRates
    .map(([, rate]) => rate.amount / rate.per)
    .filter((amount) => Number.isFinite(amount) && amount > 0)
  return amounts.length ? Math.min(...amounts) : null
}

/** Limit the catalog to the key’s bound routes before choosing default prices. */
async function fetchPricing(
  request: ModelPricingRequest,
  boundGroups?: readonly string[],
): Promise<ModelCatalogSnapshot> {
  const sourceUrl = `${new URL(request.baseUrl).origin}/model-plaza`
  // The catalogue is provider-wide and public; the groups are account-scoped
  // and carry the only price schedule the deployment publishes.
  const [models, groups] = await Promise.all([
    fetchBananaRouterModels(request),
    fetchBananaRouterGroups(request),
  ])
  const allowed = boundGroups && new Set(boundGroups)
  return buildBananaRouterModelCatalog(
    models,
    allowed ? groups.filter((group) => allowed.has(group.code)) : groups,
    sourceUrl,
  )
}

export const bananaRouterModelPricing: ModelPricingCapability = {
  cacheVersion: "published-currency-v2",
  runtimeKeyFallback: "account-pricing",
  fetchPricing,
  fetchPricingForGroups: fetchPricing,
}

/** Keep route promotions with their native group, including groups without a quote. */
function offerScope(group: BananaRouterGroup) {
  const details: ModelOfferScopeDetail[] = []
  if (group.priceBadgeText)
    details.push({
      kind: MODEL_OFFER_DETAIL_KINDS.CUSTOM_BADGE,
      text: group.priceBadgeText,
    })
  else if (
    group.priceBadgeType === BANANAROUTER_MODEL_FIELDS.DiscountBadge &&
    group.priceBadgeDiscount !== undefined &&
    group.priceBadgeDiscount > 0
  )
    details.push({
      kind: MODEL_OFFER_DETAIL_KINDS.DISCOUNT,
      percent: group.priceBadgeDiscount,
    })
  if (group.inputImageFreeCount && group.inputImageFreeCount > 0)
    details.push({
      kind: MODEL_OFFER_DETAIL_KINDS.FREE_INPUT_IMAGES,
      count: group.inputImageFreeCount,
    })
  if (
    price(group, "pricePeakInputTokens") !== undefined ||
    price(group, "pricePeakOutputTokens") !== undefined ||
    price(group, "pricePeakCacheReadTokens") !== undefined
  )
    details.push({
      kind: MODEL_OFFER_DETAIL_KINDS.PEAK_WINDOW,
      timeZone: PEAK_TIME_ZONE,
      windows: PEAK_WINDOWS,
      days: PEAK_DAYS,
    })
  if (
    price(group, "priceInputTextTokens") !== undefined &&
    price(group, "priceInputImageTokens") !== undefined &&
    price(group, "priceOutputImageTokens") !== undefined
  )
    details.push({ kind: MODEL_OFFER_DETAIL_KINDS.SEPARATE_IMAGE_METERS })
  if (
    group.pricingShape === PRICING_SHAPES.SeedreamPro ||
    group.pricingShape === PRICING_SHAPES.VideoUsage
  ) {
    const excessInputImage = price(group, "priceInputImage")
    if (excessInputImage !== undefined)
      details.push({
        kind: MODEL_OFFER_DETAIL_KINDS.EXCESS_INPUT_IMAGE,
        amount: excessInputImage,
        currency: "CNY",
      })
  }
  if (group.pricingShape === PRICING_SHAPES.VideoUsage) {
    const rates = (
      [
        ["768p", price(group, "priceInputVideo768pPerSec")],
        ["2K", price(group, "priceInputVideo2kPerSec")],
      ] as const
    ).flatMap(([label, amount]) =>
      amount === undefined ? [] : [{ label, amount }],
    )
    if (rates.length)
      details.push({
        kind: MODEL_OFFER_DETAIL_KINDS.REFERENCE_VIDEO,
        currency: "CNY",
        rates,
      })
  }
  return {
    kind: "route" as const,
    id: group.code,
    label: group.name || group.code,
    ...(group.description ? { description: group.description } : {}),
    ...(details.length ? { details } : {}),
  }
}

/** Join public models to the account's route schedules by model code. */
export function buildBananaRouterModelCatalog(
  models: BananaRouterModel[],
  groups: BananaRouterGroup[],
  sourceUrl: string,
): ModelCatalogSnapshot {
  const groupsByModel = new Map<string, BananaRouterGroup[]>()
  for (const group of groups) {
    const list = groupsByModel.get(group.modelCode) ?? []
    list.push(group)
    groupsByModel.set(group.modelCode, list)
  }
  const groupDisplayNames: Record<string, string> = {}
  for (const group of groups) {
    groupDisplayNames[group.code] = group.name || group.code
  }

  const rows: ModelCatalogSnapshot["data"] = models.map((model) => {
    const candidates = groupsByModel.get(model.modelCode) ?? []
    const priced = candidates.flatMap((group) => {
      const plan = buildPlan(group, model, sourceUrl)
      if (!plan) return []
      const amount = lowestAmount(plan)
      return amount === null ? [] : [{ group, plan, amount }]
    })
    // The console's model hub quotes the first shape a model allows that it
    // actually has groups for, and the cheapest group of that shape. Comparing
    // across shapes would mix request and token units.
    const shapes = [
      ...new Set([
        ...model.allowedPricingShapes,
        ...priced.map(({ group }) => group.pricingShape),
      ]),
    ]
    const ordered = shapes.flatMap((shape) =>
      priced
        .filter((entry) => entry.group.pricingShape === shape)
        .sort((left, right) => left.amount - right.amount),
    )
    const chosen = ordered[0]
    const enableGroups = candidates.map((group) => group.code)
    const pricedCodes = new Set(priced.map(({ group }) => group.code))
    const isMedia = model.type !== BANANAROUTER_MODEL_FIELDS.LanguageModel
    const unavailable: ModelCatalogSnapshot["data"][number] = {
      model_name: model.modelCode,
      display_name: model.name,
      owner_by: model.vendor,
      vendorEvidence: { kind: "publisher", name: model.vendor },
      quota_type: isMedia ? 1 : 0,
      model_ratio: 0,
      model_price: 0,
      completion_ratio: 1,
      enable_groups: enableGroups,
      groupDisplayNames,
      publishedOffers: [
        ...ordered.map(({ group, plan }, browsePriority) => ({
          scope: offerScope(group),
          pricingPlan: plan,
          billingType:
            plan.usageMode === PRICING_USAGE_MODES.TOKENS
              ? (0 as const)
              : (1 as const),
          browsePriority,
        })),
        ...candidates
          .filter((group) => !pricedCodes.has(group.code))
          .map((group) => ({
            scope: offerScope(group),
            billingType:
              group.billingType === BANANAROUTER_MODEL_FIELDS.TokenBilling
                ? (0 as const)
                : (1 as const),
          })),
      ],
      supported_endpoint_types: [],
      price_metadata: {
        source: MODEL_PRICE_SOURCE_KINDS.PROVIDER_CATALOG,
        precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
        source_url: sourceUrl,
        unavailable_reason: candidates.length
          ? MODEL_UNAVAILABLE_PRICE_REASONS.PRICING_RULES_UNAVAILABLE
          : MODEL_UNAVAILABLE_PRICE_REASONS.NO_USABLE_GROUP,
      },
    }
    if (!chosen) return unavailable
    return {
      ...unavailable,
      quota_type: chosen.plan.usageMode === PRICING_USAGE_MODES.TOKENS ? 0 : 1,
      pricingPlan: chosen.plan,
      price_metadata: {
        source: MODEL_PRICE_SOURCE_KINDS.PROVIDER_CATALOG,
        precision: MODEL_PRICE_PRECISION_KINDS.EXACT,
      },
    }
  })

  return {
    data: rows,
    groupAccess: {
      kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
      usableGroups: groups.map((group) => group.code),
    },
    groupRatios: {},
    success: true,
    model_list_source: {
      kind: MODEL_LIST_SOURCE_KINDS.PROVIDER_CATALOG,
      provider: SITE_TYPES.BANANAROUTER,
      offerScopeKind: "route",
      catalogScope: MODEL_CATALOG_SCOPES.PROVIDER,
      pricingCurrency: "CNY",
      supportsPricing: true,
      actionPolicy: {
        supportsGroupFiltering: true,
        supportsAccountSummary: false,
        supportsTokenCompatibility: true,
        supportsCredentialVerification: true,
        supportsBatchCredentialVerification: true,
        supportsCliVerification: true,
      },
    },
  }
}

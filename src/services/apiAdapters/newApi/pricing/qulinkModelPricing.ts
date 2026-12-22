import { SITE_TYPES } from "~/constants/siteType"
import { multiplyDecimal, parseDecimal } from "~/services/amounts/decimal"
import { QULINK_POINTS_ASSET } from "~/services/apiService/newApiFamily/quotaAsset"
import {
  MODEL_GROUP_ACCESS_EVIDENCE_KINDS,
  type ModelCatalogModel,
  type ModelCatalogSnapshot,
} from "~/services/modelCatalog/snapshot"
import { createAccountBoundCatalogActionPolicy } from "~/services/modelList/catalogActionPolicy"
import {
  MODEL_PRICING_BILLING_TYPES as BillingType,
  MODEL_CATALOG_SCOPES,
  MODEL_LIST_PRICING_KINDS,
  MODEL_LIST_SOURCE_KINDS,
  MODEL_OFFER_DETAIL_KINDS,
  MODEL_PRICE_PRECISION_KINDS,
  MODEL_PRICE_SOURCE_KINDS,
  MODEL_UNAVAILABLE_PRICE_REASONS,
  PUBLISHED_MODEL_OFFER_SCOPE_KINDS,
} from "~/services/modelList/pricingModel"
import type {
  ModelOfferScopeDetail,
  PublishedModelOffer,
  PublishedUnitPrice,
} from "~/services/modelList/pricingModel"
import {
  PRICE_RATE_UNITS,
  PRICING_METERS,
  TOKENS_PER_MILLION,
} from "~/services/modelPricing/pricingConstants"
import {
  QUOTA_COMPARISON_SCOPES,
  QUOTA_ROUNDING_MODES,
  quotaTokenRates,
} from "~/services/modelPricing/quotaPricing"
import { isPlainObject } from "~/utils/core/object"

const POINTS_CATALOG_URL = "https://qulink.cyou/points/models"
const BILLING = {
  Tiered: "tiered_expr",
  Fixed: "fixed",
  PerCall: "per_call",
  PerImage: "per_image",
  PerRequest: "per_request",
  PerMillion: "per_million_tokens",
  Tokens: "tokens",
} as const
const MARKETPLACE_MODES = { Paid: "paid", Points: "points" } as const
type MarketplaceMode =
  (typeof MARKETPLACE_MODES)[keyof typeof MARKETPLACE_MODES]
const CURRENCIES = { USD: "USD", CNY: "CNY", Points: "POINTS" } as const
type TokenPriceKey = keyof NonNullable<
  ModelCatalogModel["token_price_usd_per_million"]
>
const BASE_TOKEN_KEYS = { Input: "input", Output: "output" } as const
const TOKEN_METERS = new Map<TokenPriceKey, PublishedUnitPrice["meter"]>([
  [BASE_TOKEN_KEYS.Input, PRICING_METERS.INPUT],
  [BASE_TOKEN_KEYS.Output, PRICING_METERS.OUTPUT],
  ["cache_read", PRICING_METERS.CACHE_READ],
  ["cache_write", PRICING_METERS.CACHE_WRITE],
  ["cache_write_1h", PRICING_METERS.CACHE_WRITE1H],
])
type FiatCurrency = typeof CURRENCIES.USD | typeof CURRENCIES.CNY
const TOKEN_UNIT_FACTORS = new Map([
  [BILLING.PerMillion, 1],
  ["million_tokens", 1],
  ["per_token", TOKENS_PER_MILLION],
  ["per_1k_tokens", 1_000],
  ["1k_tokens", 1_000],
  ["1K", 1_000],
])

/** Read a finite nonnegative number from the provider response. */
function readAmount(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0)
    return undefined
  return value
}

/** Keep only the currencies supported by the published marketplace. */
function readCurrency(
  quote: Record<string, unknown>,
): FiatCurrency | undefined {
  const currency = quote.final_price_currency ?? quote.price_currency
  return currency === CURRENCIES.USD || currency === CURRENCIES.CNY
    ? currency
    : undefined
}

/** Only complete groups with known meters can be rendered independently. */
function readTokenGroup(group: unknown, points: boolean) {
  if (
    !isPlainObject(group) ||
    (group.condition !== undefined && typeof group.condition !== "string") ||
    !Array.isArray(group.items) ||
    (group.notes !== undefined &&
      (!Array.isArray(group.notes) || group.notes.length > 0))
  )
    return undefined

  const prices = new Map<TokenPriceKey, number>()
  let unit: unknown
  for (const item of group.items) {
    if (!isPlainObject(item) || typeof item.key !== "string") return undefined
    const key = item.key as TokenPriceKey
    if (!TOKEN_METERS.has(key) || prices.has(key)) {
      return undefined
    }
    const amount = readAmount(item.amount)
    const itemUnit = item.unit
    if (
      amount === undefined ||
      (points ? pointsPerMillion : pricePerMillion)(amount, itemUnit) ===
        undefined
    )
      return undefined
    if (unit !== undefined && unit !== itemUnit) return undefined
    unit = itemUnit
    prices.set(key, amount)
  }

  return {
    condition: quoteText(group.condition),
    unit,
    prices,
    ...(prices.has(BASE_TOKEN_KEYS.Input)
      ? { input: prices.get(BASE_TOKEN_KEYS.Input) }
      : {}),
    ...(prices.has(BASE_TOKEN_KEYS.Output)
      ? { output: prices.get(BASE_TOKEN_KEYS.Output) }
      : {}),
  }
}

/** Keep conditional groups separate from prices eligible for flat comparisons. */
function readPublicTokenPrices(value: unknown) {
  if (
    !isPlainObject(value) ||
    value.version !== 1 ||
    value.status !== "complete" ||
    (value.currency !== CURRENCIES.USD &&
      value.currency !== CURRENCIES.CNY &&
      value.currency !== CURRENCIES.Points) ||
    value.kind !== BILLING.Tokens ||
    !Array.isArray(value.groups)
  )
    return undefined
  const groups = value.groups.map((group) =>
    readTokenGroup(group, value.currency === CURRENCIES.Points),
  )
  if (!groups.every((group) => group !== undefined)) return undefined
  const flat =
    groups.length === 1 && !groups[0]?.condition ? groups[0] : undefined
  return { currency: value.currency, groups, flat }
}

/** Read the site's positive USD exchange rate for CNY conversion. */
function readUsdToCnyRate(siteStatus: unknown): number | undefined {
  if (!isPlainObject(siteStatus)) return undefined
  const rate = Number(siteStatus.usd_exchange_rate)
  return Number.isFinite(rate) && rate > 0 ? rate : undefined
}

/** Both money and points accept exactly the same published token units. */
function tokenUnitFactor(unit: unknown): number | undefined {
  return typeof unit === "string" ? TOKEN_UNIT_FACTORS.get(unit) : undefined
}

/** Convert a provider token-price unit to a per-million-token amount. */
function pricePerMillion(value: number, unit: unknown): number | undefined {
  const factor = tokenUnitFactor(unit)
  if (factor === undefined) return undefined
  const perMillion = value * factor
  return Number.isFinite(perMillion) ? perMillion : undefined
}

/** Scale points per token to the shared per-million display using exact decimals. */
function pointsPerMillion(value: number | undefined, unit: unknown) {
  if (value === undefined) return undefined
  const factor = tokenUnitFactor(unit)
  const decimal = parseDecimal(value)
  if (factor === undefined || decimal === undefined) return undefined
  const result = multiplyDecimal(decimal, String(factor))
  const amount = Number(result)
  return Number.isFinite(amount) ? amount : undefined
}

/** Convert one supported provider amount to USD per million tokens. */
function toUsd(
  value: number | undefined,
  currency: FiatCurrency | undefined,
  usdToCnyRate: number | undefined,
  unit: unknown,
): number | undefined {
  if (value === undefined || currency === undefined) return undefined
  if (currency === CURRENCIES.CNY && usdToCnyRate === undefined)
    return undefined
  const perMillion = pricePerMillion(value, unit)
  if (perMillion === undefined) return undefined
  const usdPerMillion =
    currency === CURRENCIES.CNY ? perMillion / usdToCnyRate! : perMillion
  return Number.isFinite(usdPerMillion) ? usdPerMillion : undefined
}

/** Map a published quote to the shared model catalog representation. */
function normalizeQuote(
  quote: Record<string, unknown>,
  usdToCnyRate: number | undefined,
  mode: MarketplaceMode,
  routeNames: ReadonlyMap<string, string>,
): ModelCatalogModel | undefined {
  if (typeof quote.model_name !== "string" || !quote.model_name.trim())
    return undefined

  const modelName = quote.model_name.trim()
  const base = {
    model_name: modelName,
    ...(typeof quote.display_name === "string" && quote.display_name.trim()
      ? { display_name: quote.display_name.trim() }
      : {}),
    quota_type: BillingType.TOKEN,
    model_ratio: 0,
    model_price: 0,
    completion_ratio: 0,
    enable_groups: [],
    supported_endpoint_types: [],
  } satisfies ModelCatalogModel
  const pricing = readPublicTokenPrices(quote.public_pricing)
  if (mode === MARKETPLACE_MODES.Points)
    return normalizePointsQuote(quote, base, pricing, routeNames)

  // Keep every amount on its source basis. Structured-only meters may use a
  // different currency and denominator from the top-level final prices.
  const tokenPrices: NonNullable<
    ModelCatalogModel["token_price_usd_per_million"]
  > = {}
  const currency = readCurrency(quote)
  const structuredCurrency = pricing?.currency
  let convertedCny = false
  const addRate = (
    key: TokenPriceKey,
    value: number | undefined,
    source: FiatCurrency | undefined,
    unit: unknown,
  ) => {
    const amount = toUsd(value, source, usdToCnyRate, unit)
    if (amount === undefined) return
    tokenPrices[key] = amount
    convertedCny ||= source === CURRENCIES.CNY
  }
  addRate(
    BASE_TOKEN_KEYS.Input,
    readAmount(quote.final_input_price ?? quote.input_price),
    currency,
    quote.price_unit,
  )
  addRate(
    BASE_TOKEN_KEYS.Output,
    readAmount(quote.final_output_price ?? quote.output_price),
    currency,
    quote.price_unit,
  )
  if (pricing?.flat && structuredCurrency !== CURRENCIES.Points) {
    for (const [key, value] of pricing.flat.prices) {
      if (tokenPrices[key] === undefined)
        addRate(key, value, structuredCurrency, pricing.flat.unit)
    }
  }
  const hasPrice = Object.keys(tokenPrices).length > 0
  return {
    ...base,
    ...(hasPrice ? { token_price_usd_per_million: tokenPrices } : {}),
    price_metadata: {
      source: MODEL_PRICE_SOURCE_KINDS.PROVIDER_CATALOG,
      precision: hasPrice
        ? MODEL_PRICE_PRECISION_KINDS.EXACT
        : MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
      ...(!hasPrice
        ? {
            unavailable_reason:
              MODEL_UNAVAILABLE_PRICE_REASONS.PRICING_SOURCE_UNAVAILABLE,
          }
        : {}),
      ...(convertedCny && usdToCnyRate !== undefined
        ? { usd_to_cny_rate: usdToCnyRate }
        : {}),
    },
  }
}

/** Keep conditional points offers out of flat token comparisons. */
function normalizePointsQuote(
  quote: Record<string, unknown>,
  base: ModelCatalogModel,
  publicPointPrices: ReturnType<typeof readPublicTokenPrices>,
  routeNames: ReadonlyMap<string, string>,
): ModelCatalogModel {
  const fixedPrice = readQulinkPointsUnitPrice(quote)
  const pointPrices =
    publicPointPrices?.currency === CURRENCIES.Points
      ? publicPointPrices.flat
      : undefined
  const hasStructuredPointPricing =
    isPlainObject(quote.public_pricing) &&
    quote.public_pricing.currency === CURRENCIES.Points &&
    quote.public_pricing.kind === BILLING.Tokens
  // Flat fields may repeat only the first tier of a conditional price.
  const hasUnsupportedPointRules =
    pointPrices === undefined &&
    (hasStructuredPointPricing ||
      quote.billing_mode === BILLING.Tiered ||
      quote.billing_type === BILLING.Tiered)
  const unit =
    pointPrices?.unit ??
    quote.price_unit ??
    (quote.points_input_price !== undefined ||
    quote.points_output_price !== undefined
      ? BILLING.PerMillion
      : undefined)
  // A structured quote can omit one meter. Never fill it from the flat fields.
  const rates = hasUnsupportedPointRules
    ? undefined
    : (pointPrices ?? {
        input: readAmount(quote.points_input_price),
        output: readAmount(quote.points_output_price),
      })
  const tokenPrices =
    pointPrices?.prices ??
    new Map<TokenPriceKey, number | undefined>([
      [BASE_TOKEN_KEYS.Input, rates?.input],
      [BASE_TOKEN_KEYS.Output, rates?.output],
    ])
  const prices = fixedPrice ? [fixedPrice] : pointsTokenRates(tokenPrices, unit)
  const quotaRates = quotaTokenRates(prices, QULINK_POINTS_ASSET.id)
  const hasPointPrice = Object.keys(quotaRates).length > 0
  const quotaPricing: ModelCatalogModel["quotaPricing"] = hasPointPrice
    ? {
        unit: {
          id: QULINK_POINTS_ASSET.id,
          label: QULINK_POINTS_ASSET.label,
          displayScale: QULINK_POINTS_ASSET.displayScale,
          displayLabel: QULINK_POINTS_ASSET.displayLabel,
        },
        rates: quotaRates,
        adjustments: [],
        comparisonScope: QUOTA_COMPARISON_SCOPES.Source,
        rounding: QUOTA_ROUNDING_MODES.None,
        sourceUrl: POINTS_CATALOG_URL,
      }
    : undefined

  const route = quoteText(quote.route_choice)
  const label = route && routeNames.get(route)
  const publishedOffers = readQulinkPointsPublishedOffers(
    quote,
    prices,
    publicPointPrices?.currency === CURRENCIES.Points
      ? publicPointPrices.groups
      : [],
    route && label ? { id: route, label, quotaPricing } : undefined,
  )
  const hasPrice =
    hasPointPrice ||
    fixedPrice ||
    publishedOffers.some((offer) => offer.publishedUnitPrices?.length)

  return {
    ...base,
    ...(route && label ? { enable_groups: [route] } : {}),
    ...(publishedOffers.length
      ? { publishedOffers }
      : fixedPrice
        ? { publishedUnitPrices: [fixedPrice] }
        : {}),
    ...(quotaPricing ? { quotaPricing } : {}),
    price_metadata: {
      source: MODEL_PRICE_SOURCE_KINDS.PROVIDER_CATALOG,
      precision: hasPrice
        ? MODEL_PRICE_PRECISION_KINDS.EXACT
        : MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
      ...(!hasPrice
        ? {
            unavailable_reason: hasUnsupportedPointRules
              ? MODEL_UNAVAILABLE_PRICE_REASONS.PRICING_RULES_UNAVAILABLE
              : MODEL_UNAVAILABLE_PRICE_REASONS.PRICING_SOURCE_UNAVAILABLE,
          }
        : {}),
      billing_mode_known: true,
      ...(!hasPointPrice && hasPrice ? { source_url: POINTS_CATALOG_URL } : {}),
    },
  }
}

/** Ignore blank marketplace identifiers and labels when resolving an offer. */
function quoteText(value: unknown) {
  return typeof value === "string" ? value.trim() || undefined : undefined
}

/** Normalize each published token meter once for both display and quota evaluation. */
function pointsTokenRates(
  prices: ReadonlyMap<TokenPriceKey, number | undefined>,
  unit: unknown,
): PublishedUnitPrice[] {
  return [...prices].flatMap(([key, value]) => {
    const meter = TOKEN_METERS.get(key)
    const amount = pointsPerMillion(value, unit)
    return meter && amount !== undefined
      ? [
          {
            asset: QULINK_POINTS_ASSET,
            meter,
            unit: PRICE_RATE_UNITS.TOKEN,
            amount,
            per: TOKENS_PER_MILLION,
          },
        ]
      : []
  })
}

/** Marketplace history belongs to one model and merchant route, not the account. */
function pointsRouteDetails(quote: Record<string, unknown>) {
  const details: ModelOfferScopeDetail[] = []
  const ttft = readAmount(quote.median_ttft)
  if (ttft !== undefined && ttft > 0) {
    details.push({
      kind: MODEL_OFFER_DETAIL_KINDS.MEDIAN_TTFT,
      milliseconds: ttft,
    })
  }
  const cacheHitRate = readAmount(quote.cache_hit_rate)
  if (
    quote.cache_hit_rate_available !== false &&
    cacheHitRate !== undefined &&
    cacheHitRate <= 100
  ) {
    const windowSeconds = readAmount(quote.cache_hit_rate_window_seconds)
    const computedAtSeconds = readAmount(quote.cache_hit_rate_computed_at)
    details.push({
      kind: MODEL_OFFER_DETAIL_KINDS.CACHE_HIT_RATE,
      percent: cacheHitRate,
      ...(windowSeconds ? { windowSeconds } : {}),
      ...(computedAtSeconds &&
      Number.isFinite(new Date(computedAtSeconds * 1000).getTime())
        ? { computedAtSeconds }
        : {}),
    })
  }
  return details.length ? details : undefined
}

/** Scope published points rates to the upstream offer that supplied them. */
function readQulinkPointsPublishedOffers(
  quote: Record<string, unknown>,
  prices: PublishedUnitPrice[],
  groups: NonNullable<ReturnType<typeof readPublicTokenPrices>>["groups"],
  route?: {
    id: string
    label: string
    quotaPricing: ModelCatalogModel["quotaPricing"]
  },
): PublishedModelOffer[] {
  const billingType =
    prices.length && prices[0]?.unit !== PRICE_RATE_UNITS.TOKEN
      ? BillingType.PER_CALL
      : BillingType.TOKEN
  // One selectable offer per route, including all tiers on that route.
  if (route) {
    const { id, label, quotaPricing } = route
    const rates = prices.length
      ? prices
      : groups.every((group) => group.condition && group.prices.size)
        ? groups.flatMap((group) =>
            pointsTokenRates(group.prices, group.unit).map((rate) => ({
              ...rate,
              condition: group.condition,
            })),
          )
        : []
    return [
      {
        scope: {
          kind: PUBLISHED_MODEL_OFFER_SCOPE_KINDS.ROUTE,
          id,
          label,
          details: pointsRouteDetails(quote),
        },
        billingType,
        // An explicit empty list prevents inheritance of a model-level fallback.
        publishedUnitPrices: rates,
        ...(quotaPricing ? { quotaPricing } : {}),
      },
    ]
  }
  const providerId = quoteText(quote.provider_id)
  const offerId = quoteText(quote.quote_id) ?? providerId
  if (!offerId) return []
  const label = quoteText(quote.provider_name) ?? providerId ?? offerId
  const kind = PUBLISHED_MODEL_OFFER_SCOPE_KINDS.REFERENCE
  if (prices.length)
    return [
      {
        scope: { kind, id: offerId, label },
        billingType,
        publishedUnitPrices: prices,
      },
    ]
  // Keep the provider's qualifier on every row. A partial schedule is misleading.
  const tiers: PublishedModelOffer[] = []
  for (const group of groups) {
    if (!group.condition || !group.prices.size) return []
    tiers.push({
      scope: {
        kind,
        id: offerId + ":" + tiers.length,
        label: label + " · " + group.condition,
      },
      billingType: BillingType.TOKEN,
      publishedUnitPrices: pointsTokenRates(group.prices, group.unit),
    })
  }
  return tiers
}

/** Preserve supported fixed points charges in their published measurement unit. */
function readQulinkPointsUnitPrice(
  quote: Record<string, unknown>,
): PublishedUnitPrice | undefined {
  if (
    quote.billing_type !== BILLING.PerCall ||
    quote.billing_mode !== BILLING.Fixed ||
    quote.price_currency !== CURRENCIES.Points
  ) {
    return undefined
  }

  const unit =
    quote.price_unit === BILLING.PerImage
      ? PRICE_RATE_UNITS.IMAGE
      : quote.price_unit === BILLING.PerRequest ||
          quote.price_unit === BILLING.PerCall
        ? PRICE_RATE_UNITS.REQUEST
        : undefined
  const amount = readAmount(quote.points_fixed_price)
  if (unit === undefined || amount === undefined) return undefined

  return {
    asset: QULINK_POINTS_ASSET,
    meter: unit,
    unit,
    amount,
    per: 1,
  }
}

/** Count the explicit input and output prices on a normalized quote. */
function quoteCompleteness(
  model: ModelCatalogModel,
  mode: MarketplaceMode,
): number {
  const prices =
    mode === MARKETPLACE_MODES.Points
      ? model.quotaPricing?.rates
      : model.token_price_usd_per_million
  return (
    Number(prices?.input !== undefined) + Number(prices?.output !== undefined)
  )
}

/** Sum normalized token prices when selecting among model quotes. */
function quoteCost(model: ModelCatalogModel, mode: MarketplaceMode): number {
  if (mode === MARKETPLACE_MODES.Paid)
    return (
      (model.token_price_usd_per_million?.input ?? 0) +
      (model.token_price_usd_per_million?.output ?? 0)
    )
  const quotaRates = model.quotaPricing?.rates
  return (quotaRates?.input?.amount ?? 0) + (quotaRates?.output?.amount ?? 0)
}

/** Choose the flat summary separately from all published prices and their availability. */
function mergeModelQuotes(
  rows: ModelCatalogModel[],
  mode: MarketplaceMode,
): ModelCatalogModel {
  if (rows.length === 1) return rows[0]!
  const selected = rows.reduce((best, model) => {
    const difference =
      quoteCompleteness(model, mode) - quoteCompleteness(best, mode)
    return difference > 0 ||
      (difference === 0 && quoteCost(model, mode) < quoteCost(best, mode))
      ? model
      : best
  })
  const publishedUnitPrices = rows.flatMap(
    (row) => row.publishedUnitPrices ?? [],
  )
  const publishedOffers = rows.flatMap((row) => row.publishedOffers ?? [])
  // A selected merchant hides the source rates. Keep unscoped prices in the
  // read-only references, outside the merchant picker and price comparisons.
  if (publishedUnitPrices.length && publishedOffers.length) {
    let id = "qulink:source"
    const ids = new Set(publishedOffers.map((offer) => offer.scope.id))
    while (ids.has(id)) id += "_"
    publishedOffers.push({
      scope: {
        kind: PUBLISHED_MODEL_OFFER_SCOPE_KINDS.REFERENCE,
        id,
        label: selected.model_name,
      },
      billingType: BillingType.PER_CALL,
      publishedUnitPrices,
    })
  }
  const metadata =
    selected.price_metadata?.precision === MODEL_PRICE_PRECISION_KINDS.EXACT
      ? selected.price_metadata
      : (
          rows.find(
            (row) =>
              row.price_metadata?.precision ===
              MODEL_PRICE_PRECISION_KINDS.EXACT,
          ) ??
          rows.find(
            (row) =>
              row.price_metadata?.unavailable_reason ===
              MODEL_UNAVAILABLE_PRICE_REASONS.PRICING_RULES_UNAVAILABLE,
          ) ??
          selected
        ).price_metadata
  return {
    ...selected,
    price_metadata: metadata,
    enable_groups: rows.flatMap((row) => row.enable_groups),
    ...(publishedUnitPrices.length ? { publishedUnitPrices } : {}),
    ...(publishedOffers.length ? { publishedOffers } : {}),
  }
}

/** Public provider codes can be reused by multiple distinct routes. */
function pointsRouteNames(quotes: Record<string, unknown>[]) {
  const seen = new Set<string>()
  const routeCodes = new Map<string, string>()
  const duplicateCodes = new Set<string>()
  for (const quote of quotes) {
    const route = quoteText(quote.route_choice)
    if (!route || !quoteText(quote.model_name) || routeCodes.has(route))
      continue
    const code =
      quoteText(quote.provider_name) ?? quoteText(quote.provider_id) ?? route
    if (seen.has(code)) duplicateCodes.add(code)
    seen.add(code)
    routeCodes.set(route, code)
  }
  return new Map<string, string>(
    [...routeCodes].map(([id, code]) => [
      id,
      duplicateCodes.has(code) ? code + " · " + id.slice(-6) : code,
    ]),
  )
}

/** Normalize Qulink's public marketplace quotes into one model row each. */
export function normalizeQulinkModelPricingResponse(
  value: unknown,
  hasAccountContext = false,
): ModelCatalogSnapshot {
  if (!isPlainObject(value)) {
    throw new TypeError("Invalid Qulink marketplace pricing response")
  }

  const quotes = Array.isArray(value.quotes)
    ? value.quotes
    : isPlainObject(value.quotes) && Array.isArray(value.quotes.data)
      ? value.quotes.data
      : undefined
  if (!quotes || !quotes.every(isPlainObject)) {
    throw new TypeError("Invalid Qulink marketplace pricing response")
  }

  const mode =
    value.mode === MARKETPLACE_MODES.Points
      ? MARKETPLACE_MODES.Points
      : MARKETPLACE_MODES.Paid
  const usdToCnyRate = readUsdToCnyRate(value.siteStatus)
  const routeNames =
    mode === MARKETPLACE_MODES.Points
      ? pointsRouteNames(quotes)
      : new Map<string, string>()
  const modelsByName = new Map<string, ModelCatalogModel[]>()
  for (const quote of quotes) {
    const model = normalizeQuote(quote, usdToCnyRate, mode, routeNames)
    if (!model) continue
    const rows = modelsByName.get(model.model_name)
    if (rows) rows.push(model)
    else modelsByName.set(model.model_name, [model])
  }

  const data = Array.from(modelsByName.values(), (rows) =>
    mergeModelQuotes(rows, mode),
  )
  const hasRoutes = routeNames.size > 0
  for (const model of data) {
    if (!hasRoutes) break
    if (!model.enable_groups.length) {
      model.groupAccess = {
        kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE,
      }
      continue
    }
    model.groupDisplayNames = Object.fromEntries(
      model.enable_groups.map((id) => [id, routeNames.get(id)!]),
    )
    // Browse the same complete, lowest flat summary as before route selection.
    const selected = model.publishedOffers?.find(
      (offer) =>
        offer.quotaPricing && offer.quotaPricing === model.quotaPricing,
    )
    if (selected) selected.browsePriority = 0
  }
  return {
    data,
    success: true,
    groupRatios: {},
    groupAccess: hasRoutes
      ? {
          kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.AUTHORITATIVE,
          usableGroups: [...routeNames.keys()],
        }
      : { kind: MODEL_GROUP_ACCESS_EVIDENCE_KINDS.NOT_APPLICABLE },
    model_list_source: {
      kind: MODEL_LIST_SOURCE_KINDS.PROVIDER_CATALOG,
      provider: SITE_TYPES.QULINK,
      catalogScope: MODEL_CATALOG_SCOPES.PROVIDER,
      supportsRuntimeModelList: false,
      supportsPricing: true,
      ...(mode === MARKETPLACE_MODES.Points
        ? { pricingKind: MODEL_LIST_PRICING_KINDS.Quota }
        : {}),
      ...(hasRoutes
        ? { offerScopeKind: PUBLISHED_MODEL_OFFER_SCOPE_KINDS.ROUTE }
        : {}),
      actionPolicy: {
        ...createAccountBoundCatalogActionPolicy({
          hasAccountContext:
            hasAccountContext && mode === MARKETPLACE_MODES.Points,
        }),
        supportsGroupFiltering: hasRoutes,
      },
    },
  }
}

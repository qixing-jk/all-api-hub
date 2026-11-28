import { CURRENCIES } from "~/constants/money"
import {
  PRICE_RATE_UNITS,
  PRICING_CONDITION_KINDS,
  PRICING_GROUP_MULTIPLIERS,
  PRICING_METERS,
  PRICING_RANGE_AXES,
  PRICING_SELECTION_AXES,
  PRICING_SOURCE_KINDS,
  PRICING_SOURCE_NOTE_KINDS,
  PRICING_USAGE_MODES,
  TOKENS_PER_MILLION,
} from "~/services/modelPricing/pricingConstants"
import type {
  PriceMeter,
  PriceRate,
  PricingPlan,
} from "~/services/modelPricing/pricingPlan"
import { isRecord } from "~/utils/core/object"

import { TEAMO_ROUTER_BILLING_MODES, TEAMO_ROUTER_ENDPOINTS } from "./constants"
import { invalidTeamorouterResponse } from "./parsing"

/**
 * Token meters published by the console's price table.
 *
 * `cache_read` is read before `cached_input`: both name the same charge, and the
 * explicit billing meter wins regardless of the field order in the payload.
 */
const TOKEN_METERS = {
  input: PRICING_METERS.INPUT,
  output: PRICING_METERS.OUTPUT,
  cache_read: PRICING_METERS.CACHE_READ,
  cached_input: PRICING_METERS.CACHE_READ,
  cache_creation: PRICING_METERS.CACHE_WRITE,
  cache_creation_1h: PRICING_METERS.CACHE_WRITE1H,
  image_input: PRICING_METERS.IMAGE_INPUT,
} as const satisfies Record<string, PriceMeter>

export type TeamorouterBillingMode =
  (typeof TEAMO_ROUTER_BILLING_MODES)[keyof typeof TEAMO_ROUTER_BILLING_MODES]

export type TeamorouterTokenPrices = Partial<Record<PriceMeter, number>>

export type TeamorouterPerCallTier = {
  id: string
  /** Discounted amount the account is charged. */
  cost: number
  /** Official list amount, kept for reference only. */
  listCost: number
}

export type TeamorouterPriceTableEntry = {
  id: string
  displayName: string
  ownedBy: string
  suppliers: string[]
  billingMode: TeamorouterBillingMode
  /**
   * Charged USD per 1M tokens, mapped to product price meters. `null` means the
   * row exists but its rate contract is unreadable, which must never become a
   * zero price.
   */
  cost: TeamorouterTokenPrices | null
  /** Official USD per 1M tokens, mapped to the same meters. */
  listCost: TeamorouterTokenPrices | null
  contextWindow: number | null
  maxOutputTokens: number | null
  /**
   * Whole-request repricing above a context threshold. The console states that
   * the highest exceeded threshold applies to the entire request with no
   * compounding, so the published base rates are reused as multipliers.
   */
  contextTier: {
    thresholdTokens: number
    inputMultiplier: number
    outputMultiplier: number
  } | null
  /** Size-tiered per-image charges; empty for token-only rows. */
  perCallTiers: TeamorouterPerCallTier[]
}

const isNonNegative = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0

/** Reads one meter table; a table with no readable amount is unusable. */
function readTokenPrices(value: unknown): TeamorouterTokenPrices | null {
  if (!isRecord(value)) return null
  const prices: TeamorouterTokenPrices = {}
  for (const [field, meter] of Object.entries(TOKEN_METERS)) {
    const amount = value[field]
    if (!isNonNegative(amount)) continue
    // `cached_input` and `cache_read` mirror the same charge; the explicit
    // `cache_read` field wins because it names the billing meter.
    if (meter === PRICING_METERS.CACHE_READ && prices.cacheRead !== undefined)
      continue
    prices[meter] = amount
  }
  // A comparable rate contract needs both primary meters. The gateway always
  // publishes them, so a table missing either is malformed rather than free.
  return prices.input !== undefined && prices.output !== undefined
    ? prices
    : null
}

/** Reads the whole-request repricing tier; multipliers must be positive. */
function readContextTier(
  value: unknown,
): TeamorouterPriceTableEntry["contextTier"] {
  if (!isRecord(value)) return null
  const thresholdTokens = readOptionalPositiveInteger(value.threshold_tokens)
  const inputMultiplier = value.input_multiplier
  const outputMultiplier = value.output_multiplier
  if (
    thresholdTokens === null ||
    !isNonNegative(inputMultiplier) ||
    inputMultiplier === 0 ||
    !isNonNegative(outputMultiplier) ||
    outputMultiplier === 0
  )
    return null
  return {
    thresholdTokens,
    inputMultiplier,
    outputMultiplier,
  }
}

/** Reads the per-image size tiers; one malformed tier drops the whole table. */
function readPerCallTiers(value: unknown): TeamorouterPerCallTier[] {
  if (!Array.isArray(value)) return []
  const tiers: TeamorouterPerCallTier[] = []
  for (const entry of value) {
    if (
      !isRecord(entry) ||
      typeof entry.id !== "string" ||
      !entry.id.trim() ||
      !isNonNegative(entry.cost) ||
      !isNonNegative(entry.list_cost)
    )
      return []
    tiers.push({
      id: entry.id.trim(),
      cost: entry.cost,
      listCost: entry.list_cost,
    })
  }
  return tiers
}

/** Reads an optional positive integer such as a context window. */
function readOptionalPositiveInteger(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? value
    : null
}

/** One row of `/v1/models/pricing`; invalid rows never become zero prices. */
function parseTeamorouterPriceTableEntry(
  value: unknown,
): TeamorouterPriceTableEntry | null {
  if (!isRecord(value)) return null
  const id = typeof value.id === "string" ? value.id.trim() : ""
  const billingMode =
    value.billing_mode === TEAMO_ROUTER_BILLING_MODES.Token ||
    value.billing_mode === TEAMO_ROUTER_BILLING_MODES.PerImage
      ? value.billing_mode
      : null
  const cost = readTokenPrices(value.cost)
  if (!id || !billingMode) return null
  const perCallTiers = readPerCallTiers(value.per_call_tiers)
  const contextTier = readContextTier(value.context_tier_pricing)
  const invalidRules =
    (billingMode === TEAMO_ROUTER_BILLING_MODES.PerImage &&
      !perCallTiers.length) ||
    (value.context_tier_pricing != null && !contextTier)
  return {
    id,
    displayName:
      typeof value.display_name === "string" ? value.display_name.trim() : "",
    ownedBy: typeof value.owned_by === "string" ? value.owned_by.trim() : "",
    suppliers: Array.isArray(value.suppliers)
      ? value.suppliers.filter(
          (supplier): supplier is string =>
            typeof supplier === "string" && Boolean(supplier.trim()),
        )
      : [],
    billingMode,
    cost: invalidRules ? null : cost,
    listCost: readTokenPrices(value.list_cost),
    contextWindow: readOptionalPositiveInteger(value.context_window),
    maxOutputTokens: readOptionalPositiveInteger(value.max_output_tokens),
    contextTier,
    perCallTiers,
  }
}

/**
 * Parses the public price table. The route is not enveloped and requires no
 * credential, so a malformed body is a protocol error rather than an empty
 * catalog.
 */
export function parseTeamorouterPriceTable(
  body: unknown,
): TeamorouterPriceTableEntry[] {
  if (!isRecord(body) || !Array.isArray(body.models))
    return invalidTeamorouterResponse(TEAMO_ROUTER_ENDPOINTS.ModelPricing)
  return body.models.flatMap((value) => {
    const entry = parseTeamorouterPriceTableEntry(value)
    return entry ? [entry] : []
  })
}

/** Per-token rate for the shared plan; typed against the price meter table. */
const teamorouterTokenRate = (amount: number): PriceRate => ({
  amount,
  currency: CURRENCIES.USD,
  unit: PRICE_RATE_UNITS.TOKEN,
  per: TOKENS_PER_MILLION,
})

/** One owner for optional model limits shared by token and image plans. */
function pricingLimits(
  entry: TeamorouterPriceTableEntry,
): Pick<PricingPlan, "limits"> {
  return entry.contextWindow || entry.maxOutputTokens
    ? {
        limits: {
          ...(entry.contextWindow ? { totalTokens: entry.contextWindow } : {}),
          ...(entry.maxOutputTokens
            ? { outputTokens: entry.maxOutputTokens }
            : {}),
        },
      }
    : {}
}

const imageRate = (amount: number): PriceRate => ({
  amount,
  currency: CURRENCIES.USD,
  unit: PRICE_RATE_UNITS.IMAGE,
  per: 1,
})

/** Builds the published plan for one price-table entry. */
export function buildTeamorouterPricingPlan(
  entry: TeamorouterPriceTableEntry,
  sourceUrl: string,
): PricingPlan | null {
  if (!entry.cost) return null
  const rates: PricingPlan["rates"] = Object.fromEntries(
    Object.entries(entry.cost).map(([meter, amount]) => [
      meter,
      teamorouterTokenRate(amount),
    ]),
  )
  if (!Object.keys(rates).length) return null

  const tier = entry.contextTier
  const rules: PricingPlan["rules"] = tier
    ? [
        {
          id: "context-tier",
          conditions: [
            {
              kind: PRICING_CONDITION_KINDS.RANGE,
              axis: PRICING_RANGE_AXES.INPUT_TOKENS,
              min: tier.thresholdTokens + 1,
            },
          ],
          rates: Object.fromEntries(
            Object.entries(rates).map(([meter, rate]) => [
              meter,
              {
                ...rate,
                amount:
                  rate.amount *
                  (meter === PRICING_METERS.OUTPUT ||
                  meter === PRICING_METERS.IMAGE_OUTPUT
                    ? tier.outputMultiplier
                    : tier.inputMultiplier),
              },
            ]),
          ),
        },
      ]
    : []

  const source: PricingPlan["source"] = {
    kind: PRICING_SOURCE_KINDS.CATALOG,
    url: sourceUrl,
    ...(tier
      ? { notes: [{ kind: PRICING_SOURCE_NOTE_KINDS.WHOLE_REQUEST_TIER }] }
      : {}),
  }

  const common = {
    ...pricingLimits(entry),
    groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
    source,
    issues: [],
  } satisfies Partial<PricingPlan>

  if (
    entry.billingMode === TEAMO_ROUTER_BILLING_MODES.PerImage &&
    entry.perCallTiers.length
  ) {
    // The headline rate is the cheapest published size ("from" price); every
    // tier stays selectable, and the token table prices the request's prompt.
    // The table's own order is not guaranteed to be cheapest-first.
    const headlineCost = Math.min(
      ...entry.perCallTiers.map((tier) => tier.cost),
    )
    const perImageRules: PricingPlan["rules"] = entry.perCallTiers.map(
      (callTier) => ({
        id: callTier.id,
        conditions: [
          {
            kind: PRICING_CONDITION_KINDS.SELECTION,
            axis: PRICING_SELECTION_AXES.IMAGE_SIZE,
            value: callTier.id,
          },
        ],
        rates: {
          image: imageRate(callTier.cost),
        },
      }),
    )
    return {
      ...common,
      rates: {
        ...rates,
        image: imageRate(headlineCost),
      },
      rules: perImageRules,
      requiresRuleMatch: true,
      usageMode: PRICING_USAGE_MODES.IMAGE,
      comparison: { meter: PRICING_METERS.IMAGE },
    }
  }

  return {
    ...common,
    rates,
    rules,
    usageMode: PRICING_USAGE_MODES.TOKENS,
  }
}

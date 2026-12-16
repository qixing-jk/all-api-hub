import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"

import {
  BANANAROUTER_ENDPOINTS,
  BANANAROUTER_PRICING_SHAPES,
} from "./constants"
import { fetchBananaRouterIdentity } from "./identity"
import { fetchBananaRouterData, invalidBananaRouterResponse } from "./transport"

/**
 * The public model catalogue (`/api/models`) — the same list the model hub
 * page renders. It is readable without an account credential, and it carries no
 * price of its own: the account-scoped price schedule comes from
 * `/api/tokens/group-options`.
 */
export type BananaRouterModel = {
  id: number
  name: string
  modelCode: string
  aliases: string[]
  /** Console media kind: `image`, `llm` or `video`. */
  type: string
  vendor: string
  /** Inference protocol the gateway speaks for this model. */
  adapterType: string
  allowedPricingShapes: string[]
  /** Token prices the provider publishes for this model, when it has any. */
  officialTokenPrices: Record<string, number>
}

/** Reads the provider-published token prices, when the model carries any. */
function parseOfficialTokenPrices(
  value: unknown,
): Record<string, number> | null {
  if (value === undefined || value === null) return {}
  if (!isRecord(value)) return null
  const prices: Record<string, number> = {}
  for (const [key, amount] of Object.entries(value)) {
    if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0)
      return null
    prices[key] = amount
  }
  return prices
}

/** Reads the provider-wide catalogue; the caller's own groups are separate. */
export async function fetchBananaRouterModels(
  request: ApiServiceRequest,
): Promise<BananaRouterModel[]> {
  return parseBananaRouterModels(
    await fetchBananaRouterData(request, BANANAROUTER_ENDPOINTS.Models),
  )
}

/** Validates the native Models response before catalog assembly. */
export function parseBananaRouterModels(body: unknown): BananaRouterModel[] {
  const endpoint = BANANAROUTER_ENDPOINTS.Models
  if (!Array.isArray(body)) return invalidBananaRouterResponse(endpoint)
  return body.map((value) => {
    if (
      !isRecord(value) ||
      !Number.isSafeInteger(value.id) ||
      Number(value.id) <= 0 ||
      typeof value.name !== "string" ||
      !value.name.trim() ||
      typeof value.modelCode !== "string" ||
      !value.modelCode.trim() ||
      typeof value.type !== "string" ||
      typeof value.vendor !== "string" ||
      typeof value.adapterType !== "string" ||
      !Array.isArray(value.aliases) ||
      !value.aliases.every((alias) => typeof alias === "string") ||
      !Array.isArray(value.allowedPricingShapes) ||
      !value.allowedPricingShapes.every((shape) => typeof shape === "string")
    )
      return invalidBananaRouterResponse(endpoint)
    const tokenPrices = parseOfficialTokenPrices(value.officialTokenPrices)
    if (!tokenPrices) return invalidBananaRouterResponse(endpoint)
    return {
      id: value.id as number,
      name: value.name.trim(),
      modelCode: value.modelCode.trim(),
      aliases: value.aliases as string[],
      type: value.type,
      vendor: value.vendor,
      adapterType: value.adapterType,
      allowedPricingShapes: value.allowedPricingShapes as string[],
      officialTokenPrices: tokenPrices,
    }
  })
}

/** One account-scoped routing group with the console's own price schedule. */
export type BananaRouterGroup = {
  id: number
  /** Console group code, the identity used by token group bindings. */
  code: string
  name: string
  description: string
  groupType: string
  providerName: string
  modelId: number
  modelCode: string
  modelDisplayName: string
  pricingShape: string
  billingType: string
  prices: Record<string, number>
  /** Native per-route promotion metadata, when the console publishes it. */
  priceBadgeType?: string
  priceBadgeDiscount?: number
  priceBadgeText?: string
  inputImageFreeCount?: number
}

/** The flat request rate is already denominated in the site's CNY credits. */
export function getBananaRouterFixedCallPrice(group: BananaRouterGroup) {
  const amount = group.prices.pricePerCall
  return group.pricingShape === BANANAROUTER_PRICING_SHAPES.FixedCall &&
    typeof amount === "number" &&
    Number.isFinite(amount) &&
    amount > 0
    ? amount
    : undefined
}

export const GROUP_PRICE_FIELDS = [
  "price05k",
  "price1k",
  "price2k",
  "price4k",
  "pricePerCall",
  "pricePer1kTokens",
  "priceInputTokens",
  "priceOutputTokens",
  "pricePeakInputTokens",
  "pricePeakCacheReadTokens",
  "pricePeakOutputTokens",
  "priceInputTextTokens",
  "priceInputImageTokens",
  "priceOutputImageTokens",
  "priceSvgInputTokens",
  "priceSvgOutputTokens",
  "priceCacheReadTokens",
  "priceCacheWriteTokens",
  "priceCacheWrite12hTokens",
  "priceCacheWrite5mTokens",
  "priceCacheWrite1hTokens",
  "priceInput200kTokens",
  "priceOutput200kTokens",
  "priceCacheRead200kTokens",
  "priceCacheWrite200kTokens",
  "priceCacheWrite12h200kTokens",
  "price480pPerSec",
  "price720pPerSec",
  "price768pPerSec",
  "price1080pPerSec",
  "price2kPerSec",
  "price4kPerSec",
  "priceInputVideo768pPerSec",
  "priceInputVideo2kPerSec",
  "priceInputImage",
  "price4sPerCall",
  "price8sPerCall",
  "price12sPerCall",
  "priceVideoTokenSdNoVideo1m",
  "priceVideoTokenSdVideo1m",
  "priceVideoTokenHdNoVideo1m",
  "priceVideoTokenHdVideo1m",
  "priceRh480pNoVideoPerSec",
  "priceRh480pVideoPerSec",
  "priceRh720pNoVideoPerSec",
  "priceRh720pVideoPerSec",
  "priceRh1080pNoVideoPerSec",
  "priceRh1080pVideoPerSec",
  "priceRhNative1080pNoVideoPerSec",
  "priceRhNative1080pVideoPerSec",
  "priceRh2kNoVideoPerSec",
  "priceRh2kVideoPerSec",
  "priceRh4kNoVideoPerSec",
  "priceRh4kVideoPerSec",
  "priceSeedreamProSingleLow",
  "priceSeedreamProSingleHigh",
  "priceSeedreamProSingleUltra",
  "priceSeedreamProLayerLow",
  "priceSeedreamProLayerHigh",
  "priceSeedreamProLayerUltra",
] as const

export type BananaRouterPriceField = (typeof GROUP_PRICE_FIELDS)[number]

/**
 * Account-scoped groups and their price schedules. The console binds tokens to
 * these groups, so this is both the key editor's option list and the only
 * authoritative price source for the account.
 */
export async function fetchBananaRouterGroups(
  request: ApiServiceRequest,
): Promise<BananaRouterGroup[]> {
  await fetchBananaRouterIdentity(request)
  return parseBananaRouterGroups(
    await fetchBananaRouterData(request, BANANAROUTER_ENDPOINTS.TokenGroups),
  )
}

/** Validates the native TokenGroups response before catalog assembly. */
export function parseBananaRouterGroups(body: unknown): BananaRouterGroup[] {
  const endpoint = BANANAROUTER_ENDPOINTS.TokenGroups
  if (!isRecord(body) || !Array.isArray(body.groups))
    return invalidBananaRouterResponse(endpoint)
  return body.groups.map((value) => {
    if (
      !isRecord(value) ||
      !Number.isSafeInteger(value.id) ||
      Number(value.id) <= 0 ||
      typeof value.code !== "string" ||
      !value.code.trim() ||
      typeof value.name !== "string" ||
      typeof value.modelCode !== "string" ||
      typeof value.pricingShape !== "string" ||
      typeof value.billingType !== "string"
    )
      return invalidBananaRouterResponse(endpoint)
    const prices: Record<string, number> = {}
    for (const field of GROUP_PRICE_FIELDS) {
      const amount = value[field]
      if (amount === null || amount === undefined) continue
      if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0)
        continue
      prices[field] = amount
    }
    return {
      id: value.id as number,
      code: value.code.trim(),
      name: value.name,
      description:
        typeof value.description === "string" ? value.description : "",
      groupType: typeof value.groupType === "string" ? value.groupType : "",
      providerName:
        typeof value.providerName === "string" ? value.providerName : "",
      modelId: Number.isSafeInteger(value.modelId)
        ? (value.modelId as number)
        : 0,
      modelCode: value.modelCode.trim(),
      modelDisplayName:
        typeof value.modelDisplayName === "string" && value.modelDisplayName
          ? value.modelDisplayName
          : value.modelCode.trim(),
      pricingShape: value.pricingShape,
      billingType: value.billingType,
      prices,
      ...(typeof value.priceBadgeType === "string"
        ? { priceBadgeType: value.priceBadgeType }
        : {}),
      ...(typeof value.priceBadgeDiscount === "number" &&
      Number.isFinite(value.priceBadgeDiscount) &&
      value.priceBadgeDiscount >= 0
        ? { priceBadgeDiscount: value.priceBadgeDiscount }
        : {}),
      ...(typeof value.priceBadgeText === "string" &&
      value.priceBadgeText.trim()
        ? { priceBadgeText: value.priceBadgeText.trim() }
        : {}),
      ...(typeof value.inputImageFreeCount === "number" &&
      Number.isFinite(value.inputImageFreeCount) &&
      value.inputImageFreeCount >= 0
        ? { inputImageFreeCount: value.inputImageFreeCount }
        : {}),
    }
  })
}

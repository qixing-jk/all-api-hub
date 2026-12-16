import { BANANAROUTER_PRICING_SHAPES as shapes } from "~/services/apiService/bananarouter/constants"
import type { BananaRouterPriceField } from "~/services/apiService/bananarouter/models"
import { isRecord } from "~/utils/core/object"

import {
  FIELD_CODES,
  hasAuditRate,
  unknownField,
  validRate,
  type RecordField,
} from "./report"

const token = [shapes.Token]
const resolution = [shapes.ResolutionBucket]
const duration = [shapes.VideoUsage, shapes.VideoDuration]
const video = [shapes.VideoToken]
const image = [shapes.SeedreamPro]
const reference = [shapes.SeedreamPro, shapes.VideoUsage]
const freeCount = "inputImageFreeCount"
type PricingShape = (typeof shapes)[keyof typeof shapes]

// Empty sets are parsed by the wire adapter but have no catalog consumer.
// Adding a parser field requires an explicit decision here.
const consumers = {
  [freeCount]: reference,
  price05k: resolution,
  price1k: resolution,
  price2k: resolution,
  price4k: resolution,
  pricePerCall: [shapes.FixedCall, shapes.ImageCount],
  pricePer1kTokens: [],
  priceInputTokens: token,
  priceOutputTokens: token,
  pricePeakInputTokens: token,
  pricePeakCacheReadTokens: token,
  pricePeakOutputTokens: token,
  priceInputTextTokens: token,
  priceInputImageTokens: token,
  priceOutputImageTokens: token,
  priceSvgInputTokens: token,
  priceSvgOutputTokens: token,
  priceCacheReadTokens: token,
  priceCacheWriteTokens: token,
  priceCacheWrite12hTokens: token,
  priceCacheWrite5mTokens: token,
  priceCacheWrite1hTokens: token,
  priceInput200kTokens: token,
  priceOutput200kTokens: token,
  priceCacheRead200kTokens: token,
  priceCacheWrite200kTokens: token,
  priceCacheWrite12h200kTokens: token,
  price480pPerSec: duration,
  price720pPerSec: duration,
  price768pPerSec: duration,
  price1080pPerSec: duration,
  price2kPerSec: duration,
  price4kPerSec: duration,
  priceInputVideo768pPerSec: [shapes.VideoUsage],
  priceInputVideo2kPerSec: [shapes.VideoUsage],
  priceInputImage: reference,
  price4sPerCall: [],
  price8sPerCall: [],
  price12sPerCall: [],
  priceVideoTokenSdNoVideo1m: video,
  priceVideoTokenSdVideo1m: video,
  priceVideoTokenHdNoVideo1m: video,
  priceVideoTokenHdVideo1m: video,
  priceRh480pNoVideoPerSec: [],
  priceRh480pVideoPerSec: [],
  priceRh720pNoVideoPerSec: [],
  priceRh720pVideoPerSec: [],
  priceRh1080pNoVideoPerSec: [],
  priceRh1080pVideoPerSec: [],
  priceRhNative1080pNoVideoPerSec: [],
  priceRhNative1080pVideoPerSec: [],
  priceRh2kNoVideoPerSec: [],
  priceRh2kVideoPerSec: [],
  priceRh4kNoVideoPerSec: [],
  priceRh4kVideoPerSec: [],
  priceSeedreamProSingleLow: image,
  priceSeedreamProSingleHigh: image,
  priceSeedreamProSingleUltra: image,
  priceSeedreamProLayerLow: image,
  priceSeedreamProLayerHigh: image,
  priceSeedreamProLayerUltra: image,
} satisfies Record<BananaRouterPriceField | typeof freeCount, PricingShape[]>

const pricingKey = /price|pricing|multiplier|surcharge|discount|cost|fee|rate/i

/** Public reference prices do not supply the account's route schedule. */
export function auditRouterModel(
  row: Record<string, unknown>,
  record: RecordField,
) {
  for (const [key, value] of Object.entries(row)) {
    if (
      key !== "allowedPricingShapes" &&
      key !== "officialTokenPrices" &&
      pricingKey.test(key)
    )
      record("[]." + unknownField(key), value, FIELD_CODES.Unknown)
  }
  const prices = row.officialTokenPrices
  if (prices == null) return
  const path = "[].officialTokenPrices"
  if (!isRecord(prices)) return record(path, prices, FIELD_CODES.Invalid)
  for (const [key, value] of Object.entries(prices)) {
    const known = [
      "inputImageTokens",
      "inputTextTokens",
      "outputImageTokens",
      "inputTokens",
      "outputTokens",
      "cacheReadTokens",
      "cacheWriteTokens",
    ].includes(key)
    record(
      path + "." + (known ? key : unknownField(key)),
      value,
      !known
        ? FIELD_CODES.Unknown
        : !validRate(value)
          ? FIELD_CODES.Invalid
          : FIELD_CODES.Ignored,
      "provider-reference",
    )
  }
}

/** Only inspect pricing columns on flat group rows. */
export function auditRouterGroup(
  row: Record<string, unknown>,
  record: RecordField,
) {
  for (const [key, value] of Object.entries(row)) {
    const path = "groups[]." + key
    if (key === "pricingShape") {
      record(
        path,
        value,
        typeof value !== "string"
          ? FIELD_CODES.Invalid
          : Object.values(shapes).some((shape) => shape === value)
            ? FIELD_CODES.Mapped
            : FIELD_CODES.Unsupported,
      )
    } else if (
      ["priceBadgeText", "priceBadgeType", "priceBadgeDiscount"].includes(key)
    ) {
      const valid =
        key === "priceBadgeDiscount"
          ? validRate(value)
          : typeof value === "string"
      if (value == null) record(path, value, FIELD_CODES.Ignored, "unset")
      else
        record(path, value, valid ? FIELD_CODES.Display : FIELD_CODES.Invalid)
    } else if (Object.hasOwn(consumers, key)) {
      auditRouteRate(row, key as keyof typeof consumers, value, record)
    } else if (pricingKey.test(key))
      record("groups[]." + unknownField(key), value, FIELD_CODES.Unknown)
  }
}

/** A free count can still be displayed on routes without a reference-image charge. */
function auditRouteRate(
  row: Record<string, unknown>,
  key: keyof typeof consumers,
  value: unknown,
  record: RecordField,
) {
  const path = "groups[]." + key
  if (!hasAuditRate(path, value, record)) return
  const targets: readonly string[] = consumers[key]
  if (!targets.length) return record(path, value, FIELD_CODES.Unmapped)
  if (value === 0 && key !== freeCount)
    return record(path, value, FIELD_CODES.Ignored, "non-positive")
  if (!targets.includes(String(row.pricingShape))) {
    if (key !== freeCount)
      return record(path, value, FIELD_CODES.Unsupported, "other-shape")
    if (value === 0)
      return record(
        path,
        value,
        FIELD_CODES.Ignored,
        "no-reference-image-charge",
      )
    return record(path, value, FIELD_CODES.Display)
  }
  if (
    key === "priceCacheWrite5mTokens" &&
    validRate(row.priceCacheWriteTokens) &&
    row.priceCacheWriteTokens !== 0
  )
    return record(path, value, FIELD_CODES.Ignored, "generic-write-precedence")
  record(
    path,
    value,
    key.startsWith("priceInputVideo")
      ? FIELD_CODES.Display
      : FIELD_CODES.Mapped,
  )
}

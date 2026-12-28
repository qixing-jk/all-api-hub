import {
  PRICING_SELECTION_AXES as axis,
  PRICING_USAGE_MODES as mode,
  PRICING_CONDITION_KINDS,
  PRICING_ISSUE_CODES,
  PRICING_METERS,
  PRICING_VIDEO_AUDIO_MODES,
  PRICING_VIDEO_INPUTS,
  TOKENS_PER_MILLION,
  PRICE_RATE_UNITS as unit,
} from "~/services/modelPricing/pricingConstants"
import type { PricingPlan } from "~/services/modelPricing/pricingPlan"
import { compileExclusiveSelectionRules } from "~/services/modelPricing/selectionPricingRules"
import { isRecord } from "~/utils/core/object"

import { amount, NANOS_PER_USD, usd } from "./rates"

const variant = {
  With: "with",
  Without: "without",
  Reference: "video_reference",
} as const

/** A video_reference row already encodes its requirement in the input axis. */
function videoConditions(row: Record<string, unknown>, resolution: string) {
  const kind = PRICING_CONDITION_KINDS.SELECTION
  const conditions: PricingPlan["rules"][number]["conditions"] = [
    { kind, axis: axis.VIDEO_QUALITY, value: resolution },
  ]
  if (row.inputVideo === variant.With || row.inputVideo === variant.Without)
    conditions.push({
      kind,
      axis: axis.VIDEO_INPUT,
      value:
        row.inputVideo === variant.With
          ? PRICING_VIDEO_INPUTS.WITH_VIDEO
          : PRICING_VIDEO_INPUTS.WITHOUT_VIDEO,
    })
  if (row.audioOutput === variant.With || row.audioOutput === variant.Without)
    conditions.push({
      kind,
      axis: axis.VIDEO_AUDIO,
      value:
        row.audioOutput === variant.With
          ? PRICING_VIDEO_AUDIO_MODES.WITH_AUDIO
          : PRICING_VIDEO_AUDIO_MODES.WITHOUT_AUDIO,
    })
  if (
    typeof row.generationMode === "string" &&
    row.generationMode &&
    !(
      row.generationMode === variant.Reference &&
      row.inputVideo === variant.With
    )
  )
    conditions.push({
      kind,
      axis: axis.GENERATION_MODE,
      value: row.generationMode,
    })
  return conditions
}

/** The per-resolution table takes precedence over the top-level fallback. */
export function videoPlan(
  price: Record<string, unknown>,
  plan: PricingPlan,
): PricingPlan | undefined {
  const rows: unknown[] = Array.isArray(price.videoRates)
    ? price.videoRates
    : []
  const seconds = rows.some(
    (row) => isRecord(row) && row.perSecondNanoUsd != null,
  )
  if (!rows.length) {
    const value = amount(price.perSecondNanoUsd, NANOS_PER_USD)
    if (!value) return
    plan.rates.videoSeconds = usd(value, unit.SECOND)
  }
  // The square uses ordinary output tokens for its headline. A reference
  // video can cost less, but that alternative requires an explicit selection.
  if (rows.length && !seconds) {
    const ordinary = amount(price.outputPriceMicro, TOKENS_PER_MILLION)
    if (!ordinary) return
    plan.rates.videoOutput = usd(ordinary, unit.TOKEN)
  }
  const rules: PricingPlan["rules"] = []
  for (const row of rows) {
    if (
      !isRecord(row) ||
      typeof row.resolution !== "string" ||
      !row.resolution.trim()
    )
      return
    const value = seconds
      ? amount(row.perSecondNanoUsd, NANOS_PER_USD)
      : amount(row.outputPriceMicro, TOKENS_PER_MILLION)
    if (!value) {
      if (row.inputPriceMicro != null) {
        plan.source.hasUnpricedCharges = true
        continue
      }
      return
    }
    // Vidu repeats some generic resolution rates under named generation modes.
    if (
      row.generationMode &&
      seconds &&
      rows.some(
        (other) =>
          isRecord(other) &&
          other.resolution === row.resolution &&
          !other.generationMode &&
          other.inputVideo === row.inputVideo &&
          other.audioOutput === row.audioOutput &&
          other.perSecondNanoUsd === row.perSecondNanoUsd,
      )
    )
      continue
    const conditions = videoConditions(row, row.resolution)
    const rates: PricingPlan["rates"] = seconds
      ? { videoSeconds: usd(value, unit.SECOND) }
      : { videoOutput: usd(value, unit.TOKEN) }
    const extra = amount(row.perImageNanoUsd, NANOS_PER_USD)
    if (extra) {
      rates.referenceImage = {
        ...usd(extra, unit.IMAGE),
        freeQuantity: typeof row.freeImages === "number" ? row.freeImages : 0,
      }
      plan.source.hasUnpricedCharges = true
    }
    rules.push({ id: String(rules.length + 1), conditions, rates })
  }
  if (rows.length) {
    const compiled = compileExclusiveSelectionRules(rules)
    if (!compiled?.length) return
    // The shared preview uses the first published rate when extra charges
    // are unresolved. APIONE shows the lowest output rate in that position.
    if (seconds)
      compiled.sort(
        (a, b) => a.rates.videoSeconds!.amount - b.rates.videoSeconds!.amount,
      )
    plan.rules = compiled
    plan.requiresRuleMatch = true
  }
  if (plan.source.hasUnpricedCharges)
    plan.issues.push({ code: PRICING_ISSUE_CODES.UNKNOWN_FEES })
  return seconds || !rows.length
    ? {
        ...plan,
        comparison: { meter: PRICING_METERS.VIDEO_SECONDS },
        usageMode: mode.METERED,
      }
    : { ...plan, usageMode: mode.VIDEO }
}

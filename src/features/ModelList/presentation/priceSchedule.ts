import { isEqual } from "lodash-es"

import { matchesPricingCondition } from "~/services/modelPricing/pricingConditions"
import {
  PRICE_RATE_UNITS,
  PRICING_CONDITION_KINDS,
  PRICING_PURPOSES,
  PRICING_SELECTION_AXES,
} from "~/services/modelPricing/pricingConstants"
import type { PricingPlan } from "~/services/modelPricing/pricingPlan"

import type { ModelListItem } from "./modelListItems"
import {
  canonicalPriceZone,
  DAYS_PER_WEEK,
  MINUTES_PER_DAY,
  MINUTES_PER_HOUR,
  priceClock,
  priceDate,
  priceInstant,
  weekDate,
} from "./priceClock"

export const MAX_COMPARISON_METERS = 6
const MAX_SUMMARY_ROWS = 3
const CALENDAR_PARTS = {
  HOUR: "hour",
  MINUTE: "minute",
  WEEKDAY: "weekday",
} as const
const CALENDAR_OPERATORS = { GREATER: ">", AT_MOST: "<=", EQUAL: "==" } as const

type Schedule = PricingPlan["rules"]
type Condition = Schedule[number]["conditions"][number]

/** Identify recurring time predicates without assuming a zone for absolute dates. */
export function priceZone(condition: Condition) {
  if ("timeZone" in condition) return condition.timeZone
  if (condition.kind === PRICING_CONDITION_KINDS.UTC_WINDOW) return "UTC"
}

/** Alternative offers can be the only timed prices in either list. */
export function publishedOfferRules(model: ModelListItem["model"]) {
  return (
    model.publishedOffers?.flatMap((offer) => offer.pricingPlan?.rules ?? []) ??
    []
  )
}

/** Canonicalize each distinct identifier once, before deciding whether clocks differ. */
function scheduleZones(conditions: Condition[]) {
  const zones = new Set(
    conditions.map(priceZone).filter((zone) => zone !== undefined),
  )
  try {
    return new Set([...zones].map(canonicalPriceZone))
  } catch {
    return
  }
}

/** One zone keeps the site's clock. A mixed catalogue uses the device zone. */
export function previewTimeZone(rules: Schedule) {
  const zones = scheduleZones(rules.flatMap((rule) => rule.conditions))
  if (!zones?.size) return
  if (zones.size > 1) return Intl.DateTimeFormat().resolvedOptions().timeZone
  return [...zones][0]
}

export interface PriceSlot {
  start: number
  end: number
  rules: Schedule
}

/** Only replace a base row if another tier can display its rates at every length. */
function coversAllLengths(tiers: Schedule) {
  const intervals = tiers
    .map((rule) => {
      const range = rule.conditions.find(
        (c) => c.kind === PRICING_CONDITION_KINDS.RANGE,
      )
      return { start: range?.min ?? 0, end: range?.maxExclusive ?? Infinity }
    })
    .sort((a, b) => a.start - b.start)
  let covered = 0
  for (const { start, end } of intervals) {
    if (start > covered) return false
    covered = Math.max(covered, end)
  }
  return covered === Infinity
}

/** Keep disjoint length tiers. Leave partial or overlapping tiers in their original rows. */
function timedTiers(matching: Schedule) {
  const timed = matching.filter((rule) => rule.conditions.some(priceZone))
  if (!timed.length) return matching
  const independent: Schedule = []
  let replacedBase = false
  for (const [index, rule] of matching.entries()) {
    const range = rule.conditions.find(
      (c) => c.kind === PRICING_CONDITION_KINDS.RANGE,
    )
    let replaced = false
    for (const override of timed) {
      if (rule === override) continue
      const other = override.conditions.find(
        (c) => c.kind === PRICING_CONDITION_KINDS.RANGE,
      )
      if (
        range &&
        other &&
        ((other.maxExclusive ?? Infinity) <= (range.min ?? 0) ||
          (range.maxExclusive ?? Infinity) <= (other.min ?? 0))
      )
        continue
      if (
        timed.includes(rule) ||
        index > matching.indexOf(override) ||
        (range &&
          (range.min !== other?.min ||
            range.maxExclusive !== other?.maxExclusive)) ||
        Object.keys(rule.rates).some(
          (meter) => !Object.hasOwn(override.rates, meter),
        )
      )
        return
      if (!range) replacedBase = true
      replaced = true
    }
    if (!replaced && !timed.includes(rule)) independent.push(rule)
  }
  const tiers = [...timed, ...independent]
  if (!replacedBase || coversAllLengths(tiers)) return tiers
}

/** Calendar minute tests repeat every hour, including the reset at minute zero. */
function scheduleBoundaries(rules: Schedule) {
  const boundaries = new Set([0, MINUTES_PER_DAY])
  let weekly = false
  for (const { conditions } of rules)
    for (const c of conditions) {
      if ("startMinute" in c) {
        boundaries.add(c.startMinute)
        boundaries.add(c.endMinute)
        weekly ||= !!c.days?.length
      } else if (c.kind === PRICING_CONDITION_KINDS.CALENDAR) {
        weekly ||= c.part === CALENDAR_PARTS.WEEKDAY
        if (
          c.part === CALENDAR_PARTS.HOUR ||
          c.part === CALENDAR_PARTS.MINUTE
        ) {
          const scale = c.part === CALENDAR_PARTS.HOUR ? MINUTES_PER_HOUR : 1
          const offset =
            c.operator === CALENDAR_OPERATORS.GREATER ||
            c.operator === CALENDAR_OPERATORS.AT_MOST
              ? 1
              : 0
          for (let m = 0; m < MINUTES_PER_DAY; m += MINUTES_PER_HOUR * scale) {
            if (c.part === CALENDAR_PARTS.MINUTE) boundaries.add(m)
            boundaries.add(m + (c.value + offset) * scale)
            if (c.operator === CALENDAR_OPERATORS.EQUAL)
              boundaries.add(m + (c.value + 1) * scale)
          }
        }
      }
    }
  const points = [...boundaries]
    .filter((m) => m <= MINUTES_PER_DAY)
    .sort((a, b) => a - b)
  return { points, weekly }
}

/** Partition the local day at published boundaries and match each interval with the quote engine. */
function daySlots(rules: Schedule, clock: ReturnType<typeof priceClock>) {
  const { points, weekly } = scheduleBoundaries(rules)
  const slots: PriceSlot[] = []
  const tiered = rules.some((rule) =>
    rule.conditions.some((c) => c.kind === PRICING_CONDITION_KINDS.RANGE),
  )
  const combined = new Map<string, Schedule[number]>()
  let preserveConditions = false
  for (const [index, start] of points.slice(0, -1).entries()) {
    const end = points[index + 1]!
    const instant = priceInstant({ ...clock, minute: start })
    // A skipped boundary cannot label a real interval. Keep the published rules intact.
    if (!instant) return
    const at = instant.toISOString()
    const matching = rules.filter((rule) =>
      rule.conditions.every(
        (c) =>
          !priceZone(c) ||
          matchesPricingCondition(c, {
            purpose: PRICING_PURPOSES.TOKEN_INDEX,
            usage: {},
            at,
          }) === true,
      ),
    )
    let current = matching
    if (tiered) {
      const tiers = timedTiers(matching)
      if (!tiers) return
      current = tiers
    } else if (matching.length > 1) {
      // Like quoteModelPrice, replace only the meters supplied by each successive rule.
      const last = matching.at(-1)!
      const rates: PricingPlan["rates"] = {}
      for (const rule of matching) Object.assign(rates, rule.rates)
      if (Object.keys(rates).length === Object.keys(last.rates).length) {
        current = [last]
        preserveConditions ||= matching.some(
          (rule) => rule !== last && rule.conditions.length > 0,
        )
      } else {
        // Reuse the same row across midnight so the comparison lists both intervals together.
        const id = JSON.stringify(matching.map((rule) => rule.id))
        if (!combined.has(id)) combined.set(id, { id, conditions: [], rates })
        current = [combined.get(id)!]
        preserveConditions = true
      }
    }
    const prev = slots.at(-1)
    if (
      prev &&
      prev.rules.length === current.length &&
      current.every((rule, i) => prev.rules[i] === rule)
    )
      prev.end = end
    else slots.push({ start, end, rules: current })
  }
  return { slots, weekly, preserveConditions }
}

/** A zero base cannot be bought on its own when the plan requires a matching tier. */
function isRequestFee(
  rule: Schedule[number],
  schedule: Schedule,
  requiresRuleMatch: boolean,
) {
  const { request, ...other } = rule.rates
  if (request?.amount !== 0) return false
  const rates = Object.values(other)
  if (rates.length)
    return rates.every((rate) => rate.unit === PRICE_RATE_UNITS.TOKEN)
  if (!rule.conditions.length && requiresRuleMatch) return true

  // Multipliers copy the base fee into the same window as the token tiers.
  // A free call in a different window is an independent rate.
  return schedule.some(
    (tier) =>
      tier.rates.input?.unit === PRICE_RATE_UNITS.TOKEN &&
      (!rule.conditions.length ||
        isEqual(
          tier.conditions.filter(
            (condition) => condition.kind !== PRICING_CONDITION_KINDS.RANGE,
          ),
          rule.conditions,
        )),
  )
}

/** Only summarize comparable rates. Keep unknown or independent axes in their original rows. */
export function projectPriceSchedule(
  schedule: Schedule,
  at: Date,
  requiresRuleMatch = false,
) {
  // Response-format add-ons have their own scope, as does a per-request fee.
  const rules: Schedule = []
  const extra: Schedule = []
  for (const rule of schedule) {
    if (
      rule.conditions.some(
        (c) =>
          c.kind === PRICING_CONDITION_KINDS.SELECTION &&
          c.axis === PRICING_SELECTION_AXES.RESPONSE_FORMAT,
      )
    ) {
      extra.push(rule)
      continue
    }
    if (isRequestFee(rule, schedule, requiresRuleMatch)) {
      const { request, ...tokenRates } = rule.rates
      extra.push({ ...rule, rates: { request } })
      if (Object.keys(tokenRates).length)
        rules.push({ ...rule, rates: tokenRates })
    } else rules.push(rule)
  }

  const conditions = rules.flatMap((r) => r.conditions)
  if (!conditions.length) return
  const rates = rules.flatMap((r) => Object.values(r.rates))
  const first = rates[0]
  if (
    !first ||
    rates.some(
      (r) =>
        r.currency !== first.currency ||
        r.per !== first.per ||
        r.unit !== first.unit,
    ) ||
    new Set(rules.flatMap((r) => Object.keys(r.rates))).size >
      MAX_COMPARISON_METERS
  )
    return
  const zones = scheduleZones(conditions)
  if (!zones) return
  const [zone] = zones
  const axes = new Set(
    conditions
      .filter((c) => !priceZone(c))
      .map((c) => (c.kind === PRICING_CONDITION_KINDS.RANGE ? c.axis : null)),
  )
  if (axes.has(null) || axes.size > 1 || zones.size > 1) return
  if (!zone) {
    if (rules.length < 2 || rules.length > MAX_SUMMARY_ROWS) return
    return {
      summary: rules,
      remaining: extra,
      activeIds: [] as string[],
      unit: first.unit,
    }
  }
  const clock = priceClock(at, zone)
  const day = daySlots(rules, clock)
  if (!day) return
  const { slots, weekly, preserveConditions } = day
  const active = slots.find((slot) => slot.end > clock.minute)!
  const daily = [...new Set(slots.flatMap((slot) => slot.rules))]
  // Keep ordinary split peaks together, but avoid listing an interval for every hour in a cell.
  const hourly = conditions.some(
    (condition) =>
      condition.kind === PRICING_CONDITION_KINDS.CALENDAR &&
      condition.part === CALENDAR_PARTS.MINUTE,
  )
  const scoped =
    axes.size > 0 ||
    daily.length > MAX_SUMMARY_ROWS ||
    (hourly && slots.length > MAX_SUMMARY_ROWS)
  const summary = scoped ? active.rules : daily
  if (summary.length > MAX_SUMMARY_ROWS) return
  const days = new Map([[clock.date, slots]])
  /** Reuse a day when the weekly strip and next-price hint both need it. */
  function slotsOn(date: string) {
    const existing = days.get(date)
    if (existing) return existing
    const next = daySlots(rules, { ...clock, date })?.slots
    if (!next) return
    days.set(date, next)
    return next
  }
  if (weekly) {
    for (let i = 0; i < DAYS_PER_WEEK; i++)
      if (!slotsOn(weekDate(clock.date, i))) return
  }
  let next
  if (!active.rules.length) {
    for (let i = 0; i <= DAYS_PER_WEEK; i++) {
      const date = priceDate(clock.date, i)
      const following = slotsOn(date)
      if (!following) return
      const slot = following.find(
        (s) => s.rules.length && (i > 0 || s.start > clock.minute),
      )
      if (slot) {
        next = { date, minute: slot.start }
        break
      }
    }
  }
  // A length tier overrides only its own meters. Retain the original rule identities
  // for the details filter, and fill inherited rates only in the visible tier rows.
  const base = axes.size && rules.find((rule) => !rule.conditions.length)
  const inherit =
    base &&
    !summary.includes(base) &&
    summary.some((rule) => rule.conditions.some(priceZone))
  return {
    summary: inherit
      ? summary.map((rule) => ({
          ...rule,
          rates: { ...base.rates, ...rule.rates },
        }))
      : summary,
    unit: first.unit,
    remaining: preserveConditions
      ? schedule
      : [...extra, ...rules.filter((rule) => !summary.includes(rule))],
    activeIds: axes.size ? [] : active.rules.map((rule) => rule.id),
    time: { clock, slots, weekly, active, scoped, next, days },
  }
}

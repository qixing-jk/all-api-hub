import type { StationPriceField } from "~/services/apiAdapters/sub2api/models/stationPricing"
import {
  SUB2API_BILLING_MODES as modes,
  SUB2API_WHOLE_REQUEST_BASIS,
} from "~/services/apiService/sub2api/type"
import { isRecord } from "~/utils/core/object"

import {
  AUDIT_SOURCES,
  FIELD_CODES,
  hasAuditRate,
  REDACTED_FIELD,
  unknownField,
  validRate,
  type RecordField,
} from "./report"

// Structural fields have dedicated handling below. Every other parsed column
// needs a destination, even if the adapter does not yet consume it.
const structure = {
  Intervals: "intervals",
  Mode: "billing_mode",
  Label: "tier_label",
  Min: "min_tokens",
  Max: "max_tokens",
} as const satisfies Record<string, StationPriceField>
type RateField = Exclude<
  StationPriceField,
  (typeof structure)[keyof typeof structure]
>

const targets = {
  Token: "token",
  Factor: "factor",
  Request: "request",
  Unmapped: "unmapped",
} as const
type RateTarget = (typeof targets)[keyof typeof targets]
const rates = {
  input_price: targets.Token,
  output_price: targets.Token,
  cache_read_price: targets.Token,
  cache_write_price: targets.Token,
  cache_write_1h_price: targets.Token,
  cache_write_12h_price: targets.Token,
  input_multiplier: targets.Factor,
  output_multiplier: targets.Factor,
  cache_read_multiplier: targets.Factor,
  cache_write_multiplier: targets.Factor,
  per_request_price: targets.Request,
  max_reasoning_effort_multiplier: targets.Unmapped,
} satisfies Record<RateField, RateTarget>

/** The same key may be meaningful on one tier or billing mode only. */
function walkPrice(
  price: Record<string, unknown>,
  path: string,
  mode: unknown,
  record: RecordField,
  tier = false,
) {
  for (const [key, value] of Object.entries(price)) {
    const field = path + "." + key
    if (!tier && key === structure.Intervals) {
      if (value == null) continue
      if (!Array.isArray(value)) {
        record(field, value, FIELD_CODES.Invalid)
        continue
      }
      for (const item of value) {
        if (isRecord(item)) walkPrice(item, field + "[]", mode, record, true)
        else record(field + "[]", item, FIELD_CODES.Invalid)
      }
    } else if (!tier && key === structure.Mode) {
      record(
        field,
        value,
        typeof value !== "string"
          ? FIELD_CODES.Invalid
          : Object.values(modes).some((mode) => mode === value)
            ? FIELD_CODES.Mapped
            : FIELD_CODES.Unsupported,
      )
    } else if (tier && key === structure.Label) {
      if (typeof value !== "string") record(field, value, FIELD_CODES.Invalid)
      else if (mode === modes.IMAGE) record(field, value, FIELD_CODES.Mapped)
      else record(field, value, FIELD_CODES.Ignored, "token-range")
    } else if (tier && (key === structure.Min || key === structure.Max)) {
      if (key === structure.Max && value == null)
        record(field, value, FIELD_CODES.Ignored, "open-range")
      else if (!validRate(value) || !Number.isSafeInteger(value))
        record(field, value, FIELD_CODES.Invalid)
      else if (mode === modes.TOKEN) record(field, value, FIELD_CODES.Mapped)
      else record(field, value, FIELD_CODES.Ignored, "image-label")
    } else if (Object.hasOwn(rates, key)) {
      const target = rates[key as RateField]
      if (
        (target === targets.Factor && !tier) ||
        (target === targets.Unmapped && tier)
      )
        record(field, value, FIELD_CODES.Unknown)
      else if (!hasAuditRate(field, value, record)) continue
      else if (target === targets.Unmapped)
        record(field, value, FIELD_CODES.Unmapped)
      else {
        const supported =
          target === targets.Request
            ? mode === modes.IMAGE || (!tier && mode === modes.PER_REQUEST)
            : mode === modes.TOKEN
        record(
          field,
          value,
          supported ? FIELD_CODES.Mapped : FIELD_CODES.Unsupported,
        )
      }
    } else record(path + "." + unknownField(key), value, FIELD_CODES.Unknown)
  }
}

/** Traverse only the published pricing and time schedule, before Zod projection. */
export function auditStationModel(
  model: Record<string, unknown>,
  path: string,
  record: RecordField,
) {
  const price = model.pricing
  for (const [key, value] of Object.entries(model)) {
    if (
      key !== "pricing" &&
      key !== "time_pricing" &&
      (key === "billing_rate" ||
        /pric(?:e|ing)|multiplier|surcharge|cost|fee/i.test(key))
    )
      record(path + "." + unknownField(key), value, FIELD_CODES.Unknown)
  }
  if (isRecord(price))
    walkPrice(price, path + ".pricing", price[structure.Mode], record)
  else if (price != null) record(path + ".pricing", price, FIELD_CODES.Invalid)
  if (model.long_context_basis !== undefined)
    record(
      path + ".long_context_basis",
      model.long_context_basis,
      model.long_context_basis === SUB2API_WHOLE_REQUEST_BASIS
        ? FIELD_CODES.Mapped
        : FIELD_CODES.Unsupported,
    )
  auditTimePricing(model.time_pricing, path + ".time_pricing", record)
}

/** Validate the schedule separately from model rates and tier ranges. */
function auditTimePricing(time: unknown, path: string, record: RecordField) {
  if (time == null) return
  if (!isRecord(time)) return record(path, time, FIELD_CODES.Invalid)
  const prefix = path + "."
  for (const [key, value] of Object.entries(time)) {
    if (key === "periods") {
      if (!Array.isArray(value)) {
        record(prefix + key, value, FIELD_CODES.Invalid)
        continue
      }
      const periodPath = prefix + "periods[]"
      for (const period of value) auditPeriod(period, periodPath, record)
    } else if (key === "timezone" || key === "weekdays_only") {
      record(
        prefix + key,
        value,
        typeof value === (key === "timezone" ? "string" : "boolean")
          ? FIELD_CODES.Mapped
          : FIELD_CODES.Invalid,
      )
    } else record(prefix + REDACTED_FIELD, value, FIELD_CODES.Unknown)
  }
}

/** Keep unknown period keys redacted even if they resemble price fields. */
function auditPeriod(period: unknown, path: string, record: RecordField) {
  if (!isRecord(period)) return record(path, period, FIELD_CODES.Invalid)
  for (const [key, value] of Object.entries(period)) {
    if (key === "multiplier" || key === "start_time" || key === "end_time") {
      const valid =
        key === "multiplier" ? validRate(value) : typeof value === "string"
      record(
        path + "." + key,
        value,
        valid ? FIELD_CODES.Mapped : FIELD_CODES.Invalid,
      )
    } else record(path + "." + REDACTED_FIELD, value, FIELD_CODES.Unknown)
  }
}

/** Group policy lives outside each model's pricing subtree. */
export function auditStationGroup(
  group: Record<string, unknown>,
  source: typeof AUDIT_SOURCES.Plaza | typeof AUDIT_SOURCES.Channels,
  record: RecordField,
) {
  const path =
    source === AUDIT_SOURCES.Channels ? "[].platforms[].groups[]" : "groups[]"
  for (const [key, value] of Object.entries(group)) {
    const field = path + "." + key
    if (
      [
        "rate_multiplier",
        "user_rate_multiplier",
        "image_rate_multiplier",
      ].includes(key)
    ) {
      if (!hasAuditRate(field, value, record)) continue
      // Channel fallback receives the dashboard's effective rate. Only the
      // independent image policy reads its multiplier from the channel group.
      if (source === AUDIT_SOURCES.Channels && key !== "image_rate_multiplier")
        record(field, value, FIELD_CODES.Ignored, "dashboard-rate")
      else record(field, value, FIELD_CODES.Mapped)
    } else if (key === "image_rate_independent")
      record(
        field,
        value,
        typeof value === "boolean" ? FIELD_CODES.Mapped : FIELD_CODES.Invalid,
      )
    else if (key === "peak_rate_enabled")
      record(field, value, FIELD_CODES.Unsupported, "missing-server-timezone")
    else if (
      key === "service_fee" ||
      /pric(?:e|ing)|multiplier|peak_rate/.test(key)
    )
      record(path + "." + unknownField(key), value, FIELD_CODES.Unknown)
  }
}

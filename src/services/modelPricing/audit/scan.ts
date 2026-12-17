import type { SiteType } from "~/services/accountSiteDefinitions/identifiers"
import {
  COLUMN_MATCHERS,
  DOC_TABLE_PATTERN,
  readColumnTitles,
  readRowCells,
} from "~/services/kimiOpenPlatform/pricingDoc"
import { isRecord } from "~/utils/core/object"

import {
  expectsEmptyNotes,
  expectsNumericRate,
  isClosedPricingObject,
  pricingContract,
} from "./contracts"
import { auditPricingFields } from "./fields"
import {
  aggregateAudit,
  AUDIT_KINDS,
  AUDIT_SOURCES,
  AUDIT_STATUS,
  AUDIT_VERSION,
  auditValueKind,
  FIELD_CODES,
  pricingSources,
  REDACTED_FIELD,
  unknownField,
  validRate,
  type AuditRow,
  type PricingSource,
  type RecordField,
} from "./report"

/** Reuse the document tokenizer before the parser discards unknown columns. */
function markdown(body: unknown, record: RecordField) {
  if (typeof body !== "string") return false
  let seen = false
  for (const [, block] of body.matchAll(DOC_TABLE_PATTERN)) {
    const titles = readColumnTitles(block!)
    const rows = readRowCells(block!)
    titles.forEach((title, index) => {
      const meaning = Object.entries(COLUMN_MATCHERS).find(([, matcher]) =>
        matcher.test(title.trim()),
      )?.[0]
      if (meaning === "model" || meaning === "context" || meaning === "unit")
        return
      if (!meaning && !/price|cost|fee|价格|费用|缓存|计费/i.test(title)) return
      for (const row of rows) {
        seen = true
        record(
          "DocTable[]." + (meaning ?? REDACTED_FIELD),
          row[index],
          meaning ? FIELD_CODES.Declared : FIELD_CODES.Unknown,
        )
      }
    })
  }
  return seen
}

const priceKey =
  /price|pricing|ratio(?!n)|multiplier|surcharge|discount|cost|fee|credits|per_m(?:illion)?$|billing_rate/i
const strict =
  /(?:^|\.)(?:pricing|price|overrides\[\]|effective_prices|base_prices|extra_ratios|token_price_usd_per_million|cost|list_cost)$/
const liteSuffix =
  /(?:_above_\d{1,7}k?_tokens)?(?:_(?:flex|priority|fast|ultrafast|batches))?$/
const metadata = new Set([
  "model",
  "quota_type",
  "locked",
  "channel_type",
  "currency",
  "kind",
  "units",
  "thresholds",
  "video_duration_pricing",
  "video_request",
  "long_context",
  "extra_ratios",
])

/** Inspect only registered wire shapes. Never concatenate arbitrary native keys into output paths. */
export function scanPricingPacket(
  site: SiteType,
  source: string,
  body: unknown,
  aggregate = true,
): AuditRow[] {
  if (
    Object.hasOwn(pricingSources, source) &&
    pricingSources[source as PricingSource].site === site
  )
    return auditPricingFields(source as PricingSource, body, aggregate)
  const base = { v: AUDIT_VERSION, site, source, count: 1 } as const
  const rows: AuditRow[] = []
  const record: RecordField = (path, value, code, reason) =>
    rows.push({
      ...base,
      path,
      kind: auditValueKind(value),
      code,
      reason,
    })
  const fields = pricingContract(site, source)
  const parents = Object.keys(fields ?? {})
  const visit = (value: unknown, path: string) => {
    if (parents.some((parent) => parent.startsWith(path + "[]"))) {
      if (!Array.isArray(value)) return record(path, value, FIELD_CODES.Invalid)
      for (const item of value) visit(item, path + "[]")
      return
    }
    if (!isRecord(value)) return record(path, value, FIELD_CODES.Invalid)
    const keys = fields?.[path]?.split(" ") ?? []
    const closed = isClosedPricingObject(site, source, path)
    const prefix = path ? path + "." : ""
    const dict =
      keys.includes("*") ||
      parents.some((p) => p === prefix + "*" || p.startsWith(prefix + "*."))
    for (const [key, raw] of Object.entries(value)) {
      if (source === AUDIT_SOURCES.LiteLLM && !path && key === "sample_spec")
        continue
      if (!dict && /[.[\]*]/.test(key)) {
        if (closed || priceKey.test(key) || strict.test(path))
          record(prefix + unknownField(key), raw, FIELD_CODES.Unknown)
        continue
      }
      const segment = dict ? "*" : key
      const child = prefix + segment
      const branch = parents.some(
        (p) =>
          p === child ||
          p.startsWith(child + ".") ||
          p.startsWith(child + "[]"),
      )
      if (branch) {
        if (raw == null) continue
        if (
          (key === "billing_config" || key === "img_price_config") &&
          typeof raw === "string"
        ) {
          if (!raw.trim()) continue
          try {
            visit(JSON.parse(raw), child)
          } catch {
            record(child, raw, FIELD_CODES.Invalid)
          }
        } else visit(raw, child)
      } else if (
        keys.includes(segment) ||
        (source === AUDIT_SOURCES.LiteLLM &&
          keys.includes(segment.replace(liteSuffix, "")))
      ) {
        if (expectsEmptyNotes(site, child)) {
          if (!Array.isArray(raw) || raw.length)
            record(child, raw, FIELD_CODES.Invalid)
        } else if (child === "data[].pricing_version")
          record(child, raw, FIELD_CODES.Ignored, "protocol-version")
        else if (
          raw != null &&
          expectsNumericRate(site, source, child) &&
          !validRate(raw)
        )
          record(child, raw, FIELD_CODES.Invalid)
        else if (raw == null || raw === "")
          record(child, raw, FIELD_CODES.Ignored, "unset")
        else record(child, raw, FIELD_CODES.Declared)
      } else if (
        closed ||
        (!metadata.has(key) && (priceKey.test(key) || strict.test(path)))
      ) {
        record(prefix + unknownField(key), raw, FIELD_CODES.Unknown)
      }
    }
  }
  let success = false
  try {
    if (source === AUDIT_SOURCES.Markdown) success = markdown(body, record)
    else if (fields && (Array.isArray(body) || isRecord(body))) {
      visit(body, "")
      success = true
    }
  } catch {
    /* Keep diagnostics independent of native parser failures. */
  }
  rows.push({
    ...base,
    path: "",
    kind: AUDIT_KINDS.Response,
    code: success ? AUDIT_STATUS.Scanned : AUDIT_STATUS.Failed,
  })
  return aggregate ? aggregateAudit(rows) : rows
}

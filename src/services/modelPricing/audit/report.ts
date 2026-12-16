import {
  SITE_TYPES,
  type SiteType,
} from "~/services/accountSiteDefinitions/identifiers"

const station = {
  site: SITE_TYPES.SUB2API,
  owner: "src/services/apiAdapters/sub2api/models/stationPricing.ts",
} as const
const router = {
  site: SITE_TYPES.BANANAROUTER,
  owner: "src/services/apiAdapters/bananarouter/modelPricing.ts",
} as const

export const AUDIT_SOURCES = {
  Plaza: "model-plaza",
  Channels: "channels",
  Groups: "group-options",
  Models: "models",
  Catalog: "catalog",
  Pricing: "pricing",
  GroupList: "groups",
  Status: "status",
  Markdown: "markdown",
  GroupRates: "group-rates",
  AvailableGroups: "available-groups",
  Public: "public",
  Personalized: "personalized",
  PublicFallback: "public-fallback",
  LiteLLM: "litellm",
  Website: "website",
  CubencePlaza: "plaza",
  Square: "square",
  Eligible: "eligible",
  Config: "config",
  Dedicated: "dedicated",
  Effective: "effective",
} as const
export type AuditSource = (typeof AUDIT_SOURCES)[keyof typeof AUDIT_SOURCES]
export const pricingSources = {
  [AUDIT_SOURCES.Plaza]: station,
  [AUDIT_SOURCES.Channels]: station,
  [AUDIT_SOURCES.Groups]: router,
  [AUDIT_SOURCES.Models]: router,
} as const
export type PricingSource = keyof typeof pricingSources

export const FIELD_CODES = {
  Declared: "declared",
  Mapped: "mapped",
  Unknown: "unknown-key",
  Unmapped: "known-unmapped",
  Invalid: "invalid-value",
  Unsupported: "unsupported",
  Display: "display-only",
  Ignored: "ignored-with-reason",
} as const
type Destination = (typeof FIELD_CODES)[keyof typeof FIELD_CODES]

export const AUDIT_STATUS = {
  Scanned: "scanned",
  Failed: "failed",
  CacheOnly: "cache-only",
  NotInstrumented: "not-instrumented",
  NoPricing: "no-pricing",
} as const
export const AUDIT_PREFIX = "[pricing-audit] "
export const AUDIT_VERSION = 1
export const AUDIT_KINDS = {
  Response: "response",
  Fixture: "fixture",
  Site: "site",
  Null: "null",
  Array: "array",
} as const

/** Keep both scanners on the same value vocabulary without retaining the value. */
export function auditValueKind(value: unknown) {
  return value === null
    ? AUDIT_KINDS.Null
    : Array.isArray(value)
      ? AUDIT_KINDS.Array
      : typeof value
}

export const REDACTED_FIELD = "<unknown>"

export type AuditRow = {
  v: typeof AUDIT_VERSION
  site: SiteType
  source: string
  code: Destination | (typeof AUDIT_STATUS)[keyof typeof AUDIT_STATUS]
  path: string
  kind: string
  count: number
  owner?: string
  fixture?: string
  reason?: string
}
export type RecordField = (
  path: string,
  value: unknown,
  code: Destination,
  reason?: string,
) => void

/** Index only redacted rows. Replace changed counters so prior snapshots stay immutable. */
export function createAuditHistory() {
  const byField = new Map<string, AuditRow>()
  let keys: string[] = []
  let snapshot: AuditRow[] | undefined

  /** Update only fields present in the incoming packet. */
  function add(rows: readonly AuditRow[]) {
    for (const row of rows) {
      const key = JSON.stringify({ ...row, count: 0 })
      const count = (byField.get(key)?.count ?? 0) + row.count
      byField.set(key, { ...row, count })
    }
    snapshot = undefined
  }

  /** Reuse the snapshot between reads and the sorted order until a new field arrives. */
  function read() {
    if (keys.length !== byField.size) keys = [...byField.keys()].sort()
    return (snapshot ??= keys.map((key) => byField.get(key)!))
  }
  return { add, read }
}

/** Collapse one packet independently of the document's live history. */
export function aggregateAudit(rows: readonly AuditRow[]) {
  const history = createAuditHistory()
  history.add(rows)
  return history.read()
}

/** Each line stands alone. The console prefix is deliberately outside JSONL. */
export function pricingAuditJsonl(rows: readonly AuditRow[]) {
  return aggregateAudit(rows)
    .map((row) => JSON.stringify(row))
    .join("\n")
}

/** Classified exclusions are visible but do not break the fixture gate. */
export function needsPricingReview({ code }: AuditRow) {
  return (
    code === FIELD_CODES.Unknown ||
    code === FIELD_CODES.Unmapped ||
    code === FIELD_CODES.Invalid ||
    code === AUDIT_STATUS.Failed
  )
}

/**
 * Unknown keys can themselves be credentials or dynamic IDs. Only retain
 * predictable extensions of the wire vocabulary, never arbitrary identifiers.
 */
export function unknownField(key: string) {
  return /^(?:cache_(?:read|write)_\d{1,3}[mhd]_(?:price|multiplier)|priceCache(?:Read|Write)\d{1,3}[mhd](?:200k)?Tokens)$/.test(
    key,
  )
    ? key
    : REDACTED_FIELD
}

export const validRate = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0

/** Classify missing and invalid optional rates before checking their consumer. */
export function hasAuditRate(
  path: string,
  value: unknown,
  record: RecordField,
): value is number {
  if (value == null) record(path, value, FIELD_CODES.Ignored, "unset")
  else if (!validRate(value)) record(path, value, FIELD_CODES.Invalid)
  else return true
  return false
}

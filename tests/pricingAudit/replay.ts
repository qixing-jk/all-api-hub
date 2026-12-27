import { ACCOUNT_SITE_TYPES, MANAGED_SITE_TYPES } from "~/constants/siteType"
import {
  auditModelCardSamples,
  samplePricingPackets,
} from "~/features/DevPanel/modelCardAudit"
import { PRICING_SAMPLES } from "~/features/DevPanel/modelCardPricingPackets"
import {
  mixedSamples,
  modelCardFixtures,
  type ModelCardSample,
} from "~/features/DevPanel/modelCardScenarios"
import {
  COLUMN_MATCHERS,
  readColumnTitles,
} from "~/services/kimiOpenPlatform/pricingDoc"
import type { ModelCatalogSnapshot } from "~/services/modelCatalog/snapshot"
import {
  MODEL_LIST_ACCOUNT_SOURCE_ROUTES,
  resolveModelListAccountSourceReadiness,
} from "~/services/modelList/accountSources/readiness"
import {
  AUDIT_KINDS,
  AUDIT_SOURCES,
  AUDIT_STATUS,
  AUDIT_VERSION,
  FIELD_CODES as codes,
  type AuditRow,
} from "~/services/modelPricing/audit/report"
import { scanPricingPacket } from "~/services/modelPricing/audit/scan"
import { resolveCanonicalPricingPlan } from "~/services/modelPricing/canonicalPricingPlan"
import type { PricingPlan } from "~/services/modelPricing/pricingPlan"
import { isRecord } from "~/utils/core/object"

import {
  capturedMedia,
  projections,
  type Packets,
  type Project,
} from "./registry"

function plan(value?: PricingPlan) {
  if (!value) return
  return {
    rates: value.rates,
    rules: value.rules,
    group: value.groupMultiplier,
    usage: value.usageMode,
    tiers: value.serviceTiers,
    rulesUnavailable: value.source.rulesUnavailable,
    requiresRuleMatch: value.requiresRuleMatch,
  }
}

/** Never compare the whole DTO. In particular New API spreads unconsumed properties. */
export function output({
  data,
  groupRatios,
  groupAccess,
}: ModelCatalogSnapshot) {
  if (!data.length) throw new Error("Empty pricing replay")
  return {
    pricing: JSON.stringify(
      data.map((m) => ({
        exchange: m.price_metadata?.usd_to_cny_rate,
        // A structured plan takes precedence over the adapter's legacy fallback fields.
        plan: plan(resolveCanonicalPricingPlan(m, 1)),
        unit: m.publishedUnitPrices,
        quota: m.quotaPricing,
        offers: m.publishedOffers?.map((o) => [
          plan(o.pricingPlan),
          o.publishedUnitPrices,
        ]),
      })),
    ),
    group: JSON.stringify([
      groupRatios,
      groupAccess,
      data.map((m) => [m.enable_groups, m.providerGroup]),
    ]),
    display: JSON.stringify(
      data.map((m) => [
        m.quota_type,
        m.model_description,
        m.presentation,
        m.publishedOffers?.map((o) => [
          o.scope.details,
          o.publishedPriceText,
          o.presentation,
        ]),
      ]),
    ),
  }
}

/**
 * Produce one independent packet per occurrence.
 * @yields {unknown} A copy with exactly one changed scalar.
 */
function* mutations(raw: unknown, segments: string[]): Generator<unknown> {
  if (!segments.length) {
    if (raw == null || (typeof raw === "string" && !raw.trim())) yield undefined
    else if (raw === "UTC") yield "Asia/Shanghai"
    else if (raw === "times") yield "tokens"
    else if (raw === "tokens") yield "times"
    else if (typeof raw === "number") yield raw + 1
    else if (typeof raw === "boolean") yield !raw
    else if (typeof raw === "string" && raw.trim()) {
      if (Number.isFinite(Number(raw))) yield String(Number(raw) + 1)
      else if (/p \* [\d.]+/.test(raw))
        yield raw.replace(
          /p \* ([\d.]+)/,
          (_, value) => "p * " + (Number(value) + 1),
        )
      else if (/\d/.test(raw))
        yield raw.replace(/\d+(?:\.\d+)?/, (n) => String(Number(n) + 1))
      else yield raw + "!"
    }
    return
  }
  const [key, ...tail] = segments
  if (typeof raw === "string" && raw.startsWith("{")) {
    for (const variant of mutations(JSON.parse(raw), segments))
      yield JSON.stringify(variant)
  } else if (Array.isArray(raw)) {
    for (const [index, item] of raw.entries()) {
      if (key !== "[]" && key !== String(index)) continue
      for (const variant of mutations(item, tail))
        yield raw.map((v, i) => (index === i ? variant : v))
    }
  } else if (isRecord(raw) && key) {
    for (const name of key === "*" ? Object.keys(raw) : [key]) {
      if (!Object.hasOwn(raw, name)) continue
      // Only these upper bounds use -1 for an open interval.
      if (
        !tail.length &&
        (name === "MaxTokens" || name === "max_tokens") &&
        raw[name] === -1
      ) {
        yield { ...raw, [name]: 4096 }
        continue
      }
      if (name === "quota_type" && !tail.length) {
        yield { ...raw, [name]: raw[name] === 0 ? 1 : 0 }
        continue
      }
      if (name === "billingMode" && raw[name] === "duration" && !tail.length) {
        yield { ...raw, [name]: undefined }
        continue
      }
      if (name === "effective_upstream_rate" && !tail.length) {
        yield { ...raw, [name]: raw[name] === 1 ? 3 : 0.5 }
        continue
      }
      for (const variant of mutations(raw[name], tail))
        yield { ...raw, [name]: variant }
    }
  }
}

/**
 * The two offline documents have JSON row literals.
 * @yields {unknown} A changed document cell or one native packet variant.
 */
function* variants(body: unknown, path: string) {
  if (typeof body === "string" && path.startsWith("DocTable[].")) {
    const meaning = path.split(".")[1] as keyof typeof COLUMN_MATCHERS
    const index = readColumnTitles(body).findIndex((title) =>
      COLUMN_MATCHERS[meaning].test(title),
    )
    const literal = /rows=\{(\[.*?\])\}/.exec(body)?.[1]
    if (!literal) return
    for (const change of mutations(JSON.parse(literal), ["[]", String(index)]))
      yield body.replace(literal, () => JSON.stringify(change))
    return
  }
  yield* mutations(
    body,
    path.replaceAll("[]", ".[]").split(".").filter(Boolean),
  )
}

/** Scope exceptions to the actual inactive branch, never all occurrences of a field. */
function inactive(
  fixture: string,
  body: unknown,
  source: string,
  path: string,
  index: number,
): string | undefined {
  if (isRecord(body) && Array.isArray(body.data)) {
    const row = body.data[index]
    if (path === "data[].model_price") {
      if (row?.price_presentation?.settlement === "actual_result")
        return "actual-result-pricing"
      if (row?.quota_type === 0) return "token-mode"
    }
    if (
      path === "data[].price_presentation.kind" &&
      row?.price_presentation?.settlement === "request"
    )
      return "request-price-precedence"
  }
  if (["data[].completion_ratio", "data[].model_ratio"].includes(path)) {
    if (fixture === "requests" || fixture === "super") return "per-request-mode"
    if (fixture === "direct" || fixture === "wong") return "direct-prices"
    if (["apiyi", "laozhang", "shell", "timed", "unresolved"].includes(fixture))
      return "conditional-plan"
  }
  if (fixture === "unresolved" && path === "data[].billing_expr")
    return "unsupported-expression"

  if (
    fixture === PRICING_SAMPLES.Route &&
    path === "groups[].priceBadgeType" &&
    index === 1
  )
    return "custom-text-precedence"
  if (
    fixture === PRICING_SAMPLES.Meters &&
    path === "groups[].pricingShape" &&
    index === 4
  )
    return "unpriced-route"
  if (fixture === "cubence" && source === AUDIT_SOURCES.CubencePlaza) {
    if (path.includes(".pricing_tiers[]")) return "unsupported-tier"
    if (index === 1) return "unsupported-schedule"
    if (index === 2) return "unsupported-tier"
  }
  if (
    fixture === "aiml" &&
    path.startsWith("data[].pricing.units[]") &&
    index === 1
  )
    return "unsupported-tool-charge"
  if (
    fixture === "apione" &&
    path.endsWith("PriceMicro") &&
    isRecord(body) &&
    Array.isArray(body.items) &&
    body.items[index]?.price?.billingMode
  )
    return "variable-billing"
  if (fixture === "daya" && path === "[].display_discount_multiplier")
    return "discount-already-included"
  if (fixture === "daya" && index === 1 && path.endsWith("_price_per_million"))
    return "image-placeholder"
  if (fixture === "teamo" && path === "models[].discount_rate")
    return "published-cost-already-discounted"
  if (fixture === "krill" && path === "[].request_price_usd")
    return "token-mode"
  if (
    fixture === "rightcode" &&
    path.includes(".tiers[]") &&
    (index > 0 || path.endsWith("max_context_length"))
  )
    return "base-tier-only"
  if (
    fixture === "pmplan" &&
    source === AUDIT_SOURCES.Square &&
    index === 0 &&
    path.endsWith("_micro")
  )
    return "eligible-channel-precedence"
  if (
    fixture === PRICING_SAMPLES.Missing &&
    path.startsWith("groups[].models[].pricing.")
  )
    return "group-unresolved"
  return undefined
}

/** Run the real parser for the control and each isolated change. Only output categories leave this function. */
export async function replayPacket<K extends ModelCardSample>(
  fixture: K,
  project: Project<K>,
  simulate = false,
) {
  const packets = samplePricingPackets(fixture, simulate)
  const { site } = modelCardFixtures[fixture]
  const result: AuditRow[] = []
  for (const [source, body] of Object.entries(packets)) {
    result.push(
      ...(await replaySource({
        site,
        source,
        fixture,
        body,
        project: (value) =>
          project(
            structuredClone({ ...packets, [source]: value }) as Packets[K],
            source,
          ),
      })),
    )
  }
  return result
}

type ReplaySource = {
  site: AuditRow["site"]
  source: string
  fixture: string
  body: unknown
  project: (
    value: unknown,
  ) => ModelCatalogSnapshot | Promise<ModelCatalogSnapshot>
}

/** Probe a single wire response before combining evidence across fixtures. */
export async function replaySource({
  site,
  source,
  fixture,
  body,
  project,
}: ReplaySource) {
  const result: AuditRow[] = []
  const read = async (value: unknown) => output(await project(value))
  const baseline = await read(body)
  // Match by occurrence before aggregation. Mixed shapes, kinds and unset
  // fields can share one redacted path but require different decisions.
  const offsets = new Map<string, number>()
  const probes = new Map<string, Generator<unknown>>()
  for (const occurrence of scanPricingPacket(site, source, body, false)) {
    const row = { ...occurrence, fixture }
    const index = offsets.get(row.path) ?? 0
    offsets.set(row.path, index + 1)
    const active =
      row.code === codes.Mapped ||
      row.code === codes.Declared ||
      row.code === codes.Display ||
      row.code === codes.Unmapped
    if (
      !active &&
      (row.kind === AUDIT_KINDS.Response ||
        row.code === codes.Unknown ||
        (row.code === codes.Invalid &&
          (row.kind === "object" || row.kind === AUDIT_KINDS.Array)))
    ) {
      result.push(row)
      continue
    }
    const probe = probes.get(row.path) ?? variants(body, row.path)
    probes.set(row.path, probe)
    const variant = probe.next()
    if (!active) {
      result.push(row)
      continue
    }
    if (variant.done) {
      result.push({ ...row, code: AUDIT_STATUS.Failed, reason: "no-probe" })
      continue
    }
    const changed = await read(variant.value)

    const category = (Object.keys(baseline) as (keyof typeof baseline)[]).find(
      (key) => baseline[key] !== changed[key],
    )
    const reason = inactive(fixture, body, source, row.path, index)
    result.push({
      ...row,
      count: 1,
      code:
        category === "display"
          ? codes.Display
          : category
            ? codes.Mapped
            : reason
              ? codes.Ignored
              : codes.Unmapped,
      reason: category
        ? "changed-" + category
        : (reason ?? "no-projection-change"),
    })
  }
  return result
}

/** Include explicit non-pricing rows so an unavailable source cannot masquerade as a passing replay. */
export async function replayPricing(simulate = false) {
  const rows: AuditRow[] = []
  for (const fixture of mixedSamples) {
    const project = projections[fixture] as Project<ModelCardSample> | null
    if (project) rows.push(...(await replayPacket(fixture, project, simulate)))
    else rows.push(...auditModelCardSamples([fixture]))
  }
  rows.push(...(await replaySource(capturedMedia)))
  for (const site of [
    ...ACCOUNT_SITE_TYPES.filter(
      (siteType) =>
        resolveModelListAccountSourceReadiness({ siteType }).route ===
        MODEL_LIST_ACCOUNT_SOURCE_ROUTES.Unsupported,
    ),
    ...MANAGED_SITE_TYPES.filter(
      (site) => !ACCOUNT_SITE_TYPES.some((account) => account === site),
    ),
  ]) {
    rows.push({
      site,
      source: AUDIT_SOURCES.Catalog,
      code: AUDIT_STATUS.NoPricing,
      reason: ACCOUNT_SITE_TYPES.some((account) => account === site)
        ? "unsupported"
        : "management-only",
      kind: AUDIT_KINDS.Site,
      count: 1,
      path: "",
      v: AUDIT_VERSION,
    })
  }
  return rows
}

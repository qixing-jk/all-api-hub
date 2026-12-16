import { writeFileSync } from "node:fs"
import { expect, it } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import {
  meterModels,
  newApiPricing,
} from "~/features/DevPanel/modelCardResponses"
import { buildBananaRouterModelCatalog } from "~/services/apiAdapters/bananarouter/modelPricing"
import { normalizeNewApiModelPricingResponse } from "~/services/apiAdapters/newApi/pricing/modelPricingDto"
import { BANANAROUTER_PRICING_SHAPES } from "~/services/apiService/bananarouter/constants"
import {
  GROUP_PRICE_FIELDS,
  parseBananaRouterGroups,
  parseBananaRouterModels,
} from "~/services/apiService/bananarouter/models"
import { auditPricingFields } from "~/services/modelPricing/audit/fields"
import {
  AUDIT_PREFIX,
  AUDIT_SOURCES,
  FIELD_CODES,
  needsPricingReview,
  pricingAuditJsonl,
} from "~/services/modelPricing/audit/report"
import { scanPricingPacket } from "~/services/modelPricing/audit/scan"
import { apiyiAliasPricingSample } from "~~/tests/fixtures/apiyi/aliasPricing.sample"
import {
  apiyiCnyPricingSample,
  apiyiPricingSample,
} from "~~/tests/fixtures/apiyi/pricing.sample"

import { capturedMedia, projections } from "./registry"
import { output, replayPacket, replayPricing, replaySource } from "./replay"

it("detects lost effective New API cache rates even when fallback ratios survive", async () => {
  const rows = await replayPacket("new-api", ({ pricing }) => {
    const snapshot = normalizeNewApiModelPricingResponse(pricing)
    const model = snapshot.data[0]!
    expect(model.token_price_ratios_to_input).toBeDefined()
    if (model.pricingPlan) {
      delete model.pricingPlan.rates.cacheRead
      delete model.pricingPlan.rates.cacheWrite
    }
    return snapshot
  })
  expect(rows.filter(needsPricingReview)).toMatchObject([
    {
      path: "data[].cache_ratio",
      code: "known-unmapped",
      reason: "no-projection-change",
    },
    {
      path: "data[].create_cache_ratio",
      code: "known-unmapped",
      reason: "no-projection-change",
    },
  ])
})

it("rejects a lost cache projection even when the adapter retains a raw row including unrelated properties", async () => {
  const rows = await replayPacket("new-api", ({ pricing }) => {
    const snapshot = normalizeNewApiModelPricingResponse(pricing)
    return {
      ...snapshot,
      data: snapshot.data.map((model, i) => ({
        ...model,
        ...pricing.data[i],
        pricingPlan: undefined,
        token_price_ratios_to_input: undefined,
      })),
    }
  })
  expect(rows).toContainEqual(
    expect.objectContaining({
      path: "data[].cache_ratio",
      code: "known-unmapped",
      reason: "no-projection-change",
    }),
  )
})

it("replays all required native packets and exports only safe stable evidence", async () => {
  const rows = await replayPricing(process.env.PRICING_AUDIT_SIMULATE === "1")
  const report = pricingAuditJsonl(rows)
  if (process.env.PRICING_AUDIT_JSONL)
    writeFileSync(process.env.PRICING_AUDIT_JSONL, report + "\n")
  expect(pricingAuditJsonl([...rows].reverse())).toBe(report)
  const errors = rows.filter(needsPricingReview)
  if (errors.length)
    for (const line of pricingAuditJsonl(errors).split("\n"))
      console.error(AUDIT_PREFIX + line)
  expect(errors, "Rerun pnpm lint:pricing").toHaveLength(0)
  for (const path of [
    "*.cache_creation_input_token_cost_above_12hr",
    "[].platforms[].supported_models[].pricing.cache_write_12h_price",
    "data[].billing_config.token_based_tier_configs.*.model_ratio",
    "DocTable[].cacheWrite1h",
    "data[].price_presentation.items[].amount",
    "group_ratio.*",
    "groups[].user_rate_multiplier",
    "data[].img_price_config.generate.standard.*",
    "data[].pricing.overrides[].prompt",
    "groups[].priceCacheWrite5mTokens",
    "groups[].priceBadgeDiscount",
    "[].platforms[].supported_models[].time_pricing.periods[].multiplier",
    "[].platforms[].supported_models[].pricing.intervals[].cache_write_multiplier",
  ]) {
    expect(rows).toContainEqual(
      expect.objectContaining({
        path,
        reason: expect.stringMatching(/^changed-/),
      }),
    )
  }
  expect(report).not.toMatch(/daily-window|gpt-5-mini|gpt-image-2|0\.000001/)
})

it("reports new BananaRouter model prices even when parsing drops them and reference prices are absent", async () => {
  const rows = await replaySource({
    site: SITE_TYPES.BANANAROUTER,
    source: AUDIT_SOURCES.Models,
    fixture: "model-rates",
    body: [
      { ...meterModels[0], priceCacheWrite24hTokens: 0 },
      {
        ...meterModels[1],
        privateCost: 0,
        officialTokenPrices: { inputTokens: 1 },
      },
    ],
    project: (body) =>
      buildBananaRouterModelCatalog(
        parseBananaRouterModels(body),
        [],
        "https://preview.example.invalid",
      ),
  })
  expect(rows.filter(needsPricingReview)).toMatchObject([
    { path: "[].priceCacheWrite24hTokens", code: "unknown-key" },
    { path: "[].<unknown>", code: "unknown-key" },
  ])
  expect(rows).toContainEqual(
    expect.objectContaining({
      path: "[].officialTokenPrices.inputTokens",
      reason: "provider-reference",
    }),
  )
  expect(pricingAuditJsonl(rows)).not.toMatch(
    /privateCost|allowedPricingShapes/,
  )
})

it("recognizes MidCode channel fallback and group-specific context rules", async () => {
  const rows = await replayPacket("reference", projections.reference)
  expect(rows.filter(needsPricingReview)).toEqual([])
  for (const path of [
    "channels[].price_display",
    "channels[].gpt_context_pricing",
    "channels[].group_prices[].gpt_context_pricing",
  ]) {
    expect(rows).toContainEqual(
      expect.objectContaining({ path, reason: "changed-pricing" }),
    )
  }
})

it.each([apiyiPricingSample, apiyiCnyPricingSample])(
  "identifies APIyi pricing_version as metadata on captured pricing envelopes",
  (packet) => {
    const rows = scanPricingPacket(
      SITE_TYPES.APIYI,
      AUDIT_SOURCES.Pricing,
      packet,
    )
    expect(rows.filter(needsPricingReview)).toEqual([])
    expect(rows).toContainEqual(
      expect.objectContaining({
        path: "data[].pricing_version",
        code: "ignored-with-reason",
        reason: "protocol-version",
      }),
    )
  },
)

it("keeps the separate unconsumed APIyi image ratio visible", () => {
  const rows = scanPricingPacket(
    SITE_TYPES.APIYI,
    "pricing",
    apiyiAliasPricingSample,
  )
  expect(rows.filter(needsPricingReview)).toMatchObject([
    { code: "unknown-key", kind: "number" },
  ])
  expect(rows).toContainEqual(
    expect.objectContaining({
      path: "data[].pricing_version",
      reason: "protocol-version",
    }),
  )
})

it("flags invalid original cache ratios before probing and preserves adjacent free rates", async () => {
  const sample = newApiPricing.data[0]!
  const body = {
    ...newApiPricing,
    data: [
      { ...sample, cache_ratio: -1, create_cache_ratio: Number.NaN },
      {
        ...sample,
        model_name: "free-cache",
        cache_ratio: 0,
        create_cache_ratio: 0,
      },
    ],
  }
  const rows = await replaySource({
    site: SITE_TYPES.NEW_API,
    source: AUDIT_SOURCES.Pricing,
    fixture: "invalid-ratios",
    body,
    project: normalizeNewApiModelPricingResponse,
  })
  expect(
    rows.filter(needsPricingReview).map(({ path, code }) => [path, code]),
  ).toEqual([
    ["data[].cache_ratio", "invalid-value"],
    ["data[].create_cache_ratio", "invalid-value"],
  ])
  for (const path of ["data[].cache_ratio", "data[].create_cache_ratio"]) {
    expect(
      rows.filter(
        (row) => row.path === path && row.reason === "changed-pricing",
      ),
    ).toHaveLength(1)
  }
})

it("replays all captured New API media rows through item rates and the separate request price", async () => {
  expect(capturedMedia.body.data).toHaveLength(25)
  const media = await replaySource(capturedMedia)
  const changes = (path: string) =>
    media.filter((r) => r.path === path && r.reason === "changed-pricing")
  expect(changes("data[].price_presentation.items[].amount")).toHaveLength(38)
  expect(changes("data[].model_price")).toHaveLength(1)
  expect(media.filter(needsPricingReview)).toEqual([])
})

it("probes FoxCode rates and flags unknown billing columns without leaking model names", async () => {
  const projected = await replayPacket("foxcode", projections.foxcode)
  const rows = scanPricingPacket(SITE_TYPES.FOXCODE, AUDIT_SOURCES.Pricing, {
    claude: {
      times: false,
      input: 3,
      output: 15,
      cacheRead: 0.3,
      cacheWrite: 3.75,
    },
    image: { times: true, perCall: 0.25, perSecond: 0 },
  })
  expect(rows.filter(needsPricingReview)).toMatchObject([
    { code: "unknown-key", path: "*.<unknown>" },
  ])
  expect(pricingAuditJsonl(rows)).not.toMatch(/claude|image|perSecond/)
  for (const path of ["*.cacheRead", "*.cacheWrite", "*.perCall"]) {
    expect(projected).toContainEqual(
      expect.objectContaining({ path, reason: "changed-pricing" }),
    )
    expect(rows).toContainEqual(
      expect.objectContaining({ path, code: "declared" }),
    )
  }
})

it("exercises the native BananaRouter field inventory on every applicable shape", () => {
  const missing: string[] = []
  for (const pricingShape of Object.values(BANANAROUTER_PRICING_SHAPES)) {
    const model = { ...meterModels[0], allowedPricingShapes: [pricingShape] }
    const group = {
      id: 1,
      modelId: 1,
      modelCode: "peak-token",
      code: "standard",
      name: "Standard",
      pricingShape,
      billingType: "token",
    }
    const keys = [...GROUP_PRICE_FIELDS, "inputImageFreeCount"].filter(
      (field) => {
        const row = auditPricingFields(AUDIT_SOURCES.Groups, {
          groups: [{ ...group, [field]: 3 }],
        }).find((r) => r.path === "groups[]." + field)
        expect(row?.code, field).toMatch(
          /^(mapped|display-only|unsupported|known-unmapped)$/,
        )
        return (
          row?.code === FIELD_CODES.Mapped || row?.code === FIELD_CODES.Display
        )
      },
    )
    expect(keys.length, pricingShape).toBeGreaterThan(0)
    const read = (rates: Record<string, number>) =>
      output(
        buildBananaRouterModelCatalog(
          parseBananaRouterModels([model]),
          parseBananaRouterGroups({ groups: [{ ...group, ...rates }] }),
          "https://preview.example.invalid",
        ),
      )
    for (const field of keys) {
      const rates = Object.fromEntries(keys.map((key) => [key, 3]))
      if (field === "priceCacheWrite5mTokens")
        delete rates.priceCacheWriteTokens
      if (field === "priceInputTextTokens") delete rates.priceInputTokens
      if (
        JSON.stringify(read(rates)) ===
        JSON.stringify(read({ ...rates, [field]: 5 }))
      )
        missing.push(pricingShape + "/" + field)
    }
  }
  expect(missing).toEqual([])
})

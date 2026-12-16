import { expect, it } from "vitest"

import { auditModelCardSamples } from "~/features/DevPanel/modelCardAudit"
import { PRICING_SAMPLES } from "~/features/DevPanel/modelCardPricingPackets"
import { BANANAROUTER_PRICING_SHAPES as shapes } from "~/services/apiService/bananarouter/constants"
import { SUB2API_BILLING_MODES as modes } from "~/services/apiService/sub2api/type"
import { auditPricingFields } from "~/services/modelPricing/audit/fields"
import {
  AUDIT_SOURCES,
  FIELD_CODES,
  needsPricingReview,
  pricingAuditJsonl,
} from "~/services/modelPricing/audit/report"

it("distinguishes Sub2API plaza rates from channel metadata and preserves independent image rates", () => {
  const group = {
    rate_multiplier: 7,
    user_rate_multiplier: 19,
    image_rate_multiplier: 2,
    image_rate_independent: true,
    models: [],
  }
  const plaza = auditPricingFields(AUDIT_SOURCES.Plaza, { groups: [group] })
  const channels = auditPricingFields(AUDIT_SOURCES.Channels, [
    { platforms: [{ groups: [group], supported_models: [] }] },
  ])
  for (const key of [
    "rate_multiplier",
    "user_rate_multiplier",
    "image_rate_multiplier",
  ]) {
    expect(plaza).toContainEqual(
      expect.objectContaining({ path: "groups[]." + key, code: "mapped" }),
    )
    expect(channels).toContainEqual(
      expect.objectContaining({
        path: "[].platforms[].groups[]." + key,
        ...(key === "image_rate_multiplier"
          ? { code: "mapped" }
          : { code: "ignored-with-reason", reason: "dashboard-rate" }),
      }),
    )
  }
})

it.each([AUDIT_SOURCES.Plaza, AUDIT_SOURCES.Channels])(
  "flags zero group charges on %s without disclosing unknown keys",
  (source) => {
    const group = {
      surcharge: 0,
      service_fee: 0,
      cost: 0,
      privateFee: 0,
      billing_rate: 0,
      models: [],
    }
    const plaza = source === AUDIT_SOURCES.Plaza
    const rows = auditPricingFields(
      source,
      plaza
        ? { groups: [group] }
        : [{ platforms: [{ groups: [group], supported_models: [] }] }],
    )
    expect(rows.filter(needsPricingReview)).toMatchObject([
      {
        path: plaza
          ? "groups[].<unknown>"
          : "[].platforms[].groups[].<unknown>",
        code: "unknown-key",
        kind: "number",
        count: 5,
      },
    ])
    expect(pricingAuditJsonl(rows)).not.toMatch(
      /surcharge|service_fee|cost|privateFee|billing_rate/,
    )
  },
)

it("reports zero service fees and billing rates without exposing arbitrary field names", () => {
  const rows = auditPricingFields(AUDIT_SOURCES.Plaza, {
    groups: [{ service_fee: 0, models: [{ billing_rate: 0 }] }],
  })
  expect(rows.filter(needsPricingReview)).toEqual([
    expect.objectContaining({
      path: "groups[].<unknown>",
      code: "unknown-key",
      kind: "number",
    }),
    expect.objectContaining({
      path: "groups[].models[].<unknown>",
      code: "unknown-key",
      kind: "number",
    }),
  ])
})

it("distinguishes displayed BananaRouter free counts from reference-image rate inputs", () => {
  const rows = auditModelCardSamples([
    PRICING_SAMPLES.Route,
    PRICING_SAMPLES.Meters,
  ])
  const counts = rows.filter(
    (row) => row.path === "groups[].inputImageFreeCount",
  )
  expect(counts).toEqual([
    expect.objectContaining({
      fixture: "route",
      code: "display-only",
      count: 2,
    }),
    expect.objectContaining({
      fixture: "meters",
      code: "display-only",
      count: 1,
    }),
  ])
  const charged = auditPricingFields(AUDIT_SOURCES.Groups, {
    groups: [
      {
        pricingShape: shapes.VideoUsage,
        priceInputImage: 1,
        inputImageFreeCount: 5,
      },
      { pricingShape: shapes.FixedCall, inputImageFreeCount: 0 },
    ],
  })
  expect(charged).toContainEqual(
    expect.objectContaining({
      path: "groups[].inputImageFreeCount",
      code: "mapped",
    }),
  )
  expect(charged).toContainEqual(
    expect.objectContaining({
      path: "groups[].inputImageFreeCount",
      code: "ignored-with-reason",
    }),
  )
})

it("surfaces new pricing branches and invalid promotional data without retaining dynamic keys", () => {
  const rows = [
    ...auditPricingFields(AUDIT_SOURCES.Plaza, {
      groups: [
        {
          models: [
            {
              future_pricing: { secret: 12 },
              time_pricing: { periods: [{ multiplier: "secret", extra: 123 }] },
            },
          ],
        },
      ],
    }),
    ...auditPricingFields(AUDIT_SOURCES.Groups, {
      groups: [{ priceBadgeDiscount: "secret", newBillingRate: 123 }],
    }),
    ...auditPricingFields(AUDIT_SOURCES.Models, [
      { officialTokenPrices: { secret: 123 } },
    ]),
  ]
  expect(rows.filter((row) => row.code === FIELD_CODES.Unknown)).toHaveLength(4)
  expect(rows.filter((row) => row.code === FIELD_CODES.Invalid)).toHaveLength(2)
  expect(pricingAuditJsonl(rows)).not.toMatch(/secret|123|future_pricing/)
})

it("finds drift before projection even at zero, with only safe path templates", () => {
  const pricing = {
    billing_mode: modes.TOKEN,
    cache_write_12h_price: 1,
    cache_write_24h_price: 0,
    max_reasoning_effort_multiplier: 2,
    intervals: [
      { min_tokens: 0, cache_write_24h_price: 0 },
      { min_tokens: 1, cache_write_24h_price: 1 },
    ],
    "https://secret.example": "sk-private",
    secret_price: "sk-private",
    input_price: -123456,
  }
  const model = { name: "private", pricing }
  const rows = auditPricingFields(AUDIT_SOURCES.Plaza, {
    groups: [{ id: "secret", models: [model] }],
  })
  expect(rows).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        code: "mapped",
        path: "groups[].models[].pricing.cache_write_12h_price",
      }),
      expect.objectContaining({
        code: "unknown-key",
        path: "groups[].models[].pricing.cache_write_24h_price",
        kind: "number",
      }),
      expect.objectContaining({
        code: "known-unmapped",
        path: "groups[].models[].pricing.max_reasoning_effort_multiplier",
      }),
      expect.objectContaining({
        code: "unknown-key",
        path: "groups[].models[].pricing.intervals[].cache_write_24h_price",
        count: 2,
      }),
      expect.objectContaining({
        code: "invalid-value",
        path: "groups[].models[].pricing.input_price",
      }),
    ]),
  )
  expect(pricingAuditJsonl(rows)).not.toMatch(/secret|https|private|123456/)
  expect(
    auditPricingFields(AUDIT_SOURCES.Channels, [
      { platforms: [{ supported_models: [model] }] },
    ]),
  ).toContainEqual(
    expect.objectContaining({
      code: "unknown-key",
      path: "[].platforms[].supported_models[].pricing.cache_write_24h_price",
    }),
  )
  expect(auditPricingFields(AUDIT_SOURCES.Plaza, {})).toContainEqual(
    expect.objectContaining({ code: "failed" }),
  )
})

it("keeps generic write precedence separate from unset and zero route prices", () => {
  const rows = auditPricingFields(AUDIT_SOURCES.Groups, {
    groups: [null, 0, 1].map((priceCacheWriteTokens) => ({
      pricingShape: shapes.Token,
      priceCacheWriteTokens,
      priceCacheWrite5mTokens: 1,
    })),
  })
  expect(rows).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        path: "groups[].priceCacheWrite5mTokens",
        code: "mapped",
        count: 2,
      }),
      expect.objectContaining({
        path: "groups[].priceCacheWrite5mTokens",
        code: "ignored-with-reason",
        reason: "generic-write-precedence",
        count: 1,
      }),
      expect.objectContaining({
        path: "groups[].priceCacheWriteTokens",
        reason: "unset",
      }),
      expect.objectContaining({
        path: "groups[].priceCacheWriteTokens",
        reason: "non-positive",
      }),
    ]),
  )
})

it("checks tier membership before optional rates and distinguishes time schedule fields", () => {
  const model = {
    pricing: {
      billing_mode: modes.IMAGE,
      input_multiplier: null,
      intervals: [
        { tier_label: "small", per_request_price: 0, input_multiplier: 1 },
      ],
    },
    time_pricing: { periods: [null, { multiplier: 0, start_time: "12:00" }] },
  }
  const rows = auditPricingFields(AUDIT_SOURCES.Plaza, {
    groups: [{ models: [model] }],
  })
  const path = "groups[].models[]."
  for (const [field, code] of Object.entries({
    "pricing.input_multiplier": "unknown-key",
    "pricing.intervals[].tier_label": "mapped",
    "pricing.intervals[].per_request_price": "mapped",
    "pricing.intervals[].input_multiplier": "unsupported",
    "time_pricing.periods[]": "invalid-value",
    "time_pricing.periods[].multiplier": "mapped",
    "time_pricing.periods[].start_time": "mapped",
  })) {
    expect(rows).toContainEqual(
      expect.objectContaining({ path: path + field, code }),
    )
  }
})

it("separates unsupported shapes, display fields and whitelist-only prices", () => {
  const rows = auditPricingFields(AUDIT_SOURCES.Groups, {
    groups: [
      {
        modelCode: "secret",
        pricingShape: shapes.Token,
        priceInputTokens: 1,
        pricePer1kTokens: 2,
        priceRh480pVideoPerSec: 4,
        priceBadgeText: "private",
        priceCacheWrite24hTokens: 0,
        pricePerCall: 5,
        priceOutputTokens: "123456",
        priceSecret: "private",
      },
    ],
  })
  for (const [field, code] of Object.entries({
    priceInputTokens: "mapped",
    pricePer1kTokens: "known-unmapped",
    priceRh480pVideoPerSec: "known-unmapped",
    priceBadgeText: "display-only",
    priceCacheWrite24hTokens: "unknown-key",
    pricePerCall: "unsupported",
    priceOutputTokens: "invalid-value",
  })) {
    expect(rows).toContainEqual(
      expect.objectContaining({ path: "groups[]." + field, code }),
    )
  }
  expect(pricingAuditJsonl(rows)).not.toMatch(/secret|private|123456/i)
})
it("keeps simulated drift out of the clean fixtures", () => {
  expect(auditModelCardSamples([PRICING_SAMPLES.Meters], true)).toEqual(
    auditModelCardSamples([PRICING_SAMPLES.Meters]),
  )
  expect(
    auditModelCardSamples([PRICING_SAMPLES.Route, PRICING_SAMPLES.Plaza], true)
      .filter(needsPricingReview)
      .map((row) => row.code)
      .sort(),
  ).toEqual(["known-unmapped", "known-unmapped", "unknown-key", "unknown-key"])
  expect(
    auditModelCardSamples([
      PRICING_SAMPLES.Route,
      PRICING_SAMPLES.Plaza,
    ]).filter(needsPricingReview),
  ).toEqual([])
})

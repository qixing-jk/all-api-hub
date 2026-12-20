import { expect, it, vi } from "vitest"

import { SITE_TYPES as S } from "~/constants/siteType"
import {
  AUDIT_SOURCES,
  FIELD_CODES,
  needsPricingReview,
  pricingAuditJsonl,
} from "~/services/modelPricing/audit/report"
import { scanPricingPacket } from "~/services/modelPricing/audit/scan"
import {
  observePricingWire,
  readPricingAudit,
} from "~/services/modelPricing/audit/session"
import { pricingWirePacket } from "~/services/modelPricing/audit/wire"

it("scans GPT-GOD group details without recording group identifiers or treating the directory as prices", () => {
  const url = "https://gptgod.online/api/user/groups"
  const body = {
    multiplier: 2,
    pricing: [
      {
        input_credits: 30,
        output_credits: 75,
        tiers: [{ min: 0, cached_credits: 3 }],
      },
    ],
  }
  expect(pricingWirePacket(S.GPTGOD, url, { data: [] })).toBeUndefined()
  const packet = pricingWirePacket(undefined, url + "/group%2Fone", {
    code: 0,
    data: body,
  })
  expect(packet).toEqual({ site: S.GPTGOD, source: AUDIT_SOURCES.Public, body })
  const rows = scanPricingPacket(S.GPTGOD, AUDIT_SOURCES.Public, packet?.body)
  expect(rows.filter(needsPricingReview)).toEqual([])
  expect(rows.map((row) => row.path)).toEqual(
    expect.arrayContaining([
      "multiplier",
      "pricing[].input_credits",
      "pricing[].tiers[].cached_credits",
    ]),
  )
  expect(JSON.stringify(rows)).not.toContain("group%2Fone")
})

it("recognizes the Weiwan storefront rate fields before projection", () => {
  const packet = pricingWirePacket(
    undefined,
    "https://mujian.online/api/storefront",
    {
      success: true,
      data: {
        service: {
          price_per_call: 1,
          model_pricing: [{ price_milli_cny: 15, price_per_call: 1 }],
        },
      },
    },
  )
  expect(packet).toMatchObject({
    site: S.WEIWAN,
    source: AUDIT_SOURCES.Pricing,
  })
  const rows = scanPricingPacket(S.WEIWAN, AUDIT_SOURCES.Pricing, packet?.body)
  expect(rows.filter(needsPricingReview)).toEqual([])
  const paths = rows.map((row) => row.path)
  expect(paths).toEqual(
    expect.arrayContaining([
      "service.price_per_call",
      "service.model_pricing[].price_milli_cny",
      "service.model_pricing[].price_per_call",
    ]),
  )
})

it("flags invalid Weiwan service and model rates", () => {
  const rows = scanPricingPacket(S.WEIWAN, AUDIT_SOURCES.Pricing, {
    service: {
      price_per_call: "1",
      model_pricing: [{ price_milli_cny: -1, price_per_call: "2" }],
    },
  })
  expect(
    rows
      .filter(needsPricingReview)
      .map((row) => row.path)
      .sort(),
  ).toEqual([
    "service.model_pricing[].price_milli_cny",
    "service.model_pricing[].price_per_call",
    "service.price_per_call",
  ])
})

it.each(["2", -1, Number.POSITIVE_INFINITY, 0, 2])(
  "checks Qulink wire rates %j",
  (amount) => {
    const rows = scanPricingPacket(S.QULINK, AUDIT_SOURCES.Pricing, [
      {},
      {
        points_input_price: amount,
        points_output_price: amount,
        points_fixed_price: amount,
        public_pricing: { groups: [{ items: [{ amount }] }] },
      },
    ])
    expect(
      rows
        .filter(needsPricingReview)
        .map((row) => row.path)
        .sort(),
    ).toEqual(
      amount === 0 || amount === 2
        ? []
        : [
            "[].points_fixed_price",
            "[].points_input_price",
            "[].points_output_price",
            "[].public_pricing.groups[].items[].amount",
          ],
    )
  },
)
it.each([false, true])(
  "scans Qulink quotes and flags unsupported notes (nested=%s)",
  (nested) => {
    const quotes = [
      {
        public_pricing: {
          groups: [
            { notes: [], items: [{ key: "input", amount: 2, unit: "1K" }] },
          ],
        },
      },
    ]
    const packet = pricingWirePacket(
      S.QULINK,
      "https://qulink.cyou/api/dist/marketplace/models",
      { success: true, data: nested ? { data: quotes } : quotes },
    )
    expect(packet?.body).toEqual(quotes)
    const rows = scanPricingPacket(
      S.QULINK,
      AUDIT_SOURCES.Pricing,
      packet?.body,
    )
    expect(rows.filter(needsPricingReview)).toEqual([])
    expect(rows.some((row) => row.path.endsWith("items[].amount"))).toBe(true)
  },
)
it.each([["tier note"], "invalid", null, {}].map((notes) => ({ notes })))(
  "flags unsupported Qulink group notes %j without leaking them",
  ({ notes }) => {
    const rows = scanPricingPacket(S.QULINK, AUDIT_SOURCES.Pricing, [
      { public_pricing: { groups: [{ notes }] } },
    ])
    expect(rows.filter(needsPricingReview)).toMatchObject([
      { path: "[].public_pricing.groups[].notes", code: FIELD_CODES.Invalid },
    ])
    expect(JSON.stringify(rows)).not.toContain("tier note")
  },
)

it("rejects malformed embedded pricing JSON and redacts path-like field names", () => {
  const rows = scanPricingPacket(S.AIHUBMIX, AUDIT_SOURCES.Website, {
    data: [
      {
        billing_config: "{private",
        "private.price": 0,
        "private.name": "ignored",
      },
    ],
  })
  expect(
    rows
      .filter(needsPricingReview)
      .map((row) => row.path)
      .sort(),
  ).toEqual(["data[].<unknown>", "data[].billing_config"])
  expect(pricingAuditJsonl(rows)).not.toContain("private")
})

it("distinguishes missing Markdown from unrelated non-pricing columns", () => {
  const scan = (body: unknown) =>
    scanPricingPacket(S.KIMI, AUDIT_SOURCES.Markdown, body)
  expect(scan({})).toMatchObject([{ code: "failed" }])
  const rows = scan(
    '<DocTable columns={[{title:"Notes"},{title:"Input Price"}]} rows={[["private","¥0"]]} />',
  )
  expect(rows.map((row) => row.code).sort()).toEqual(["declared", "scanned"])
  expect(rows).toContainEqual(
    expect.objectContaining({ path: "DocTable[].input" }),
  )
})

it("wraps bare AIHubMix arrays and exposes missing FoxCode pricing for the failure gate", () => {
  const data = [{ pricing: { input: 0 } }]
  expect(
    pricingWirePacket(S.AIHUBMIX, "https://aihubmix.com/api/v1/models", data),
  ).toMatchObject({ body: { data } })
  const packet = pricingWirePacket(
    S.FOXCODE,
    "https://example.org/api/model-pricing",
    { data: null },
  )
  expect(packet).toEqual({
    site: S.FOXCODE,
    source: AUDIT_SOURCES.Pricing,
    body: undefined,
  })
  expect(
    scanPricingPacket(S.FOXCODE, AUDIT_SOURCES.Pricing, packet?.body),
  ).toMatchObject([{ code: "failed" }])
})

it("warns for malformed pricing containers without hiding valid adjacent rows", () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
  try {
    observePricingWire(S.OPENROUTER, "https://openrouter.ai/api/v1/models", {
      data: [
        { pricing: "private" },
        { pricing: [] },
        { pricing: { overrides: {} } },
        { pricing: { overrides: ["private", { prompt: "0" }] } },
      ],
    })
    expect(warn).toHaveBeenCalledTimes(4)
    expect(JSON.stringify(warn.mock.calls)).not.toContain("private")
    expect(readPricingAudit()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: "data[].pricing",
          code: "invalid-value",
          kind: "string",
        }),
        expect.objectContaining({
          path: "data[].pricing",
          code: "invalid-value",
          kind: "array",
        }),
        expect.objectContaining({
          path: "data[].pricing.overrides",
          code: "invalid-value",
        }),
        expect.objectContaining({
          path: "data[].pricing.overrides[]",
          code: "invalid-value",
        }),
        expect.objectContaining({
          path: "data[].pricing.overrides[].prompt",
          code: "declared",
        }),
      ]),
    )
  } finally {
    warn.mockRestore()
  }
})

it("does not silently skip an unexpected array in place of a catalog object", () => {
  expect(
    scanPricingPacket(S.DAHL, AUDIT_SOURCES.Catalog, []).filter(
      needsPricingReview,
    ),
  ).toMatchObject([{ code: "invalid-value", kind: "array" }])
})

it("accepts empty catalogs and optional pricing objects and overrides", () => {
  for (const data of [
    [],
    [{}, { pricing: null }, { pricing: { overrides: null } }],
  ]) {
    expect(
      scanPricingPacket(S.OPENROUTER, AUDIT_SOURCES.Public, { data }).filter(
        needsPricingReview,
      ),
    ).toEqual([])
  }
})

it.each([
  [S.SUB2API, "/api/v1/model-plaza", "model-plaza"],
  [S.SUB2API, "/api/v1/channels/available", "channels"],
  [S.SUB2API, "/api/v1/groups/rates", "group-rates"],
  [S.SUB2API, "/api/v1/groups/available", "available-groups"],
  [S.FOXCODE, "/api/model-pricing", "pricing"],
  [S.RIGHT_CODE, "/models/effective", "effective"],
] as const)(
  "retains the native %s envelope selection for %s",
  (site, path, source) => {
    const body = { rate: 0 }
    const packet =
      site === S.FOXCODE
        ? { data: { pricing: body } }
        : site === S.RIGHT_CODE
          ? { upstreams: body }
          : { data: body }
    expect(
      pricingWirePacket(
        site,
        "https://private.example/prefix" + path + "/?id=private",
        JSON.stringify(packet),
      ),
    ).toEqual({ site, source, body })
  },
)

it("warns before projection only on known pricing endpoints, with dynamic paths and payloads redacted", () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
  try {
    const packet = {
      data: [{ private_extra_price: 0 }],
      group_ratio: { "private.name": 2 },
    }
    observePricingWire(
      S.NEW_API,
      "https://private.example/api/user/self",
      packet,
    )
    expect(warn).not.toHaveBeenCalled()
    observePricingWire(
      S.NEW_API,
      "https://private.example/api/pricing?key=private",
      packet,
    )
    observePricingWire(undefined, "https://openrouter.ai/api/v1/models/user", {
      data: [{ pricing: { private: 0 } }],
    })
    observePricingWire(S.AIHUBMIX, "https://aihubmix.com/call/mdl_info", {
      data: [
        {
          billing_config: JSON.stringify({
            token_based_tier_configs: { private: { private_price: 0 } },
          }),
        },
      ],
    })
    expect(warn).toHaveBeenCalledTimes(3)
    expect(readPricingAudit()).toContainEqual(
      expect.objectContaining({ site: S.NEW_API, path: "group_ratio.*" }),
    )
    expect(JSON.stringify([readPricingAudit(), warn.mock.calls])).not.toContain(
      "private",
    )
  } finally {
    warn.mockRestore()
  }
})

it("finds zero-priced fields inside native envelopes, image tables and override tiers", () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
  try {
    observePricingWire(S.RIX_API, "https://private.example/api/pricing", {
      data: { model_info: [{ private_price: 0 }] },
    })
    observePricingWire(S.AIHUBMIX, "https://aihubmix.com/call/mdl_info", {
      data: [
        {
          img_price_config: JSON.stringify({
            generate: { standard: { private: 0 } },
          }),
        },
      ],
    })
    observePricingWire(S.OPENROUTER, "https://openrouter.ai/api/v1/models", {
      data: [{ pricing: { overrides: [{ private: 0 }] } }],
    })
    observePricingWire(
      S.KIMI,
      "https://platform.kimi.com/docs/pricing.md",
      '<DocTable columns={[{title:"Model"},{title:"Private Price"}]} rows={[["hidden","¥0"]]} />',
    )
    expect(warn).toHaveBeenCalledTimes(3)
    expect(readPricingAudit()).toContainEqual(
      expect.objectContaining({
        path: "data[].img_price_config.generate.standard.*",
        kind: "number",
      }),
    )
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/hidden|private/i)
  } finally {
    warn.mockRestore()
  }
})

it("unwraps TeamoRouter v1 envelopes and AIHubMix data before scanning", () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
  try {
    observePricingWire(
      S.TEAMO_ROUTER,
      "https://teamorouter.com/v1/models/pricing",
      { code: "ok", data: { models: [{ cost: { private: 0 } }] } },
    )
    observePricingWire(S.AIHUBMIX, "https://aihubmix.com/api/v1/models", {
      data: { data: [{ pricing: { private: 0 } }] },
    })
    expect(warn).toHaveBeenCalledTimes(2)
    expect(JSON.stringify(warn.mock.calls)).not.toContain("private")
  } finally {
    warn.mockRestore()
  }
})

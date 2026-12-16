import { expect, it, vi } from "vitest"

import { SITE_TYPES as S } from "~/constants/siteType"
import {
  observePricingWire,
  readPricingAudit,
} from "~/services/modelPricing/audit/session"
import { pricingWirePacket } from "~/services/modelPricing/audit/wire"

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

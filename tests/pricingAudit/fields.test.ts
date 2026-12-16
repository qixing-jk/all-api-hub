import { expect, it } from "vitest"

import { auditPricingFields } from "~/services/modelPricing/audit/fields"
import {
  AUDIT_SOURCES,
  needsPricingReview,
  pricingAuditJsonl,
} from "~/services/modelPricing/audit/report"

it("keeps supported token ranges, open bounds and per-request charges distinct", () => {
  const rows = auditPricingFields(AUDIT_SOURCES.Plaza, {
    groups: [
      {
        models: [
          {
            long_context_basis: "whole_request",
            pricing: {
              billing_mode: "token",
              intervals: [
                { min_tokens: 0, max_tokens: null, tier_label: "private" },
              ],
            },
          },
          {
            pricing: {
              billing_mode: "per_request",
              per_request_price: 0,
              intervals: null,
            },
          },
        ],
      },
    ],
  })
  expect(rows.filter(needsPricingReview)).toEqual([])
  expect(rows).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        path: "groups[].models[].long_context_basis",
        code: "mapped",
      }),
      expect.objectContaining({
        path: "groups[].models[].pricing.per_request_price",
        code: "mapped",
      }),
      expect.objectContaining({
        path: "groups[].models[].pricing.intervals[].max_tokens",
        reason: "open-range",
      }),
      expect.objectContaining({
        path: "groups[].models[].pricing.intervals[].tier_label",
        reason: "token-range",
      }),
    ]),
  )
})

it("reports invalid station policies, rates and tier boundaries separately from unsupported modes", () => {
  const rows = auditPricingFields(AUDIT_SOURCES.Plaza, {
    groups: [
      {
        rate_multiplier: -1,
        image_rate_independent: 1,
        peak_rate_enabled: true,
        models: [
          { pricing: false, long_context_basis: "private" },
          { pricing: { billing_mode: 7, intervals: {} } },
          {
            pricing: {
              billing_mode: "private",
              intervals: [
                false,
                { min_tokens: 0.5, max_tokens: -1, tier_label: 4 },
              ],
            },
          },
        ],
      },
    ],
  })
  const invalid = rows.filter(needsPricingReview)
  expect(invalid.map((row) => row.path).sort()).toEqual([
    "groups[].image_rate_independent",
    "groups[].models[].pricing",
    "groups[].models[].pricing.billing_mode",
    "groups[].models[].pricing.intervals",
    "groups[].models[].pricing.intervals[]",
    "groups[].models[].pricing.intervals[].max_tokens",
    "groups[].models[].pricing.intervals[].min_tokens",
    "groups[].models[].pricing.intervals[].tier_label",
    "groups[].rate_multiplier",
  ])
  expect(invalid.every((row) => row.code === "invalid-value")).toBe(true)
  expect(
    rows
      .filter((row) => row.code === "unsupported")
      .map((row) => row.path)
      .sort(),
  ).toEqual([
    "groups[].models[].long_context_basis",
    "groups[].models[].pricing.billing_mode",
    "groups[].peak_rate_enabled",
  ])
})

it("validates station schedules without publishing arbitrary schedule metadata", () => {
  const rows = auditPricingFields(AUDIT_SOURCES.Plaza, {
    groups: [
      {
        models: [
          { time_pricing: [] },
          {
            time_pricing: {
              periods: {},
              timezone: 0,
              weekdays_only: "private",
              private: false,
            },
          },
          { time_pricing: { timezone: "UTC", weekdays_only: false } },
        ],
      },
    ],
  })
  const path = "groups[].models[].time_pricing"
  for (const field of ["timezone", "weekdays_only"]) {
    expect(rows).toContainEqual(
      expect.objectContaining({ path: path + "." + field, code: "mapped" }),
    )
  }
  expect(
    rows
      .filter(needsPricingReview)
      .map((row) => row.path)
      .sort(),
  ).toEqual([
    path,
    path + ".<unknown>",
    path + ".periods",
    path + ".timezone",
    path + ".weekdays_only",
  ])
  expect(pricingAuditJsonl(rows)).not.toContain("private")
})

it("distinguishes malformed BananaRouter prices from unsupported shapes and optional badges", () => {
  const models = auditPricingFields(AUDIT_SOURCES.Models, [
    { officialTokenPrices: [] },
    { officialTokenPrices: { inputTokens: -1 } },
  ])
  expect(
    models
      .filter(needsPricingReview)
      .map((row) => row.path)
      .sort(),
  ).toEqual(["[].officialTokenPrices", "[].officialTokenPrices.inputTokens"])
  const groups = auditPricingFields(AUDIT_SOURCES.Groups, {
    groups: [
      { pricingShape: 7 },
      { pricingShape: "future", priceBadgeText: null },
    ],
  })
  expect(groups).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        path: "groups[].pricingShape",
        code: "invalid-value",
      }),
      expect.objectContaining({
        path: "groups[].pricingShape",
        code: "unsupported",
      }),
      expect.objectContaining({
        path: "groups[].priceBadgeText",
        reason: "unset",
      }),
    ]),
  )
})

it("marks incomplete or unreadable native rows as failed without retaining exception text", () => {
  const unreadable = {
    get groups(): never {
      throw new Error("private")
    },
  }
  for (const body of [{ groups: [null] }, unreadable]) {
    const rows = auditPricingFields(AUDIT_SOURCES.Groups, body)
    expect(rows).toMatchObject([{ code: "failed", kind: "response" }])
    expect(pricingAuditJsonl(rows)).not.toContain("private")
  }
})

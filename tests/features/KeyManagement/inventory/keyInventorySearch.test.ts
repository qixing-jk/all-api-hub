import { describe, expect, it } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { matchesKeyInventorySearch } from "~/features/KeyManagement/inventory/keyInventorySearch"

describe("matchesKeyInventorySearch", () => {
  it("finds a copied key when its provider stores the raw value without sk-", () => {
    const row = { label: "Fixture", secret: "DemoRawFixture1234" }
    const query = " sk-DemoRawFixture1234 "
    expect(
      matchesKeyInventorySearch(query, {
        ...row,
        siteType: SITE_TYPES.NEW_API,
      }),
    ).toBe(true)
    expect(
      matchesKeyInventorySearch(query, {
        ...row,
        siteType: SITE_TYPES.SUB2API,
      }),
    ).toBe(false)
    expect(matchesKeyInventorySearch("rawfixture", row)).toBe(true)
  })

  it("uses all provider-confirmed edges when plaintext is unavailable", () => {
    const row = {
      label: "Fixture",
      siteType: SITE_TYPES.NEW_API,
      maskedLabel: "Demo••••••5678",
      keyMask: { prefix: "DemoAB", suffix: "5678" },
    }
    expect(matchesKeyInventorySearch("sk-DemoABFixture5678", row)).toBe(true)
    expect(matchesKeyInventorySearch("SK-demoabfixture5678", row)).toBe(true)
    expect(matchesKeyInventorySearch("DemoABFixture5678", row)).toBe(true)
    expect(matchesKeyInventorySearch("sk-DemoCDFixture5678", row)).toBe(false)
    expect(matchesKeyInventorySearch("sk-DemoABFixture9999", row)).toBe(false)
    expect(matchesKeyInventorySearch("sk-DemoAB5678", row)).toBe(false)
    expect(
      matchesKeyInventorySearch("sk-DemoABFixture5678", {
        ...row,
        siteType: SITE_TYPES.SUB2API,
      }),
    ).toBe(false)
  })

  it.each(["s", "sk"])(
    "matches a mask exposing only %s of an existing sk- prefix",
    (prefix) => {
      const row = {
        label: "Fixture",
        siteType: SITE_TYPES.NEW_API,
        keyMask: { prefix, suffix: "34" },
      }
      expect(matchesKeyInventorySearch(" sk-abc34 ", row)).toBe(true)
      expect(matchesKeyInventorySearch("skabc34", row)).toBe(true)
      expect(matchesKeyInventorySearch("sk-skabc34", row)).toBe(true)
      expect(matchesKeyInventorySearch("sk-abc99", row)).toBe(false)
      expect(matchesKeyInventorySearch("sk-***34", row)).toBe(false)
      expect(matchesKeyInventorySearch("abc34", row)).toBe(false)
      expect(matchesKeyInventorySearch(`${prefix}34`, row)).toBe(false)
      expect(
        matchesKeyInventorySearch("sk-abc34", { ...row, secret: "sk-xyz34" }),
      ).toBe(false)
    },
  )

  it("distinguishes a raw sk fragment from an optional sk- prefix", () => {
    const row = {
      label: "Fixture",
      siteType: SITE_TYPES.NEW_API,
      keyMask: { prefix: "skab", suffix: "34" },
    }
    expect(matchesKeyInventorySearch("skabc34", row)).toBe(true)
    expect(matchesKeyInventorySearch("sk-skabc34", row)).toBe(true)
    expect(matchesKeyInventorySearch("sk-abc34", row)).toBe(false)
    expect(
      matchesKeyInventorySearch("sk-skabc34", {
        ...row,
        siteType: SITE_TYPES.SUB2API,
      }),
    ).toBe(false)
  })

  it("retains all candidates sharing a provider-confirmed suffix", () => {
    const rows = [
      { label: "First", keyMask: { prefix: "", suffix: "5678" } },
      { label: "Second", keyMask: { prefix: "", suffix: "5678" } },
      { label: "Other", keyMask: { prefix: "", suffix: "9999" } },
    ]
    const matches = rows.filter((row) =>
      matchesKeyInventorySearch("DemoFixture5678", row),
    )
    expect(matches.map((row) => row.label)).toEqual(["First", "Second"])
  })

  it("does not infer a full key from a display label or override known plaintext", () => {
    const row = { label: "Fixture", maskedLabel: "Demo••••••5678" }
    const query = "DemoFixture5678"
    expect(matchesKeyInventorySearch(query, row)).toBe(false)
    expect(
      matchesKeyInventorySearch(query, {
        ...row,
        keyMask: { prefix: "Demo", suffix: "5678" },
        secret: "DemoOther5678",
      }),
    ).toBe(false)
    expect(
      matchesKeyInventorySearch(query, {
        ...row,
        keyMask: { prefix: "", suffix: "" },
      }),
    ).toBe(false)
  })

  it.each(["••••", "****", "...", "…"])(
    "does not treat a mask-only query as a useful key fragment: %s",
    (query) => {
      expect(
        matchesKeyInventorySearch(query, {
          label: "Fixture key",
          maskedLabel: "sk-i••••••2c41",
        }),
      ).toBe(false)
    },
  )

  it.each(["sk-i", "2c41", "sk-i••••••2c41"])(
    "matches a visible fragment of the masked key: %s",
    (query) => {
      expect(
        matchesKeyInventorySearch(query, {
          label: "Fixture key",
          maskedLabel: "sk-i••••••2c41",
        }),
      ).toBe(true)
    },
  )
})

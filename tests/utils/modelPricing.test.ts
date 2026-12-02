import { describe, expect, it } from "vitest"

import { CURRENCIES } from "~/constants/money"
import {
  MODEL_PRICE_PRECISION_KINDS,
  MODEL_PRICE_SOURCE_KINDS,
  MODEL_UNAVAILABLE_PRICE_REASONS,
  type ModelPricing,
} from "~/services/modelList/pricingModel"
import {
  PRICE_RATE_UNITS,
  PRICING_GROUP_MULTIPLIERS,
  PRICING_SOURCE_KINDS,
  TOKENS_PER_MILLION,
} from "~/services/modelPricing/pricingConstants"
import {
  calculateModelPrice,
  formatPrice,
  formatPriceCompact,
  getBillingModeText,
  getEndpointTypesText,
  isTokenBillingType,
  projectTokenPrices,
  resolvePriceAmount,
} from "~/services/models/utils/modelPricing"

describe("modelPricing utils", () => {
  it("does not flatten different published currencies into one currency label", () => {
    expect(
      projectTokenPrices({
        input: { amount: 7, currency: "CNY" },
        output: { amount: 1, currency: "USD" },
      }),
    ).toBeUndefined()
  })
  it("projects partial native-currency token facts without inventing missing prices", () => {
    expect(projectTokenPrices({})).toBeUndefined()
    for (const key of ["input", "output", "cacheRead", "cacheWrite"] as const) {
      expect(
        projectTokenPrices({ [key]: { amount: 7, currency: "CNY" } }),
      ).toEqual({ currency: "CNY", prices: { [key]: 7 } })
    }
  })
  describe("isTokenBillingType", () => {
    it("should return true for quota_type 0 (token billing)", () => {
      expect(isTokenBillingType(0)).toBe(true)
    })

    it("should return false for quota_type 1 (per call billing)", () => {
      expect(isTokenBillingType(1)).toBe(false)
    })

    it("should return false for other quota types", () => {
      expect(isTokenBillingType(2)).toBe(false)
      expect(isTokenBillingType(-1)).toBe(false)
      expect(isTokenBillingType(99)).toBe(false)
    })
  })

  describe("calculateModelPrice", () => {
    const tokenModel: ModelPricing = {
      model_name: "example-token-model",
      quota_type: 0,
      model_ratio: 15,
      completion_ratio: 2,
      model_price: 0,
      enable_groups: ["default"],
      supported_endpoint_types: ["chat"],
    }

    it("returns token prices in USD with the effective group multiplier", () => {
      expect(calculateModelPrice(tokenModel, 2)).toEqual({
        kind: "token",
        usdPerMillionTokens: { input: 60, output: 120 },
      })
    })

    it("keeps native CNY cache-write prices without relabeling them as USD", () => {
      const rate = (amount: number) => ({
        amount,
        currency: CURRENCIES.CNY,
        unit: PRICE_RATE_UNITS.TOKEN,
        per: TOKENS_PER_MILLION,
      })
      const model: ModelPricing = {
        ...tokenModel,
        pricingPlan: {
          rates: { input: rate(20), output: rate(100), cacheWrite: rate(40) },
          rules: [],
          issues: [],
          source: { kind: PRICING_SOURCE_KINDS.CATALOG },
          groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
        },
      }
      expect(calculateModelPrice(model, 1)).toMatchObject({
        kind: "unavailable",
        perMillionTokens: {
          input: { amount: 20, currency: "CNY" },
          output: { amount: 100, currency: "CNY" },
          cacheWrite: { amount: 40, currency: "CNY" },
        },
      })
      model.pricingPlan!.rates.input!.amount = Infinity
      expect(calculateModelPrice(model, 1)).not.toHaveProperty(
        "perMillionTokens",
      )
    })

    it("displays independent plan rates and applies the group exactly once", () => {
      const model: ModelPricing = {
        ...tokenModel,
        pricingPlan: {
          rates: {
            input: {
              amount: 0,
              currency: CURRENCIES.USD,
              unit: PRICE_RATE_UNITS.TOKEN,
              per: 1,
            },
            output: {
              amount: 25,
              currency: CURRENCIES.USD,
              unit: PRICE_RATE_UNITS.TOKEN,
              per: TOKENS_PER_MILLION,
            },
          },
          rules: [],
          issues: [],
          source: { kind: PRICING_SOURCE_KINDS.ACCOUNT },
          groupMultiplier: PRICING_GROUP_MULTIPLIERS.PENDING,
        },
      }
      expect(calculateModelPrice(model, 0.5)).toEqual({
        kind: "token",
        usdPerMillionTokens: { input: 0, output: 12.5 },
      })
      model.pricingPlan!.groupMultiplier = PRICING_GROUP_MULTIPLIERS.INCLUDED
      model.quota_type = 1
      model.pricingPlan!.rates = {
        request: {
          amount: 0.02,
          currency: CURRENCIES.USD,
          unit: PRICE_RATE_UNITS.REQUEST,
          per: 1,
        },
      }
      expect(calculateModelPrice(model, 0.5)).toEqual({
        kind: "per-call",
        usdPerCall: 0.02,
      })
    })

    it("preserves zero and keeps non-finite group multipliers unavailable", () => {
      expect(calculateModelPrice(tokenModel, 0)).toMatchObject({
        usdPerMillionTokens: { input: 0, output: 0 },
      })
      expect(calculateModelPrice(tokenModel, Number.NaN)).toMatchObject({
        kind: "unavailable",
      })
    })

    it("keeps negative group multipliers unavailable", () => {
      expect(calculateModelPrice(tokenModel, -1)).toMatchObject({
        kind: "unavailable",
      })
    })

    it("lets direct token dimensions override ratio-derived dimensions", () => {
      expect(
        calculateModelPrice(
          {
            ...tokenModel,
            model_ratio: 3,
            completion_ratio: 4,
            token_price_usd_per_million: { input: 1.5 },
          },
          2,
        ),
      ).toEqual({
        kind: "token",
        usdPerMillionTokens: { input: 1.5, output: 48 },
      })
    })

    it("resolves cache ratios from the effective input price", () => {
      expect(
        calculateModelPrice(
          {
            ...tokenModel,
            model_ratio: 3,
            token_price_ratios_to_input: {
              cache_read: 0.25,
              cache_write: 1.25,
            },
          },
          2,
        ),
      ).toEqual({
        kind: "token",
        usdPerMillionTokens: {
          input: 12,
          output: 24,
          cacheRead: 3,
          cacheWrite: 15,
        },
      })
    })

    it("prefers explicit cache prices and preserves a free cache meter", () => {
      expect(
        calculateModelPrice(
          {
            ...tokenModel,
            token_price_usd_per_million: {
              cache_read: 0,
              cache_write: 4,
            },
            token_price_ratios_to_input: {
              cache_read: 0.5,
              cache_write: 2,
            },
          },
          1,
        ),
      ).toMatchObject({
        usdPerMillionTokens: { cacheRead: 0, cacheWrite: 4 },
      })
    })

    it("omits invalid optional cache prices without invalidating primary prices", () => {
      expect(
        calculateModelPrice(
          {
            ...tokenModel,
            token_price_usd_per_million: {
              cache_read: Number.NaN,
              cache_write: -1,
            },
            token_price_ratios_to_input: {
              cache_read: Number.POSITIVE_INFINITY,
              cache_write: -2,
            },
          },
          1,
        ),
      ).toEqual({
        kind: "token",
        usdPerMillionTokens: { input: 30, output: 60 },
      })
    })

    it("returns an explicit unavailable state without numeric placeholders", () => {
      expect(
        calculateModelPrice(
          {
            ...tokenModel,
            price_metadata: {
              source: MODEL_PRICE_SOURCE_KINDS.NONE,
              precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
              unavailable_reason:
                MODEL_UNAVAILABLE_PRICE_REASONS.MODEL_LIST_ONLY,
            },
          },
          1,
        ),
      ).toEqual({
        kind: "unavailable",
        billingMode: "token",
        reason: MODEL_UNAVAILABLE_PRICE_REASONS.MODEL_LIST_ONLY,
      })
    })

    it("returns numeric and split per-call prices without token placeholders", () => {
      const basePerCallModel: ModelPricing = {
        ...tokenModel,
        quota_type: 1,
        model_price: 0.02,
      }

      expect(calculateModelPrice(basePerCallModel, 2)).toEqual({
        kind: "per-call",
        usdPerCall: 0.04,
      })
      expect(
        calculateModelPrice(
          { ...basePerCallModel, model_price: { input: 10, output: 20 } },
          2,
        ),
      ).toEqual({
        kind: "per-call",
        usdPerCall: { input: 0.04, output: 0.08 },
      })
    })

    it.each([
      [0, { kind: "unavailable", billingMode: "per-call" }],
      [0.02, { kind: "per-call", usdPerCall: 0.04 }],
    ] as const)(
      "keeps published unit prices separate from per-call money prices (%s)",
      (modelPrice, expected) => {
        expect(
          calculateModelPrice(
            {
              ...tokenModel,
              quota_type: 1,
              model_price: modelPrice,
              publishedUnitPrices: [
                {
                  asset: {
                    kind: "quota",
                    id: "points",
                    label: "Points",
                    displayScale: 1,
                    displayLabel: "points",
                  },
                  meter: "image",
                  unit: PRICE_RATE_UNITS.IMAGE,
                  amount: 12,
                  per: 1,
                },
              ],
              price_metadata: {
                source: MODEL_PRICE_SOURCE_KINDS.PROVIDER_CATALOG,
                precision: MODEL_PRICE_PRECISION_KINDS.EXACT,
              },
            },
            2,
          ),
        ).toEqual(expected)
      },
    )
  })

  describe("resolvePriceAmount", () => {
    it("keeps USD unchanged and converts CNY at the display boundary", () => {
      expect(resolvePriceAmount(2, "USD", 7)).toBe(2)
      expect(resolvePriceAmount(2, "CNY", 7)).toBe(14)
    })
  })

  describe("formatPrice", () => {
    it("should format USD prices with $ symbol", () => {
      expect(formatPrice(1.2345, "USD", 4)).toBe("$1.2345")
    })

    it("should format CNY prices with ¥ symbol", () => {
      expect(formatPrice(10.5678, "CNY", 4)).toBe("¥10.5678")
    })

    it("should use default precision of 4", () => {
      expect(formatPrice(1.23456789, "USD")).toBe("$1.2346")
    })

    it("should handle zero price", () => {
      expect(formatPrice(0, "USD")).toBe("$0")
      expect(formatPrice(0, "CNY")).toBe("¥0")
    })

    it("should use exponential notation for very small prices", () => {
      expect(formatPrice(0.00001, "USD")).toBe("$1.00e-5")
      expect(formatPrice(0.000001, "CNY")).toBe("¥1.00e-6")
    })

    it("should format normally for prices >= 0.0001", () => {
      expect(formatPrice(0.0001, "USD", 4)).toBe("$0.0001")
      expect(formatPrice(0.001, "USD", 4)).toBe("$0.0010")
    })

    it("should respect custom precision", () => {
      expect(formatPrice(10.123456, "USD", 2)).toBe("$10.12")
      expect(formatPrice(10.123456, "USD", 6)).toBe("$10.123456")
    })

    it("should handle large prices", () => {
      expect(formatPrice(1000.5, "USD", 2)).toBe("$1000.50")
      expect(formatPrice(999999.99, "CNY", 2)).toBe("¥999999.99")
    })
  })

  describe("formatPriceCompact", () => {
    it("should format zero price", () => {
      expect(formatPriceCompact(0, "USD")).toBe("$0")
      expect(formatPriceCompact(0, "CNY")).toBe("¥0")
    })

    it("should use 6 decimals for prices < 0.01", () => {
      expect(formatPriceCompact(0.001234, "USD")).toBe("$0.001234")
      expect(formatPriceCompact(0.009999, "CNY")).toBe("¥0.009999")
    })

    it("should use 4 decimals for prices >= 0.01 and < 1", () => {
      expect(formatPriceCompact(0.1234, "USD")).toBe("$0.1234")
      expect(formatPriceCompact(0.5678, "CNY")).toBe("¥0.5678")
    })

    it("should use 2 decimals for prices >= 1", () => {
      expect(formatPriceCompact(1.23456, "USD")).toBe("$1.23")
      expect(formatPriceCompact(100.99, "CNY")).toBe("¥100.99")
    })

    it("should handle boundary values", () => {
      expect(formatPriceCompact(0.01, "USD")).toBe("$0.0100")
      expect(formatPriceCompact(1.0, "USD")).toBe("$1.00")
      // 0.99999 < 1, so uses toFixed(4), which rounds to 1.0000
      expect(formatPriceCompact(0.99999, "CNY")).toBe("¥1.0000")
    })

    it("should use USD by default", () => {
      expect(formatPriceCompact(5.5)).toBe("$5.50")
    })
  })

  describe("getBillingModeText", () => {
    it("should return token-based text for quota_type 0", () => {
      expect(getBillingModeText(0)).toBe("ui:billing.tokenBased")
    })

    it("should return per-call text for quota_type 1", () => {
      expect(getBillingModeText(1)).toBe("ui:billing.perCall")
    })

    it("should return per-call text for other quota types", () => {
      expect(getBillingModeText(2)).toBe("ui:billing.perCall")
      expect(getBillingModeText(99)).toBe("ui:billing.perCall")
    })
  })

  describe("getEndpointTypesText", () => {
    it("should join multiple endpoint types with comma", () => {
      expect(getEndpointTypesText(["chat", "completion", "embedding"])).toBe(
        "chat, completion, embedding",
      )
    })

    it("should handle single endpoint type", () => {
      expect(getEndpointTypesText(["chat"])).toBe("chat")
    })

    it("should handle empty array", () => {
      expect(getEndpointTypesText([])).toBe("")
    })

    it("should return not provided text for undefined", () => {
      expect(getEndpointTypesText(undefined)).toBe("ui:billing.notProvided")
    })

    it("should return not provided text for non-array", () => {
      expect(getEndpointTypesText("chat" as any)).toBe("ui:billing.notProvided")
      expect(getEndpointTypesText(123 as any)).toBe("ui:billing.notProvided")
    })

    it("should preserve endpoint type order", () => {
      expect(getEndpointTypesText(["image", "audio", "video"])).toBe(
        "image, audio, video",
      )
    })
  })
})

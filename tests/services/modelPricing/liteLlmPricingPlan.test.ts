import { expect, it } from "vitest"

import { buildLiteLlmPricingPlan } from "~/services/modelPricing/liteLlmPricingPlan"
import {
  PRICING_ISSUE_CODES,
  PRICING_METERS,
  PRICING_PURPOSES,
  PRICING_SERVICE_TIERS,
} from "~/services/modelPricing/pricingConstants"
import type { PricingScenario } from "~/services/modelPricing/pricingPlan"
import { quoteModelPrice } from "~/services/modelPricing/quoteModelPrice"

const base = { input_cost_per_token: 0.000002, output_cost_per_token: 0.000006 }
const source = "https://example.com/pricing"

it.each([
  { input_cost_per_token: "bad", tiered_pricing: [] },
  { input_cost_per_token: true, tiered_pricing: [] },
  { tiered_pricing: {} },
  { tiered_pricing: [{ range: [10, 1], input_cost_per_token: 1 }] },
  { input_cost_per_token_batches: "bad" },
  { input_cost_per_token_flex: -1 },
  { input_cost_per_token_above_9007199254740992_tokens: 1 },
  { off_peak_pricing: false },
  { off_peak_pricing: { hours_utc: "25:00-26:00" } },
  { off_peak_pricing: { hours_utc: "bad" } },
  {
    off_peak_pricing: {
      windows: [{ hours_utc: "10:00-12:00", weekdays: "mon" }],
    },
  },
  {
    off_peak_pricing: {
      windows: [{ hours_utc: "10:00-12:00", weekdays: [true] }],
    },
  },
  {
    off_peak_pricing: {
      windows: [{ hours_utc: "10:00-12:00", weekdays: [8] }],
    },
  },
])("does not rank malformed published pricing: %j", (entry) => {
  const plan = buildLiteLlmPricingPlan({ ...base, ...entry }, source)!
  expect(
    quoteModelPrice(
      plan,
      {
        purpose: "token-index",
        inputTokens: 100,
        usage: { input: 1 },
        at: "2026-09-07T11:00:00Z",
      },
      { groupMultiplier: 1 },
    ).amount,
  ).toBeNull()
})

it("keeps interval-table precedence over service-tier overrides", () => {
  const plan = buildLiteLlmPricingPlan(
    {
      ...base,
      input_cost_per_token_flex: 0.00001,
      tiered_pricing: [
        {
          range: [0, 1000],
          input_cost_per_token: "0.000004",
          cache_creation_input_token_cost_above_1hr: 0.000008,
        },
      ],
    },
    source,
  )!
  expect(
    quoteModelPrice(
      plan,
      {
        purpose: "token-index",
        serviceTier: "flex",
        inputTokens: 100,
        usage: { input: 1, output: 1, cacheWrite1h: 1 },
      },
      { groupMultiplier: 1 },
    ).amount,
  ).toBe(6)
})

it.each(["xai", "other"])(
  "sorts multiple %s context thresholds and applies their boundary convention",
  (litellm_provider) => {
    const plan = buildLiteLlmPricingPlan(
      {
        ...base,
        litellm_provider,
        input_cost_per_token_above_200_tokens: 0.000006,
        input_cost_per_token_above_100_tokens: 0.000004,
      },
      source,
    )!
    const offset = litellm_provider === "xai" ? 0 : 1
    const quote = (inputTokens: number) =>
      quoteModelPrice(
        plan,
        { purpose: "token-index", inputTokens, usage: { input: 1 } },
        { groupMultiplier: 1 },
      ).amount
    expect(quote(100 + offset - 1)).toBe(2)
    expect(quote(100 + offset)).toBe(4)
    expect(quote(200 + offset - 1)).toBe(4)
    expect(quote(200 + offset)).toBe(6)
  },
)

it.each([
  {
    scenario: "explicit batch input",
    prices: {
      ...base,
      cache_creation_input_token_cost_above_12hr: 0.000012,
      input_cost_per_token_batches: 0.000001,
    },
    expected: 1,
  },
  {
    scenario: "only batch output",
    prices: {
      ...base,
      cache_creation_input_token_cost_above_12hr: 0.000012,
      output_cost_per_token_batches: 0.000003,
    },
    expected: 6,
  },
  {
    scenario: "only 12h batch pricing alongside standard input and output",
    prices: {
      ...base,
      cache_creation_input_token_cost_above_12hr_batches: 0.000004,
    },
    expected: 4,
  },
  {
    scenario: "a standalone 12h rate",
    prices: { cache_creation_input_token_cost_above_12hr_batches: 0.000005 },
    expected: 5,
  },
  {
    scenario: "an explicit free override",
    prices: {
      ...base,
      cache_creation_input_token_cost_above_12hr: 0.000012,
      cache_creation_input_token_cost_above_12hr_batches: 0,
      input_cost_per_token_batches: 0.000001,
    },
    expected: 0,
  },
  {
    scenario: "no 12h price",
    prices: { ...base, input_cost_per_token_batches: 0.000001 },
    expected: null,
  },
])("quotes 12h batch writes with $scenario", ({ prices, expected }) => {
  const plan = buildLiteLlmPricingPlan(prices, source)!
  const quote = quoteModelPrice(
    plan,
    {
      purpose: PRICING_PURPOSES.TOKEN_INDEX,
      serviceTier: PRICING_SERVICE_TIERS.BATCH,
      usage: { cacheWrite12h: 1 },
    },
    { groupMultiplier: 1 },
  )
  expect(quote.amount).toBe(expected)
})

it("preserves free generic and 1h writes when only the 12h batch price is explicit", () => {
  const plan = buildLiteLlmPricingPlan(
    {
      ...base,
      cache_creation_input_token_cost: 0,
      cache_creation_input_token_cost_above_12hr_batches: 0.000005,
    },
    source,
  )!
  const quote = quoteModelPrice(
    plan,
    {
      purpose: PRICING_PURPOSES.TOKEN_INDEX,
      serviceTier: PRICING_SERVICE_TIERS.BATCH,
      usage: { cacheWrite: 1, cacheWrite1h: 1 },
    },
    { groupMultiplier: 1 },
  )
  expect(quote).toMatchObject({ status: "complete", amount: 0 })
})

it("keeps standard input available when an invalid 12h price is the only batch field", () => {
  const plan = buildLiteLlmPricingPlan(
    { ...base, cache_creation_input_token_cost_above_12hr_batches: -1 },
    source,
  )!
  expect(
    quoteModelPrice(
      plan,
      { purpose: PRICING_PURPOSES.TOKEN_INDEX, usage: { input: 1 } },
      { groupMultiplier: 1 },
    ).amount,
  ).toBe(2)
  expect(plan.serviceTiers ?? []).not.toContain(PRICING_SERVICE_TIERS.BATCH)
})

it.each([-1, "invalid", " ", Infinity])(
  "isolates an invalid 12h batch price %s from valid quotes",
  (price) => {
    const plan = buildLiteLlmPricingPlan(
      {
        ...base,
        input_cost_per_token_batches: 0.000001,
        cache_creation_input_token_cost_above_12hr: 0.000012,
        cache_creation_input_token_cost_above_12hr_batches: price,
      },
      source,
    )!
    const quote = (
      usage: PricingScenario["usage"],
      serviceTier?: PricingScenario["serviceTier"],
    ) =>
      quoteModelPrice(
        plan,
        { purpose: PRICING_PURPOSES.TOKEN_INDEX, serviceTier, usage },
        { groupMultiplier: 1 },
      )
    expect(quote({ input: 1 }).amount).toBe(2)
    expect(quote({ cacheWrite12h: 1 }).amount).toBe(12)
    expect(quote({ input: 1 }, PRICING_SERVICE_TIERS.BATCH).amount).toBe(1)
    expect(
      quote({ cacheWrite12h: 1 }, PRICING_SERVICE_TIERS.BATCH).amount,
    ).toBeNull()
    expect(plan.issues).toContainEqual(
      expect.objectContaining({
        code: PRICING_ISSUE_CODES.UNSUPPORTED_RULE,
        meters: [PRICING_METERS.CACHE_WRITE12H],
      }),
    )
  },
)

it("halves standard prompt and cache prices when only batch output is explicit", () => {
  const plan = buildLiteLlmPricingPlan(
    {
      ...base,
      cache_read_input_token_cost: 0.000001,
      cache_creation_input_token_cost: 0.000004,
      output_cost_per_token_batches: "0.000003",
    },
    source,
  )!
  expect(
    quoteModelPrice(
      plan,
      {
        purpose: "token-index",
        serviceTier: "batch",
        usage: { input: 1, cacheRead: 1, cacheWrite: 1, output: 1 },
      },
      { groupMultiplier: 1 },
    ).amount,
  ).toBe(1.625)
})

it("applies weekday windows with a UTC fallback for an invalid weekday timezone", () => {
  const plan = buildLiteLlmPricingPlan(
    {
      ...base,
      off_peak_pricing: {
        weekday_timezone: "invalid-zone",
        input_cost_per_token: 0.000001,
        windows: [{ hours_utc: ["10:00-12:00"], weekdays: ["mon", 7] }],
      },
    },
    source,
  )!
  const quote = (at: string) =>
    quoteModelPrice(
      plan,
      {
        purpose: "token-index",
        usage: { input: 1 },
        at,
      },
      { groupMultiplier: 1 },
    )
  expect(quote("2026-09-07T11:00:00Z").amount).toBe(1)
  expect(quote("2026-09-08T11:00:00Z").amount).toBe(2)
})

it("keeps unverified off-peak reasoning output unavailable while input remains usable", () => {
  const plan = buildLiteLlmPricingPlan(
    {
      ...base,
      off_peak_pricing: {
        hours_utc: "10:00-12:00",
        input_cost_per_token: 0.000001,
        output_cost_per_reasoning_token: 0.00001,
      },
    },
    source,
  )!
  const quote = (usage: { input?: number; output?: number }) =>
    quoteModelPrice(
      plan,
      {
        purpose: "token-index",
        usage,
        at: "2026-09-07T11:00:00Z",
      },
      { groupMultiplier: 1 },
    )
  expect(quote({ input: 1 }).amount).toBe(1)
  expect(quote({ output: 1 }).amount).toBeNull()
})

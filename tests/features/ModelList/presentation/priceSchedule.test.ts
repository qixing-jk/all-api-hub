import { expect, it } from "vitest"

import { projectPriceSchedule } from "~/features/ModelList/presentation/priceSchedule"
import { normalizeNewApiModelPricingResponse } from "~/services/apiAdapters/newApi/pricing/modelPricingDto"
import { normalizeOpenRouterPricingPlan } from "~/services/apiAdapters/openrouter/models/pricingPlan"
import { resolveCanonicalPricingPlan } from "~/services/modelPricing/canonicalPricingPlan"
import { buildLiteLlmPricingPlan } from "~/services/modelPricing/liteLlmPricingPlan"
import {
  PRICE_RATE_UNITS,
  PRICING_CONDITION_KINDS,
  PRICING_PURPOSES,
} from "~/services/modelPricing/pricingConstants"
import type { PricingPlan } from "~/services/modelPricing/pricingPlan"
import {
  normalizePublishedSchedule,
  readPublishedPricing,
} from "~/services/modelPricing/publishedPricing"
import { quoteModelPrice } from "~/services/modelPricing/quoteModelPrice"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

function expression(billing_expr: string) {
  const catalog = normalizeNewApiModelPricingResponse({
    data: [
      {
        model_name: "timed",
        quota_type: 0,
        model_ratio: 1,
        completion_ratio: 1,
        enable_groups: [],
        supported_endpoint_types: [],
        billing_mode: "tiered_expr",
        billing_expr,
      },
    ],
    success: true,
    group_ratio: {},
    usable_group: {},
  })
  return resolveCanonicalPricingPlan(atIndex(catalog.data, 0), 1)
}

function published(plan: PricingPlan) {
  return normalizePublishedSchedule(readPublishedPricing(plan, 1).schedule)
}

it("keeps the output price all day when only the input price is scheduled", () => {
  const plan = normalizeOpenRouterPricingPlan({
    prompt: "0.000002",
    completion: "0.000004",
    overrides: [
      {
        utc_start: 1630,
        utc_end: 30,
        utc_days: ["monday"],
        prompt: "0.000001",
      },
    ],
  })
  const rules = published(plan)
  for (const time of ["00:15", "11:00", "17:00"]) {
    const at = new Date("2026-09-07T" + time + "Z")
    const view = projectPriceSchedule(rules, at)
    const rates = view?.time?.active.rules[0]?.rates
    expect(rates?.output?.amount).toBe(4)
    expect(rates?.input?.amount).toBe(time === "11:00" ? undefined : 1)
    expect(view?.remaining).toContainEqual(rules[0])
  }
  expect(
    quoteModelPrice(plan, {
      purpose: PRICING_PURPOSES.TOKEN_INDEX,
      usage: { input: 1, output: 1 },
      at: "2026-09-07T17:00Z",
    }).amount,
  ).toBe(2.5)
})

it("leaves overlapping length ranges with partial overrides in the original schedule", () => {
  const plan = normalizeOpenRouterPricingPlan({
    prompt: "0.000002",
    completion: "0.000004",
    overrides: [
      {
        min_prompt_tokens: 1000,
        utc_start: 900,
        utc_end: 1200,
        prompt: "0.000001",
      },
    ],
  })
  const rules = published(plan)
  expect(
    projectPriceSchedule(rules, new Date("2026-09-07T11:00Z")),
  ).toBeUndefined()
})

it("inherits a non-discounted output meter without mutating the ordinary input price", () => {
  const plan = buildLiteLlmPricingPlan(
    {
      input_cost_per_token: 0.000002,
      output_cost_per_token: 0.000006,
      off_peak_pricing: {
        input_cost_per_token: 0.000001,
        windows: [{ hours_utc: ["10:00-12:00"], weekdays: ["mon"] }],
      },
    },
    "https://example.com/pricing",
  )!
  const rules = published(plan)
  const at = (hour: number) =>
    projectPriceSchedule(rules, new Date(Date.UTC(2026, 8, 7, hour)))?.time
      ?.active.rules
  expect(at(11)).toMatchObject([
    { rates: { input: { amount: 1 }, output: { amount: 6 } } },
  ])
  expect(at(12)).toMatchObject([
    { rates: { input: { amount: 2 }, output: { amount: 6 } } },
  ])
})

it("applies overlapping discounts in quote order and keeps the published predicates accessible", () => {
  const plan = expression(
    '(tier("base", p * 1 + c * 2)) * (weekday("UTC") >= 6 ? 0.8 : 1) * (hour("UTC") < 9 ? 0.5 : 1)',
  )
  const rules = published(plan)
  const at = new Date("2026-12-19T08:10Z")
  const view = projectPriceSchedule(rules, at)
  expect(
    quoteModelPrice(
      plan,
      {
        purpose: PRICING_PURPOSES.TOKEN_INDEX,
        usage: { input: 1 },
        at: at.toISOString(),
      },
      { groupMultiplier: 1 },
    ).amount,
  ).toBeCloseTo(0.4)
  expect(view?.time?.active.rules.map((r) => r.rates.input?.amount)).toEqual([
    0.4,
  ])
  expect(view?.activeIds).toHaveLength(1)
  expect(view?.remaining).toEqual(expect.arrayContaining(rules))
})

it("keeps a flat zero request fee in details when the token tiers are separate rules", () => {
  const plan = expression(
    'hour("UTC") < 9 ? tier("night",p * 1) : tier("day",p * 2)',
  )
  const request = {
    amount: 0,
    per: 1,
    unit: PRICE_RATE_UNITS.REQUEST,
    currency: "USD",
  } as const
  plan.rates.request = request
  const view = projectPriceSchedule(
    published(plan),
    new Date("2026-12-19T08:10Z"),
  )
  expect(view?.time?.active.rules[0]?.rates.input?.amount).toBe(1)
  expect(view?.remaining).toContainEqual(
    expect.objectContaining({ rates: { request } }),
  )
})

it("only offers the fixed length tiers when a rule must match", () => {
  const plan = expression(
    'len <= 32000 ? tier("short", fixed(0.01)) : tier("long", fixed(0.03))',
  )
  const pricing = readPublishedPricing(plan, 1)
  const schedule = normalizePublishedSchedule(pricing.schedule)
  const quote = (inputTokens?: number) =>
    quoteModelPrice(
      plan,
      { purpose: PRICING_PURPOSES.REQUEST, usage: { request: 1 }, inputTokens },
      { groupMultiplier: 1 },
    )
  expect(quote()).toMatchObject({
    status: "unavailable",
    issues: expect.arrayContaining([
      expect.objectContaining({ code: "condition-missing" }),
    ]),
  })
  for (const input of [0, 100, 32000, 32001]) {
    expect(quote(input)).toMatchObject({
      status: "complete",
      amount: input <= 32000 ? 0.01 : 0.03,
    })
  }
  const view = projectPriceSchedule(
    schedule,
    new Date(),
    pricing.requiresRuleMatch,
  )
  expect(view?.summary.map((r) => r.rates.request?.amount)).toEqual([
    0.01, 0.03,
  ])
  expect(view?.remaining).toEqual([schedule[0]])
  expect(view?.time).toBeUndefined()
  // An ordinary free base is valid when the plan does not require a match.
  expect(projectPriceSchedule(schedule, new Date())?.summary).toEqual(schedule)
})

it.each([
  ["07:59", 2],
  ["08:00", 1],
  ["11:59", 1],
  ["12:00", 2],
] as const)(
  "keeps both token tiers and the separate zero fee at %s in Shanghai",
  (time, input) => {
    const plan = expression(
      '(len <= 200000 ? tier("short", p * 2 + c * 4) : tier("long", p * 4 + c * 8)) * (hour("Asia/Shanghai") >= 8 && hour("Asia/Shanghai") < 12 ? 0.5 : 1)',
    )
    const at = new Date("2026-12-19T" + time + "+08:00")
    const pricing = readPublishedPricing(plan, 1)
    const view = projectPriceSchedule(
      normalizePublishedSchedule(pricing.schedule),
      at,
      pricing.requiresRuleMatch,
    )
    const amounts = [input, input * 2]
    for (const [i, inputTokens] of [1000, 210000].entries()) {
      expect(
        quoteModelPrice(
          plan,
          {
            purpose: PRICING_PURPOSES.TOKEN_INDEX,
            usage: { input: 1 },
            inputTokens,
            at: at.toISOString(),
          },
          { groupMultiplier: 1 },
        ),
      ).toMatchObject({ status: "complete", amount: amounts[i] })
    }
    expect(view?.summary.map((r) => r.rates.input?.amount)).toEqual(amounts)
    expect(view?.time?.slots.map((s) => s.start)).toEqual([0, 480, 720])
    expect(
      view?.remaining.filter((r) => r.rates.request?.amount === 0),
    ).toHaveLength(2)
  },
)

it("keeps both daily rates together when two peak windows share one ordinary rate", () => {
  const rules = published(
    normalizeOpenRouterPricingPlan({ prompt: "0.000010" }),
  )
  for (const [startMinute, endMinute] of [
    [540, 720],
    [840, 1080],
  ] as const) {
    rules.push({
      id: String(startMinute),
      conditions: [
        { kind: PRICING_CONDITION_KINDS.UTC_WINDOW, startMinute, endMinute },
      ],
      rates: { input: { ...rules[0]!.rates.input!, amount: 20 } },
    })
  }
  const view = projectPriceSchedule(rules, new Date("2026-12-17T00:00Z"))
  expect(view?.time?.slots).toHaveLength(5)
  expect(view?.summary.map((r) => r.rates.input?.amount)).toEqual([10, 20, 20])
})

it.each([
  ["00:29", 0.5],
  ["00:30", 1],
  ["01:00", 0.5],
  ["08:10", 0.5],
  ["23:59", 1],
] as const)("restarts the minute discount every hour at %s", (time, amount) => {
  const plan = expression(
    '(tier("base", p * 1 + c * 2)) * (minute("UTC") < 30 ? 0.5 : 1)',
  )
  const at = new Date("2026-12-19T" + time + "Z")
  expect(
    quoteModelPrice(
      plan,
      {
        purpose: PRICING_PURPOSES.TOKEN_INDEX,
        usage: { input: 1 },
        at: at.toISOString(),
      },
      { groupMultiplier: 1 },
    ),
  ).toMatchObject({ status: "complete", amount })
  const view = projectPriceSchedule(published(plan), at)
  expect(view?.time?.active.rules.map((r) => r.rates.input?.amount)).toEqual([
    amount,
  ])
  expect(view?.time?.slots).toHaveLength(48)
  expect(view?.summary).toHaveLength(1)
})

it.each([
  ["08:59", 0],
  ["09:00", 0.2],
] as const)(
  "shows the published per-call rate at %s including free windows",
  (time, amount) => {
    const plan = expression(
      'hour("UTC") < 9 ? tier("free",fixed(0)) : tier("normal",fixed(0.2))',
    )
    const at = new Date("2026-12-19T" + time + "Z")
    expect(
      quoteModelPrice(
        plan,
        {
          purpose: PRICING_PURPOSES.REQUEST,
          usage: { request: 1 },
          at: at.toISOString(),
        },
        { groupMultiplier: 1 },
      ),
    ).toMatchObject({ status: "complete", amount })
    const view = projectPriceSchedule(published(plan), at)
    expect(
      view?.time?.active.rules.map((r) => r.rates.request?.amount),
    ).toEqual([amount])
    expect(view?.time?.next).toBeUndefined()
    expect(view?.summary).toHaveLength(2)
  },
)

it("respects inclusive ends and single-hour calendar prices", () => {
  const rules = published(
    expression(
      'hour("UTC") <= 7 ? tier("early",p * 1) : hour("UTC") == 8 ? tier("peak",p * 3) : tier("normal",p * 2)',
    ),
  )
  const view = projectPriceSchedule(rules, new Date("2026-12-19T08:59Z"))
  expect(view?.time?.active).toMatchObject({
    start: 480,
    end: 540,
    rules: [{ rates: { input: { amount: 3 } } }],
  })
})

it("leaves large sets of tiers in the original schedule", () => {
  const rules = published(
    expression(
      'len <= 10 ? tier("a",p * 1) : len <= 20 ? tier("b",p * 2) : len <= 30 ? tier("c",p * 3) : tier("d",p * 4)',
    ),
  )
  expect(rules.length).toBeGreaterThan(3)
  expect(projectPriceSchedule(rules, new Date())).toBeUndefined()
})

it.each(["==", "<="] as const)(
  "applies the calendar end boundary for %s",
  (operator) => {
    const [base] = published(
      normalizeOpenRouterPricingPlan({ prompt: "0.000002" }),
    )
    const rule = {
      ...base!,
      id: "peak",
      conditions: [
        {
          kind: PRICING_CONDITION_KINDS.CALENDAR,
          timeZone: "UTC",
          part: "hour",
          operator,
          value: 8,
        } as const,
      ],
    }
    expect(
      projectPriceSchedule([rule], new Date("2026-12-19T08:10Z"))?.time?.active,
    ).toMatchObject({ start: operator === "==" ? 480 : 0, end: 540 })
  },
)

it("falls back when a skipped boundary affects the week strip or the next available price", () => {
  const [base] = published(
    normalizeOpenRouterPricingPlan({ prompt: "0.000002" }),
  )
  for (const days of [undefined, [0]]) {
    const rule = {
      ...base!,
      conditions: [
        {
          kind: PRICING_CONDITION_KINDS.TIME_WINDOW,
          timeZone: "America/New_York",
          startMinute: 150,
          endMinute: 195,
          days,
        },
      ],
    }
    expect(
      projectPriceSchedule([rule], new Date("2026-03-07T18:10Z")),
    ).toBeUndefined()
  }
})

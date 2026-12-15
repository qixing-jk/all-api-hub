import { expect, it } from "vitest"

import { parseNewApiBillingExpression } from "~/services/apiAdapters/newApi/pricing/billingExpression"
import {
  PRICING_PURPOSES,
  PRICING_RESPONSE_FORMATS,
} from "~/services/modelPricing/pricingConstants"
import { quoteModelPrice } from "~/services/modelPricing/quoteModelPrice"

it.each([
  [PRICING_RESPONSE_FORMATS.OPENAI, 12.000001],
  [PRICING_RESPONSE_FORMATS.ANTHROPIC, 5.000001],
] as const)(
  "quotes mixed %s tiers using only New API cache counters",
  (responseFormat, amount) => {
    const plan = parseNewApiBillingExpression(
      'p <= 1000000 ? tier("short", p * 2 + c * 3 + 1) : tier("long", p * 4 + c * 6 + 1)',
    )
    // OpenAI bills the omitted cc1h at the input rate. Anthropic deducts
    // it from p, so the same request lands on the short tier boundary.
    const quote = quoteModelPrice(
      plan,
      {
        purpose: PRICING_PURPOSES.REQUEST,
        responseFormat,
        inputTokens: 1_500_000,
        usage: {
          input: 1_000_000,
          output: 1_000_000,
          request: 1,
          cacheRead: 0,
          cacheWrite: 0,
          cacheWrite1h: 500_000,
          imageInput: 0,
          imageOutput: 0,
          audioInput: 0,
          audioOutput: 0,
        },
      },
      { groupMultiplier: 1 },
    )
    expect(quote).toMatchObject({ status: "complete", issues: [] })
    expect(quote.amount).toBeCloseTo(amount, 9)
  },
)

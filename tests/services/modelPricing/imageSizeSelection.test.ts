import { describe, expect, it } from "vitest"

import { pricingScenarioOptions } from "~/features/ModelList/pricing/pricingScenarioOptions"
import {
  PRICING_IMAGE_SIZES,
  PRICING_SELECTION_AXES,
} from "~/services/modelPricing/pricingConstants"
import { pricingPlanSchema } from "~/services/modelPricing/pricingPlan"

describe("shared image-size selection", () => {
  it("exposes 0.5K as a selectable resolution", () => {
    expect(PRICING_IMAGE_SIZES.K0_5).toBe("0.5k")
  })

  it("accepts a 0.5K selection rule", () => {
    const parsed = pricingPlanSchema.safeParse({
      rates: {},
      rules: [
        {
          id: "0.5k",
          conditions: [
            {
              kind: "selection",
              axis: PRICING_SELECTION_AXES.IMAGE_SIZE,
              value: PRICING_IMAGE_SIZES.K0_5,
            },
          ],
          rates: {
            image: {
              amount: 0.1,
              currency: "CNY",
              unit: "image",
              per: 1,
            },
          },
        },
      ],
      groupMultiplier: "included",
      source: { kind: "account" },
      issues: [],
    })
    expect(parsed.success).toBe(true)
  })

  it("offers the 0.5K option in the pricing scenario selector", () => {
    const t = ((key: string) => key) as never
    const options = pricingScenarioOptions(t)
    expect(options.imageSize.map((option) => option.value)).toContain(
      PRICING_IMAGE_SIZES.K0_5,
    )
  })
})

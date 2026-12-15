import {
  PRICING_IMAGE_SIZES,
  PRICING_PURPOSES,
} from "~/services/modelPricing/pricingConstants"
import type { PricingScenario } from "~/services/modelPricing/pricingPlan"

import type { ModelCardSample } from "./modelCardScenarios"

/** Fixed request inputs for the conditional quotes shown alongside published rates. */
export function modelCardUsage(
  id: ModelCardSample,
  model: string,
): { label: string; scenario: PricingScenario } | undefined {
  const at = "2026-12-14T10:00:00.000Z"
  if (
    id === "apiyi" ||
    id === "laozhang" ||
    id === "shell" ||
    id === "donehub"
  ) {
    const inputTokens = id === "shell" ? 1001 : id === "donehub" ? 999 : 1000
    const cacheRead = id === "laozhang" ? 50 : 0
    return {
      label: `${inputTokens} input incl. ${cacheRead} cache reads · 0 output`,
      scenario: {
        purpose: PRICING_PURPOSES.REQUEST,
        at,
        inputTokens,
        outputTokens: 0,
        usage: {
          input: inputTokens - cacheRead,
          output: 0,
          cacheRead,
          cacheWrite: 0,
          cacheWrite1h: 0,
          request: 1,
        },
      },
    }
  }
  if (id === "sub-image" && model === "image-size")
    return {
      label: "2 images · 2K",
      scenario: {
        purpose: PRICING_PURPOSES.REQUEST,
        at,
        imageSize: PRICING_IMAGE_SIZES.K2,
        usage: { image: 2 },
      },
    }
  if (id === "aiml")
    return {
      label: "1,000 input tokens",
      scenario: {
        purpose: PRICING_PURPOSES.REQUEST,
        at,
        usage: { input: 1000 },
      },
    }
  if (id === "vercel")
    return {
      label: "5 seconds · mode, resolution and audio unset",
      scenario: {
        purpose: PRICING_PURPOSES.REQUEST,
        at,
        usage: { videoSeconds: 5 },
      },
    }
  if (id === "aihubmix")
    return {
      label: "10:00 UTC · 80% in / 20% out",
      scenario: {
        purpose: PRICING_PURPOSES.TOKEN_INDEX,
        at,
        usage: { input: 80, output: 20 },
      },
    }
}

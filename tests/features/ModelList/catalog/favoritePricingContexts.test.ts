import { describe, expect, it } from "vitest"

import { mergeFavoritePricingContexts } from "~/features/ModelList/catalog/favoritePricingContexts"
import type { AccountPricingContext } from "~/services/modelCatalog/loader"

describe("favorite pricing contexts", () => {
  it("replaces a fully refreshed source while retaining unrelated sources", () => {
    const context = (id: string, ratio: number) =>
      ({
        account: { id },
        pricing: { data: [{ model_name: "model", model_ratio: ratio }] },
      }) as AccountPricingContext
    const old = context("north", 2)
    const other = context("south", 3)
    const refreshed = context("north", 1)
    expect(mergeFavoritePricingContexts([old, other], [refreshed], [])).toEqual(
      [other, refreshed],
    )
    expect(old.pricing.data[0]?.model_ratio).toBe(2)
  })
})

import { describe, expect, it } from "vitest"

import { matchesKeyInventorySearch } from "~/features/KeyManagement/inventory/keyInventorySearch"

describe("matchesKeyInventorySearch", () => {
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

import { describe, expect, it, vi } from "vitest"

import { accountConfigStore } from "~/services/accounts/accountStorage/accountConfigStore"
import { createDefaultAccountStorageConfig } from "~/services/accounts/editing/accountDefaults"
import { STAR_PROMOTION_INITIAL_ACCOUNT_THRESHOLD } from "~/services/starPromotion/contracts"
import { starPromotionState } from "~/services/starPromotion/state"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

function accounts(count: number) {
  const snapshot = createDefaultAccountStorageConfig()
  snapshot.accounts = Array.from({ length: count }, (_, index) =>
    buildSiteAccount({ id: String(index) }),
  )
  return snapshot
}

describe("star promotion account baseline", () => {
  it("waits for a successful first read before counting growth", async () => {
    vi.spyOn(accountConfigStore, "read")
      .mockRejectedValueOnce(new Error("account storage unavailable"))
      .mockResolvedValue(accounts(7))

    await starPromotionState.getState()

    await expect(starPromotionState.isThresholdPromptDue()).resolves.toBe(false)
    expect((await starPromotionState.getState()).baselineAccountCount).toBe(7)
  })

  it("preserves an existing baseline across a failed live read", async () => {
    const read = vi
      .spyOn(accountConfigStore, "read")
      .mockResolvedValue(accounts(7))
    expect((await starPromotionState.getState()).baselineAccountCount).toBe(7)

    read.mockRejectedValueOnce(new Error("account storage unavailable"))
    await expect(starPromotionState.isThresholdPromptDue()).resolves.toBe(false)
    await expect(starPromotionState.isThresholdPromptDue()).resolves.toBe(false)
    expect((await starPromotionState.getState()).baselineAccountCount).toBe(7)
  })

  it("does not show a prompt when only the live count is available", async () => {
    vi.spyOn(accountConfigStore, "read")
      .mockResolvedValueOnce(accounts(7))
      .mockRejectedValueOnce(new Error("initial baseline unavailable"))
      .mockResolvedValue(accounts(7))

    await expect(starPromotionState.isThresholdPromptDue()).resolves.toBe(false)
    expect((await starPromotionState.getState()).baselineAccountCount).toBe(7)
  })

  it("counts growth from a genuinely empty list", async () => {
    const read = vi
      .spyOn(accountConfigStore, "read")
      .mockResolvedValue(accounts(0))
    await expect(starPromotionState.isThresholdPromptDue()).resolves.toBe(false)
    const threshold = STAR_PROMOTION_INITIAL_ACCOUNT_THRESHOLD
    read.mockResolvedValue(accounts(threshold - 1))
    await expect(starPromotionState.isThresholdPromptDue()).resolves.toBe(false)
    read.mockResolvedValue(accounts(threshold))
    await expect(starPromotionState.isThresholdPromptDue()).resolves.toBe(true)
  })
})

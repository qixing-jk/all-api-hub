import { describe, expect, it } from "vitest"

import { createRequestSlotAssigner } from "../../e2e/utils/requestSlotAssigner"

describe("createRequestSlotAssigner", () => {
  it("preserves retry slots within a batch and resets identical bodies for a fresh batch", () => {
    const slots = createRequestSlotAssigner(3)

    expect(slots.getSlot("challenge-b")).toBe(0)
    expect(slots.getSlot("challenge-a")).toBe(1)
    expect(slots.getSlot("challenge-c")).toBe(2)
    expect(slots.getSlot("challenge-b")).toBe(0)

    slots.startBatch()

    expect(slots.getSlot("challenge-a")).toBe(0)
    expect(slots.getSlot("challenge-b")).toBe(1)
    expect(slots.getSlot("challenge-c")).toBe(2)
    expect(slots.getSlot("challenge-a")).toBe(0)
  })
})

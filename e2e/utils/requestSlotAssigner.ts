export function createRequestSlotAssigner(slotCount: number) {
  const slotByBody = new Map<string, number>()
  let nextSlot = 0

  return {
    getSlot(body: string) {
      const current = slotByBody.get(body)
      if (current !== undefined) return current

      const slot = nextSlot
      nextSlot = (nextSlot + 1) % slotCount
      slotByBody.set(body, slot)
      return slot
    },
    startBatch() {
      slotByBody.clear()
      nextSlot = 0
    },
  }
}

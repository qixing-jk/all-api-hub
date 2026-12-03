export const MAX_MODEL_DISCOVERY_PAGES = 20
export const MAX_DISCOVERED_MODELS = 2000

/** Metadata shared by paginated Google and Anthropic model lists. */
export type PagedModelDiscovery<Model> = {
  models: Model[]
  pagesFetched: number
  truncated: boolean
  partialError?: boolean
  failureReason?: string
  authFallback?: boolean
  droppedInvalidCount: number
  deduplicatedCount: number
}

/** Count rejected rows while keeping the first occurrence of each model ID. */
export class ModelDiscoveryIds {
  private readonly seen = new Set<string>()
  droppedInvalidCount = 0
  deduplicatedCount = 0

  /** Accept a nonempty ID once per discovery. */
  accept(id: string): boolean {
    if (!id) {
      this.droppedInvalidCount += 1
      return false
    }
    if (this.seen.has(id)) {
      this.deduplicatedCount += 1
      return false
    }
    this.seen.add(id)
    return true
  }

  has(id: string): boolean {
    return this.seen.has(id)
  }
}

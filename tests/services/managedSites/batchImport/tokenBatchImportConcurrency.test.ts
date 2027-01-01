import { describe, expect, it } from "vitest"

import {
  mapBatchImportWithConcurrency,
  mapBatchImportWithFairSourceConcurrency,
} from "~/services/managedSites/batchImport/tokenBatchImportConcurrency"

describe("batch import concurrency", () => {
  it("keeps the existing mapper behavior available", async () => {
    await expect(
      mapBatchImportWithConcurrency([1, 2, 3], async (item) => item * 2),
    ).resolves.toEqual([2, 4, 6])
  })

  it("round-robins sources before taking another item from a source", async () => {
    const started: string[] = []
    const work = mapBatchImportWithFairSourceConcurrency(
      [
        { source: "a", id: 0 },
        { source: "a", id: 1 },
        { source: "a", id: 2 },
        { source: "b", id: 3 },
        { source: "b", id: 4 },
        { source: "c", id: 5 },
      ],
      (item) => {
        started.push(`${item.source}:${item.id}`)
        return Promise.resolve(item.id)
      },
      { sourceKey: (item) => item.source },
    )

    await Promise.resolve()
    expect(started).toEqual(["a:0", "b:3", "c:5", "a:1", "b:4", "a:2"])

    await expect(work).resolves.toEqual([0, 1, 2, 3, 4, 5])
  })
})

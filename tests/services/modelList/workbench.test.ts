import { describe, expect, it } from "vitest"

import { Storage } from "@plasmohq/storage"

import {
  MODEL_LIST_PREFERENCES_STORAGE_KEY,
  MODEL_LIST_WORKBENCH_STORAGE_KEY,
} from "~/services/core/storageKeys"
import { modelListWorkbench } from "~/services/modelList/workbench"

const storage = new Storage({ area: "local" })

describe("modelListWorkbench persistence", () => {
  it("filters malformed favorites and snapshots while preserving valid fields", async () => {
    await storage.set(MODEL_LIST_PREFERENCES_STORAGE_KEY, {
      favoriteModelIds: [" valid-id ", "missing-id"],
    })
    await storage.set(MODEL_LIST_WORKBENCH_STORAGE_KEY, {
      schemaVersion: 1,
      favorites: [
        { id: " valid-id ", name: " Display ", vendor: " Vendor " },
        { id: "", name: "ignored" },
        { id: "bad", name: "" },
      ],
      snapshots: [
        {
          modelId: " model ",
          capturedAt: 12,
          lowestPrice: { amount: 1, currency: "USD", unit: "unit" },
          sources: [
            {
              id: "source",
              name: "Source",
              price: { amount: 2, currency: "USD", unit: "unit" },
              stale: true,
              staleReason: "failed",
              scenario: { key: "scenario", at: "now", timeDependent: true },
            },
            { id: 2, name: "discarded" },
          ],
          missingSourceIds: ["source", 4],
        },
        { modelId: "", sources: [] },
        { modelId: "bad-time", capturedAt: Infinity, sources: [] },
      ],
    })

    const data = await modelListWorkbench.read()
    expect(data.favorites).toEqual([
      { id: "valid-id", name: "Display", vendor: "Vendor" },
      { id: "missing-id", name: "missing-id" },
    ])
    expect(data.snapshots).toEqual([
      expect.objectContaining({
        modelId: "model",
        lowestPrice: { amount: 1, currency: "USD", unit: "unit" },
        sources: [
          expect.objectContaining({
            id: "source",
            staleReason: "failed",
            scenario: { key: "scenario", at: "now", timeDependent: true },
          }),
        ],
        missingSourceIds: ["source"],
      }),
    ])
  })

  it("does not write an invalid test summary", async () => {
    await storage.remove(MODEL_LIST_WORKBENCH_STORAGE_KEY)
    await storage.remove(MODEL_LIST_PREFERENCES_STORAGE_KEY)
    await modelListWorkbench.saveTestSummary("", "", Number.NaN)
    expect((await modelListWorkbench.read()).snapshots).toEqual([])
  })
})

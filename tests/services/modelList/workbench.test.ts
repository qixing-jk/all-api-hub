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
        null,
        "invalid favorite",
        { id: " valid-id ", name: " Display ", vendor: " Vendor " },
        { id: "", name: "ignored" },
        { id: "bad", name: "" },
      ],
      snapshots: [
        null,
        "invalid snapshot",
        {
          modelId: " model ",
          capturedAt: 12,
          lowestPrice: { amount: 1, currency: "USD", unit: "unit" },
          sources: [
            null,
            "invalid source",
            {
              id: "source",
              name: "Source",
              price: { amount: 2, currency: "USD", unit: "unit" },
              stale: true,
              staleReason: "failed",
              scenario: { key: "scenario", at: "now", timeDependent: true },
              error: "previous refresh failed",
            },
            {
              id: "invalid-price",
              name: "Invalid price",
              price: {
                amount: Number.POSITIVE_INFINITY,
                currency: "USD",
                unit: "unit",
              },
            },
            { id: 2, name: "discarded" },
            { id: "untimed", name: "Untimed", scenario: { key: "scenario" } },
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
            error: "previous refresh failed",
          }),
          { id: "invalid-price", name: "Invalid price", stale: false },
          {
            id: "untimed",
            name: "Untimed",
            stale: false,
            scenario: { key: "scenario" },
          },
        ],
        missingSourceIds: ["source"],
      }),
    ])
  })

  it("does not write an invalid test summary", async () => {
    await storage.remove(MODEL_LIST_WORKBENCH_STORAGE_KEY)
    await storage.remove(MODEL_LIST_PREFERENCES_STORAGE_KEY)
    await modelListWorkbench.saveTestSummary("", "Valid summary", 100)
    expect(await storage.get(MODEL_LIST_WORKBENCH_STORAGE_KEY)).toBeUndefined()
    await modelListWorkbench.saveTestSummary("model", "", 100)
    expect(await storage.get(MODEL_LIST_WORKBENCH_STORAGE_KEY)).toBeUndefined()
    await modelListWorkbench.saveTestSummary(
      "model",
      "Valid summary",
      Number.NaN,
    )
    expect(await storage.get(MODEL_LIST_WORKBENCH_STORAGE_KEY)).toBeUndefined()
  })

  it("drops a persisted price whose unit is not a string", async () => {
    await storage.set(MODEL_LIST_PREFERENCES_STORAGE_KEY, {
      favoriteModelIds: ["unit-check"],
    })
    await storage.set(MODEL_LIST_WORKBENCH_STORAGE_KEY, {
      schemaVersion: 1,
      favorites: [{ id: "unit-check", name: "Unit check" }],
      snapshots: [
        {
          modelId: "unit-check",
          capturedAt: 12,
          sources: [
            {
              id: "bad-unit",
              name: "Bad unit",
              price: { amount: 1, currency: "USD", unit: 42 },
            },
          ],
        },
      ],
    })

    expect((await modelListWorkbench.read()).snapshots[0]?.sources).toEqual([
      { id: "bad-unit", name: "Bad unit", stale: false },
    ])
  })
})

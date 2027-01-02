import { describe, expect, it } from "vitest"

import { Storage } from "@plasmohq/storage"

import { MODEL_LIST_PREFERENCES_STORAGE_KEY } from "~/services/core/storageKeys"
import { setFavoriteModelId } from "~/services/modelList/preferences"

describe("model list preference writes", () => {
  it("ignores a blank favorite ID without creating preferences", async () => {
    const storage = new Storage({ area: "local" })
    await storage.remove(MODEL_LIST_PREFERENCES_STORAGE_KEY)
    await setFavoriteModelId("  ", true)
    expect(
      await storage.get(MODEL_LIST_PREFERENCES_STORAGE_KEY),
    ).toBeUndefined()
  })

  it("uses the request id as the default identity", async () => {
    const storage = new Storage({ area: "local" })
    await storage.set(MODEL_LIST_PREFERENCES_STORAGE_KEY, {
      favoriteModelIds: ["same", "different"],
    })
    await setFavoriteModelId("  same  ", true)
    expect(await storage.get(MODEL_LIST_PREFERENCES_STORAGE_KEY)).toEqual({
      favoriteModelIds: ["different", "same"],
    })
  })
})

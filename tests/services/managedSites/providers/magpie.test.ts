import { describe, expect, it, vi } from "vitest"

import { MANAGED_SITE_CHANNEL_DRAFT_PURPOSES } from "~/services/apiAdapters/contracts/managedSiteCapabilities"
import { magpieManagedSiteCapabilities } from "~/services/apiAdapters/managedSites/magpie"
import { MANAGED_SITE_MODEL_SOURCES } from "~/types/managedSiteChannelDraft"

const fetchModels = vi.fn()

vi.mock("~/services/managedSites/utils/fetchManagedSiteImportModels", () => ({
  fetchManagedSiteImportModels: (...args: unknown[]) => fetchModels(...args),
}))

describe("Magpie managed-site import models", () => {
  it("uses Magpie's automatic provider catalogue by default instead of freezing fetched models", async () => {
    fetchModels.mockResolvedValue({
      models: ["gpt-5", "gpt-5-mini"],
      fetchFailed: false,
    })

    await expect(
      magpieManagedSiteCapabilities.channelDrafts.prepareFormData(
        {
          name: "Source",
          baseUrl: "https://api.example.test/v1",
          apiKey: "sk-test",
          modelHints: [],
        },
        { purpose: MANAGED_SITE_CHANNEL_DRAFT_PURPOSES.NATIVE_EDITOR },
      ),
    ).resolves.toMatchObject({
      models: ["gpt-5", "gpt-5-mini"],
      modelSource: MANAGED_SITE_MODEL_SOURCES.PROVIDER_CATALOG,
    })
    expect(fetchModels).toHaveBeenCalledOnce()
  })
})

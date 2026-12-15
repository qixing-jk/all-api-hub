import { expect, it, vi } from "vitest"

import { loadModelCardSample } from "~/features/DevPanel/modelCardLoaders"
import { krillResponses } from "~/features/DevPanel/modelCardProtocolResponses"

vi.mock("~/features/DevPanel/modelCardResponses", async (original) => ({
  ...(await original<
    typeof import("~/features/DevPanel/modelCardResponses")
  >()),
  sharedChatModels: { data: null },
}))
vi.mock("~/features/DevPanel/modelCardCatalogResponses", async (original) => ({
  ...(await original<
    typeof import("~/features/DevPanel/modelCardCatalogResponses")
  >()),
  xiaoen: { runtime: { data: null } },
  claude: { data: null },
  openai: { data: null },
  emrank: { data: {} },
}))
vi.mock("~/features/DevPanel/modelCardAccessResponses", async (original) => ({
  ...(await original<
    typeof import("~/features/DevPanel/modelCardAccessResponses")
  >()),
  grsai: null,
  pmPricing: {
    groups: [
      { name: "standard", ratio: 1 },
      { name: "vip", ratio: null },
    ],
    models: [
      {
        model: "demo",
        vendor: "Example",
        available: true,
        billing: "per_request",
        groups: ["standard", "vip"],
        price: 1,
      },
    ],
  },
  daya: [
    {
      model: "unknown",
      provider_name: "Example",
      protocols: ["OpenAI Images"],
    },
  ],
}))
vi.mock("~/services/modelList/providerCatalogAdmission", async (original) => ({
  ...(await original<
    typeof import("~/services/modelList/providerCatalogAdmission")
  >()),
  isValidProviderModelCatalogPricing: () => false,
}))

it.each(["ids", "xiaoen", "freemodel", "emrank", "grsai", "detail"] as const)(
  "reports a rejected %s replay without exposing partial model cards",
  async (id) => {
    expect(await loadModelCardSample(id)).toMatchObject({
      id,
      failed: true,
      items: [],
    })
  },
)

it.each(["channels", "pricing"] as const)(
  "rejects malformed Krill %s instead of loading an empty catalog",
  (field) => {
    const original = krillResponses[field]
    try {
      Object.assign(krillResponses, { [field]: null })
      expect(loadModelCardSample("krill")).toMatchObject({
        failed: true,
        items: [],
      })
    } finally {
      Object.assign(krillResponses, { [field]: original })
    }
  },
)

it("keeps candidates without a numeric factor out of PM-API fallback pricing", async () => {
  const { items } = await loadModelCardSample("pm-candidates")
  expect(items[0]?.groupRatios).toEqual({ standard: 1 })
  expect(items[0]?.groupContext.priceableGroups).toEqual(["standard"])
})

it("does not infer per-image pricing from an endpoint without output modalities", () => {
  const { items } = loadModelCardSample("daya")
  expect(items[0]?.model.price_metadata?.unavailable_reason).toBe(
    "pricing-source-unavailable",
  )
})
